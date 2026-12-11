import { describe, expect, it } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { ChooseMultipleDialog, ChooseOneDialog, filterChoiceOptions, selectedChoiceValues } from './applications/ChoiceDialogs';

const options=[{id:'a',label:'Red',value:1},{id:'b',label:'Blue',value:2},{id:'c',label:'Red',value:3}];
describe('native selection dialogs',()=>{
  it('filters by label but resolves by unique ID in supplied order',()=>{
    expect(filterChoiceOptions(options,' RED ').map(option=>option.id)).toEqual(['a','c']);
    expect(selectedChoiceValues(options,new Set(['c','a','missing']))).toEqual([1,3]);
    expect(selectedChoiceValues([...options,{id:'a',label:'Duplicate ID',value:4}],new Set(['a','b']))).toEqual([2]);
  });
  it('renders multi-select initially checked, with native search and confirm controls',()=>{
    const markup=renderToStaticMarkup(createElement(ChooseMultipleDialog<number>,{title:'Choose',options,onChoose:()=>{},onClose:()=>{}}));
    expect(markup).toContain('dialog-content-container choose-multiple flexcol');
    expect(markup).toContain('select-all-toggle checkbox');
    expect(markup.match(/checked=""/g)).toHaveLength(4);
    expect(markup).toContain('Confirmar');
    expect(markup).toContain('clearable-input');
  });
  it('does not offer confirmation for an empty selection',()=>{
    const markup=renderToStaticMarkup(createElement(ChooseMultipleDialog<number>,{title:'Choose',options:[],onChoose:()=>{},onClose:()=>{}}));
    expect(markup).toMatch(/<button[^>]*class="button button-primary"[^>]*disabled=""/);
  });
  it('renders immediate option buttons without an extra confirmation footer',()=>{
    const markup=renderToStaticMarkup(createElement(ChooseOneDialog<number>,{title:'Choose',options,onChoose:()=>{},onClose:()=>{}}));
    expect(markup).not.toContain('<footer');
    expect(markup).not.toContain('Confirmar');
    expect(markup).toContain('Blue');
  });
});
