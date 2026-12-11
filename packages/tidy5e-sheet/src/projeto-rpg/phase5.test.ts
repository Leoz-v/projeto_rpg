import { describe, expect, it } from 'vitest';
import type { TidyItemSubtype } from './host-api';
import { ITEM_SUBTYPE_FIELDS } from './sheets/item/ItemSubtypeDetails';

const ALL_13_SUBTYPES: readonly TidyItemSubtype[] = [
  'background',
  'class',
  'consumable',
  'equipment',
  'facility',
  'feat',
  'loot',
  'renown',
  'species',
  'spell',
  'subclass',
  'tool',
  'weapon',
];

describe('Phase 5 — 13 Dedicated Item Subtype Detail Schemas', () => {
  it('defines dedicated editable detail fields for all 13 Quadrone item subtypes', () => {
    for (const subtype of ALL_13_SUBTYPES) {
      const fields = ITEM_SUBTYPE_FIELDS[subtype];
      expect(fields.length).toBeGreaterThan(0);
      for (const f of fields) {
        expect(f.key.length).toBeGreaterThan(0);
        expect(f.label.length).toBeGreaterThan(0);
      }
    }
    expect(Object.keys(ITEM_SUBTYPE_FIELDS)).toHaveLength(13);
  });
});
