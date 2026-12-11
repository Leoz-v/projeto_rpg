import { afterEach, describe, expect, it, vi } from 'vitest';
import { loadCustomSections, loadSheetPins, saveCustomSections } from './features/sections-and-columns';
import { scopedStorageKey } from './persistence-scope';

afterEach(() => { vi.unstubAllGlobals(); });

describe('document preferences', () => {
  const a = { campaignId: 'a', playerId: 'p' };
  const b = { campaignId: 'b', playerId: 'p' };

  function setup() {
    const backing = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => backing.get(key) ?? null,
      setItem: (key: string, value: string) => backing.set(key, value),
    });
    return backing;
  }

  it('isolates custom sections by campaign and document', () => {
    setup();
    const data = { assignments: { item: 'Tools' }, sectionOrder: ['Tools'] };
    saveCustomSections('pc', data, a);
    expect(loadCustomSections('pc', a)).toEqual(data);
    expect(loadCustomSections('pc', b)).toEqual({ assignments: {}, sectionOrder: [] });
    expect(loadCustomSections('other', a)).toEqual({ assignments: {}, sectionOrder: [] });
  });

  it('filters malformed pins and section entries', () => {
    const backing = setup();
    backing.set(scopedStorageKey('tidy5e:projeto-rpg:pins', a, 'pc'), JSON.stringify([
      null, { id: 'one', label: 'Sword', kind: 'item' }, { id: 'two', kind: 'unknown' },
    ]));
    backing.set(scopedStorageKey('tidy5e:projeto-rpg:custom-sections', a, 'pc'), JSON.stringify({
      assignments: { a: 'Tools', b: 42 }, sectionOrder: ['Tools', null],
    }));
    expect(loadSheetPins('pc', a)).toEqual([{ id: 'one', label: 'Sword', kind: 'item' }]);
    expect(loadSheetPins('pc', b)).toEqual([]);
    expect(loadCustomSections('pc', a)).toEqual({ assignments: { a: 'Tools' }, sectionOrder: ['Tools'] });
  });
});
