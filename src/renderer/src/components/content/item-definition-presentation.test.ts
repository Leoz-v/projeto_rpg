import { describe, expect, it } from 'vitest';
import { ITEM_EDITOR, SPECIES_EDITOR, SPELL_EDITOR } from './content-kinds';
import { EMPTY_REFS } from './references';

describe('native definition presentation', () => {
  it('projects actual shield effect and native id, without an invented base AC', () => {
    const shield = ITEM_EDITOR.project?.({ id: 'test_shield', name: 'Escudo', kind: 'armor', category: 'shield', effects: [{ type:'flat_bonus',target:'ac',value:2 }] });
    expect(shield?.id).toBe('test_shield');
    expect(shield?.details?.shieldBonus).toBe(2);
    expect(shield?.details?.baseAc).toBeUndefined();
  });
  it('projects charge capacity without an instance balance', () => {
    const gear = ITEM_EDITOR.project?.({ id: 'test_wand', name: 'Varinha', kind: 'magic_item', category: 'wand', rarity:'rare', charges:{max:7,regain:'Dawn'} });
    expect(gear?.details?.usesMax).toBe(7);
    expect(gear?.details?.usesValue).toBeUndefined();
    expect(gear?.details?.magicCategory).toBe('wand');
  });
  it('uses the real loot subtype for explicitly declared trinkets, not arbitrary gear',()=>{
    const gear={id:'native_trinket',name:'Pedra',kind:'gear',weight:0};
    expect(ITEM_EDITOR.project?.({...gear,trinket:100})).toMatchObject({subtype:'loot',details:{lootType:'junk',trinket:100}});
    expect(ITEM_EDITOR.project?.(gear)).toMatchObject({subtype:'equipment'});
  });
  it('projects all declared loot types and rarity without inferring magical properties', () => {
    const gem = { id: 'native_gem', name: 'Pedra', kind: 'gear', lootType: 'gem', lootSubtype: 'Ágata', rarity: 'rare', cost: { amount: 10, coin: 'gp' } };
    expect(ITEM_EDITOR.project?.(gem)).toMatchObject({ subtype: 'loot', rarity: 'rare', price: { value: 10, denomination: 'gp' }, details: { lootType: 'gem', lootSubtype: 'Ágata', magicalLoot: false } });
    expect(ITEM_EDITOR.project?.({ ...gem, kind: 'magic_item', category: 'wondrous' })).toMatchObject({ subtype: 'loot', details: { lootType: 'gem', magicalLoot: true } });
    expect(ITEM_EDITOR.project?.({ ...gem, trinket: 1, lootType: 'art' })).toMatchObject({ subtype: 'loot', details: { lootType: 'art', trinket: 1 } });
    expect(ITEM_EDITOR.validate({ ...gem, lootType: 'invented' }).ok).toBe(false);
    expect(ITEM_EDITOR.validate({ id: gem.id, name: gem.name, kind: 'gear', lootSubtype: 'Ágata' }).ok).toBe(false);
    expect(ITEM_EDITOR.validate({ ...gem, service: {} }).ok).toBe(false);
    expect(ITEM_EDITOR.validate({ ...gem, kind: 'magic_item', category: 'ring' }).ok).toBe(false);
  });
  it('classifies a consumable without inventing use effects or permitting unrelated subtypes', () => {
    const base = { id: 'native_arrow', name: 'Flecha', kind: 'gear', consumable: true, consumableType: 'ammo', consumableSubtype: 'arrow' };
    expect(ITEM_EDITOR.project?.(base)).toMatchObject({ subtype: 'consumable', details: { consumableType: 'ammo', consumableSubtype: 'arrow' } });
    expect(ITEM_EDITOR.validate(base)).toMatchObject({ ok: true, payload: { definition: { consumable: true, consumableType: 'ammo', consumableSubtype: 'arrow' } } });
    expect(ITEM_EDITOR.validate({ ...base, consumable: false }).ok).toBe(false);
    expect(ITEM_EDITOR.validate({ ...base, lootType: 'material' }).ok).toBe(false);
    expect(ITEM_EDITOR.validate({ ...base, consumableType: 'food' }).ok).toBe(false);
    expect(ITEM_EDITOR.validate({ id:base.id, name:base.name, kind:base.kind, consumable:true, consumableSubtype:'arrow' }).ok).toBe(false);
    expect(ITEM_EDITOR.project?.({ id: 'native_potion', name:'Poção', kind:'magic_item', category:'potion', rarity:'common', consumable:true })).toMatchObject({ subtype:'consumable', details:{consumableType:'potion'} });
  });
  it('resolves actual ammunition references without changing the item identifier',()=>{
    const weapon={id:'native_bow',name:'Arco',kind:'weapon',category:'simple',attackKind:'ranged',damage:{dice:'1d6',type:'piercing'},properties:['ammunition','range'],mastery:'vex',range:{normal:80,long:320},ammunition:'native_arrow'};
    expect(ITEM_EDITOR.project?.(weapon,{...EMPTY_REFS,items:[{id:'native_arrow',name:'Flechas próprias'}]})).toMatchObject({id:'native_bow',details:{ammunition:'Flechas próprias'}});
  });
  it('resolves named spell classes from the actual catalog', () => {
    const spell = SPELL_EDITOR.project?.({ id:'test_spell',name:'Magia',level:0,school:'evocation',castingTime:'Action',range:'60 feet',duration:'Instantaneous',components:{verbal:true,somatic:false},concentration:false,ritual:false,classes:['wizard'],description:'Test',resolution:[],area:{shape:'sphere',radius:20} }, { ...EMPTY_REFS, classes: [{id:'wizard',name:'Mago'}] });
    expect(spell?.details?.classes).toBe('Mago');
    expect(spell?.details?.area).toBe('Esfera: 20 ft de raio');
    const unfinished = SPELL_EDITOR.project?.({id:'test_spell',name:'Magia',level:3,school:'illusion',classes:['wizard'],description:'',castingTime:''}, {...EMPTY_REFS, classes:[{id:'wizard',name:'Mago'}]});
    expect(unfinished?.details).toMatchObject({ level:3, school:'ill', classes:'Mago' });
  });
  it('lists only explicitly granted movement and senses', () => {
    const species = SPECIES_EDITOR.project?.({ id:'test_species', name:'Espécie', description:'Test', creatureType:'humanoid', sizes:['medium'], speed:30, levels:[{level:1,grants:[{kind:'effect',effect:{type:'grant_speed',speed:'fly',value:30}},{kind:'effect',effect:{type:'grant_sense',sense:'blindsight',range:10}}]}] });
    expect(species?.details?.movement).toBe('Voo: 30 ft');
    expect(species?.details?.senses).toBe('Percepção às cegas: 10 ft');
    expect(species?.details?.darkvision).toBeUndefined();
  });
});
