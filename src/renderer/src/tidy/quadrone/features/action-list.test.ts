import { describe, expect, it } from 'vitest';
import type { InventoryLine } from '../host-api';
import type { SpellbookRow } from '../spellbook';
import { actionInventory, actionSpellSections, spellActivation, longSpellCastingTime } from './action-list';

describe('native action list projection', () => {
  const line = (instanceId: string, extra: Partial<InventoryLine> = {}): InventoryLine => ({
    instanceId, name: instanceId, kind: 'magic_item', quantity: 1, equipped: false, attuned: false, requiresAttunement: false, ...extra,
  });
  it('respects the consumables setting only with known definition or scroll metadata', () => {
    const lines = [line('potion', { use: {} }), line('wand', { charges: {} }), line('scroll', { scroll: { spell: 'light' } }), line('unknown', { use: {} }), line('passive')];
    const details = { potion: { definition: { consumable: true } }, wand: { definition: { consumable: false } } };
    expect(actionInventory(lines, details, true).map(i => i.instanceId)).toEqual(['potion', 'wand', 'scroll', 'unknown']);
    expect(actionInventory(lines, details, false).map(i => i.instanceId)).toEqual(['wand', 'unknown']);
    expect(actionInventory(lines, undefined, false).map(i => i.instanceId)).toEqual(['potion', 'wand', 'unknown']);
  });
  it('includes summon-only items without inventing use metadata', () => {
    const summon = line('summon', { summon: {} });
    expect(actionInventory([summon], undefined, true)).toEqual([summon]);
    expect(actionInventory([summon], { summon: { definition: { consumable: true } } }, false)).toEqual([]);
  });
  it('recognizes native activation labels, not duration or mixed casting times', () => {
    expect(spellActivation('Action')).toBe('action');
    expect(spellActivation('1 action')).toBe('action');
    expect(spellActivation('1 bonus action (after hitting a target)')).toBe('bonus');
    expect(spellActivation('1 reaction (when hit (by a weapon))')).toBe('reaction');
    expect(spellActivation('1 reaction (when hit or when falling)')).toBe('reaction');
    expect(spellActivation('Action, or 8 hours')).toBe('other');
    expect(spellActivation('Bonus Action, which you take immediately after hitting a target')).toBe('bonus');
    expect(spellActivation('Reaction, which you take when you are hit')).toBe('reaction');
    expect(spellActivation('Action (Overgrowth) or 8 hours (Enrichment)')).toBe('other');
    expect(spellActivation('1 minute')).toBe('other');
    expect(spellActivation(undefined)).toBe('other');
  });
  it('groups live spells by activation while preserving source identity and custom sections', () => {
    const row = (id: string, level: number | undefined, castable = true): SpellbookRow => ({
      id, name: id, level, castable, ritual: false, concentration: false, prepared: undefined,
    });
    const sections = [
      { key: 'spell:class:a', title: 'Class A', rows: [row('light', 0), row('shield', 1), row('unprepared', 2, false), row('unknown', undefined)] },
      { key: 'spell:class:b', title: 'Class B', rows: [row('shield', 1)] },
      { key: 'custom:spell:utility', title: 'Utility', rows: [row('misty', 2)] },
    ];
    const presentation = { light: { castingTime: '1 action' }, shield: { castingTime: '1 reaction (when hit)' }, misty: { castingTime: '1 bonus action' } };
    const options = { limitToCantrips: false, hasCastableList: true, search: '' };
    const result = actionSpellSections(sections, presentation, options);
    expect(result.map(s => s.key)).toEqual(['spell:activation:action', 'spell:activation:reaction', 'spell:activation:other', 'custom:spell:utility']);
    expect(result[1]?.rows.map(r => r.sourceKey)).toEqual(['spell:class:a', 'spell:class:b']);
    expect(actionSpellSections(sections, presentation, {...options, limitToCantrips: true}).flatMap(s => s.rows.map(r => r.id))).toEqual(['light', 'unknown']);
    expect(actionSpellSections(sections, presentation, {...options, search: 'Class B'}).flatMap(s => s.rows.map(r => r.sourceKey))).toEqual(['spell:class:b']);
    expect(actionSpellSections(sections, presentation, {...options, hasCastableList: false}).flatMap(s => s.rows.map(r => r.id))).toContain('unprepared');
  });
});

