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
  it('resolves named spell classes from the actual catalog', () => {
    const spell = SPELL_EDITOR.project?.({ id:'test_spell',name:'Magia',level:0,school:'evocation',castingTime:'Action',range:'60 feet',duration:'Instantaneous',components:{verbal:true,somatic:false},concentration:false,ritual:false,classes:['wizard'],description:'Test',resolution:[],area:{shape:'sphere',radius:20} }, { ...EMPTY_REFS, classes: [{id:'wizard',name:'Mago'}] });
    expect(spell?.details?.classes).toBe('Mago');
    expect(spell?.details?.area).toBe('Esfera: 20 ft');
  });
  it('lists only explicitly granted movement and senses', () => {
    const species = SPECIES_EDITOR.project?.({ id:'test_species', name:'Espécie', description:'Test', creatureType:'humanoid', sizes:['medium'], speed:30, levels:[{level:1,grants:[{kind:'effect',effect:{type:'grant_speed',speed:'fly',value:30}},{kind:'effect',effect:{type:'grant_sense',sense:'blindsight',range:10}}]}] });
    expect(species?.details?.movement).toBe('Voo: 30 ft');
    expect(species?.details?.senses).toBe('Percepção às cegas: 10 ft');
    expect(species?.details?.darkvision).toBeUndefined();
  });
});
