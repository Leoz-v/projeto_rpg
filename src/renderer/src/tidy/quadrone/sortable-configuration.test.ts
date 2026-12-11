import { describe, expect, it } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { SortableConfigurationList } from './components/SortableConfigurationList';
describe('shared sortable configuration', () => {
  const rows = [{id:'a',title:'A',show:false},{id:'b',title:'B',show:true}];
  it('uses independent focusable labels and native visibility toggles', () => {
    const markup = renderToStaticMarkup(createElement(SortableConfigurationList,{rows,label:'Sections',onReorder:()=>{},onToggle:()=>{}}));
    expect(markup).toContain('marked-as-hidden');
    expect(markup).toContain('field-toggle');
    expect(markup).toContain('Alt+ArrowUp');
    expect(markup).toContain('data-section-key="a"');
    expect(markup).not.toContain('role="option"');
  });
  it('omits visibility toggles for action ordering', () => {
    const markup = renderToStaticMarkup(createElement(SortableConfigurationList,{rows,label:'Actions',onReorder:()=>{}}));
    expect(markup).not.toContain('field-toggle');
    expect(markup).not.toContain('marked-as-hidden');
  });
});
