import { randomUUID } from 'node:crypto';
import type { Rng } from 'rules-engine';
import type { ChatHistoryPage, HostTableRequest, IntentResultPayload, JoinTableRequest, TableEvent, TableInfo, TableView } from '../../shared/ipc';
import { type AssetMime, chatBefore, chatWindow, DEFAULT_PORT, type Intent, type PatchOp } from '../../shared/protocol';
import type { CampaignChoice } from '../../shared/ipc-schemas';
import { AssetError, type AssetStore } from '../assets';
import { CampaignDbError, CampaignNotFoundError, DatabaseTooNewError, type OpenCampaign } from '../db';
import { ConnectError, HostClient, HostServer } from '../net';
import { HostSession, type SessionDeps } from '../session';

/**
 * A mesa deste app: hospeda (mestre) ou entra na de outro (jogador). Só
 * orquestra o executor e o transporte e avisa a tela de cada estado novo. O
 * mestre local manda seus `Intent` pelo mesmo `dispatch` dos jogadores.
 */

export interface TableControllerDeps {
  appVersion: string;
  /** Id deste app (`app.db`). */
  playerId: string;
  identityPrivateKey(): string;
  /** Abre ou cria a campanha a hospedar (`CampaignLibrary`). */
  campaigns: { open(choice: CampaignChoice): OpenCampaign };
  /** Imagens: as do mestre (Host) e o cache do que veio do Host (jogador). */
  assets: AssetStore;
  rng: Rng;
  monsterExists(id: string): boolean;
  pruneSteps: SessionDeps['pruneSteps'];
  itemProblems: SessionDeps['itemProblems'];
  characterSheet: SessionDeps['characterSheet'];
  monsterHpMax: SessionDeps['monsterHpMax'];
  creature: SessionDeps['creature'];
  item: SessionDeps['item'];
  spell: SessionDeps['spell'];
  resolve3dAssetMetrics?: SessionDeps['resolve3dAssetMetrics'];
  prepare3dAssetMetrics?: () => Promise<void>;
  /** Endereços desta máquina para mostrar aos jogadores. */
  addresses(): string[];
  /** Entrega um evento à tela. */
  emit(event: TableEvent): void;
  /** Interface de rede do Host; padrão: todas (testes usam 127.0.0.1). */
  listenHost?: string;
  /** Problemas que não chegam à tela (ex.: falha ao salvar). */
  log?: (message: string) => void;
}

/** Falha esperada, com mensagem em pt-BR para a tela. */
export class TableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'TableError';
  }
}

type Table =
  | { mode: 'host'; info: TableInfo; session: HostSession; server: HostServer; store: OpenCampaign }
  | { mode: 'player'; info: TableInfo; client: HostClient; unsubscribe: () => void };

interface OpeningTable {
  phase: 'opening';
  abort: AbortController;
  done: Promise<void>;
  campaignId?: string;
}

type Lifecycle =
  | { phase: 'idle' }
  | OpeningTable
  | { phase: 'active'; table: Table }
  | { phase: 'closing'; table: Table; done: Promise<void> };

const hasCode = (err: unknown, code: string): boolean => err instanceof Error && 'code' in err && err.code === code;

/** `100.64.0.7` → `ws://100.64.0.7:47820`; mantém a porta se vier. */
export function hostUrl(address: string): string {
  return /:\d+$/.test(address) ? `ws://${address}` : `ws://${address}:${DEFAULT_PORT}`;
}

export class TableController {
  private lifecycle: Lifecycle = { phase: 'idle' };

  private get table(): Table | undefined {
    return this.lifecycle.phase === 'active' ? this.lifecycle.table : undefined;
  }

  constructor(private readonly deps: TableControllerDeps) {}

  /** A mesa atual, para a tela recarregada. */
  view(): TableView | null {
    const table = this.table;
    if (!table) return null;
    if (table.mode === 'host') return { info: table.info, rev: table.session.rev, ...chatWindow(table.session.state) };
    return { info: table.info, rev: table.client.rev, ...chatWindow(table.client.state, table.client.chatFrom) };
  }

  /** Entradas antigas do chat: do estado do Host (o mestre vê tudo) ou pedidas ao Host (`ChatHistoryRequest`). */
  async chatHistory(before: number, limit: number): Promise<ChatHistoryPage> {
    const table = this.table;
    if (!table) throw new TableError('Você não está em uma mesa');
    if (table.mode === 'host') return chatBefore(table.session.state.chat, before, limit);
    try {
      return await table.client.requestChatHistory(before, limit);
    } catch (err: unknown) {
      throw new TableError(err instanceof Error ? err.message : 'Falha ao buscar o histórico do chat');
    }
  }

  host(request: HostTableRequest): Promise<TableView> {
    return this.openTable((opening) => this.startHosting(request, opening));
  }

