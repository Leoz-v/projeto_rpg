import { DndContext, DragOverlay, KeyboardSensor, PointerSensor, useDraggable, useDroppable, useSensor, useSensors, type CollisionDetection, type DragEndEvent } from '@dnd-kit/core';
import { useEffect, useRef, useState, type SubmitEvent, type ReactNode } from 'react';
import { ABILITIES, type Ability } from 'rules-engine/schemas';
import type { CompendiumEntry } from '../../../shared/compendium-browser';
import type { ItemSummary, SpellCatalogEntry, TableView } from '../../../shared/ipc';
import { MAX_ADJUSTMENTS, MAX_ITEM_QUANTITY, type CampaignSheet, type Intent } from '../../../shared/protocol';
import { canUseSheet } from '../../../shared/sheet-access';
import { canOpenFullNpc } from './tidy-actor-access';
import { ABILITY_LABEL } from './sheet-labels';

export type CompendiumRecipient = { kind: 'character' | 'npc' | 'encounter'; id: string };
type SheetGrant = Pick<CompendiumEntry, 'name' | 'id' | 'category' | 'spellLevel'> & { sheetId?: string };
type Drop = { entry: SheetGrant; recipient: CompendiumRecipient; node: HTMLElement };
type Selection = { item: ItemSummary } | { spell: SpellCatalogEntry };

export function recipientName(view: TableView, recipient: CompendiumRecipient, category: CompendiumEntry['category']): string | undefined {
  if (category !== 'items' && category !== 'spells') return undefined;
  if (recipient.kind === 'character') {
    const character = view.state.characters[recipient.id];
    if (!character || (view.info.role !== 'gm' && !canUseSheet(character, view.info.playerId))) return undefined;
    if (category === 'spells' && (view.info.role !== 'gm' || character.adjustments.length >= MAX_ADJUSTMENTS)) return undefined;
    return character.name;
  }
  if (recipient.kind === 'encounter') {
    const encounter = view.state.encounters?.[recipient.id];
    return view.info.role === 'gm' && category === 'items' && encounter && encounter.mapId === view.state.activeMapId ? encounter.name : undefined;
  }
  const token = view.state.tokens[recipient.id] ?? view.state.storedNpcs?.[recipient.id];
  if (!token || category !== 'items' || !canOpenFullNpc(view, token) || (view.info.role !== 'gm' && !token.ownerIds.includes(view.info.playerId)) || token.characterId !== null ||
    token.summon !== null || token.form || token.shift || view.state.combat) return undefined;
  return token.name;
}

function frameRecipient(node: HTMLElement): CompendiumRecipient | undefined {
  const kind = node.dataset.compendiumRecipientKind;
  const id = node.dataset.compendiumRecipientId;
  return (kind === 'character' || kind === 'npc' || kind === 'encounter') && id ? { kind, id } : undefined;
}

function liveTarget(node: HTMLElement, recipient: CompendiumRecipient): boolean {
  const current = frameRecipient(node);
  // An explicit, confirmed external drop is independent of the sheet's local
  // edit-mode toggle. Authorization still comes from the current host state.
  return node.isConnected && node.dataset.compendiumMinimized !== 'true' &&
    !node.closest('[hidden], [inert], [aria-hidden="true"]') &&
    current?.id === recipient.id && current.kind === recipient.kind;
}

function frameAt(point: { x: number; y: number }): HTMLElement | null {
  return document.elementFromPoint(point.x, point.y)?.closest<HTMLElement>('[data-compendium-frame]') ?? null;
}

