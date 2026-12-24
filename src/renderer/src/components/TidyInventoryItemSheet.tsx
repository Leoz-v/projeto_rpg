import { confirmThen } from '../store/confirm';
import { useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { TidyItemSheet, TidySettingsScope, type TidyCharacterContext, type TidyItemSheetData, type InventoryLine as TidyInventoryLine } from '../tidy';
import type { InventoryLine, DerivedSheet, ItemIdentification } from 'rules-engine';
import type { CharacterSheetView } from '../../../shared/ipc';
import { inlineRolls } from '../../../shared/protocol/inline-rolls';
import { inventoryDefinitionProse } from '../../../shared/inventory-definition-prose';
import type { Intent, SessionCharacter, SessionState } from '../../../shared/protocol';
import { MAX_ITEM_QUANTITY } from '../../../shared/protocol';
import { ItemChargesControl } from './ItemCharges';
import { ItemUseForm } from './ItemUse';
import { SummonForm } from './Summons';
import { toTidyItemSheetData } from './tidy-item';
import { actorThemeParent } from './tidy-embedded-theme';
import { resolveInventoryActivity } from './tidy-item-activities';
import { sendIntent } from '../store/table';

function ItemInstanceControls({ character, line, sheet, state, onClose }: { character: SessionCharacter; line: InventoryLine; sheet: DerivedSheet; state: SessionState; onClose: () => void }) {
  const [draft, setDraft] = useState<{ expected: number; value: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [using, setUsing] = useState(false);
  const pending = useRef(false);
  const quantity = draft?.value ?? String(line.quantity);
  const conflict = draft !== null && draft.expected !== line.quantity;
  const valid = /^\d+$/.test(quantity) && Number.isSafeInteger(Number(quantity)) && Number(quantity) > 0 && Number(quantity) <= MAX_ITEM_QUANTITY;
  const base = { characterId: character.id, instanceId: line.instanceId };
  async function run(intent: Intent, done?: () => void) {
    if (pending.current) return;
    pending.current = true; setBusy(true); setError(null);
    try {
      const result = await window.vtt.sendIntent(intent);
      if (!result.ok) setError(result.error.message);
      else if (result.value.status === 'rejected') setError(result.value.message);
      else if (result.value.status === 'pending_gm') setError('Ação pendente de aprovação do mestre.');
      else done?.();
    } catch (failure) { setError(failure instanceof Error ? failure.message : String(failure)); }
    finally { pending.current = false; setBusy(false); }
  }
  const update = (change: { equipped?: boolean; attuned?: boolean; pact?: boolean; quantity?: number }, done?: () => void) => void run({ kind: 'inventory.update', data: { ...base, ...change } }, done);
  return <section className="stack">
    <h3>Instância no inventário</h3>
    <p className="hint">Dados do compêndio são somente leitura. Alterações abaixo afetam apenas esta cópia.</p>
    {error && <p role="alert" className="error">{error}</p>}
    <fieldset disabled={busy} className="stack">
      <form className="row" onSubmit={(event) => { event.preventDefault(); if (valid && !conflict && draft) update({ quantity: Number(quantity) }, () => { setDraft(null); }); }}>
        <label>Quantidade<input type="number" min={1} max={MAX_ITEM_QUANTITY} step={1} value={quantity} onChange={(event) => { setDraft({ expected: draft?.expected ?? line.quantity, value: event.target.value }); }} /></label>
        <button type="submit" disabled={!draft || !valid || conflict || Number(quantity) === line.quantity}>Salvar quantidade</button>
        {draft && <button type="button" onClick={() => { setDraft(null); }}>Descartar</button>}
      </form>
      {conflict && <p role="alert">Quantidade alterada por outra ação. Descarte o rascunho para editar o valor atual.</p>}
      {(line.kind === 'weapon' || line.kind === 'armor' || line.kind === 'magic_item') && <label className="check"><input type="checkbox" checked={line.equipped} onChange={(event) => { update({ equipped: event.target.checked }); }} /> Equipado</label>}
      {line.requiresAttunement && <label className="check"><input type="checkbox" checked={line.attuned} onChange={(event) => { update({ attuned: event.target.checked }); }} /> Sintonizado</label>}
      {sheet.pactWeapon && line.kind === 'weapon' && <label className="check"><input type="checkbox" checked={sheet.pactWeapon.instanceId === line.instanceId} onChange={(event) => { update({ pact: event.target.checked }); }} /> Arma do pacto</label>}
      {line.scroll?.spell != null && <button type="button" onClick={() => void run({ kind: 'item.read', data: base })}>Ler pergaminho</button>}
      {(line.charges || line.spells) && <ItemChargesControl character={character} line={line} charges={line.charges} />}
      {line.use && <button type="button" onClick={() => { setUsing((v) => !v); }}>Usar item</button>}
      {using && line.use && <ItemUseForm character={character} line={line} use={line.use} state={state} onDone={() => { setUsing(false); }} />}
      <button type="button" className="danger" onClick={() => { confirmThen({ title: `Remover ${line.name} do inventário?`, action: 'Remover', danger: true }, () => void run({ kind: 'inventory.remove', data: base }, onClose)); }}>Remover instância</button>
    </fieldset>
  </section>;
}

/** Estado narrativo editável exclusivamente pelo mestre, com conflito explícito. */
function IdentificationControls({ character, instanceId }: { character: SessionCharacter; instanceId: string }) {
  const entry = character.inventory.items.find(item => item.instanceId === instanceId);
  const saved = entry?.identification ?? null;
  const [draft, setDraft] = useState<{ expected: ItemIdentification | null; value: ItemIdentification } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const pending = useRef(false);
  if (!entry) return null;
  const conflict = draft !== null && JSON.stringify(draft.expected) !== JSON.stringify(saved);
  const value = draft?.value ?? saved ?? { identified: true, name: 'Item não identificado', description: '' };
  const stage = (change: Partial<ItemIdentification>) => {
    setDraft(previous => ({ expected: previous ? previous.expected : saved, value: { ...(previous?.value ?? value), ...change } }));
  };
  const save = async () => {
    if (!draft || conflict || pending.current || !value.name.trim()) return;
    pending.current = true; setBusy(true); setError(null);
    try {
      const problem = await sendIntent({ kind: 'inventory.update', data: {
        characterId: character.id, instanceId, identification: { ...value, name: value.name.trim() },
        expectedIdentification: draft.expected,
      } });
      setError(problem);
      if (!problem) setDraft(null);
    } catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)); }
    finally { pending.current = false; setBusy(false); }
  };
  return <section className="stack" aria-label="Identificação do item">
    <h3>Identificação</h3>
    <p className="hint">Aparência narrativa desta pilha para jogadores; as regras e os recursos permanecem os mesmos.</p>
    <form className="stack" onSubmit={event => { event.preventDefault(); void save(); }}>
      <fieldset disabled={busy || conflict} className="stack">
        <label className="check"><input type="checkbox" checked={value.identified} onChange={event => { stage({ identified: event.target.checked }); }} /> Item identificado</label>
        <label>Nome não identificado<input required maxLength={100} value={value.name} onChange={event => { stage({ name: event.target.value }); }} /></label>
        <label>Descrição não identificada<textarea maxLength={4000} rows={4} value={value.description} onChange={event => { stage({ description: event.target.value }); }} /></label>
        <div className="row"><button type="submit" disabled={!draft || !value.name.trim()}>Salvar identificação</button>
        <button type="button" disabled={!draft} onClick={() => { setDraft(null); }}>Descartar</button></div>
      </fieldset>
    </form>
    {conflict && <p role="alert">Identificação alterada por outra ação. <button type="button" onClick={() => { setDraft(null); }}>Carregar versão atual</button></p>}
    {error && <p role="alert" className="error">{error}</p>}
  </section>;
}

