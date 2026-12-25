import { describe, it, expect } from 'vitest';
import type { TidyCharacterContext } from '../types';
import { spellItemReference, featureItemReference, canConfigureItemReference } from './character-item-reference';
import type { SpellbookRow } from '../spellbook';

const row: SpellbookRow = { id: 'entangle', name:'Entangle', level:1, concentration:true, ritual:false, castable:false, prepared:false,
  sourceKey:'spell:class:druid', sourceLabel:'Druid' };
const source = { id:'circle_of_the_land', name:'Circle of the Land', kind:'subclass' };
const ctx = {
  character:{id:'aria', resourcesSpent:{wild_shape:1}},
  sheetView:{spellDetails:{entangle:{body:'Plain description', school:'conjuration', level:1, classNames:['Druid','Ranger'], castingTime:'Action', range:'90 ft', components:'V, S',
    duration:'Concentration, up to 1 minute', target:'Cube', resolutions:[{kind:'save',saveAbility:'str'}]}}, details:{entangle:'Condensed description'}},
  sheet:{spellcasting:{classes:[{classId:'druid',saveDc:{total:15}},{classId:'wizard',saveDc:{total:17}}]},
    resources:[{id:'wild_shape',name:'Wild Shape',max:2,recharge:'short_rest_one'}],
    featureUses:[{id:'aid',originFeatureId:'lands_aid',name:"Land’s Aid",source,cost:{resourceId:'wild_shape',amount:1},action:'Ação'}]},
} as unknown as TidyCharacterContext;
describe('standalone character references',()=>{
  it('keeps preparation source and save DC separate from other spell grants',()=>{
    const result = spellItemReference(ctx,row,'1º círculo');
    expect(result.reference?.preparation).toBe('Não preparada');
    expect(result.description).toBe('Plain description');
    expect(result.details).toMatchObject({ level: 1, school:'conjuration', classes: 'Druid, Ranger' });
    expect(result.reference?.sidebar.flatMap(g=>g.rows).map(r=>r.value)).toContain('CD 15 · Força');
    expect(result.reference?.sidebar.flatMap(g=>g.rows).map(r=>r.value)).toContain('V, S');
    const grant = spellItemReference(ctx,{...row,sourceKey:'spell:grant:wizard',prepared:undefined});
    expect(grant.reference?.preparation).toBeUndefined();
    expect(grant.activities?.[0]?.save).toBe('Força');
  });
  it('includes actual Feature activities and balances only for the matching origin',()=>{
    const entry = {source,feature:{id:'lands_aid',name:"Land’s Aid",description:'Existing definition'}};
    expect(featureItemReference(ctx,entry).activities?.map(row=>row.id)).toEqual(['aid']);
    expect(featureItemReference(ctx,entry).reference?.sidebar[0]?.rows.find(r=>r.label==='Usos')?.value).toBe('1/2');
    expect(featureItemReference(ctx,{...entry,source:{...source,kind:'class'}}).activities).toEqual([]);
  });
});

it('offers edit controls only for a current character-owned reference',()=>{
  const feature = {source,feature:{id:'lands_aid',name:"Land’s Aid",description:'Existing definition'}};
  const owned = {...ctx, canEdit:true, sheet:{...ctx.sheet, features:[feature]}};
  const reference = featureItemReference(owned,feature);
  expect(canConfigureItemReference(owned,reference)).toBe(true);
  expect(canConfigureItemReference({...owned,canEdit:false},reference)).toBe(false);
  expect(canConfigureItemReference({...owned,sheet:{...owned.sheet,features:[]}},reference)).toBe(false);
  expect(canConfigureItemReference({...owned,sheet:{...owned.sheet,features:[feature,feature]}},reference)).toBe(false);
});
