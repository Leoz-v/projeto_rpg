import { useSyncExternalStore } from 'react';
import type { HostTableRequest, IntentResultPayload, IpcResult, JoinTableRequest, SyncedTableView, TableEvent, TableView } from '../../../shared/ipc';
import type { Intent, MapPing } from '../../../shared/protocol';
import { deriveTeleportMist,type TeleportMistEvent } from '../canvas/teleport-mist-events';
import { deriveCombatFx, type CombatFxEvent } from '../canvas/combat-fx-events';
import { TableReplica } from '../../../shared/table-sync';
import { createLiveEvents } from './live-events';
import { reportLoading, resetLoading } from './loading';

/**
 * Estado da mesa na tela: uma cópia do que o processo main informa, mantida
 * com as mudanças que ele manda (`TableReplica`, nota 0267). A tela
 * nunca muda o estado da campanha; só pede (`send`) e espera o novo estado.
 */

export type TableSnapshot = { status: 'loading' } | { status: 'lobby'; notice?: string } | { status: 'table'; view: TableView };

let snapshot: TableSnapshot = { status: 'loading' };
const listeners = new Set<() => void>();
// Dice presentation admits new entries before the React snapshot exposes their results.
type DiceListener = (event: TableEvent, previousCombat?: TableView['state']['combat']) => void;
const diceListeners = new Set<DiceListener>();
export function onDiceTableEvent(listener: DiceListener): () => void {
  diceListeners.add(listener);
  return () => { diceListeners.delete(listener); };
}

const pingListeners = new Set<(ping: MapPing) => void>();
export function onMapPing(listener: (ping: MapPing) => void): () => void {
  pingListeners.add(listener);
  return () => { pingListeners.delete(listener); };
}

type VoiceEvent = Extract<TableEvent, { kind: 'voice' }>['event'];
const voiceListeners = new Set<(event: VoiceEvent) => void>();
export function onVoiceEvent(listener: (event: VoiceEvent) => void): () => void {
  voiceListeners.add(listener);
  return () => { voiceListeners.delete(listener); };
}

const replica = new TableReplica();
let resyncing = false;

let started = false;
const mist = createLiveEvents<TeleportMistEvent>(32);
export const teleportMistSequence = mist.sequence;
export const readLiveTeleportMist = mist.read;
const combatFx = createLiveEvents<CombatFxEvent>(64);
export const combatFxSequence = combatFx.sequence;
export const readLiveCombatFx = combatFx.read;

function set(next: TableSnapshot): void {
  if(next.status!=='table'||snapshot.status!=='table'||next.view.state.campaign.id!==snapshot.view.state.campaign.id){mist.clear();combatFx.clear();}
  snapshot = next;
  if (next.status !== 'table') {
    replica.clear();
    resetLoading();
  }
  for (const listener of listeners) listener();
}

/** A mesa recebida, sem o número do estado (só a réplica o usa). */
const content = ({ rev, state, chatFrom, chatEpoch, persistence }: SyncedTableView): Omit<TableView, 'info'> =>
  ({ rev, state, chatFrom, ...(chatEpoch === undefined ? {} : { chatEpoch }), ...(persistence ? { persistence } : {}) });

/** Mostra um estado novo da mesa atual. */
function publish(event: Extract<TableEvent, { kind: 'state' }>, current: TableView): void {
  const next={...current,rev:event.rev,state:event.state,chatFrom:event.chatFrom,...(event.chatEpoch === undefined ? {} : {chatEpoch:event.chatEpoch}),...(event.persistence?{persistence:event.persistence}:{})};
  // Capture every IPC transition before React batches rendering.
  mist.push(deriveTeleportMist(current, next));
  combatFx.push(deriveCombatFx(current, next));
  for (const listener of diceListeners) listener(event, current.state.combat);
  set({ status:'table',view:next });
}