export function CompendiumResultRow({
  entry,
  canDragToMap = false,
  onOpenDetail,
  onContextMenu,
  onMapDragStart,
  onMapDragEnd,
  copyAction,
  children,
}: {
  entry: CompendiumEntry;
  canDragToMap?: boolean;
  onOpenDetail: (entry: CompendiumEntry) => void;
  onContextMenu: (event: React.MouseEvent, entry: CompendiumEntry) => void;
  onMapDragStart?: (event: React.DragEvent, entry: CompendiumEntry) => void;
  onMapDragEnd?: () => void;
  copyAction?: ReactNode;
  children: ReactNode;
}) {
  const sheetDraggable = entry.category === 'items' || entry.category === 'spells';
  const mapDraggable = Boolean(canDragToMap && entry.creatureSize);
  const { setNodeRef, setActivatorNodeRef, attributes, listeners, isDragging } = useDraggable({
    id: JSON.stringify(['compendium', entry.source, entry.category, entry.id]), data: { entry }, disabled: !sheetDraggable,
  });

  const hint = sheetDraggable
    ? 'Arraste para uma ficha aberta; clique duas vezes ou use o botão direito para abrir a ficha.'
    : mapDraggable
      ? 'Arraste para o mapa ou uma ficha de encontro salva; clique duas vezes ou use o botão direito para abrir a ficha.'
      : 'Clique duas vezes ou use o botão direito para abrir a ficha.';

  return (
    <li
      className="compendium-result-row"
      ref={setNodeRef}
      data-compendium-draggable={(sheetDraggable || mapDraggable) || undefined}
      data-compendium-dragging={isDragging || undefined}
    >
      <div
        ref={setActivatorNodeRef}
        {...(sheetDraggable ? listeners : undefined)}
        role="button"
        tabIndex={0}
        draggable={mapDraggable || undefined}
        className="compendium-sheet-card"
        data-category={entry.category}
        aria-describedby={sheetDraggable ? attributes['aria-describedby'] : undefined}
        aria-keyshortcuts={sheetDraggable ? 'D' : undefined}
        title={hint}
        onDoubleClick={() => { onOpenDetail(entry); }}
        onKeyDown={event => {
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            onOpenDetail(entry);
          }
        }}
        onContextMenu={event => {
          event.preventDefault();
          onContextMenu(event, entry);
        }}
        onDragStart={mapDraggable ? (event => { onMapDragStart?.(event, entry); }) : undefined}
        onDragEnd={mapDraggable ? onMapDragEnd : undefined}
      >
        {children}
      </div>
      {copyAction}
    </li>
  );
}

export function CampaignGrantButton({ sheet, children, open }: { sheet: CampaignSheet; children: ReactNode; open: () => void }) {
  const source = sheet.source;
  const entry: SheetGrant = {
    id: source.definition.id, name: sheet.name, sheetId: sheet.id,
    ...(source.kind === 'spell' ? { category: 'spells', spellLevel: source.definition.level } : { category: 'items' }),
  };
  const { setNodeRef, listeners, attributes } = useDraggable({ id: 'campaign:' + sheet.id, data: { entry } });
  return <button type="button" className="actor-button draggable-to-map" ref={setNodeRef} {...listeners}
    aria-describedby={attributes['aria-describedby']} aria-label={sheet.name} aria-keyshortcuts="D"
    title="Arraste para conceder a uma ficha aberta" onClick={open}>{children}</button>;
}

export function useCompendiumDropTarget(id: string, recipient: CompendiumRecipient | undefined, minimized: boolean) {
  return useDroppable({ id: 'compendium-target:' + id, data: { recipient }, disabled: !recipient || minimized });
}

