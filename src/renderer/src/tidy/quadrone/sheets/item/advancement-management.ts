import type { TidyItemAdvancement, TidyItemSubtype } from '../../host-api';
import { advancementTypeChoices } from './definition-editing';
import { validAdvancementConfiguration } from './advancement-configuration';

export interface AdvancementSection {
  key: string;
  level: number | undefined;
  label: string;
  rows: TidyItemAdvancement[];
}

/** Mirror upstream sections by level, without interpreting grants or applied
 * state. Keep the host's order within each level and unknown levels visible. */
export function advancementSections(entries: readonly TidyItemAdvancement[]): AdvancementSection[] {
  const groups = new Map<number | undefined, TidyItemAdvancement[]>();
  for (const entry of entries) {
    const level = Number.isInteger(entry.level) && entry.level >= 0 && entry.level <= 20 ? entry.level : undefined;
    const rows = groups.get(level) ?? [];
    rows.push(entry);
    groups.set(level, rows);
  }
  return [...groups].sort(([a], [b]) => (a ?? -1) - (b ?? -1)).map(([level, rows]) => ({
    key: level === undefined ? 'unconfigured' : String(level),
    level,
    label: level === undefined ? 'Nível não configurado' : level === 0 ? 'Qualquer nível' : 'Nível ' + level,
    rows,
  }));
}

/** Merge the draft into the latest host snapshot; refuse ambiguous identities. */
export function saveAdvancement(entries: readonly TidyItemAdvancement[], expected: TidyItemAdvancement | undefined, next: TidyItemAdvancement, subtype: TidyItemSubtype, unlocked: boolean): TidyItemAdvancement[] | undefined {
  if (!unlocked || !next.id || !next.title.trim() || !Number.isInteger(next.level) || next.level < 0 || next.level > 20) return undefined;
  const matches = entries.filter(row => row.id === next.id);
  if (expected) {
    if (matches.length !== 1 || expected.id !== next.id || expected.type !== next.type || JSON.stringify(matches[0]) !== JSON.stringify(expected)) return undefined;
  } else if (matches.length || !advancementTypeChoices(subtype).some(choice => choice.value === next.type)) return undefined;
  if ((!expected || JSON.stringify(expected.configuration) !== JSON.stringify(next.configuration)) && !validAdvancementConfiguration(next.configuration, next.type)) return undefined;
  return expected ? entries.map(row => row.id === next.id ? next : row) : [...entries, next];
}

export function changeAdvancement(entries: readonly TidyItemAdvancement[], expected: TidyItemAdvancement, operation: 'duplicate' | 'delete', unlocked: boolean, newId?: string): TidyItemAdvancement[] | undefined {
  if (!unlocked) return undefined;
  const matches = entries.filter(entry => entry.id === expected.id);
  const current = matches[0];
  if (matches.length !== 1 || !current || JSON.stringify(current) !== JSON.stringify(expected)) return undefined;
  if (operation === 'delete') return entries.filter(entry => entry.id !== current.id);
  if (!newId || entries.some(entry => entry.id === newId)) return undefined;
  const clone = structuredClone(current);
  // Effective value belongs to the original host document, not its duplicate.
  delete clone.value;
  return [...entries, { ...clone, id: newId, title: current.title + ' (cópia)' }];
}
