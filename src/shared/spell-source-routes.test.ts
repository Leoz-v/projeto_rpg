import type { DerivedSheet } from 'rules-engine';
import { describe, expect, it } from 'vitest';
import { spellSourceAbilities } from './spell-source-routes';

const casting = { classes: [
  {classId:'wizard',ability:'int',cantrips:[],spells:['spell'],preparedSpellIds:[]},
  {classId:'cleric',ability:'wis',cantrips:[],spells:['spell']},
],granted:[{spellId:'spell',ability:'cha',uses:'at_will',source:{name:'Gift: Star'}}],
castable:[{spellId:'spell',level:1,slots:true,ritual:true,free:'at_will',casters:[{ability:'int',ritualOnly:true},{ability:'wis'},{ability:'cha'}]}]
} as unknown as DerivedSheet['spellcasting'];
describe('exact owned reference routes',()=>{
  it('does not borrow another source ability or spell use',()=>{
    expect(spellSourceAbilities(casting,'spell','spell:class:wizard','slots')).toEqual([]);
    expect(spellSourceAbilities(casting,'spell','spell:class:wizard','ritual')).toEqual(['int']);
    expect(spellSourceAbilities(casting,'spell','spell:class:cleric','slots')).toEqual(['wis']);
    expect(spellSourceAbilities(casting,'spell','spell:class:cleric','free')).toEqual([]);
    expect(spellSourceAbilities(casting,'spell','spell:grant:Gift: Star','free')).toEqual(['cha']);
    expect(spellSourceAbilities(casting,'spell','spell:grant:Gift: Star','slots')).toEqual([]);
    expect(spellSourceAbilities(casting,'spell','spell:grant:Missing','free')).toEqual([]);
    expect(spellSourceAbilities(casting,'spell',undefined,'free')).toBeUndefined();
  });
});
