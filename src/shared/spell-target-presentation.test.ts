import { describe,expect,it } from 'vitest';
import { SpellPartSchema } from 'rules-engine/schemas';
import { spellTargetParts,spellAreaDescription,spellTargetText } from './spell-target-presentation';
describe('spell target presentation',()=>{
  it('distinguishes attack slots, direct damage, target caps, weapon attacks and movement',()=>{
    const parts=[
      {kind:'attack',attackKind:'ranged',count:{base:2,perSlot:1}},
      {kind:'damage',damage:[{dice:'1d4',type:'force'}]},
      {kind:'save',ability:'dex',onSuccess:'half'},
      {kind:'weapon_attack',damageType:'radiant',count:{base:2}},
      {kind:'teleport',subject:'self',distanceFeet:30,requiresSight:true,requiresUnoccupiedSpace:true},
    ].map(value=>SpellPartSchema.parse(value));
    expect(spellTargetParts(parts).map(row=>spellTargetText(row.mode,row.base))).toEqual(['2 ataques','1 aplicação de dano','Alvos definidos na conjuração','1 alvo (ataque com arma)','O próprio conjurador']);
    expect(spellTargetParts(parts)[0]?.perSlot).toBe(1);
  });
  it('includes count and origin only when the native area defines them',()=>{
    expect(spellAreaDescription({shape:'cylinder',radius:10,height:30,count:2})).toBe('2 × Cilindro: 10 ft de raio × 30 ft de altura');
    expect(spellAreaDescription({shape:'cube',size:15,origin:'self'})).toBe('Cubo: 15 ft de lado · Conjurador');
    expect(spellAreaDescription(undefined)).toBeUndefined();
  });
});
