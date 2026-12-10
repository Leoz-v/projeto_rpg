import { useRef, useState } from 'react';
import type { TableView } from '../../../shared/ipc';
import { actorTransferIntent, characterTransferEndpoint, npcTransferEligible, npcTransferEndpoint, type TransferEndpoint, type TransferIntent } from './actor-transfer-intent';
import { useInventoryLabels } from './inventory-labels';

const COINS = ['cp', 'sp', 'ep', 'gp', 'pp'] as const;
const amountOf = (text: string) => /^\d+$/.test(text) ? Number(text) : NaN;

export function ActorTransferPanel({ actor, view, busy, onTransfer }: {
  actor: TransferEndpoint; view: TableView; busy: boolean; onTransfer: (intent: TransferIntent) => void;
}) {
  const [peerKey, setPeerKey] = useState('');
  const [direction, setDirection] = useState<'in' | 'out'>('out');
  const [picked, setPicked] = useState<{ id: string; expected: number } | null>(null);
  const [quantity, setQuantity] = useState('1');
  const [coin, setCoin] = useState<(typeof COINS)[number]>('gp');
  const [coinQuantity, setCoinQuantity] = useState('1');
  const peers = [
    ...(actor.peer.kind === 'npc' ? Object.values(view.state.characters).filter(c => !c.form).map(characterTransferEndpoint) : []),
    ...Object.values(view.state.tokens).filter(npcTransferEligible).map(npcTransferEndpoint),
  ].filter(peer => peer.key !== actor.key);
  const peer = peers.find(entry => entry.key === peerKey);
  const source = direction === 'out' ? actor : peer;
  const destination = direction === 'out' ? peer : actor;
  const entries = (source?.inventory.items ?? []).filter(entry => !entry.equipped && !entry.attuned && !entry.pact);
  const label = useInventoryLabels(entries);
  const selected = entries.find(entry => entry.instanceId === picked?.id);
  const stale = !!picked && (!selected || selected.quantity !== picked.expected);
  const itemIntent = source && destination && picked ? actorTransferIntent(source, destination, {
    kind: 'actor.transfer', instanceId: picked.id, quantity: amountOf(quantity), expectedQuantity: picked.expected,
  }, actor.key) : undefined;
  const coinIntent = source && destination ? actorTransferIntent(source, destination, {
    kind: 'actor.coins', coin, quantity: amountOf(coinQuantity), expectedQuantity: source.inventory.currency[coin],
  }, actor.key) : undefined;
  const reset = (): void => { setPicked(null); setQuantity('1'); setCoinQuantity('1'); };
  if (view.info.role !== 'gm' || view.state.combat) return null;
  return <details className="stack">
    <summary>Transferir entre atores (mestre)</summary>
    <p className="hint">Somente inventários principais. Desequipe e retire os itens de recipientes antes de transferir. O Host valida e atualiza os dois estoques juntos.</p>
    <label>Outro ator<select value={peerKey} disabled={busy} onChange={event => { setPeerKey(event.target.value); reset(); }}>
      <option value="">Selecionar…</option>{peers.map(entry => <option key={entry.key} value={entry.key}>{entry.name}</option>)}
    </select></label>
    <label>Direção<select value={direction} disabled={busy} onChange={event => { setDirection(event.target.value === 'in' ? 'in' : 'out'); reset(); }}>
      <option value="out">Este ator → outro ator</option><option value="in">Outro ator → este ator</option>
    </select></label>
    <form className="row" onSubmit={event => { event.preventDefault(); if (!busy && itemIntent) onTransfer(itemIntent); }}>
      <label>Item<select value={picked?.id ?? ''} disabled={busy || !peer} onChange={event => {
        const entry = entries.find(item => item.instanceId === event.target.value);
        setPicked(entry ? { id: entry.instanceId, expected: entry.quantity } : null); setQuantity('1');
      }}><option value="">Selecionar…</option>{entries.map(entry => <option key={entry.instanceId} value={entry.instanceId}>{label(entry)} × {entry.quantity}</option>)}</select></label>
      <label>Quantidade<input type="number" min={1} max={selected?.quantity ?? 1} step={1} disabled={busy} value={quantity} onChange={event => { setQuantity(event.target.value); }} /></label>
      {stale && <p role="alert">A pilha mudou. Selecione novamente antes de transferir.</p>}
      {stale && <button type="button" disabled={busy} onClick={reset}>Revisar seleção</button>}
      <button type="submit" disabled={busy || !itemIntent}>Transferir item</button>
    </form>
    <form className="row" onSubmit={event => { event.preventDefault(); if (!busy && coinIntent) onTransfer(coinIntent); }}>
      <label>Moeda<select value={coin} disabled={busy} onChange={event => { const next = COINS.find(c => c === event.target.value); if (next) setCoin(next); }}>{COINS.map(c => <option key={c} value={c}>{c.toUpperCase()} ({source?.inventory.currency[c] ?? 0})</option>)}</select></label>
      <label>Quantidade<input type="number" min={1} max={source?.inventory.currency[coin] ?? 1} step={1} disabled={busy} value={coinQuantity} onChange={event => { setCoinQuantity(event.target.value); }} /></label>
      <button type="submit" disabled={busy || !coinIntent}>Transferir moedas</button>
    </form>
  </details>;
}

export function CharacterActorTransfers({ characterId, view }: { characterId: string; view: TableView }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const pending = useRef(false);
  const character = view.state.characters[characterId];
  if (!character || character.form || view.info.role !== 'gm' || view.state.combat) return null;
  async function run(intent: TransferIntent) {
    if (pending.current) return;
    pending.current = true; setBusy(true); setError(null);
    try {
      const result = await window.vtt.sendIntent(intent);
      if (!result.ok) setError(result.error.message);
      else if (result.value.status === 'rejected') setError(result.value.message);
      else if (result.value.status === 'pending_gm') setError('Ação pendente de aprovação do mestre.');
    } catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)); }
    finally { pending.current = false; setBusy(false); }
  }
  return <section className="stack">
    {error && <p className="error" role="alert">{error}</p>}
    <ActorTransferPanel actor={characterTransferEndpoint(character)} view={view} busy={busy} onTransfer={intent => { void run(intent); }} />
  </section>;
}
