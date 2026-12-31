import { randomUUID } from 'node:crypto';
import { TableError } from './error';
import type { Rng } from 'rules-engine';
import type { CampaignPersistence, ChatHistoryPage, HostTableRequest, IntentResultPayload, JoinTableRequest, TableEvent, TableInfo, TableView } from '../../shared/ipc';
import { type AssetMime, type SessionState, chatBefore, chatWindow, DEFAULT_PORT, type Intent, type PatchOp, type VoiceCommand, type VoiceRoster } from '../../shared/protocol';
import type { CampaignChoice } from '../../shared/ipc-schemas';
import { AssetError, type AssetStore } from '../assets';
import { sniffVisualMime } from '../assets/store';
import { describeError } from '../diagnostics';
import { CampaignDbError, CampaignNotFoundError, DatabaseTooNewError, type OpenCampaign } from '../db';
import { ConnectError, HostClient, HostServer } from '../net';
import { HostSession, type SessionDeps } from '../session';
export { TableError };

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
  monsterExists: SessionDeps['monsterExists'];
  compendium?: SessionDeps['compendium'];
  packageEntries?: SessionDeps['packageEntries'];
  packageArtwork?: SessionDeps['packageArtwork'];
  packageAssetHashes?(state: SessionState): Iterable<string>;
  packageRulesReady?(state: Pick<SessionState, 'compendiumPackages'>): boolean;
  retainPackageRules?(state: Pick<SessionState, 'compendiumPackages'>): void;
  preparePackageRules?(state: Pick<SessionState, 'compendiumPackages'>, read: (hash: string) => Promise<Buffer | undefined>): Promise<void>;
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
  /** Diagnósticos técnicos (a tela recebe mensagens de recuperação sem detalhes internos). */
  log?: (message: string) => void;
}

class PersistenceError extends TableError {}

type HostedTable = { mode: 'host'; info: TableInfo; session: HostSession; server: HostServer; store: OpenCampaign; persistence: CampaignPersistence; stopped: boolean };

type Table =
  | HostedTable
  | { mode: 'player'; info: TableInfo; client: HostClient; view: TableView; loadingRules: boolean; unsubscribe: () => void };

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

/**
 * `100.64.0.7` → `ws://100.64.0.7:47820` (mantém a porta se vier);
 * `https://…` ou `wss://…` → `wss://…` (usa a porta padrão 443 do TLS).
 */
