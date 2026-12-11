import { describe, expect, it } from 'vitest';
import type { VisualEffectEntry } from './active-effects-model';
import { actorEffectSections, actorEffectFavoriteEntries, effectFavoriteId, visibleEffectColumns, defaultEffectPreferences, parseEffectPreferences, effectPreferenceKey, isUniqueEffect, resolveEffectSource } from './actor-effect-presentation';
const row: VisualEffectEntry = { id: 'adjustment:a', name: 'Bless', category: 'temporary', icon: 'spell', tint: '#fff', sourceLabel: 'Magia', durationLabel: 'Concentração' };
describe('actor effect presentation', () => {
  it('uses native widths and hides lower priority columns on narrow sheets', () => {
    expect(visibleEffectColumns(480, 16, 4).map(c => c.key)).toEqual(['source', 'duration']);
    expect(visibleEffectColumns(320, 16, 4).map(c => c.key)).toEqual(['duration']);
    expect(visibleEffectColumns(240, 16, 4)).toEqual([]);
    expect(visibleEffectColumns(0, 16, 4)).toEqual([]);
  });
  it('keeps ordinary conditions in tiles and resolves only current unique effect favorites', () => {
    const groups = { temporary: [row], passive: [{ ...row, id: 'condition:prone', category: 'passive' as const }, { ...row, id: 'exhaustion', category: 'passive' as const }] };
    expect(actorEffectSections(groups)[1]?.rows).toEqual([]);
    expect(effectFavoriteId(row)).toBe('effect:adjustment:a');
    expect(actorEffectFavoriteEntries(groups)).toEqual([{ id: row.id, name: row.name, source: 'Magia', duration: 'Concentração' }]);
    expect(actorEffectFavoriteEntries({ temporary: [row, row], passive: [] })).toEqual([]);
    expect(actorEffectFavoriteEntries({ temporary: [], passive: [] })).toEqual([]);
    expect(actorEffectFavoriteEntries({ temporary: [{ ...row, stateLabel: 'Suprimida' }], passive: [] })[0]?.description).toBe('Suprimida');
  });
});

describe('actor effect interaction preferences', () => {
  it('validates section preferences independently and preserves an explicit empty selection', () => {
    expect(parseEffectPreferences('{')).toEqual(defaultEffectPreferences());
    expect(parseEffectPreferences(JSON.stringify({ temporary: { collapsed: true, hidden: true, columns: ['duration', 'invalid', 'duration'] }, passive: { columns: [] } }))).toEqual({ temporary: { collapsed: true, hidden: true, columns: ['duration'] }, passive: { collapsed: false, hidden: false, columns: [] }, inactive: defaultEffectPreferences().inactive });
    expect(parseEffectPreferences(JSON.stringify({ temporary: { columns: null, hidden: 'yes' } }))).toEqual(defaultEffectPreferences());
  });
  it('respects explicit columns before responsive hiding', () => {
    expect(visibleEffectColumns(480, 16, 4, ['source']).map(c => c.key)).toEqual(['source']);
    expect(visibleEffectColumns(480, 16, 4, [])).toEqual([]);
    expect(visibleEffectColumns(320, 16, 4, ['source'])).toEqual([]);
    expect(visibleEffectColumns(352, 16, 4, ['source']).map(c => c.key)).toEqual(['source']);
  });
  it('isolates actor scopes and rejects ambiguous row actions', () => {
    expect(effectPreferenceKey('a', 'b', 'character', 'c')).not.toBe(effectPreferenceKey('a', 'b', 'token', 'c'));
    expect(effectPreferenceKey('a', 'b', 'character', 'c')).not.toBe(effectPreferenceKey('a', 'other', 'character', 'c'));
    expect(isUniqueEffect({ temporary: [row], passive: [] }, row.id)).toBe(true);
    expect(isUniqueEffect({ temporary: [row, row], passive: [] }, row.id)).toBe(false);
    expect(isUniqueEffect({ temporary: [], passive: [] }, row.id)).toBe(false);
  });
});

it('resolves exact inventory instances only and rejects stale or ambiguous source links', () => {
  const sword = { instanceId: 'sword', name: 'Sword' };
  const linked = { ...row, sourceInstanceId: 'sword' };
  expect(resolveEffectSource(linked, [sword])).toBe(sword);
  expect(resolveEffectSource<typeof sword>(linked, [])).toBeUndefined();
  expect(resolveEffectSource(linked, [sword, sword])).toBeUndefined();
  expect(resolveEffectSource(row, [sword])).toBeUndefined();
});

it('presents the inactive category only on the character layout', () => {
  const empty = { temporary: [], passive: [] };
  expect(actorEffectSections(empty).map(section => section.key)).toEqual(['temporary','passive']);
  expect(actorEffectSections(empty, true)[2]).toMatchObject({key:'inactive',rows:[]});
});