describe('advanced action presentation preferences',()=>{
  it('recognizes only explicit minute-or-longer casting-time labels',()=>{
    for(const value of ['1 minute','10 minutes','1 hour','8 hours','1 day','0.5 hours','1 week','1 month','1 year','1 minute (only at night)','10 rounds','60 seconds'])expect(longSpellCastingTime(value)).toBe(true);
    for(const value of ['Action','Reaction','0.5 minutes','1 round','30 seconds','1 action or 8 hours','1 minute or action','unknown',undefined])expect(longSpellCastingTime(value)).toBe(false);
  });
  it('filters long known casts without altering other spells or granting castability',()=>{
    const row=(id:string,castable=true):SpellbookRow=>({id,name:id,level:1,castable,ritual:false,concentration:false,prepared:undefined});
    const sections=[{key:'spell:class:a',title:'Class A',rows:[row('long'),row('quick'),row('unknown'),row('blocked',false)]}];
    const metadata={long:{castingTime:'10 minutes'},quick:{castingTime:'Action'},blocked:{castingTime:'Action'}};
    const opts={limitToCantrips:false,hasCastableList:true,search:''};
    expect(actionSpellSections(sections,metadata,{...opts,includeLongCasting:false}).flatMap(section=>section.rows.map(row=>row.id))).toEqual(['quick','unknown']);
    expect(actionSpellSections(sections,metadata,{...opts,includeLongCasting:true}).flatMap(section=>section.rows.map(row=>row.id))).toContain('long');
  });
  it('disables automatic usable inventory inclusion without modifying the source',()=>{
    const item:InventoryLine={instanceId:'wand',name:'Wand',kind:'magic_item',quantity:1,equipped:false,attuned:false,requiresAttunement:false,charges:{}};
    const source=[item];
    expect(actionInventory(source,undefined,true,false)).toEqual([]);
    expect(actionInventory(source,undefined,true,true)).toEqual(source);
  });
});

describe('Actions spell organization by origin', () => {
  const row = (id: string, level: number, castable: boolean, sourceKey: string, sourceLabel: string): SpellbookRow => ({
    id, name: id, level, castable, sourceKey, sourceLabel, ritual: false, concentration: false, prepared: undefined,
  });
  const original = [
    { key: 'spell:class:a', title: 'Class A', rows: [row('shield', 1, true, 'spell:class:a', 'Class A'), row('identify', 1, true, 'spell:class:a', 'Class A'), row('blocked', 1, false, 'spell:class:a', 'Class A')] },
    { key: 'spell:class:b', title: 'Class B', rows: [row('shield', 1, true, 'spell:class:b', 'Class B'), row('light', 0, true, 'spell:class:b', 'Class B')] },
    { key: 'custom:spell:utility', title: 'Utility', rows: [row('misty', 2, true, 'spell:class:a', 'Class A')] },
  ];
  const metadata = { shield: { castingTime: 'Reaction' }, identify: { castingTime: '1 minute' }, light: { castingTime: 'Action' }, misty: { castingTime: 'Bonus Action' } };
  const opts = { limitToCantrips: false, hasCastableList: true, includeLongCasting: false, search: '' };
  it('keeps origin headers and independent copies without changing eligibility or custom assignments', () => {
    const origin = actionSpellSections(original, metadata, { ...opts, grouping: 'origin' });
    const timing = actionSpellSections(original, metadata, { ...opts, grouping: 'timing' });
    expect(origin.map(section => [section.key, section.rows.map(spell => spell.id)])).toEqual([
      ['spell:class:a', ['shield']], ['spell:class:b', ['shield', 'light']], ['custom:spell:utility', ['misty']],
    ]);
    const identities = (sections: typeof origin) => sections.flatMap(section => section.rows.map(spell => [spell.sourceKey, spell.id].join('/'))).sort();
    expect(identities(origin)).toEqual(identities(timing));
    expect(origin.at(-1)).toEqual(timing.at(-1));
    expect(actionSpellSections(original, metadata, { ...opts, grouping: 'origin', limitToCantrips: true })).toEqual([
      { ...original[1], rows: [original[1]!.rows[1]] },
    ]);
  });
  it('searches by origin or custom title and preserves spells missing timing metadata', () => {
    expect(actionSpellSections(original, undefined, { ...opts, grouping: 'origin', search: 'class b' })).toEqual([original[1]]);
    expect(actionSpellSections(original, undefined, { ...opts, grouping: 'origin', search: 'utility' })).toEqual([original[2]]);
    expect(actionSpellSections(original, undefined, { ...opts, grouping: 'origin' })[0]?.rows.map(spell => spell.id)).toEqual(['shield', 'identify']);
  });
});
