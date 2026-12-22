import { useEffect, useId, useRef, useState } from 'react';
import type { Creature } from 'rules-engine/schemas';
import { LEGENDARY_ACTIONS_ID, LEGENDARY_RESISTANCE_ID } from 'rules-engine/monster-uses';
import { NpcNumber, type NpcDraftChange } from './NpcDefinitionFields';
import type { CreatureData, MonsterUseLimit, SessionToken } from '../host-api';
import { FieldToggle } from './FieldToggle';

export { LEGENDARY_ACTIONS_ID, LEGENDARY_RESISTANCE_ID };
type Uses = NonNullable<SessionToken['uses']>;
export type LegendaryPool = { id: string; label: string; icon: string; max: number; spent?: number; remaining?: number };

export function legendaryPools(creature: CreatureData, uses?: Uses): LegendaryPool[] {
  const pools: LegendaryPool[] = [];
  const add = (id: string, label: string, icon: string, limit: MonsterUseLimit) => {
    const max = 'recharge' in limit ? 1 : uses?.lair ? limit.lairCount ?? limit.count : limit.count;
    const spent = uses ? uses.spent[id] ?? 0 : undefined;
    pools.push({ id, label, icon, max, spent, remaining: spent === undefined ? undefined : Math.max(0, max - spent) });
  };
  if (creature.legendaryActionUses) add(LEGENDARY_ACTIONS_ID, 'Ações lendárias', 'fa-dragon',
    { per: 'round', ...creature.legendaryActionUses });
  const resistance = creature.traits?.find(trait => trait.id === LEGENDARY_RESISTANCE_ID);
  if (resistance?.limit) add(LEGENDARY_RESISTANCE_ID, 'Resistências lendárias', 'fa-shield-halved', resistance.limit);
  return pools;
}

export function hasLairResources(creature: CreatureData): boolean {
  return creature.lairXp !== undefined || creature.legendaryActionUses?.lairCount !== undefined ||
    [...creature.traits ?? [], ...creature.actions ?? []].some(entry =>
      entry.limit && 'lairCount' in entry.limit && entry.limit.lairCount !== undefined);
}

/** NpcScoreTrackerCard.svelte sidebar variant; host-owned maxima and single
 * use mutations replace Foundry's writable resource inputs. */
function NpcScoreTrackerCard({ pool, canEdit, pending, onChange, showFiligree }: {
  pool: LegendaryPool; canEdit: boolean; pending: boolean; showFiligree: boolean;
  onChange: (id: string, change: 'spend' | 'restore') => void;
}) {
  return <div className={`npc-score-tracker ${showFiligree ? 'card' : 'list-entry'}`} data-resource-id={pool.id}>
    {showFiligree ? <div className="card-header flexrow"><h3>{pool.label}</h3></div> : <h4 className="font-label-medium bordered"><i className={`fa-solid ${pool.icon} color-icon-button`} aria-hidden="true" /> {pool.label}</h4>}
    <div className={showFiligree ? "card-content flexrow" : "flexrow"}>
      {canEdit && <button type="button" className="button button-icon-only button-borderless flexshrink decrementer"
        aria-label={'Gastar um uso: ' + pool.label} disabled={pending || pool.remaining === undefined || pool.remaining <= 0}
        onClick={() => onChange(pool.id, 'spend')}><i className="fa-solid fa-circle-minus" aria-hidden="true" /></button>}
      <span className="uses flexrow flexshrink">
        <span className="value color-text-default font-label-large" title="Usos restantes">{pool.remaining ?? '—'}</span>
        <span className="separator color-text-lightest flexshrink">/</span>
        <span className="max color-text-default font-label-large" title="Máximo do bloco">{pool.max}</span>
      </span>
      {canEdit && <button type="button" className="button button-icon-only button-borderless flexshrink decrementer"
        aria-label={'Recuperar um uso: ' + pool.label} disabled={pending || !pool.spent}
        onClick={() => onChange(pool.id, 'restore')}><i className="fa-solid fa-circle-plus" aria-hidden="true" /></button>}
    </div>
  </div>;
}

/** Legendaries.svelte, modern-rules inside-lair switch. No fake lair
 * initiative, custom maximum, or independent per-action counter. */
export function NpcLegendaries({ creature, uses, canEdit, canSetLair, pending, onChange, onLair, showFiligree = false, draft }: {
  draft?: { value: Creature; change: NpcDraftChange; visible: boolean; disabled: boolean };
  creature: CreatureData; uses?: Uses; canEdit: boolean; canSetLair: boolean; pending: boolean; showFiligree?: boolean;
  onChange: (id: string, change: 'spend' | 'restore') => void;
  onLair: (inside: boolean) => void;
}) {
  const pools = legendaryPools(creature, uses);
  return <>
    {draft && <NpcLegendaryDraftEditor {...draft} />}
    {draft && (pools.length > 0 || hasLairResources(creature)) && <small className="color-text-lighter">Recursos atuais da instância (salvos imediatamente).</small>}
    {pools.map(pool => <NpcScoreTrackerCard key={pool.id} pool={pool} canEdit={canEdit && !!uses && !draft?.disabled} pending={pending} onChange={onChange} showFiligree={showFiligree} />)}
    {hasLairResources(creature) && <div className="npc-score-tracker card lair-tracker">
      {showFiligree ? <div className="card-header flexrow"><h4>No covil</h4></div> : <h3 className="font-label-medium bordered"><i className="fa-solid fa-dungeon color-icon-button" aria-hidden="true" /> No covil</h3>}
      <span className="card-content value">{uses ? <FieldToggle checked={uses.lair} label="No covil"
        disabled={!canSetLair || pending || !!draft?.disabled} onChange={() => onLair(!uses.lair)} /> : '—'}</span>
    </div>}
  </>;
}