export function hostUrl(address: string): string {
  const trimmed = address.trim();
  if (/^(?:https|wss):\/\//i.test(trimmed)) {
    const rest = trimmed.replace(/^(?:https|wss):\/\//i, '');
    return `wss://${rest.endsWith('/') && !rest.slice(0, -1).includes('/') ? rest.slice(0, -1) : rest}`;
  }
  return /:\d+$/.test(trimmed) ? `ws://${trimmed}` : `ws://${trimmed}:${DEFAULT_PORT}`;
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
    if (table.mode === 'host') return { info: table.info, rev: table.session.rev, ...chatWindow(table.session.viewFor(table.info.playerId)), persistence: table.persistence };
    return table.view;
  }

  /** Inclui abertura/encerramento, inclusive enquanto a rede está sendo fechada. */
  hasTableLifecycle(): boolean {
    return this.lifecycle.phase !== 'idle';
  }

  /** Recarregar a janela durante uma transição não deve perder a tela de recuperação. */
  async viewWhenStable(): Promise<TableView | null> {
    while (this.lifecycle.phase === 'opening' || this.lifecycle.phase === 'closing') {
      const transition = this.lifecycle;
      try {
        await transition.done;
      } catch {
        // Uma falha de persistência restaura a mesa ativa antes de rejeitar.
      }
    }
    return this.view();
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

  /** Voz (nota 0398): o mestre fala com a sala local; o jogador, com o Host. */
  voiceCommand(command: VoiceCommand): void {
    const table = this.table;
    if (!table) throw new TableError('Você não está em uma mesa');
    if (table.mode === 'host') table.server.voiceCommand(table.info.playerId, command);
    else table.client.sendVoice(command);
  }

  voiceRoster(): VoiceRoster {
    const table = this.table;
    if (!table) return { members: [], privateWith: null };
    return table.mode === 'host' ? table.server.voiceRoster(table.info.playerId) : table.client.voiceRoster;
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
      if (campaign.restored?.compendiumPackages?.length) {
        await this.ensurePackageRules(campaign.restored, hash => Promise.resolve(deps.assets.read(hash)?.bytes));
        opening.abort.signal.throwIfAborted();
      }
      const session = new HostSession(
        campaign.campaign,
        { playerId: deps.playerId, displayName: request.displayName },
        { rng: deps.rng, now: Date.now, newId: randomUUID, monsterExists: deps.monsterExists, ...(deps.compendium ? { compendium: deps.compendium } : {}), ...(deps.packageEntries ? { packageEntries: deps.packageEntries } : {}), ...(deps.packageArtwork ? { packageArtwork: deps.packageArtwork } : {}), assetExists: (sha) => deps.assets.has(sha), readAsset: (sha) => deps.assets.read(sha)?.bytes, ...(deps.resolve3dAssetMetrics ? { resolve3dAssetMetrics: deps.resolve3dAssetMetrics } : {}), pruneSteps: deps.pruneSteps, itemProblems: deps.itemProblems, characterSheet: deps.characterSheet, monsterHpMax: deps.monsterHpMax, creature: deps.creature, item: deps.item, spell: deps.spell, ...(deps.log ? { log: deps.log } : {}) },
        campaign.restored,
      );
      server = new HostServer({
        session,
        identityKeys: campaign.identityKeys,
        appVersion: deps.appVersion,
        assets: deps.assets,
        ...(deps.packageAssetHashes ? { packageAssetHashes: state => deps.packageAssetHashes?.(state) ?? [] } : {}),
        ...(deps.log ? { log: deps.log } : {}),
        port: request.port ?? DEFAULT_PORT,
        ...(deps.listenHost !== undefined ? { host: deps.listenHost } : {}),
        ...(request.password !== undefined ? { password: request.password } : {}),
        ...(request.maxPlayers !== undefined ? { maxPlayers: request.maxPlayers } : {}),
        onMapPing: (ping) => {
          const table = this.table;
          if (table?.mode === 'host' && table.session === session && !table.stopped) deps.emit({ kind: 'mapPing', ping });
        },
        onVoice: (event) => {
          const table = this.table;
          if (table?.mode === 'host' && table.session === session && !table.stopped) deps.emit({ kind: 'voice', event });
        },
        // Salva e avisa a tela (o mestre vê o estado completo). Depois de encerrar, as quedas dos jogadores são ignoradas.
        onChange: (change) => {
          const table = this.table;
          if (table?.mode !== 'host' || table.session !== session || table.stopped) return;
          this.persist(table, change.ops);
          this.publishHostState(table);
        },
      });
      const port = await server.start();
      opening.abort.signal.throwIfAborted();
      const info: TableInfo = { mode: 'host', role: 'gm', playerId: deps.playerId, campaignName: campaign.campaign.name, port, addresses: deps.addresses() };
      const table: HostedTable = { mode: 'host', info, session, server, store: campaign, stopped: false, persistence: { status: 'unsaved', recoveryOnly: false } };
      // Grava o mestre desta sessão logo ao abrir.
      this.persist(table, undefined, false);
      opening.abort.signal.throwIfAborted();
      this.lifecycle = { phase: 'active', table };
      deps.retainPackageRules?.(session.state);
      return { info, rev: session.rev, ...chatWindow(session.state), persistence: table.persistence };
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

  /** A falha mantém a sessão em memória; a próxima tentativa sincroniza tudo. */
  private persist(table: HostedTable, ops?: readonly PatchOp[], notify = true): boolean {
    const wasFailed = table.persistence.status === 'failed';
    // Não esconda uma falha anterior enquanto a próxima tentativa estiver em andamento.
    table.persistence = { status: wasFailed ? 'failed' : 'unsaved', recoveryOnly: table.stopped };
    if (notify && !wasFailed) this.deps.emit({ kind: 'persistence', campaignId: table.store.campaign.id, persistence: table.persistence });
    try {
      table.store.save(table.session.state, wasFailed ? undefined : ops);
    } catch (err: unknown) {
      table.persistence = { status: 'failed', recoveryOnly: table.stopped };
      this.deps.log?.(`falha ao salvar a campanha: ${describeError(err)}`);
      return false;
    }
    table.persistence = { status: 'saved', recoveryOnly: table.stopped };
    return true;
  }

  private publishHostState(table: HostedTable): void {
    this.deps.retainPackageRules?.(table.session.state);
    // Só a janela do chat vai à tela (nota 0047). O status nunca vai pela rede.
    this.deps.emit({ kind: 'state', rev: table.session.rev, ...chatWindow(table.session.viewFor(table.info.playerId)), persistence: table.persistence });
  }

  retryPersistence(): void {
    const table = this.table;
    if (table?.mode !== 'host') throw new TableError('Somente o mestre pode salvar a campanha');
    const saved = this.persist(table);
    this.publishHostState(table);
    if (!saved) throw new PersistenceError('Não foi possível salvar a campanha. As alterações continuam em memória.');
  }

  /** Cópia de emergência completa do estado em memória, somente no processo main. */
  recoverySnapshot(): string {
    return this.prepareRecoveryExport()();
  }

  /** Captura o estado mais recente depois do diálogo, sem trocar de campanha/sessão. */
  prepareRecoveryExport(): () => string {
    const table = this.table;
    if (table?.mode !== 'host') throw new TableError('Somente o mestre pode exportar a recuperação');
    return () => {
      if (this.table !== table) throw new TableError('A mesa mudou durante a exportação da recuperação.');
      return JSON.stringify({ format: 'vtt-campaign-recovery', version: 1, exportedAt: new Date().toISOString(), rev: table.session.rev, state: table.session.state }, null, 2);
    };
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

  private async ensurePackageRules(state: SessionState, read: (hash: string) => Promise<Buffer | undefined>): Promise<void> {
    if (!state.compendiumPackages?.length) return;
    if (!this.deps.preparePackageRules) throw new TableError('Biblioteca de regras indisponível.');
    try { await this.deps.preparePackageRules(state, read); }
    catch (error) { throw new TableError(error instanceof Error ? error.message : 'Não foi possível carregar as regras dos pacotes.'); }
  }

  private packageRulesReady(state: SessionState): boolean {
    return !state.compendiumPackages?.length || this.deps.packageRulesReady?.(state) === true;
  }

  private async readPackageAsset(client: HostClient, hash: string): Promise<Buffer | undefined> {
    const local = this.deps.assets.read(hash);
    if (local) return local.bytes;
    const downloaded = await client.requestAsset(hash);
    this.deps.assets.put(downloaded.bytes, hash);
    return downloaded.bytes;
  }

  private async startJoining(request: JoinTableRequest, opening: OpeningTable): Promise<TableView> {
    const { deps } = this;
    const playerId = request.returningPlayerId ?? deps.playerId;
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
        onMapPing: (ping) => {
          const table = this.table;
          if (table?.mode === 'player' && table.client === client) deps.emit({ kind: 'mapPing', ping });
        },
        onVoice: (event) => {
          const table = this.table;
          if (table?.mode === 'player' && table.client === client) deps.emit({ kind: 'voice', event });
        },
        onAccepted: () => { deps.emit({ kind: 'connecting' }); },
        onAssetProgress: (sha256, received, total) => {
          const table = this.table;
          if (table?.mode === 'player' && table.client === client) deps.emit({ kind: 'assetProgress', sha256, received, total });
        },
        playerId,
        identityPrivateKey,
        displayName: request.displayName,
        appVersion: deps.appVersion,
        signal: opening.abort.signal,
        ...(request.password !== undefined ? { password: request.password } : {}),
      });
      client = connected;
      opening.abort.signal.throwIfAborted();
      const info: TableInfo = { mode: 'player', role: connected.welcome.role, playerId, campaignName: connected.welcome.campaignName };
      // A entrada e qualquer ativação posterior aguardam os fragmentos autorizados
      // antes de entregar um estado que depende dessas regras ao renderer.
      while (!this.packageRulesReady(connected.state)) {
        await this.ensurePackageRules(connected.state, async hash => {
          opening.abort.signal.throwIfAborted();
          return this.readPackageAsset(connected, hash);
        });
        opening.abort.signal.throwIfAborted();
      }
      const currentView = (): TableView => ({ info, rev: connected.rev, ...chatWindow(connected.state, connected.chatFrom), ...(connected.chatEpoch ? { chatEpoch: connected.chatEpoch } : {}) });
      const view = currentView();
      const flush = (): void => {
        const open = this.table;
        if (open?.mode !== 'player' || open.client !== connected) return;
        if (this.packageRulesReady(connected.state)) {
          open.view = currentView();
          deps.retainPackageRules?.(connected.state);
          deps.emit({ kind: 'state', rev: open.view.rev, ...chatWindow(connected.state, connected.chatFrom), ...(connected.chatEpoch ? { chatEpoch: connected.chatEpoch } : {}) });
          return;
        }
        if (open.loadingRules) return;
        open.loadingRules = true;
        const loading = JSON.stringify(connected.state.compendiumPackages ?? []);
        void this.ensurePackageRules(connected.state, hash => this.readPackageAsset(connected, hash)).then(() => {
          open.loadingRules = false;
          flush();
        }, (error: unknown) => {
          if (this.table !== open) return;
          if (loading !== JSON.stringify(connected.state.compendiumPackages ?? [])) { open.loadingRules = false; flush(); return; }
          deps.log?.('falha ao carregar regras de pacote: ' + describeError(error));
          open.unsubscribe();
          this.lifecycle = { phase: 'idle' };
          void connected.closeAndWait().catch((error: unknown) => { this.logCleanup(error); });
          deps.emit({ kind: 'closed', message: 'Não foi possível carregar as regras dos pacotes ativos. Entre novamente na mesa.' });
        });
      };
      stopState = connected.subscribe(() => { flush(); });
      stopClose = connected.onClose((message) => {
        // Uma mesa encerrada (ou substituída) não aceita eventos do cliente anterior.
        const table = this.table;
        if (table?.mode !== 'player' || table.client !== connected) return;
        table.unsubscribe();
        this.lifecycle = { phase: 'idle' };
        deps.log?.(`conexão com o Host encerrada: ${message ?? 'sem motivo informado'}`);
        deps.emit({ kind: 'closed', message: message ?? 'A conexão com o Host caiu' });
      });
      this.lifecycle = {
        phase: 'active',
        table: { mode: 'player', info, client: connected, view, loadingRules: false, unsubscribe: () => { stopState?.(); stopClose?.(); } },
      };
      deps.retainPackageRules?.(connected.state);
      return view;
    } catch (err: unknown) {
      stopState?.();
      stopClose?.();
      await client?.closeAndWait();
      if (opening.abort.signal.aborted) throw new TableError('A entrada na mesa foi cancelada');
      if (err instanceof ConnectError) {
        deps.log?.(`entrada na mesa: ${err.reason}: ${describeError(err)}`);
        throw new TableError(err.message);
      }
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
    const done = Promise.resolve().then(() => this.closeTable(table)).then(() => {
      this.lifecycle = { phase: 'idle' };
    }, (err: unknown) => {
      // Não libere a campanha nem descarte o estado se a gravação falhar.
      this.lifecycle = err instanceof PersistenceError ? { phase: 'active', table } : { phase: 'idle' };
      if (err instanceof PersistenceError && table.mode === 'host') this.publishHostState(table);
      throw err;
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
    // Verifique o disco antes de desconectar jogadores. Se falhar, a mesa continua ativa.
    if (!this.persist(table)) throw new PersistenceError('Não foi possível salvar a campanha. A mesa foi mantida aberta para recuperação.');
    const savedRev = table.session.rev;
    if (!table.stopped) {
      try {
        await table.server.stop();
      } catch (err: unknown) {
        table.store.close();
        throw err;
      }
      table.stopped = true;
      // Desconexões podem gerar mudanças durante stop(). Se a segunda gravação
      // falhar, retenha o banco e o estado, mas não aceite ações numa rede encerrada.
      if (table.session.rev !== savedRev && !this.persist(table)) {
        throw new PersistenceError('A rede foi encerrada, mas a campanha não foi salva. A mesa continua aberta para recuperação.');
      }
    }
    table.store.close();
  }

  /** Revalida a sessão após operações assíncronas, sem depender do narrowing anterior. */
  private isActiveHost(table: HostedTable): boolean {
    return this.table === table && !table.stopped;
  }

  async send(intent: Intent): Promise<IntentResultPayload> {
    const table = this.table;
    if (!table) throw new TableError('Você não está em uma mesa');
    if (table.mode === 'host') {
      if (table.stopped) throw new TableError('A rede foi encerrada. Salve a campanha ou exporte a recuperação antes de sair.');
      // Só a importação/substituição da cena precisa do índice atualizado.
      if ((intent.kind === 'map.create' || intent.kind === 'map.update') && intent.data.scene3d && this.deps.prepare3dAssetMetrics) {
        try {
          await this.deps.prepare3dAssetMetrics();
        } catch {
          throw new TableError('Não foi possível preparar o catálogo para salvar o mapa 3D.');
        }
        // A mesa pode ter sido encerrada ou estar em recuperação durante o await.
        if (!this.isActiveHost(table)) throw new TableError('A mesa mudou enquanto o catálogo 3D era preparado.');
      }
      return table.server.dispatch(this.deps.playerId, intent).result;
    }
    if (!this.packageRulesReady(table.client.state)) throw new TableError('Aguarde o carregamento dos pacotes ativos.');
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
      const stored = this.deps.assets.put(downloaded.bytes, sha256);
      if (stored.mime !== downloaded.mime) throw new AssetError('O formato do asset não confere com o anunciado');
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
   * Envia uma imagem ou vídeo local ao Host quando este app está conectado como jogador,
   * para que o Host o armazene e o sirva aos demais participantes.
   */
  async uploadAsset(sha256: string): Promise<void> {
    const table = this.table;
    if (table?.mode !== 'player') return;
    const local = this.deps.assets.read(sha256);
    const mime = local && sniffVisualMime(local.bytes);
    if (!mime) throw new AssetError('Apenas imagens (PNG, JPEG, WebP, SVG estático) ou vídeos (WebM, MP4) podem ser enviados');
    await table.client.uploadAsset(sha256, mime, local.bytes);
  }

}
