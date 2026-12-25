import { confirmThen } from '../store/confirm';
import { useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { TidyItemSheet, TidySettingsScope, ToolCheckDialog, itemSheetChatMessage, type TidyCharacterContext, type TidyItemSheetData, type InventoryLine as TidyInventoryLine } from '../tidy';
import type { InventoryLine, DerivedSheet } from 'rules-engine';
import type { CharacterSheetView } from '../../../shared/ipc';
import { inlineRolls } from '../../../shared/protocol/inline-rolls';
import { inventoryDefinitionProse } from '../../../shared/inventory-definition-prose';
import type { Intent, SessionCharacter, SessionState } from '../../../shared/protocol';
import { MAX_ITEM_QUANTITY } from '../../../shared/protocol';
import { ItemChargesControl } from './ItemCharges';
import { ActivityCostSummary, ItemUseForm } from './ItemUse';
import { SummonForm } from './Summons';
import { toTidyItemSheetData } from './tidy-item';
import { actorThemeParent } from './tidy-embedded-theme';
import { resolveInventoryActivity } from './tidy-item-activities';
import { sendIntent } from '../store/table';
import { CopyAppearanceControls, IdentificationControls } from './InventoryIdentificationControls';
import { ToolProficiencyOverrideSchema } from 'rules-engine/schemas';

function ItemInstanceControls({ character, line, sheet, state, isGm, roller, onClose }: { character: SessionCharacter; line: InventoryLine; sheet: DerivedSheet; state: SessionState; isGm: boolean; roller: TidyCharacterContext['roller']; onClose: () => void }) {
  const [draft, setDraft] = useState<{ expected: number; value: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [using, setUsing] = useState(false);
  const [toolConfig, setToolConfig] = useState(false);
  const pending = useRef(false);
  const quantity = draft?.value ?? String(line.quantity);
  const conflict = draft !== null && draft.expected !== line.quantity;
  const valid = /^\d+$/.test(quantity) && Number.isSafeInteger(Number(quantity)) && Number(quantity) > 0 && Number(quantity) <= MAX_ITEM_QUANTITY;
  const base = { characterId: character.id, instanceId: line.instanceId };
  const entry = character.inventory.items.find(item => item.instanceId === line.instanceId);
  const training = entry?.trainingOverride ?? null;
  const toolProficiency = entry?.toolProficiencyOverride ?? null;
  const toolCheck = sheet.toolChecks.find(check => check.instanceId === line.instanceId && check.skill === undefined);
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
  return <section className="tidy-table tidy-owned-instance">
    <header className="tidy-table-header-row theme-dark"><div className="tidy-table-header-cell header-label-cell primary"><h3>Instância no inventário</h3></div></header>
    <p className="hint">Dados do compêndio são somente leitura. Alterações abaixo afetam apenas esta cópia.</p>
    {error && <p role="alert" className="error">{error}</p>}
    <fieldset disabled={busy} className="stack tidy-owned-instance-fields">
      <form className="row" data-item-field="quantity" onSubmit={(event) => { event.preventDefault(); if (valid && !conflict && draft) update({ quantity: Number(quantity) }, () => { setDraft(null); }); }}>
        <label>Quantidade<input type="number" min={1} max={MAX_ITEM_QUANTITY} step={1} value={quantity} onChange={(event) => { setDraft({ expected: draft?.expected ?? line.quantity, value: event.target.value }); }} /></label>
        <button type="submit" className="button button-primary" disabled={!draft || !valid || conflict || Number(quantity) === line.quantity}>Salvar quantidade</button>
        {draft && <button type="button" className="button button-secondary" onClick={() => { setDraft(null); }}>Descartar</button>}
      </form>
      {conflict && <p role="alert">Quantidade alterada por outra ação. Descarte o rascunho para editar o valor atual.</p>}
      {(line.kind === 'weapon' || line.kind === 'armor' || line.kind === 'magic_item' || line.activities?.some(a => a.activation === 'equipped')) && <label className="check"><input type="checkbox" checked={line.equipped} onChange={(event) => { update({ equipped: event.target.checked }); }} /> Equipado</label>}
      {isGm && entry && (line.kind === 'weapon' || line.kind === 'armor') && <label title="Altera apenas o treinamento desta entrada, sem conceder proficiência geral.">Treinamento nesta instância
        <select aria-label="Treinamento nesta instância" value={training === null ? 'inherit' : training ? 'trained' : 'untrained'} onChange={event => {
          const value = event.target.value;
          void run({ kind: 'inventory.update', data: { ...base, trainingOverride: value === 'inherit' ? null : value === 'trained', expectedTrainingOverride: training } });
        }}>
          <option value="inherit">Herdar da ficha</option>
          <option value="trained">Treinado</option>
          <option value="untrained">Não treinado</option>
        </select>
        <span className="hint">Aplica-se à entrada inteira, inclusive às armas e armaduras mágicas com item base.</span>
      </label>}
      {isGm && entry && line.kind === 'tool' && <label title="A proficiência vale para esta entrada e não altera a proficiência geral.">Proficiência nesta ferramenta
        <select aria-label="Proficiência nesta ferramenta" value={toolProficiency ?? 'inherit'} onChange={event => {
          const value = event.target.value;
          const parsed = ToolProficiencyOverrideSchema.safeParse(value);
          if (value !== 'inherit' && !parsed.success) return;
          void run({ kind: 'inventory.update', data: { ...base, toolProficiencyOverride: parsed.success ? parsed.data : null, expectedToolProficiencyOverride: toolProficiency } });
        }}>
          <option value="inherit">Herdar da ficha</option>
          <option value="none">Sem proficiência</option>
          <option value="half">Meia proficiência</option>
          <option value="proficient">Proficiente</option>
          <option value="expertise">Especialização</option>
        </select>
      </label>}
      {toolCheck && roller && <div className="stack">
        <button type="button" onClick={() => { setToolConfig(true); }}>Testar esta ferramenta ({toolCheck.total >= 0 ? '+' : ''}{toolCheck.total})</button>
        {toolConfig && <ToolCheckDialog tool={toolCheck} roller={roller} onClose={() => { setToolConfig(false); }} />}
      </div>}
      {line.requiresAttunement && <label className="check"><input type="checkbox" checked={line.attuned} onChange={(event) => { update({ attuned: event.target.checked }); }} /> Sintonizado</label>}
      {sheet.pactWeapon && line.kind === 'weapon' && <label className="check"><input type="checkbox" checked={sheet.pactWeapon.instanceId === line.instanceId} onChange={(event) => { update({ pact: event.target.checked }); }} /> Arma do pacto</label>}
      {line.scroll?.spell != null && <button type="button" onClick={() => void run({ kind: 'item.read', data: base })}>Ler pergaminho</button>}
      {(line.charges || line.spells) && <ItemChargesControl character={character} line={line} charges={line.charges} />}
      {line.use && <button type="button" onClick={() => { setUsing((v) => !v); }}>Usar item</button>}
      {using && line.use && <ItemUseForm character={character} line={line} use={line.use} state={state} onDone={() => { setUsing(false); }} />}
      <button type="button" className="button button-secondary danger" onClick={() => { confirmThen({ title: `Remover ${line.name} do inventário?`, action: 'Remover', danger: true }, () => void run({ kind: 'inventory.remove', data: base }, onClose)); }}>Remover instância</button>
    </fieldset>
  </section>;
}

type Activity = NonNullable<TidyItemSheetData['activities']>[number];

function ItemActivityControls({ ctx, line, attack, activity }: { ctx: TidyCharacterContext; line: InventoryLine; attack: DerivedSheet['attacks'][number] | undefined; activity: Activity }) {
  const [open, setOpen] = useState(activity.id.startsWith('use:'));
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
  if (action.kind === 'named') {
    const selected = line.activities?.find(row => row.id === action.activityId);
    if (!selected) return null;
    return <div className="stack">
      {selected.uses && ctx.isGm && <label>Usos disponíveis
        <input aria-label="Usos disponíveis da atividade" type="number" min={0} max={selected.uses.max} key={selected.id + ':' + String(selected.uses.available)} defaultValue={selected.uses.available} disabled={busy}
          onBlur={event => {
            const available = event.currentTarget.valueAsNumber;
            const uses = selected.uses;
            if (!uses || !Number.isSafeInteger(available) || available < 0 || available > uses.max || available === uses.available || pending.current) return;
            pending.current = true; setBusy(true); setError(null);
            void sendIntent({ kind: 'item.activityUses', data: { characterId: character.id, instanceId: line.instanceId, activityId: selected.id, expectedAvailable: uses.available, available } })
              .then(refused => { setError(refused); }).catch((cause: unknown) => { setError(cause instanceof Error ? cause.message : String(cause)); }).finally(() => { pending.current = false; setBusy(false); });
          }} />
      </label>}
      {error && <p role="alert" className="error">{error}</p>}
      {selected.problem && <p className="hint">{selected.problem}</p>}
      {(!open || selected.problem) && <ActivityCostSummary costs={selected.costs}/>}
      <button type="button" className="button button-small" disabled={!!selected.problem} aria-expanded={open} onClick={() => { setOpen(value => !value); }}>{open ? 'Fechar uso' : 'Usar atividade'}</button>
      {open && !selected.problem && <ItemUseForm key={selected.id} character={character} line={line} use={selected.use} activity={selected} state={state} onDone={() => { setOpen(false); }} />}
    </div>;
  }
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
  const rollDescription = ctx.canEdit && metadata && metadata.copyDescription === undefined && rollMarkers.size ? (marker: string) => sendIntent({
    kind: 'dice.inline_roll',
    data: { characterId: ctx.character.id, source: { kind: 'inventory', instanceId: derived.instanceId, itemId: metadata.definition.id }, marker },
  }) : undefined;
  const extra = {
    canCustomizeCopy: ctx.canEdit && original !== undefined && original.identification?.identified !== false,
    ...(ctx.canEdit ? { shareDescription: () => sendIntent({ kind: 'chat.message', data: { text: itemSheetChatMessage(item, original?.identification) } }) } : {}),
    rollDescription,
    rollMarkers,
    renderActivityControls: (activity: Activity) => ctx.canEdit ? <ItemActivityControls key={activity.id} ctx={ctx} line={derived} attack={attack} activity={activity} /> : null,
    ...(derived.unidentifiedDescription === undefined ? {} : { supportedTabs: ['description'] as const }),
    instanceDetails: ctx.canEdit ? <><ItemInstanceControls key={item.id} character={ctx.character as unknown as SessionCharacter} line={derived} sheet={view.sheet} state={ctx.view.state as unknown as SessionState} isGm={ctx.isGm} roller={ctx.roller} onClose={onClose} />
      {original && (ctx.isGm ? <IdentificationControls key={item.id+'-identification'} entry={original} holder={{ kind: 'character', id: ctx.character.id }} /> : <CopyAppearanceControls key={item.id+'-appearance'} entry={original} holder={{ kind: 'character', id: ctx.character.id }} />)}
      {derived.unidentifiedDescription !== undefined && <p className="hint">Item não identificado. O mestre pode revelar seus detalhes.</p>}</> : undefined };
  return createPortal(<TidySettingsScope scope={{ campaignId: ctx.view.state.campaign.id, playerId: ctx.view.info.playerId }}><TidyItemSheet key={item.id} item={item} themeParent={actorThemeParent({ id: ctx.character.id, type: 'character' })} canEdit={false} onClose={onClose} {...extra} /></TidySettingsScope>, document.body);
}
