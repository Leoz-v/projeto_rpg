import { useRef, useState, type DragEvent } from 'react';
import { CONTAINER_DRAG_TYPE, readContainerDrag, writeContainerDrag } from './container-drag';
import type { DerivedSheet } from 'rules-engine';
import { CONTAINER_RULES } from 'rules-engine/containers';
import { ContainerInspector } from './ContainerInspector';
import { containerThemeId, inventoryContainerThemeParent } from './tidy-embedded-theme';
import type { Intent, SessionCharacter, SessionState } from '../../../shared/protocol';

const ROOT = '';
const COINS = ['cp', 'sp', 'ep', 'gp', 'pp'] as const;
const fmt = (n: number) => n.toLocaleString('pt-BR', { maximumFractionDigits: 3 });
type Coin = typeof COINS[number];
const locationId = (value: string): string | null => value === ROOT ? null : value;

export function ContainerManager({ character, sheet, state, canEdit, scope, isGm = false, inheritCharacterTheme = false }: {
  character: SessionCharacter; sheet: DerivedSheet; state: SessionState; canEdit: boolean;
  scope: { campaignId: string; playerId: string };
  inheritCharacterTheme?: boolean;
  isGm?: boolean;
}) {
  const containers = sheet.containers ?? [];
  const stored = character.inventory.containers ?? [];
  const themeOwner = { id: character.id, type: 'character' as const };
  const [source, setSource] = useState(ROOT);
  const [destination, setDestination] = useState(ROOT);
  const [itemId, setItemId] = useState('');
  const [quantity, setQuantity] = useState('1');
  const [coin, setCoin] = useState<Coin>('gp');
  const [coinQuantity, setCoinQuantity] = useState('1');
  const [shellId, setShellId] = useState('');
  const [movingId, setMovingId] = useState('');
  const [parent, setParent] = useState(ROOT);
  const [inspectingId, setInspectingId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const pending = useRef(false);
  const editable = canEdit && state.combat === null && character.form === null;
  const rootItems = character.inventory.items;
  const openable = rootItems.filter((item) => Object.hasOwn(CONTAINER_RULES, item.itemId) && !item.equipped && !item.attuned && !item.pact);
  const sourceContainer = stored.find((c) => c.shell.instanceId === source);
  const sourceItems = source === ROOT ? rootItems : sourceContainer?.items ?? [];
  const sourceCoins = source === ROOT ? character.inventory.currency : sourceContainer?.currency;
  const available = sourceItems.filter((entry) => !entry.equipped && !entry.attuned && !entry.pact);
  const selected = available.find((entry) => entry.instanceId === itemId);
  const sourceValid = source === ROOT || sourceContainer !== undefined;
  const destinationValid = destination === ROOT || stored.some((c) => c.shell.instanceId === destination);
  const amount = /^\d+$/.test(quantity) ? Number(quantity) : NaN;
  const coins = /^\d+$/.test(coinQuantity) ? Number(coinQuantity) : NaN;
  const inspecting = containers.find((c) => c.id === inspectingId);
  const selectedContainer = stored.find((c) => c.shell.instanceId === movingId);
  const validParent = parent === ROOT || containers.some((c) => c.id === parent && c.id !== movingId);
  const nameOf = (id: string) => containers.find((c) => c.id === id)?.name ?? id;
  const entryName = (id: string) => source === ROOT ? sheet.inventory.find((line) => line.instanceId === id)?.name : containers.find((c) => c.id === source)?.items.find((line) => line.id === id)?.name;
  const options = (exclude?: string) => <><option value={ROOT}>Inventário principal</option>{containers.filter((c) => c.id !== exclude).map((c) => <option key={c.id} value={c.id}>{c.name} · {c.id.slice(0, 8)}</option>)}</>;

  async function run(intent: Intent) {
    if (!editable || pending.current) return;
    pending.current = true;
    setBusy(true);
    setError(null);
    try {
      const result = await window.vtt.sendIntent(intent);
      if (!result.ok) setError(result.error.message);
      else if (result.value.status === 'rejected') setError(result.value.message);
      else if (result.value.status === 'pending_gm') setError('Ação pendente de aprovação do mestre.');
    } catch (failure) { setError(failure instanceof Error ? failure.message : String(failure)); }
    finally { pending.current = false; setBusy(false); }
  }

  function allowDrop(event: DragEvent) {
    if (!editable || busy || !event.dataTransfer.types.includes(CONTAINER_DRAG_TYPE)) return;
    event.preventDefault(); event.stopPropagation(); event.dataTransfer.dropEffect = 'move';
  }
  function drop(event: DragEvent, targetId: string | null) {
    if (!event.dataTransfer.types.includes(CONTAINER_DRAG_TYPE)) return;
    event.preventDefault(); event.stopPropagation();
    if (!editable || busy) return;
    const value = readContainerDrag(event.dataTransfer);
    if (!value || value.characterId !== character.id || value.sourceId === targetId || value.instanceId === targetId) return;
    if (value.kind === 'container') {
      const container = stored.find((c) => c.shell.instanceId === value.instanceId);
      if (!container || container.parentId !== value.sourceId) return;
      void run({ kind: 'container.move', data: { characterId: character.id, containerId: value.instanceId, destinationId: targetId } });
      return;
    }
    const entries = value.sourceId === null ? rootItems : stored.find((c) => c.shell.instanceId === value.sourceId)?.items ?? [];
    const entry = entries.find((e) => e.instanceId === value.instanceId);
    if (!entry || entry.quantity !== value.quantity || entry.equipped || entry.attuned || entry.pact) { setError('Item alterado; arraste novamente.'); return; }
    void run({ kind: 'container.transfer', data: { characterId: character.id, instanceId: entry.instanceId, sourceId: value.sourceId, destinationId: targetId, quantity: entry.quantity, expectedQuantity: entry.quantity } });
  }

  if (!containers.length && !openable.length) return null;
  return <details className="stack" style={{ gap: '0.5rem' }}>
    <summary>Recipientes ({containers.length})</summary>
    <p className="hint">Itens guardados não podem ser usados diretamente. Retire-os para o inventário principal. Organize fora do combate e da transformação.</p>
    {error && <p role="alert" className="error">{error}</p>}
    {editable && <div className="hint" onDragOver={allowDrop} onDrop={(event) => { drop(event, null); }} style={{ border: '1px dashed currentColor', padding: '0.4rem' }}>Solte aqui para retornar ao inventário principal. Arraste uma pilha inteira ou use os controles abaixo para quantidades parciais.</div>}
    <ul className="items">
      {containers.map((c) => <li key={c.id} onDragOver={allowDrop} onDrop={(event) => { drop(event, c.id); }}>
        <div className="stack">
          <button type="button" className="link" draggable={editable && !busy} onDragStart={(event) => { event.stopPropagation(); writeContainerDrag(event.dataTransfer, { characterId: character.id, instanceId: c.id, sourceId: c.parentId, quantity: 1, kind: 'container' }); }} onClick={() => { setInspectingId(c.id); }}>{c.name} · {c.id.slice(0, 8)}</button>
          <span className="hint">{c.parentId === null ? 'Inventário principal' : `Dentro de ${nameOf(c.parentId)}`} · {fmt(c.contentWeight)}{c.unknownItems ? '+' : ''}{c.capacity === undefined ? '' : ` / ${fmt(c.capacity)}`} lb · {c.items.length} entrada(s)</span>
          {c.weightlessContents && <span className="hint">Conteúdo sem peso na carga transportada</span>}
          {editable && c.items.length > 0 && <ul>{c.items.map((entry) => <li key={entry.id} draggable={!busy} onDragStart={(event) => { event.stopPropagation(); writeContainerDrag(event.dataTransfer, { characterId: character.id, instanceId: entry.id, sourceId: c.id, quantity: entry.quantity, kind: 'item' }); }}>{entry.name} × {entry.quantity}</li>)}</ul>}
        </div>
        {editable && <button type="button" className="link" disabled={busy || c.parentId !== null || c.items.length > 0 || Object.values(c.currency).some((n) => n > 0) || containers.some((child) => child.parentId === c.id)} onClick={() => void run({ kind: 'container.close', data: { characterId: character.id, containerId: c.id } })}>Desativar vazio</button>}
      </li>)}
    </ul>
    {editable && <fieldset disabled={busy} className="stack">
      <legend>Organizar recipientes</legend>
      {openable.length > 0 && <form className="row" onSubmit={(e) => { e.preventDefault(); if (openable.some((entry) => entry.instanceId === shellId)) void run({ kind: 'container.open', data: { characterId: character.id, instanceId: shellId } }); }}>
        <label>Ativar recipiente<select value={shellId} onChange={(e) => { setShellId(e.target.value); }}>
          <option value="">Selecionar item…</option>{openable.map((entry) => <option key={entry.instanceId} value={entry.instanceId}>{sheet.inventory.find((line) => line.instanceId === entry.instanceId)?.name ?? entry.itemId} × {entry.quantity}</option>)}
        </select></label>
        <button type="submit" disabled={!openable.some((entry) => entry.instanceId === shellId)}>Ativar uma unidade</button>
      </form>}
      {containers.length > 0 && <>
        <form className="stack" onSubmit={(e) => {
          e.preventDefault();
          if (!selected || !sourceValid || !destinationValid || source === destination || !Number.isSafeInteger(amount) || amount < 1 || amount > selected.quantity) return;
          void run({ kind: 'container.transfer', data: { characterId: character.id, instanceId: selected.instanceId, sourceId: locationId(source), destinationId: locationId(destination), quantity: amount, expectedQuantity: selected.quantity } });
        }}>
          <div className="row">
            <label>Origem<select value={source} onChange={(e) => { setSource(e.target.value); setItemId(''); setQuantity('1'); }}>{options()}</select></label>
            <label>Destino<select value={destination} onChange={(e) => { setDestination(e.target.value); }}>{options()}</select></label>
          </div>
          <div className="row">
            <label>Item<select value={itemId} onChange={(e) => { setItemId(e.target.value); setQuantity('1'); }}><option value="">Selecionar item…</option>{available.map((entry) => <option key={entry.instanceId} value={entry.instanceId}>{entryName(entry.instanceId) ?? entry.itemId} × {entry.quantity}</option>)}</select></label>
            <label>Quantidade<input type="number" min={1} max={selected?.quantity ?? 1} step={1} value={quantity} onChange={(e) => { setQuantity(e.target.value); }} /></label>
            <button type="submit" disabled={!selected || !sourceValid || !destinationValid || source === destination || !Number.isSafeInteger(amount) || amount < 1 || amount > selected.quantity}>Transferir item</button>
          </div>
        </form>
        <form className="row" onSubmit={(e) => {
          e.preventDefault();
          if (!sourceCoins || !sourceValid || !destinationValid || source === destination || !Number.isSafeInteger(coins) || coins < 1 || coins > sourceCoins[coin]) return;
          void run({ kind: 'container.coins', data: { characterId: character.id, sourceId: locationId(source), destinationId: locationId(destination), coin, quantity: coins, expectedQuantity: sourceCoins[coin] } });
        }}>
          <label>Moeda<select value={coin} onChange={(e) => { const next = COINS.find((c) => c === e.target.value); if (next) setCoin(next); }}>{COINS.map((c) => <option key={c} value={c}>{c.toUpperCase()} ({sourceCoins?.[c] ?? 0})</option>)}</select></label>
          <label>Quantidade<input type="number" min={1} max={sourceCoins?.[coin] ?? 0} step={1} value={coinQuantity} onChange={(e) => { setCoinQuantity(e.target.value); }} /></label>
          <button type="submit" disabled={!sourceCoins || !sourceValid || !destinationValid || source === destination || !Number.isSafeInteger(coins) || coins < 1 || coins > sourceCoins[coin]}>Transferir moedas (origem → destino)</button>
        </form>
        <form className="row" onSubmit={(e) => {
          e.preventDefault();
          if (!selectedContainer || !validParent || selectedContainer.parentId === locationId(parent)) return;
          void run({ kind: 'container.move', data: { characterId: character.id, containerId: selectedContainer.shell.instanceId, destinationId: locationId(parent) } });
        }}>
          <label>Recipiente<select value={movingId} onChange={(e) => { setMovingId(e.target.value); setParent(ROOT); }}><option value="">Selecionar…</option>{containers.map((c) => <option key={c.id} value={c.id}>{c.name} · {c.id.slice(0, 8)}</option>)}</select></label>
          <label>Novo local<select value={parent} onChange={(e) => { setParent(e.target.value); }}>{options(movingId)}</select></label>
          <button type="submit" disabled={!selectedContainer || !validParent || selectedContainer.parentId === locationId(parent)}>Mover recipiente</button>
        </form>
      </>}
    </fieldset>}
    {inspecting && <ContainerInspector key={inspecting.id}
    scope={scope} inventory={character.inventory} sourceId={inspecting.id} identificationOwner={isGm ? { kind: 'character', id: character.id } : undefined}
    appearanceOwner={canEdit ? { kind: 'character', id: character.id } : undefined}
    themeParent={inheritCharacterTheme ? inventoryContainerThemeParent(themeOwner, inspecting.id, stored) : undefined} editable={editable} busy={busy} error={error}
    onClose={() => { setInspectingId(null); }} onOpenContainer={id => { setInspectingId(id); }}
    onTransfer={data => { void run({ kind: 'container.transfer', data: { characterId: character.id, ...data } }); }}
    container={{
      id: containerThemeId(themeOwner, inspecting.id), name: inspecting.name,
      description: [inspecting.description, inspecting.unknownItems > 0 ? 'Peso parcial: há itens sem peso conhecido.' : undefined].filter(Boolean).join('\n\n'),
      currency: inspecting.currency, weightlessContents: inspecting.weightlessContents,
      ...(inspecting.capacity === undefined ? {} : { capacity: { type: 'weight' as const, value: inspecting.contentWeight, max: inspecting.capacity, units: 'lb' } }),
      items: [...inspecting.items, ...containers.filter((child) => child.parentId === inspecting.id).map((child) => ({
        id: child.id, name: child.name + ' (recipiente)', quantity: 1,
        ...(child.carriedUnknown === 0 ? { weight: child.carriedWeight } : {}),
      }))],
    }} />}
  </details>;
}
