import { describe, expect, it } from 'vitest';
import type { VisualEffectEntry } from './active-effects-model';
import { actorEffectSections, actorEffectFavoriteEntries, effectFavoriteId, visibleEffectColumns } from './actor-effect-presentation';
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
