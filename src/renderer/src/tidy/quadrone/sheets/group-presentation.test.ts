import { describe, expect, it } from 'vitest';
import type { TidyGroupSheetData } from '../host-api';
import { adjacentGroupPace, groupFieldText, groupPresentationUpdate } from './group-presentation';
const group:TidyGroupSheetData={id:'g',name:'Grupo',revision:2,description:'Descrição',members:[],inventory:[],currency:{pp:0,gp:0,ep:0,sp:0,cp:0},xpPool:0};
describe('group presentation contract',()=>{
  it('preserves legacy description and known zero XP without inventing summary',()=>{
    expect(groupFieldText(group,'summary')).toBe('');
    expect(groupFieldText(group,'description')).toBe('Descrição');
    expect(groupFieldText(group,'xpPool')).toBe('0');
  });
  it('only accepts valid revision-bound field edits',()=>{
    expect(groupPresentationUpdate(group,{field:'name',text:' Novo ',expectedRevision:2})).toEqual({groupId:'g',expectedRevision:2,field:'name',value:'Novo'});
    expect(groupPresentationUpdate(group,{field:'name',text:' ',expectedRevision:2})).toBeUndefined();
    expect(groupPresentationUpdate(group,{field:'description',text:'Novo',expectedRevision:1})).toBeUndefined();
    expect(groupPresentationUpdate(group,{field:'xpPool',text:'0',expectedRevision:2})?.value).toBe(0);
    expect(groupPresentationUpdate(group,{field:'xpPool',text:' 250 ',expectedRevision:2})?.value).toBe(250);
    for (const text of ['0x10','2e3','12.5','9007199254740992','\\d']) {
      expect(groupPresentationUpdate(group,{field:'xpPool',text,expectedRevision:2})).toBeUndefined();
    }
    expect(groupPresentationUpdate(group,{field:'xpPool',text:'-1',expectedRevision:2})).toBeUndefined();
    expect(groupPresentationUpdate({...group,xpPool:undefined},{field:'xpPool',text:'5',expectedRevision:2})).toBeUndefined();
  });
  it('uses only host-ordered pace keys and respects boundaries',()=>{
    const travel={currentKey:'normal',options:[{key:'slow',label:'Lento'},{key:'normal',label:'Normal'},{key:'fast',label:'Rápido'}]};
    expect(adjacentGroupPace(travel,-1)?.key).toBe('slow');
    expect(adjacentGroupPace(travel,1)?.key).toBe('fast');
    expect(adjacentGroupPace({...travel,currentKey:'slow'},-1)).toBeUndefined();
    expect(adjacentGroupPace({...travel,currentKey:'unknown'},1)).toBeUndefined();
    expect(adjacentGroupPace({...travel,options:[...travel.options,travel.options[1]!]},1)).toBeUndefined();
  });
});
