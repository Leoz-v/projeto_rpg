import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import type { CampaignChoice } from '../../shared/ipc-schemas';
import type { PatchOp, SessionState } from '../../shared/protocol';
import type { PlayerIdentityKeys } from '../identity';
import type { AppDb, CampaignSummary } from './app-db';
import { CampaignDb } from './campaign-db';

/**
 * As campanhas hospedadas nesta máquina: um `<id>.db` por campanha numa
 * pasta do app, indexados no `app.db`.
 */

/** Uma campanha aberta para hospedar. */
export interface OpenCampaign {
  campaign: SessionState['campaign'];
  /** O estado salvo; ausente numa campanha nova. */
  restored?: SessionState;
  identityKeys: PlayerIdentityKeys;
  save(state: SessionState, ops?: readonly PatchOp[]): void;
  close(): void;
}

export class CampaignNotFoundError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'CampaignNotFoundError';
  }
}

/** Manda um arquivo para a Lixeira do sistema (no app, `shell.trashItem`). */
export type TrashFile = (path: string) => Promise<void>;

export class CampaignLibrary {
  constructor(
    private readonly appDb: AppDb,
    private readonly dir: string,
    private readonly now: () => number = Date.now,
    private readonly trash: TrashFile = (path) => {
      rmSync(path, { force: true });
      return Promise.resolve();
    },
  ) {}

  /**
   * Exclui uma campanha: o arquivo (e o backup `.bak`) vai para a Lixeira, e
   * a campanha sai do índice. Os arquivos auxiliares do SQLite (`-wal`, `-shm`)
   * são apagados: a campanha está fechada, e eles não têm dados próprios.
   * Uma entrada cujo arquivo já sumiu é só tirada do índice.
   */
  async delete(id: string): Promise<void> {
    const summary = this.appDb.campaign(id);
    if (!summary) throw new CampaignNotFoundError('Campanha não encontrada');
    for (const file of [summary.file, `${summary.file}.bak`]) if (existsSync(file)) await this.trash(file);
    for (const file of [`${summary.file}-wal`, `${summary.file}-shm`]) rmSync(file, { force: true });
    this.appDb.removeCampaign(id);
  }

  list(): CampaignSummary[] {
    return this.appDb.campaigns();
  }

  assertStudioRevisionUnused(revision: string): void {
    for (const campaign of this.list()) {
      let inUse: boolean;
      try {
        inUse = CampaignDb.usesStudioRevision(campaign.file, campaign.id, revision);
      } catch {
        throw new Error('Não foi possível verificar a campanha “' + campaign.name + '”. A revisão foi mantida.');
      }
      if (inUse) throw new Error('Desative a revisão na campanha “' + campaign.name + '” antes de removê-la.');
    }
  }

  manageIdentities<T>(id: string, action: (db: CampaignDb, name: string) => T): T {
    const campaign = this.appDb.campaign(id);
    if (!campaign || !existsSync(campaign.file)) throw new CampaignNotFoundError('Campanha não encontrada');
    const db = CampaignDb.open(campaign.file);
    try {
      return action(db, campaign.name);
    } finally {
      db.close();
    }
  }

  open(choice: CampaignChoice): OpenCampaign {
    if (choice.kind === 'new') return this.create(choice.name);
    const summary = this.appDb.campaign(choice.id);
    if (!summary || !existsSync(summary.file)) throw new CampaignNotFoundError('Arquivo da campanha não encontrado');
    const store = CampaignDb.open(summary.file);
    try {
      const restored = store.load();
      this.appDb.touchCampaign({ id: summary.id, name: restored.campaign.name, file: summary.file }, this.now());
      return { campaign: restored.campaign, restored, identityKeys: { get: id => store.playerIdentityKey(id), register: (id, key) => { store.registerPlayerIdentityKey(id, key); } }, save: (s, ops) => { store.save(s, ops); }, close: () => { store.close(); } };
    } catch (err: unknown) {
      store.close();
      throw err;
    }
  }

  restoreCopy(state: SessionState): string {
    mkdirSync(this.dir, { recursive: true });
    const campaign = { id: randomUUID(), name: 'Recuperada — ' + state.campaign.name.slice(0, 85) };
    const file = join(this.dir, campaign.id + '.db');
    const store = CampaignDb.create(file, campaign, this.now());
    try {
      try {
        store.save({ ...state, campaign });
        store.load();
      } finally { store.close(); }
      this.appDb.touchCampaign({ ...campaign, file }, this.now());
      return campaign.id;
    } catch (error) {
      rmSync(file, { force: true });
      throw error;
    }
  }

  private create(name: string): OpenCampaign {
    mkdirSync(this.dir, { recursive: true });
    const campaign = { id: randomUUID(), name };
    const file = join(this.dir, `${campaign.id}.db`);
    const store = CampaignDb.create(file, campaign, this.now());
    try {
      this.appDb.touchCampaign({ ...campaign, file }, this.now());
      return { campaign, identityKeys: { get: id => store.playerIdentityKey(id), register: (id, key) => { store.registerPlayerIdentityKey(id, key); } }, save: (s, ops) => { store.save(s, ops); }, close: () => { store.close(); } };
    } catch (err: unknown) {
      store.close();
      throw err;
    }
  }
}
