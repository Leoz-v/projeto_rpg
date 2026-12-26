import type { DerivedSheet, SheetFeatureUse } from 'rules-engine';
import { describe, expect, it } from 'vitest';
import type { SessionCharacter, SessionState } from '../../../shared/protocol';
import { featureActivityAvailable, spellRowAvailable, waysToCast, waysToCastFromSource, wildShapeAvailable } from './sheet-availability';

const character = { id:'aria', name:'Aria', adjustments:[], form:null, spellSlotsSpent:{byLevel:{1:0},pact:0}, resourcesSpent:{},
  deathSaves:{dead:false}, conditions:{active:[]}, marks:{}, inventory:{items:[]} } as unknown as SessionCharacter;
const state = { rest:null, combat:null, tokens:{} } as unknown as SessionState;
const druid = {classId:'druid',ability:'wis',preparedSpellIds:['entangle'],cantrips:['guidance'],spells:['entangle','detect_magic']};
const wizard = {classId:'wizard',ability:'int',preparedSpellIds:[],cantrips:[],spells:['detect_magic']};
const magic = (id:string, level:number, more:object) => ({spellId:id,level,slots:false,ritual:false,casters:[{ability:'wis'}],...more});
const sheet = { spellcasting:{canCast:true,classes:[druid,wizard], slots:[2], granted:[],castable:[
  magic('entangle',1,{slots:true}), magic('guidance',0,{free:'cantrip'}), magic('detect_magic',1,{ritual:true,casters:[{ability:'int',ritualOnly:true}]}),
]}, metamagic:{options:[]}, resources:[{id:'wild_shape',max:2}], knownForms:[{id:'wolf'}], featureUses:[] } as unknown as DerivedSheet;
const exhausted = {...character,spellSlotsSpent:{byLevel:{1:2},pact:0},resourcesSpent:{wild_shape:2}};
const use = {id:'aid',name:"Land's Aid", parts:[], cost:{resourceId:'wild_shape',amount:1}} as unknown as SheetFeatureUse;

describe('live availability for the Tidy Host bridge',()=>{
  it('never borrows a Wizard ritual route for the unprepared Druid row',()=>{
    expect(spellRowAvailable(sheet,exhausted,{id:'detect_magic',sourceKey:'spell:class:wizard'})).toBe(true);
    expect(spellRowAvailable(sheet,exhausted,{id:'detect_magic',sourceKey:'spell:class:druid'})).toBe(false);
    expect(spellRowAvailable(sheet,exhausted,{id:'guidance',sourceKey:'spell:class:druid'})).toBe(true);
    expect(waysToCast(sheet,{...character,form:{spells:false} as SessionCharacter['form']},'guidance')).toEqual([]);
    expect(spellRowAvailable(sheet,character,{id:'entangle',sourceKey:'spell:class:druid'})).toBe(true);
    expect(spellRowAvailable(sheet,exhausted,{id:'entangle',sourceKey:'spell:class:druid'})).toBe(false);
    expect(waysToCast({...sheet,spellcasting:{...sheet.spellcasting,pactSlots:{level:2,count:1}}}, exhausted, 'entangle').map(way=>way.key)).toEqual(['pact']);
  });
  it('keeps the available free and slot routes with their exact source, including a mixed grant',()=>{
    const mixed = {...sheet,spellcasting:{...sheet.spellcasting,
      granted:[{spellId:'entangle',ability:'cha' as const,saveDc:12,attackBonus:4,uses:'at_will' as const,source:{name:'Gift: Moon',id:'gift',kind:'feat' as const}}],
      castable:[{spellId:'entangle',level:1,slots:true,ritual:false,free:'at_will' as const,concentration:true,casters:[{ability:'wis' as const},{ability:'cha' as const}]} as DerivedSheet['spellcasting']['castable'][number]],
    }};
    expect(waysToCastFromSource(mixed,character,'entangle','spell:class:druid').map(w=>w.key)).toEqual(['slot-1']);
    expect(waysToCastFromSource(mixed,character,'entangle','spell:grant:Gift: Moon').map(w=>w.key)).toEqual(['free']);
    expect(waysToCastFromSource(mixed,exhausted,'entangle','spell:class:druid')).toEqual([]);
    expect(waysToCastFromSource(mixed,exhausted,'entangle','spell:grant:Gift: Moon').map(w=>w.key)).toEqual(['free']);
  });
  it('uses current resource balances, rest membership, and the real Wild Shape pool',()=>{
    const featureSheet = {...sheet,featureUses:[use]};
    expect(featureActivityAvailable(featureSheet,character,state,'aid')).toBe(true);
    expect(featureActivityAvailable(featureSheet,exhausted,state,'aid')).toBe(false);
    expect(featureActivityAvailable({...sheet,featureUses:[{...use,during:'short_rest'}]},character,state,'aid')).toBe(false);
    expect(wildShapeAvailable(sheet,character)).toBe(true);
    expect(wildShapeAvailable(sheet,exhausted)).toBe(false);
  });
  it('excludes spells missing required consumables and respects Subtle Spell exemptions', () => {
    const details = (available: number, consumed = true, costGp = 0) => ({
      entangle: { materialSupplies: [{ itemId: 'candle', label: 'Vela', quantity: 2, available, costGp, consumed }] },
    }) as unknown as Parameters<typeof spellRowAvailable>[3];
    expect(spellRowAvailable(sheet, character, { id: 'entangle', sourceKey: 'spell:class:druid' }, details(0))).toBe(false);
    expect(spellRowAvailable(sheet, character, { id: 'entangle', sourceKey: 'spell:class:druid' }, details(1))).toBe(false);
    expect(spellRowAvailable(sheet, character, { id: 'entangle', sourceKey: 'spell:class:druid' }, details(2))).toBe(true);
    const subtleSheet = {
      ...sheet,
      metamagic: { options: [{ option: 'subtle', resourceId: 'sorcery_points', cost: 1 }] },
      resources: [...sheet.resources, { id: 'sorcery_points', max: 2 }],
    } as unknown as DerivedSheet;
    // Subtle Spell cannot waive consumed or costly components, only ordinary non-costly/non-consumed ones.
    expect(spellRowAvailable(subtleSheet, character, { id: 'entangle', sourceKey: 'spell:class:druid' }, details(0, true, 0))).toBe(false);
    expect(spellRowAvailable(subtleSheet, character, { id: 'entangle', sourceKey: 'spell:class:druid' }, details(0, false, 50))).toBe(false);
    expect(spellRowAvailable(subtleSheet, character, { id: 'entangle', sourceKey: 'spell:class:druid' }, details(0, false, 0))).toBe(true);
  });
});
