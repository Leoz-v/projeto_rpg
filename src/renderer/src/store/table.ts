import { useSyncExternalStore } from 'react';
import type { HostTableRequest, IntentResultPayload, IpcResult, JoinTableRequest, TableEvent, TableView } from '../../../shared/ipc';
import type { Intent, MapPing } from '../../../shared/protocol';
import { deriveTeleportMist,type TeleportMistEvent } from '../canvas/teleport-mist-events';

/**
 * Estado da mesa na tela: uma cópia do que o processo main informa. A tela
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

let started = false;
let mistSequence=0;
let mistEvents:{sequence:number;at:number;event:TeleportMistEvent}[]=[];
export const teleportMistSequence=()=>mistSequence;
export function readLiveTeleportMist(after:number):TeleportMistEvent[]{
  const now=performance.now();
  return mistEvents.filter(e=>e.sequence>after&&now-e.at<3000).map(e=>e.event);
}

function set(next: TableSnapshot): void {
  if(next.status!=='table'||snapshot.status!=='table'||next.view.state.campaign.id!==snapshot.view.state.campaign.id)mistEvents=[];
  snapshot = next;
  for (const listener of listeners) listener();
}

/** Liga a tela aos eventos do main e busca a mesa atual (a janela pode ter recarregado). */
function start(): void {
  if (started) return;
  started = true;
  window.vtt.onTableEvent((event) => {
    if (event.kind === 'closed') {
      for (const listener of diceListeners) listener(event);
      set({ status: 'lobby', notice: event.message });
      return;
    }
    if (snapshot.status !== 'table') return;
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
    if (event.rev < snapshot.view.rev) return;
    const next={...snapshot.view,rev:event.rev,state:event.state,chatFrom:event.chatFrom,...(event.chatEpoch === undefined ? {} : {chatEpoch:event.chatEpoch}),...(event.persistence?{persistence:event.persistence}:{})};
    // Capture every IPC transition before React batches rendering.
    const events=deriveTeleportMist(snapshot.view,next);
    if(events.length){
      const at=performance.now();
      mistEvents=[...mistEvents,...events.map(event=>({sequence:++mistSequence,at,event}))].slice(-32);
    }
    for (const listener of diceListeners) listener(event, snapshot.view.state.combat);
    set({ status:'table',view:next });
  });
  void window.vtt.getTable().then((result) => {
    if (snapshot.status !== 'loading') return;
    set(result.ok && result.value ? { status: 'table', view: result.value } : { status: 'lobby' });
  });
}

function subscribe(listener: () => void): () => void {
  start();
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Papel consultado pela ponte Tidy no momento da ação; sem mesa, não é mestre. */
export function getTableViewerRole(): TableView['info']['role'] {
  return snapshot.status === 'table' ? snapshot.view.info.role : 'player';
}

export function useTable(): TableSnapshot {
  return useSyncExternalStore(subscribe, () => snapshot);
}

/** Erro pronto para a tela, ou `null` se deu certo. */
async function enter(request: Promise<IpcResult<TableView>>): Promise<string | null> {
  const result = await request;
  if (!result.ok) return result.error.message;
  set({ status: 'table', view: result.value });
  return null;
}

export const hostTable = (request: HostTableRequest): Promise<string | null> => enter(window.vtt.hostTable(request));
export const joinTable = (request: JoinTableRequest): Promise<string | null> => enter(window.vtt.joinTable(request));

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
