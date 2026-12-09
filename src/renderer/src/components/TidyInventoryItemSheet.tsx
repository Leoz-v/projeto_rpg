import { useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { TidyItemSheet, TidySettingsScope, type TidyCharacterContext, type InventoryLine as TidyInventoryLine } from 'tidy5e-sheet';
import type { InventoryLine, DerivedSheet } from 'rules-engine';
import type { CharacterSheetView } from '../../../shared/ipc';
import type { Intent, SessionCharacter, SessionState } from '../../../shared/protocol';
import { MAX_ITEM_QUANTITY } from '../../../shared/protocol';
import { ItemChargesControl } from './ItemCharges';
import { ItemUseForm } from './ItemUse';
import { toTidyItemSheetData } from './tidy-item';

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
      <button type="button" className="danger" onClick={() => { if (window.confirm(`Remover ${line.name} do inventário?`)) void run({ kind: 'inventory.remove', data: base }, onClose); }}>Remover instância</button>
    </fieldset>
  </section>;
}

export function TidyInventoryItemSheet({ ctx, line, onClose }: { ctx: TidyCharacterContext; line: TidyInventoryLine; onClose: () => void }) {
  const view = ctx.sheetView as unknown as CharacterSheetView;
  if (!view.sheet) return null;
  const derived = view.sheet.inventory.find((entry) => entry.instanceId === line.instanceId);
  if (!derived) return null;
  const item = toTidyItemSheetData(ctx.character.id, derived,
    view.inventoryDetails && Object.hasOwn(view.inventoryDetails, derived.instanceId) ? view.inventoryDetails[derived.instanceId] : undefined,
    view.sheet.attacks.find((attack) => attack.instanceId === derived.instanceId));
  const extra = { instancePanel: ctx.canEdit ? <ItemInstanceControls key={item.id} character={ctx.character as unknown as SessionCharacter} line={derived} sheet={view.sheet} state={ctx.view.state as unknown as SessionState} onClose={onClose} /> : undefined };
  return createPortal(<TidySettingsScope scope={{ campaignId: ctx.view.state.campaign.id, playerId: ctx.view.info.playerId }}><TidyItemSheet key={item.id} item={item} canEdit={false} onClose={onClose} {...extra} /></TidySettingsScope>, document.body);
}