type Activity = NonNullable<TidyItemSheetData['activities']>[number];

function ItemActivityControls({ ctx, line, attack, activity }: { ctx: TidyCharacterContext; line: InventoryLine; attack: DerivedSheet['attacks'][number] | undefined; activity: Activity }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const pending = useRef(false);
  const character = ctx.character as unknown as SessionCharacter;
  const state = ctx.view.state as unknown as SessionState;
  const action = resolveInventoryActivity(line, attack, activity.id);
  if (!ctx.canEdit || !action) return null;
  const read = async () => {
    if (pending.current) return;
    pending.current = true; setBusy(true); setError(null);
    try { setError(await sendIntent({ kind: 'item.read', data: { characterId: character.id, instanceId: line.instanceId } })); }
    catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)); }
    finally { pending.current = false; setBusy(false); }
  };
  if (action.kind === 'spell') return <ItemChargesControl character={character} line={line} charges={line.charges} spellId={action.spellId} showChargeAdjustments={false} />;
  if (action.kind === 'use') return <div className="stack">
    <button type="button" className="button button-small" aria-expanded={open} onClick={() => { setOpen(value => !value); }}>{open ? 'Fechar uso' : 'Usar item'}</button>
    {open && line.use && <ItemUseForm character={character} line={line} use={line.use} state={state} onDone={() => { setOpen(false); }} />}
  </div>;
  if (action.kind === 'summon' && line.summon) return <div className="stack">
    <button type="button" className="button button-small" aria-expanded={open} onClick={() => { setOpen(value => !value); }}>{open ? 'Fechar invocação' : 'Invocar criatura'}</button>
    {open && <SummonForm offer={line.summon} label={line.name} from={{ characterId: character.id, instanceId: line.instanceId }}
      mapId={state.activeMapId} onDone={() => { setOpen(false); }} />}
  </div>;
  if (action.kind === 'scroll') return <div className="stack">
    <button type="button" className="button button-small" disabled={busy || (line.scroll?.problem !== undefined && !ctx.isGm)} onClick={() => { confirmThen({ title: 'Ler este pergaminho?', action: 'Ler pergaminho' }, () => void read()); }}>Ler pergaminho</button>
    {error && <p role="alert" className="error">{error}</p>}
  </div>;
  const current = ctx.sheet.attacks.find(entry => entry.instanceId === line.instanceId);
  if (!current || !ctx.roller) return null;
  const roller = ctx.roller;
  // Reuse the character's authoritative roll toolbar, including its shared
  // target, roll mode, riders, mastery and visibility state.
  const targets = Object.values(state.tokens)
    .filter(token => token.mapId === state.activeMapId && token.characterId !== character.id)
    .map(token => ({ id: token.id, name: token.name }));
  return <div className="stack">
    {ctx.slots.rollToolbar?.({ ctx, targets })}
    <div className="row">
      <button type="button" className="button button-small" onClick={() => { roller.attack(current); }}>Atacar</button>
      <button type="button" className="button button-small" onClick={() => { roller.damage(current.instanceId, false); }}>Rolar dano</button>
      <button type="button" className="button button-small" onClick={() => { roller.damage(current.instanceId, true); }}>Rolar dano crítico</button>
    </div>
    {ctx.rolls.error && <p className="error" role="alert">{ctx.rolls.error}</p>}
  </div>;
}