/** Perdeu alguma mudança: pede a mesa inteira, uma vez por vez, até alcançar o último estado anunciado. */
function catchUp(): void {
  if (resyncing || snapshot.status !== 'table' || !replica.behind) return;
  resyncing = true;
  void window.vtt.getTable().then((result) => {
    resyncing = false;
    // `null`: a mesa acabou, e o aviso de fechamento cuida da tela.
    if (!result.ok || !result.value) return;
    if (snapshot.status === 'table' && replica.install(result.value)) publish({ kind: 'state', ...content(result.value) }, snapshot.view);
    catchUp();
  }, () => { resyncing = false; });
}

/** Entra na mesa recebida inteira; uma mudança que chegou antes dela é buscada em seguida. */
function open(synced: SyncedTableView): void {
  replica.clear();
  replica.install(synced);
  set({ status: 'table', view: { info: synced.info, ...content(synced) } });
  catchUp();
}

/** Liga a tela aos eventos do main e busca a mesa atual (a janela pode ter recarregado). */
function start(): void {
  if (started) return;
  started = true;
  window.vtt.onTableEvent((event) => {
    if (event.kind === 'connecting' || event.kind === 'assetProgress') {
      reportLoading(event);
      return;
    }
    if (event.kind === 'closed') {
      for (const listener of diceListeners) listener(event);
      set({ status: 'lobby', notice: event.message });
      return;
    }
    // Fora da mesa, o número anunciado ainda conta: `open` percebe o que faltou.
    const applied = event.kind === 'state' || event.kind === 'patch' ? replica.accept(event) : undefined;
    if (snapshot.status !== 'table') return;
    if (event.kind === 'voice') {
      for (const listener of voiceListeners) listener(event.event);
      return;
    }
    if (event.kind === 'mapPing') {
      const { state } = snapshot.view;
      if (!state.combat && state.activeMapId === event.ping.mapId) {
        for (const listener of pingListeners) listener(event.ping);
      }
      return;
    }
    if (event.kind === 'persistence') {
      if (snapshot.view.info.mode === 'host' && snapshot.view.state.campaign.id === event.campaignId) {
        set({ status: 'table', view: { ...snapshot.view, persistence: event.persistence } });
      }
      return;
    }
    if (applied) publish(applied, snapshot.view);
    else catchUp();
  });
  void window.vtt.getTable().then((result) => {
    if (snapshot.status !== 'loading') return;
    if (result.ok && result.value) open(result.value);
    else set({ status: 'lobby' });
  });
}

export function subscribeTable(listener: () => void): () => void {
  start();
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export const tableSnapshot = (): TableSnapshot => snapshot;

/** Papel consultado pela ponte Tidy no momento da ação; sem mesa, não é mestre. */
export function getTableViewerRole(): TableView['info']['role'] {
  return snapshot.status === 'table' ? snapshot.view.info.role : 'player';
}

export function useTable(): TableSnapshot {
  return useSyncExternalStore(subscribeTable, tableSnapshot);
}

/** Erro pronto para a tela, ou `null` se deu certo. */
async function enter(request: Promise<IpcResult<SyncedTableView>>): Promise<string | null> {
  const result = await request;
  if (!result.ok) return result.error.message;
  open(result.value);
  return null;
}

export const hostTable = (request: HostTableRequest): Promise<string | null> => enter(window.vtt.hostTable(request));
export const joinTable = (request: JoinTableRequest): Promise<string | null> => {
  resetLoading();
  return enter(window.vtt.joinTable(request));
};

export async function leaveTable(): Promise<string | null> {
  const result = await window.vtt.leaveTable();
  if (!result.ok) return result.error.message;
  set({ status: 'lobby' });
  return null;
}

/** Envia um `Intent`; devolve a mensagem de recusa, ou `null` se foi aplicado. */
export async function sendIntent(intent: Intent): Promise<string | null> {
  const result = await window.vtt.sendIntent(intent);
  if (!result.ok) return result.error.message;
  const outcome: IntentResultPayload = result.value;
  return outcome.status === 'rejected' ? outcome.message : null;
}
