import { describe, expect, it } from 'vitest';
import { makeSheetThemeExport, parseSheetThemeChoices, sheetThemePresetChoices } from './theme/sheet-theme-workflows';

describe('sheet theme selection and portability',()=>{
  const red=makeSheetThemeExport('Red',{accentColor:'#ff0000'},'same');
  const blue=makeSheetThemeExport('Blue',{accentColor:'#0000ff'},'same');
  it('offers individual bundle entries even if source identities collide',()=>{
    const options=parseSheetThemeChoices(JSON.stringify([{version:3,...red},{version:3,...blue}]),'themes.tidy5e-themes');
    expect(options.map(option=>option.id)).toEqual(['0','1']);
    expect(options.map(option=>option.value.settings.accentColor)).toEqual(['#ff0000','#0000ff']);
  });
  it('supports single themes and rejects invalid files',()=>{
    expect(parseSheetThemeChoices(JSON.stringify({version:3,...red}),'red.tidy5e-theme')).toHaveLength(1);
    expect(parseSheetThemeChoices('not json','broken')).toEqual([]);
  });
  it('sorts presets from only the supplied library',()=>{
    expect(sheetThemePresetChoices({red:{...red,id:'r'},blue:{...blue,id:'b'}}).map(option=>option.id)).toEqual(['b','r']);
  });
  it('exports explicit overrides without carrying world defaults or filters',()=>{
    expect(makeSheetThemeExport('Sheet',{accentColor:'#123456'},'new')).toEqual({id:'new',name:'Sheet',sort:0,filterMode:'basic',isWorldDefault:false,settings:{accentColor:'#123456'}});
  });
});