export function TidyInventoryItemSheet({ ctx, line, onClose }: { ctx: TidyCharacterContext; line: TidyInventoryLine; onClose: () => void }) {
  const view = ctx.sheetView as unknown as CharacterSheetView;
  if (!view.sheet) return null;
  const matches = view.sheet.inventory.filter((entry) => entry.instanceId === line.instanceId);
  const derived = matches.length === 1 ? matches[0] : undefined;
  if (!derived) return null;
  const attack = view.sheet.attacks.find((entry) => entry.instanceId === derived.instanceId);
  const metadata = view.inventoryDetails && Object.hasOwn(view.inventoryDetails, derived.instanceId)
    ? view.inventoryDetails[derived.instanceId] : undefined;
  const item = toTidyItemSheetData(ctx.character.id, derived, metadata, attack);
  const original = (ctx.character as unknown as SessionCharacter).inventory.items.find(entry => entry.instanceId === derived.instanceId);
  if (ctx.isGm && original?.identification?.identified === false) item.identified = false;
  const rollMarkers = new Set(inventoryDefinitionProse(metadata?.definition, metadata?.base)
    .flatMap(text => text === undefined ? [] : inlineRolls(text).map(action => action.marker)));
  const rollDescription = ctx.canEdit && metadata && rollMarkers.size ? (marker: string) => sendIntent({
    kind: 'dice.inline_roll',
    data: { characterId: ctx.character.id, source: { kind: 'inventory', instanceId: derived.instanceId, itemId: metadata.definition.id }, marker },
  }) : undefined;
  const extra = {
    rollDescription,
    rollMarkers,
    renderActivityControls: (activity: Activity) => ctx.canEdit ? <ItemActivityControls key={activity.id} ctx={ctx} line={derived} attack={attack} activity={activity} /> : null,
    ...(derived.unidentifiedDescription === undefined ? {} : { supportedTabs: ['description'] as const }),
    instancePanel: ctx.canEdit ? <><ItemInstanceControls key={item.id} character={ctx.character as unknown as SessionCharacter} line={derived} sheet={view.sheet} state={ctx.view.state as unknown as SessionState} onClose={onClose} />
      {ctx.isGm && <IdentificationControls key={item.id+'-identification'} character={ctx.character as unknown as SessionCharacter} instanceId={derived.instanceId} />}
      {derived.unidentifiedDescription !== undefined && <p className="hint">Item não identificado. O mestre pode revelar seus detalhes.</p>}</> : undefined };
  return createPortal(<TidySettingsScope scope={{ campaignId: ctx.view.state.campaign.id, playerId: ctx.view.info.playerId }}><TidyItemSheet key={item.id} item={item} themeParent={actorThemeParent({ id: ctx.character.id, type: 'character' })} canEdit={false} onClose={onClose} {...extra} /></TidySettingsScope>, document.body);
}