  private async startHosting(request: HostTableRequest, opening: OpeningTable): Promise<TableView> {
    const { deps } = this;
    let store: OpenCampaign | undefined;
    let server: HostServer | undefined;
    try {
      const campaign = this.openCampaign(request.campaign);
      store = campaign;
      opening.campaignId = campaign.campaign.id;
      const session = new HostSession(
        campaign.campaign,
        { playerId: deps.playerId, displayName: request.displayName },
        { rng: deps.rng, now: Date.now, newId: randomUUID, monsterExists: (id) => deps.monsterExists(id), assetExists: (sha) => deps.assets.has(sha), readAsset: (sha) => deps.assets.read(sha)?.bytes, ...(deps.resolve3dAssetMetrics ? { resolve3dAssetMetrics: deps.resolve3dAssetMetrics } : {}), pruneSteps: deps.pruneSteps, itemProblems: deps.itemProblems, characterSheet: deps.characterSheet, monsterHpMax: deps.monsterHpMax, creature: deps.creature, item: deps.item, spell: deps.spell },
        campaign.restored,
      );
      server = new HostServer({
        session,
        identityKeys: campaign.identityKeys,
        appVersion: deps.appVersion,
        assets: deps.assets,
        port: request.port ?? DEFAULT_PORT,
        ...(deps.listenHost !== undefined ? { host: deps.listenHost } : {}),
        ...(request.password !== undefined ? { password: request.password } : {}),
        // Salva e avisa a tela (o mestre vê o estado completo). Depois de encerrar, as quedas dos jogadores são ignoradas.
        onChange: (change) => {
          if (this.table?.mode !== 'host' || this.table.session !== session) return;
          this.persist(campaign, session, change.ops);
          // Só a janela do chat vai à tela: o custo do IPC não cresce com a campanha (nota 0047).
          deps.emit({ kind: 'state', rev: change.rev, ...chatWindow(session.state) });
        },
      });
      const port = await server.start();
      opening.abort.signal.throwIfAborted();
      const info: TableInfo = { mode: 'host', role: 'gm', playerId: deps.playerId, campaignName: campaign.campaign.name, port, addresses: deps.addresses() };
      const view = { info, rev: session.rev, ...chatWindow(session.state) };
      // Grava o mestre desta sessão logo ao abrir.
      this.persist(campaign, session);
      opening.abort.signal.throwIfAborted();
      this.lifecycle = { phase: 'active', table: { mode: 'host', info, session, server, store: campaign } };
      return view;
    } catch (err: unknown) {
      try {
        await server?.stop();
      } catch (cleanup: unknown) {
        this.logCleanup(cleanup);
      }
      try {
        store?.close();
      } catch (cleanup: unknown) {
        this.logCleanup(cleanup);
      }
      if (opening.abort.signal.aborted) throw new TableError('A abertura da mesa foi cancelada');
      if (hasCode(err, 'EADDRINUSE')) throw new TableError(`A porta ${request.port ?? DEFAULT_PORT} já está em uso`);
      if (hasCode(err, 'EACCES')) throw new TableError('Sem permissão para usar a porta escolhida');
      throw err;
    }
  }

  private logCleanup(error: unknown): void {
    this.deps.log?.(`falha ao fechar recursos da mesa: ${error instanceof Error ? error.message : String(error)}`);
  }

  private openCampaign(choice: CampaignChoice): OpenCampaign {
    try {
      return this.deps.campaigns.open(choice);
    } catch (err: unknown) {
      if (err instanceof CampaignNotFoundError || err instanceof CampaignDbError || err instanceof DatabaseTooNewError) throw new TableError(err.message);
      throw err;
    }
  }