function DropForm({ drop, view, onClose }: { drop: Drop; view: TableView; onClose: () => void }) {
  const { entry, recipient, node } = drop;
  const name = recipientName(view, recipient, entry.category);
  const dialog = useRef<HTMLDialogElement>(null);
  const [selection, setSelection] = useState<Selection>();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  const [quantity, setQuantity] = useState(1);
  const [variant, setVariant] = useState('');
  const [base, setBase] = useState('');
  const [spellId, setSpellId] = useState('');
  const [ability, setAbility] = useState<Ability | ''>('');
  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => { element?.close(); };
  }, []);
  useEffect(() => {
    let live = true;
    const load = async () => {
      if (entry.category === 'items') {
        const response = await window.vtt.searchItems('id:' + entry.id);
        if (!response.ok) throw new Error(response.error.message);
        const item = response.value.find(row => row.id === entry.id);
        if (!item || item.service) throw new Error('Este item não pode ser adicionado ao inventário.');
        if (!live) return;
        setVariant(item.variants[0]?.id ?? '');
        setBase(item.bases[0]?.id ?? '');
        setSpellId(item.variants[0]?.spells?.[0]?.id ?? '');
        setSelection({ item });
      } else {
        if (entry.spellLevel === undefined) throw new Error('Círculo da magia indisponível.');
        const response = await window.vtt.spellCatalog(entry.spellLevel);
        if (!response.ok) throw new Error(response.error.message);
        const spell = response.value.find(row => row.id === entry.id);
        if (!spell) throw new Error('Magia indisponível no compêndio.');
        if (live) setSelection({ spell });
      }
    };
    void load().catch((cause: unknown) => { if (live) setError(cause instanceof Error ? cause.message : String(cause)); });
    return () => { live = false; };
  }, [entry]);

  const item = selection && 'item' in selection ? selection.item : undefined;
  const spell = selection && 'spell' in selection ? selection.spell : undefined;
  const scrollSpells = item?.variants.find(row => row.id === variant)?.spells ?? [];
  const valid = !!name && liveTarget(node, recipient);
  async function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending.current || !name || !liveTarget(node, recipient) || !selection) return;
    let intent: Intent;
    if (item) {
      if (!Number.isInteger(quantity) || quantity < 1 || quantity > MAX_ITEM_QUANTITY) return;
      const fields = { itemId: item.id, quantity,
        ...(variant ? { variantId: variant } : {}),
        ...(base && (recipient.kind !== 'character' || item.bases.length > 1) ? { baseItemId: base } : {}),
        ...(spellId ? { spellId } : {}) };
      intent = recipient.kind === 'character'
        ? { kind: 'inventory.add', data: { characterId: recipient.id, ...fields } }
        : recipient.kind === 'encounter' ? { kind: 'encounter.loot.add', data: { encounterId: recipient.id, expectedRevision: view.state.encounters?.[recipient.id]?.revision ?? 0, ...fields } }
        : { kind: 'npc.inventory', data: { tokenId: recipient.id, expectedRevision: (view.state.tokens[recipient.id] ?? view.state.storedNpcs?.[recipient.id])?.npcInventory?.revision ?? 0,
          action: { kind: 'add', ...fields } } };
    } else if (spell && ability && recipient.kind === 'character') {
      intent = { kind: 'adjustment.add', data: { characterId: recipient.id, name: entry.sheetId ? entry.name : 'Compêndio: ' + spell.name.slice(0, 87),
        effects: [{ type: 'grant_spell', spellId: spell.id, ability, uses: spell.level === 0 ? 'at_will' : 'slot' }] } };
    } else return;
    pending.current = true; setBusy(true); setError(null);
    try {
      const result = await window.vtt.sendIntent(intent);
      if (!result.ok) setError(result.error.message);
      else if (result.value.status === 'rejected') setError(result.value.message);
      else onClose();
    } catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)); }
    finally { pending.current = false; setBusy(false); }
  }

  return <dialog ref={dialog} aria-label={entry.sheetId ? 'Adicionar da campanha' : 'Adicionar do compêndio'} onCancel={event => { event.preventDefault(); if (!pending.current) onClose(); }}>
    <form className="stack" onSubmit={event => { void submit(event); }}>
      <h3>{entry.name} → {name ?? 'Ficha indisponível'}</h3>
      {entry.sheetId && <p className="hint">A ficha recebe as regras atuais de {entry.category === 'items' ? item?.name : spell?.name}. As anotações ficam na cópia da campanha.</p>}
      {!valid && <p role="alert">A ficha não está mais disponível para edição.</p>}
      {!selection && !error && <p role="status">Consultando compêndio…</p>}
      {item && <>
        <label>Quantidade<input type="number" min={1} max={MAX_ITEM_QUANTITY} value={quantity}
          onChange={event => { setQuantity(event.target.valueAsNumber); }} disabled={busy} required /></label>
        {item.variants.length > 0 && <label>Variante<select value={variant} disabled={busy} onChange={event => {
          const next = event.target.value; setVariant(next); setSpellId(item.variants.find(row => row.id === next)?.spells?.[0]?.id ?? '');
        }}>{item.variants.map(row => <option key={row.id} value={row.id}>{row.name}</option>)}</select></label>}
        {item.bases.length > 0 && <label>Item base<select value={base} disabled={busy} onChange={event => { setBase(event.target.value); }}>
          {item.bases.map(row => <option key={row.id} value={row.id}>{row.name}</option>)}</select></label>}
        {scrollSpells.length > 0 && <label>Magia do pergaminho<select value={spellId} disabled={busy} onChange={event => { setSpellId(event.target.value); }}>
          {scrollSpells.map(row => <option key={row.id} value={row.id}>{row.name}</option>)}</select></label>}
      </>}
      {spell && <label>Atributo de conjuração<select value={ability} disabled={busy} required
        onChange={event => { setAbility(ABILITIES.find(value => value === event.target.value) ?? ''); }}>
        <option value="">Escolher atributo…</option>
        {ABILITIES.map(value => <option key={value} value={value}>{ABILITY_LABEL[value].long}</option>)}
      </select></label>}
      {error && <p role="alert" className="error">{error}</p>}
      <div className="row"><button type="button" className="secondary" disabled={busy} onClick={onClose}>Cancelar</button>
        <button type="submit" disabled={!valid || !selection || busy || (!!spell && !ability)}>{spell ? 'Conceder magia' : 'Adicionar item'}</button></div>
    </form>
  </dialog>;
}