/** Configuration changes affect the variant only; current uses remain on the
 * published instance below, including when the draft changes its maximum. */
export function setNpcResistanceLimit(creature: Creature, count: number, lairCount?: number): Creature {
  const resistance = creature.traits.find(trait => trait.id === LEGENDARY_RESISTANCE_ID);
  if (resistance?.limit && 'recharge' in resistance.limit) return creature;
  const prior = resistance?.limit;
  const limit = { per: prior && 'per' in prior ? prior.per : 'day' as const, count, lairCount };
  return { ...creature, traits: resistance
    ? creature.traits.map(trait => trait.id === resistance.id ? { ...trait, limit } : trait)
    : [...creature.traits, { id: LEGENDARY_RESISTANCE_ID, name: 'Resistência Lendária',
      description: 'Se falhar em uma salvaguarda, a criatura pode optar por passar em vez disso.', effects: [], limit }] };
}

function NpcLegendaryDraftEditor({ value, change, visible, disabled }: {
  value: Creature; change: NpcDraftChange; visible: boolean; disabled: boolean;
}) {
  const [open, setOpen] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const editable = visible && !disabled;
  const close = () => { dialog.current?.close(); setOpen(false); };
  useEffect(() => {
    const node = dialog.current;
    if (open && editable && node && !node.open) node.showModal();
    else if ((!open || !editable) && node?.open) { node.close(); setOpen(false); }
  }, [open, editable]);
  useEffect(() => {
    const node = dialog.current;
    return () => { node?.close(); };
  }, []);
  const actions = value.legendaryActionUses;
  const resistance = value.traits.find(trait => trait.id === LEGENDARY_RESISTANCE_ID);
  const limit = resistance?.limit;
  const counts = limit && 'count' in limit ? limit : undefined;
  const update = (next: Creature) => { if (editable) change(next); };
  return <div className="npc-score-tracker list-entry npc-legendary-draft">
    <h4 className="font-label-medium bordered flexrow"><i className="fa-solid fa-dragon color-icon-button" aria-hidden="true" />
      <span>Recursos lendários do bloco</span><button type="button" className="button button-icon-only button-borderless"
        aria-label="Configurar recursos lendários do bloco" title="Configurar recursos lendários do bloco" aria-haspopup="dialog"
        disabled={!editable} onClick={() => setOpen(true)}><i className="fa-solid fa-gear" aria-hidden="true" /></button></h4>
    <div className="flexcol font-default-small">
      <span>Ações: {actions?.count ?? '—'}{actions?.lairCount !== undefined ? ' / ' + actions.lairCount + ' no covil' : ''}</span>
      <span>Resistências: {counts?.count ?? (limit ? 1 : '—')}{counts?.lairCount !== undefined ? ' / ' + counts.lairCount + ' no covil' : ''}</span>
      {value.lairXp !== undefined && <span>XP no covil: {value.lairXp.toLocaleString('pt-BR')}</span>}
    </div>
    <dialog ref={dialog} className="tidy-sidebar-config npc-trait-config" aria-labelledby={titleId} onClose={() => setOpen(false)}
      onCancel={event => { event.preventDefault(); event.stopPropagation(); close(); }}
      onKeyDown={event => { if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); close(); } }}>
      {open && editable && <><h2 id={titleId}>Configurar recursos lendários do bloco</h2>
        <small>Os máximos só mudam ao salvar a variante. Os gastos da instância não são redefinidos.</small>
        <fieldset className="npc-trait-config-fields">
          <legend>Ações lendárias</legend>
          {actions ? <><div className="npc-edit-fields">
            <label>Máximo de ações lendárias<NpcNumber label="Máximo de ações lendárias" value={actions.count} min={1}
              onChange={count => update({ ...value, legendaryActionUses: { ...actions, count: count ?? 0 } })} /></label>
            <label>Máximo de ações no covil<NpcNumber label="Máximo de ações no covil" value={actions.lairCount} min={1}
              onChange={lairCount => update({ ...value, legendaryActionUses: { ...actions, lairCount } })} /></label>
          </div><button type="button" className="button" onClick={() => update({ ...value, legendaryActionUses: undefined })}>Remover limite de ações lendárias</button></>
            : <button type="button" className="button" onClick={() => update({ ...value, legendaryActionUses: { count: 1 } })}>Adicionar usos de ações lendárias</button>}
        </fieldset>
        <fieldset className="npc-trait-config-fields">
          <legend>Resistências lendárias</legend>
          {counts ? <div className="npc-edit-fields">
            <label>Máximo de resistências lendárias<NpcNumber label="Máximo de resistências lendárias" min={1} value={counts.count}
              onChange={count => update(setNpcResistanceLimit(value, count ?? 0, counts.lairCount))} /></label>
            <label>Máximo de resistências no covil<NpcNumber label="Máximo de resistências no covil" min={1} value={counts.lairCount}
              onChange={lairCount => update(setNpcResistanceLimit(value, counts.count, lairCount))} /></label>
            <small>A recarga e a descrição podem ser alteradas na linha do traço.</small>
          </div> : limit ? <small>Este traço usa recarga. Edite seu limite na linha do traço.</small>
            : <button type="button" className="button" onClick={() => update(setNpcResistanceLimit(value, 1))}>Adicionar usos de resistência lendária</button>}
        </fieldset>
        <div className="npc-edit-fields"><label>XP no covil<NpcNumber label="XP no covil" min={1} value={value.lairXp}
          onChange={lairXp => update({ ...value, lairXp })} /></label></div>
        <div className="flexrow"><button type="button" className="button button-primary" onClick={close}>Concluir</button></div>
      </>}
    </dialog>
  </div>;
}
