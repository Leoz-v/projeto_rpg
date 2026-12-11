import type { ProjetoRpgDerivedSheet, ProjetoRpgIntent, SessionCharacter } from './host-api';
import type { SpellbookSection } from './spellbook';

type Casting = Pick<ProjetoRpgDerivedSheet['spellcasting'], 'slots' | 'pactSlots'>;
type Spent = SessionCharacter['spellSlotsSpent'];
type SlotRef = { level: number } | 'pact';

export interface SpellSlotPool {
  key: string;
  label: string;
  slot: SlotRef;
  level: number;
  total: number;
  available: number;
  created: number;
}

/** Presentation mirror of the host rules-engine availableSpellSlots helper.
 * The host still computes and validates every spend/restore; no optimistic state. */
export function spellSlotPools(casting: Casting, spent: Spent | undefined): SpellSlotPool[] {
  if (!spent) return [];
  const pools: SpellSlotPool[] = [];
  for (let level = 1; level <= 9; level++) {
    const created = spent.created?.[String(level)] ?? 0;
    const total = (casting.slots[level - 1] ?? 0) + created;
    if (total <= 0) continue;
    pools.push({
      key: 'level:' + level, label: 'Espaços de magia — ' + level + 'º círculo', slot: { level },
      level, total, created, available: Math.max(0, total - (spent.byLevel[String(level)] ?? 0)),
    });
  }
  const pact = casting.pactSlots;
  if (pact && pact.count > 0) {
    pools.push({ key: 'pact', label: 'Magia de Pacto — ' + pact.level + 'º círculo', slot: 'pact',
      level: pact.level, total: pact.count, available: Math.max(0, pact.count - spent.pact), created: 0 });
  }
  return pools;
}

const circleKey = (level: number) => 'spell:circle:' + level;
const pactKey = 'spell:pool:pact';
/** A pool-only heading or user-defined section is not a compendium circle. */
export function spellbookCircleLevel(sectionKey: string): number | undefined {
  const match = /^spell:circle:([0-9])$/.exec(sectionKey);
  return match ? Number(match[1]) : undefined;
}
export const spellSlotSectionKey = (pool: SpellSlotPool): string => pool.slot === 'pact' ? pactKey : circleKey(pool.level);

/** Native circle headers are independent of spell sources and survive filtering.
 * Custom sections still own their assigned rows; free/unknown grants retain their source group. */
export function groupSpellbookByCircle(sections: readonly SpellbookSection[], pools: readonly SpellSlotPool[]): SpellbookSection[] {
  const circles = new Map<number, SpellbookSection>();
  const circle = (level: number): SpellbookSection => {
    const section = circles.get(level) ?? { key: circleKey(level), title: level === 0 ? 'Truques' : level + 'º Círculo', rows: [] };
    circles.set(level, section);
    return section;
  };
  for (const pool of pools) if (pool.slot !== 'pact') circle(pool.level);
  const separate: SpellbookSection[] = [];
  for (const section of sections) {
    if (section.key.startsWith('custom:')) { separate.push(section); continue; }
    const rows = section.rows.filter(row => {
      const level = row.level;
      if (level === undefined || !Number.isInteger(level) || level < 0 || level > 9) return true;
      if (level !== 0 && !section.key.startsWith('spell:class:') && row.grantUsesSlots !== true) return true;
      circle(level).rows.push(row);
      return false;
    });
    if (rows.length > 0) separate.push({ ...section, rows });
  }
  const result = [...circles.entries()].sort(([a], [b]) => a - b).map(([, section]) => section);
  const pact = pools.find(pool => pool.slot === 'pact');
  if (pact) result.push({ key: pactKey, title: pact.label, rows: [] });
  return [...result, ...separate];
}

/** A shared pool is not owned by a class. Place it in an unambiguous level
 * header only, or the compact resource strip when sorting/filtering or
 * multiclass grouping makes that association ambiguous. Pact is always separate. */
export function assignSpellSlotHeaders(pools: readonly SpellSlotPool[], visibleSections: readonly SpellbookSection[], hiddenSectionKeys: readonly string[] = []): { pool: SpellSlotPool; sectionKey?: string }[] {
  return pools.map(pool => {
    const nativeKey = spellSlotSectionKey(pool);
    if (visibleSections.some(section => section.key === nativeKey)) {
      return hiddenSectionKeys.includes(nativeKey) ? { pool } : { pool, sectionKey: nativeKey };
    }
    const matches = pool.slot === 'pact' ? [] : visibleSections.filter(section =>
      !hiddenSectionKeys.includes(section.key) && section.key.startsWith('spell:class:') &&
      section.key.endsWith(':' + pool.level) &&
      section.rows.length > 0 && section.rows.every(row => row.level === pool.level));
    const match = matches.length === 1 ? matches[0] : undefined;
    return match ? { pool, sectionKey: match.key } : { pool };
  });
}

/** Only issue one host-supported delta; never set arbitrary counts locally. */
export function spellSlotIntent(characterId: string, pool: SpellSlotPool, change: 'spend' | 'restore', canEdit: boolean): ProjetoRpgIntent | undefined {
  if (!canEdit || (change === 'spend' ? pool.available <= 0 : pool.available >= pool.total)) return undefined;
  return { kind: change === 'spend' ? 'spell_slot.spend' : 'spell_slot.restore', data: { characterId, slot: pool.slot } };
}
