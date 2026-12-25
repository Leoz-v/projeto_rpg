import { describe, expect, it } from 'vitest';
import { itemArtworkIcon, itemHeaderFacts, itemSchool, itemSidebarFacts, itemSubtitle } from './item-presentation';
import type { TidyItemSheetData } from '../../host-api';

describe('native item presentation', () => {
  it('uses spell school icons and correctly identifies cantrips', () => {
    const spell: TidyItemSheetData = { id: 'spell', name: 'Test', subtype: 'spell', details: { level: 0, school: 'evo' } };
    expect(itemSchool('evocation')).toEqual({ key: 'evocation', label: 'Evocação' });
    expect(itemArtworkIcon(spell)).toBe('evocation');
    expect(itemSubtitle(spell, 'Magia')).toBe('Truque · Evocação');
    expect(itemSchool('unknown')).toBeUndefined();
    expect(itemSubtitle({ ...spell, subtitle: 'Truque · Evocation' }, 'Magia')).toBe('Truque · Evocação');
    expect(itemSubtitle({ ...spell, details: { level: 4, baseLevel: 3, school: 'evocation' } }, 'Magia')).toBe('3º círculo · Evocação (conjurada no 4º círculo)');
    expect(itemSubtitle({ ...spell, details: { level: 0, school: 'unknown' } }, 'Magia')).toBe('Truque');
  });
  it('preserves real zero values and omits absent armor facts', () => {
    const armor: TidyItemSheetData = { id: 'armor', name: 'Test', subtype: 'equipment', details: { armorType: 'heavy', baseAc: 16, maxDex: 0 } };
    expect(itemSidebarFacts(armor).flatMap(group => group.rows).map(row => [row.label,row.value])).toEqual([['CA base','16'],['Limite DES','0']]);
    expect(itemSubtitle(armor,'Equipamento')).toBe('Armadura Pesada');
  });
  it('does not invent instance charges or discard zero remaining uses', () => {
    const item: TidyItemSheetData = { id: 'item', name: 'Test', subtype: 'consumable', details: { usesMax: 3 } };
    expect(itemHeaderFacts(item)[0]?.value).toBe('Máx. 3');
    expect(itemHeaderFacts({ ...item, details: { usesMax: 3, usesValue: 0 } })[0]?.value).toBe('0/3');
    expect(itemHeaderFacts({ ...item, details: {} })).toEqual([]);
  });
});
