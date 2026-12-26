import { describe, it, expect } from 'vitest';
import type { TidyCharacterContext } from '../types';
import { spellItemReference, featureItemReference, canConfigureItemReference, refreshSpellReference, canCastSpellReference } from './character-item-reference';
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


it('refreshes the exact class source and refuses to substitute a remaining grant',()=>{
  const initial = {...ctx, sheetView:{...ctx.sheetView,names:{entangle:'Entangle',druid:'Druid'}}, sheet:{...ctx.sheet,spellcasting:{
    ...ctx.sheet.spellcasting,classes:[{classId:'druid',spells:['entangle'],cantrips:[],preparedSpellIds:[],saveDc:{total:15}}],granted:[],castable:[],concentration:[],
  }}} as unknown as TidyCharacterContext;
  const old = spellItemReference(initial,{...row,sourceKey:'spell:class:druid:1'});
  const changed={...initial,sheetView:{...initial.sheetView,spellDetails:{entangle:{...initial.sheetView.spellDetails?.entangle,image:'vtt-asset://new',school:'illusion'}}},sheet:{...initial.sheet,spellcasting:{...initial.sheet.spellcasting,classes:[{...initial.sheet.spellcasting.classes[0]!,preparedSpellIds:['entangle']}]}}};
  expect(refreshSpellReference(changed,old)).toMatchObject({image:'vtt-asset://new',details:{school:'illusion'},spellHeader:{preparation:true},reference:{spellIdentity:{id:'entangle',sourceKey:'spell:class:druid'}}});
  const lost={...changed,sheet:{...changed.sheet,spellcasting:{...changed.sheet.spellcasting,classes:[],granted:[{spellId:'entangle',source:{name:'Grant'},uses:'at_will' as const}]}}};
  expect(refreshSpellReference(lost,old)).toBeNull();
});

it('uses actual pact pool for a pact class and limited resources only for the matching grant',()=>{
  const configured = {...ctx,character:{...ctx.character,spellSlotsSpent:{pact:1,byLevel:{}},resourcesSpent:{spell_entangle:1}},
    sheetView:{...ctx.sheetView,pactClassIds:['druid'],names:{entangle:'Entangle',druid:'Druid'}},sheet:{...ctx.sheet,spellcasting:{...ctx.sheet.spellcasting,pactSlots:{count:2,level:3},granted:[{spellId:'entangle',source:{name:'Gift',kind:'item',id:'gift'},uses:{slots:false}}]},resources:[{id:'spell_entangle',max:3,recharge:'long_rest'}]}} as unknown as TidyCharacterContext;
  expect(spellItemReference(configured,row).spellHeader).toMatchObject({method:'pact',pactCircle:3,uses:{available:1,max:2}});
  expect(spellItemReference(configured,{...row,sourceKey:'spell:grant:Gift',sourceLabel:'Gift'}).spellHeader).toMatchObject({method:'limited',sourceItem:'Gift',uses:{available:2,max:3,recovery:'Descanso longo'}});
  expect(spellItemReference(configured,{...row,sourceKey:'spell:grant:Other',sourceLabel:'Other'}).spellHeader?.uses).toBeUndefined();
  const gift=spellItemReference(configured,{...row,sourceKey:'spell:grant:Gift',sourceLabel:'Gift'});
  const replaced={...configured,sheet:{...configured.sheet,spellcasting:{...configured.sheet.spellcasting,castable:[],concentration:[],classes:[],granted:[{spellId:'entangle',source:{name:'Gift',kind:'feat',id:'different'},uses:'at_will' as const}]}}};
  expect(refreshSpellReference(replaced,gift)).toBeNull();
});

it('casts only from an eligible live source and never from an unprepared druid reference',()=>{
  const live={...ctx,canEdit:true,slots:{castSpellForm:()=>null},sheetView:{...ctx.sheetView,names:{entangle:'Entangle',druid:'Druid'}},sheet:{...ctx.sheet,spellcasting:{
    ...ctx.sheet.spellcasting,classes:[{classId:'druid',spells:['entangle'],cantrips:[],preparedSpellIds:['entangle'],saveDc:{total:15}}],granted:[],castable:[{spellId:'entangle',level:1}],concentration:[],canCast:true,
  }}} as unknown as TidyCharacterContext;
  const reference=spellItemReference(live,row);
  expect(canCastSpellReference(live,reference)).toBe(true);
  expect(canCastSpellReference({...live,canEdit:false},reference)).toBe(false);
  const unprepared={...live,sheet:{...live.sheet,spellcasting:{...live.sheet.spellcasting,classes:[{...live.sheet.spellcasting.classes[0]!,preparedSpellIds:[]}]}}};
  expect(canCastSpellReference(unprepared,reference)).toBe(false);
  const removed={...live,sheet:{...live.sheet,spellcasting:{...live.sheet.spellcasting,classes:[]}}};
  expect(canCastSpellReference(removed,reference)).toBe(false);
});

it('uses the actual spell declarations for the owned reference Effects tab', () => {
  const updated = { ...ctx, sheetView: { ...ctx.sheetView, spellDetails: { entangle: {
    ...ctx.sheetView.spellDetails?.entangle, definition: { id: 'entangle', name: 'Entangle', level: 1, duration: '1 minute', resolution: [{ kind: 'condition', conditions: ['restrained'] }] },
  } } } } as unknown as TidyCharacterContext;
  const effects = spellItemReference(updated, row).effects;
  expect(effects).toMatchObject([{ name: 'Impedido', declarationCategory: 'condition' }]);
  expect(effects?.[0]?.configuration).toBeUndefined();
});
