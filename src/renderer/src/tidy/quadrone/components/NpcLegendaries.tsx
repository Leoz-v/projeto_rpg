import type { CreatureData, MonsterUseLimit, SessionToken } from '../host-api';
import { FieldToggle } from './FieldToggle';

export const LEGENDARY_ACTIONS_ID = 'legendary_actions';
export const LEGENDARY_RESISTANCE_ID = 'legendary_resistance';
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
export function NpcLegendaries({ creature, uses, canEdit, canSetLair, pending, onChange, onLair, showFiligree = false }: {
  creature: CreatureData; uses?: Uses; canEdit: boolean; canSetLair: boolean; pending: boolean; showFiligree?: boolean;
  onChange: (id: string, change: 'spend' | 'restore') => void;
  onLair: (inside: boolean) => void;
}) {
  const pools = legendaryPools(creature, uses);
  return <>
    {pools.map(pool => <NpcScoreTrackerCard key={pool.id} pool={pool} canEdit={canEdit && !!uses} pending={pending} onChange={onChange} showFiligree={showFiligree} />)}
    {hasLairResources(creature) && <div className="npc-score-tracker card lair-tracker">
      {showFiligree ? <div className="card-header flexrow"><h4>No covil</h4></div> : <h3 className="font-label-medium bordered"><i className="fa-solid fa-dungeon color-icon-button" aria-hidden="true" /> No covil</h3>}
      <span className="card-content value">{uses ? <FieldToggle checked={uses.lair} label="No covil"
        disabled={!canSetLair || pending} onChange={() => onLair(!uses.lair)} /> : '—'}</span>
    </div>}
  </>;
}