export function CompendiumDropProvider({ view, children }: { view: TableView; children: ReactNode }) {
  const [active, setActive] = useState<SheetGrant>();
  const [drop, setDrop] = useState<Drop>();
  const [notice, setNotice] = useState<string>();
  const released = useRef<{ x: number; y: number } | null>(null);
  useEffect(() => {
    // Capture the real release point before dnd-kit's document listener
    // finalizes the drag. Collision state may lag behind the last pointer move.
    const pointerUp = (event: PointerEvent) => { released.current = { x: event.clientX, y: event.clientY }; };
    document.addEventListener('pointerup', pointerUp, true);
    return () => { document.removeEventListener('pointerup', pointerUp, true); };
  }, []);
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 5 } }), useSensor(KeyboardSensor, { keyboardCodes: { start: ['KeyD'], cancel: ['Escape'], end: ['Space', 'Enter', 'KeyD'] } }));
  const collision: CollisionDetection = ({ active: drag, pointerCoordinates, collisionRect, droppableContainers }) => {
    const entry = drag.data.current?.entry as SheetGrant | undefined;
    if (!entry || drop) return [];
    const point = pointerCoordinates ?? { x: collisionRect.left + collisionRect.width / 2, y: collisionRect.top + collisionRect.height / 2 };
    const frame = frameAt(point);
    if (!frame) return [];
    for (const target of droppableContainers) {
      const node = target.node.current;
      const recipient = target.data.current?.recipient as CompendiumRecipient | undefined;
      if (node === frame && recipient && liveTarget(frame, recipient) && recipientName(view, recipient, entry.category)) return [{ id: target.id }];
    }
    return [];
  };
  function finish(event: DragEndEvent) {
    setActive(undefined);
    const entry = event.active.data.current?.entry as SheetGrant | undefined;
    const point = released.current;
    released.current = null;
    // Mouse/touch uses the actual visible window under the release point.
    // Keyboard dragging continues to use the collision target.
    const node = event.activatorEvent instanceof PointerEvent && point
      ? frameAt(point)
      : event.over ? document.getElementById(String(event.over.id)) : null;
    if (drop || !entry || !node) return;
    const recipient = frameRecipient(node);
    if (recipient && liveTarget(node, recipient) && recipientName(view, recipient, entry.category)) {
      setDrop({ entry, recipient, node });
    } else {
      setNotice(entry.category === 'spells'
        ? 'Magias só podem ser concedidas pelo mestre a uma ficha de personagem disponível.'
        : 'Esta ficha não está disponível para receber itens.');
    }
  }
  return <DndContext sensors={sensors} collisionDetection={collision}
    accessibility={{ screenReaderInstructions: { draggable: 'Pressione D para arrastar, use as setas para mover, Enter ou Espaço para soltar e Escape para cancelar. Enter ou Espaço sem arrastar abre os detalhes.' } }}
    onDragStart={event => { released.current = null; setNotice(undefined); setActive(event.active.data.current?.entry as SheetGrant | undefined); }}
    onDragCancel={() => { released.current = null; setActive(undefined); }} onDragEnd={finish}>
    {children}
    <DragOverlay dropAnimation={null} zIndex={100000} style={{ pointerEvents: 'none' }}>
      {active && <span className="tag" style={{ pointerEvents: 'none' }}>{active.name}</span>}
    </DragOverlay>
    {notice && <div className="compendium-drop-notice" role="status">{notice}
      <button type="button" className="secondary" aria-label="Dispensar mensagem" onClick={() => { setNotice(undefined); }}>×</button>
    </div>}
    {drop && (!drop.entry.sheetId || (view.info.role === 'gm' && view.state.campaignSheets?.[drop.entry.sheetId])) && <DropForm drop={drop} view={view} onClose={() => { setDrop(undefined); }} />}
  </DndContext>;
}
