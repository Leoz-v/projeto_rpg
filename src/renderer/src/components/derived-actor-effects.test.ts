import type { DerivedSheet } from 'rules-engine';
import { describe, expect, it } from 'vitest';
import { derivedActorEffects } from './derived-actor-effects';

const gnome = { kind:'species' as const,id:'gnome',name:'Gnome' };
const druid = { kind:'class' as const,id:'druid',name:'Druid' };
const feature = { source:gnome, feature:{ id:'gnomish_cunning',name:'Gnomish Cunning',description:'Gnome saves',effects:[{ type:'advantage' as const,target:'save.int' as const }] } };
const form = { source:druid, feature:{ id:'wild_shape',name:'Wild Shape',description:'Druid forms',effects:[{ type:'resource' as const,id:'wild_shape',name:'Wild Shape',max:2,recharge:'short_rest_one' as const }] } };
const sheet = { features:[feature,form], resources:[{ id:'wild_shape',name:'Wild Shape',max:2,recharge:'short_rest_one',source:{...druid,name:'Wild Shape (Druid)'} }],
  saves:{ int:{ roll:{ advantage:[{ ...gnome,name:'Gnomish Cunning (Gnome)' }] } } } } as unknown as DerivedSheet;

describe('read-only actor rule effects', () => {
  it('shows the resolved save source and real pool without creating effect intents',()=>{
    const [cunning, shape] = derivedActorEffects(sheet,{wild_shape:1});
    expect(cunning?.changes?.[0]).toMatchObject({key:'save.int',mode:'Vantagem'});
    expect(shape?.changes?.[0]?.value).toContain('1/2');
    expect(shape?.changes?.[0]?.value).toContain('descanso curto');
    expect([cunning?.action,shape?.action]).toEqual([undefined,undefined]);
  });
  it('never assigns a current bonus to an ambiguous or mismatched feature',()=>{
    expect(derivedActorEffects({...sheet,features:[feature,feature]},{})).toEqual([]);
    const projected = {...sheet,saves:{...sheet.saves,int:{...sheet.saves.int,roll:{...sheet.saves.int.roll,advantage:[gnome]}}}};
    expect(derivedActorEffects(projected,{}).map(row=>row.name)).toEqual(['Wild Shape']);
  });
});