  /** Salvar nunca derruba a mesa: a falha é registrada e a sessão segue em memória. */
  private persist(store: OpenCampaign, session: HostSession, ops?: readonly PatchOp[]): void {
    try {
      store.save(session.state, ops);
    } catch (err: unknown) {
      this.deps.log?.(`falha ao salvar a campanha: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  /** A campanha não pode ser excluída enquanto seu arquivo estiver em uso. */
  isHosting(campaignId: string): boolean {
    const current = this.lifecycle;
    if (current.phase === 'opening') return current.campaignId === campaignId;
    return (current.phase === 'active' || current.phase === 'closing') &&
      current.table.mode === 'host' && current.table.store.campaign.id === campaignId;
  }

  join(request: JoinTableRequest): Promise<TableView> {
    return this.openTable((opening) => this.startJoining(request, opening));
  }

  private async startJoining(request: JoinTableRequest, opening: OpeningTable): Promise<TableView> {
    const { deps } = this;
    let identityPrivateKey: string;
    try {
      identityPrivateKey = deps.identityPrivateKey();
    } catch {
      throw new TableError('Não foi possível abrir a credencial local do jogador');
    }
    let client: HostClient | undefined;
    let stopState: (() => void) | undefined;
    let stopClose: (() => void) | undefined;
    try {
      const connected = await HostClient.connect({
        url: hostUrl(request.address),
        playerId: deps.playerId,
        identityPrivateKey,
        displayName: request.displayName,
        appVersion: deps.appVersion,
        signal: opening.abort.signal,
        ...(request.password !== undefined ? { password: request.password } : {}),
      });
      client = connected;
      opening.abort.signal.throwIfAborted();
      const info: TableInfo = { mode: 'player', role: connected.welcome.role, playerId: deps.playerId, campaignName: connected.welcome.campaignName };
      const view = { info, rev: connected.rev, ...chatWindow(connected.state, connected.chatFrom) };
      stopState = connected.subscribe((state, rev) => { deps.emit({ kind: 'state', rev, ...chatWindow(state, connected.chatFrom) }); });
      stopClose = connected.onClose((message) => {
        // Uma mesa encerrada (ou substituída) não aceita eventos do cliente anterior.
        const table = this.table;
        if (table?.mode !== 'player' || table.client !== connected) return;
        table.unsubscribe();
        this.lifecycle = { phase: 'idle' };
        deps.emit({ kind: 'closed', message: message ?? 'A conexão com o Host caiu' });
      });
      this.lifecycle = {
        phase: 'active',
        table: { mode: 'player', info, client: connected, unsubscribe: () => { stopState?.(); stopClose?.(); } },
      };
      return view;
    } catch (err: unknown) {
      stopState?.();
      stopClose?.();
      await client?.closeAndWait();
      if (opening.abort.signal.aborted) throw new TableError('A entrada na mesa foi cancelada');
      if (err instanceof ConnectError) throw new TableError(err.message);
      throw err;
    }
  }

  /** Reserva a transição antes de abrir o banco ou iniciar a conexão. */
  private async openTable(start: (opening: OpeningTable) => Promise<TableView>): Promise<TableView> {
    const phase = this.lifecycle.phase;
    if (phase === 'active') throw new TableError('Você já está em uma mesa');
    if (phase !== 'idle') throw new TableError('Aguarde a abertura ou o encerramento da mesa');
    let finish = (): void => undefined;
    const done = new Promise<void>((resolve) => { finish = resolve; });
    const opening: OpeningTable = { phase: 'opening', abort: new AbortController(), done };
    this.lifecycle = opening;
    try {
      return await start(opening);
    } finally {
      if (this.lifecycle === opening) this.lifecycle = { phase: 'idle' };
      finish();
    }
  }

  /** Cancela uma abertura ou encerra a mesa; libera a vaga só após a limpeza. */
  leave(): Promise<void> {
    const current = this.lifecycle;
    if (current.phase === 'idle') return Promise.resolve();
    if (current.phase === 'opening') {
      current.abort.abort();
      return current.done;
    }
    if (current.phase === 'closing') return current.done;

    const { table } = current;
    const done = Promise.resolve().then(() => this.closeTable(table)).finally(() => {
      this.lifecycle = { phase: 'idle' };
    });
    this.lifecycle = { phase: 'closing', table, done };
    return done;
  }

  private async closeTable(table: Table): Promise<void> {
    if (table.mode === 'player') {
      table.unsubscribe();
      await table.client.closeAndWait();
      return;
    }
    try {
      await table.server.stop();
      this.persist(table.store, table.session);
    } finally {
      table.store.close();
    }
  }

  async send(intent: Intent): Promise<IntentResultPayload> {
    const table = this.table;
    if (!table) throw new TableError('Você não está em uma mesa');
    if (table.mode === 'host') {
      // Só a importação/substituição da cena precisa do índice atualizado.
      if ((intent.kind === 'map.create' || intent.kind === 'map.update') && intent.data.scene3d && this.deps.prepare3dAssetMetrics) {
        try {
          await this.deps.prepare3dAssetMetrics();
        } catch {
          throw new TableError('Não foi possível preparar o catálogo para salvar o mapa 3D.');
        }
        if (this.table !== table) throw new TableError('A mesa mudou enquanto o catálogo 3D era preparado.');
      }
      return table.server.dispatch(this.deps.playerId, intent).result;
    }
    return table.client.send(intent);
  }

  /**
   * Uma imagem para a tela (`vtt-asset://`): do armazenamento local; se não
   * houver e este app for jogador, baixa do Host, confere e guarda no cache.
   */
  async asset(sha256: string): Promise<{ bytes: Buffer; mime: AssetMime } | undefined> {
    const local = this.deps.assets.read(sha256);
    if (local) return local;
    const table = this.table;
    if (table?.mode !== 'player') return undefined;
    try {
      const downloaded = await table.client.requestAsset(sha256);
      this.deps.assets.put(downloaded.bytes, sha256);
      return downloaded;
    } catch (err: unknown) {
      if (err instanceof AssetError) {
        this.deps.log?.(`imagem ${sha256.slice(0, 12)}…: ${err.message}`);
        return undefined;
      }
      throw err;
    }
  }

  /**
   * Envia uma imagem local ao Host quando este app está conectado como jogador,
   * para que o Host a armazene e a sirva aos demais participantes.
   */
  async uploadAsset(sha256: string): Promise<void> {
    const table = this.table;
    if (table?.mode !== 'player') return;
    const local = this.deps.assets.read(sha256);
    if (!local || local.mime === 'application/json') throw new AssetError('Apenas imagens (PNG, JPEG, WebP) podem ser enviadas');
    await table.client.uploadAsset(sha256, local.mime, local.bytes);
  }

}
