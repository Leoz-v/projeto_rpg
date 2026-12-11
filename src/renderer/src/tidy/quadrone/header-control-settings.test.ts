import { describe, expect, it } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { HeaderControlConfigurationEditor } from './applications/SettingsEditors';

describe('Quadrone header configuration application', () => {
  it('renders the native non-collapsible preferences table and bulk actions', () => {
    const markup = renderToStaticMarkup(createElement(HeaderControlConfigurationEditor, {
      target: { documentName: 'Actor', type: 'character', id: 'pc' },
      controls: [{id:'preview-test',label:'Example',icon:'fas fa-star'}],
    }));
    expect(markup).toContain('class="tidy-table sheet-preferences-table"');
    expect(markup).toContain('tidy-table-header-row unset-header-height theme-dark');
    expect(markup.indexOf('>Menu</span>')).toBeLessThan(markup.indexOf('>Cabeçalho</span>'));
    expect(markup).toContain('Mover todos para o menu');
    expect(markup).toContain('Mover todos para o cabeçalho');
    expect(markup).toContain('inert=""');
  });
  it('does not offer bulk actions without optional registered controls', () => {
    const markup = renderToStaticMarkup(createElement(HeaderControlConfigurationEditor, {
      target: { documentName: 'Actor', type: 'character' }, controls: [],
    }));
    expect(markup).not.toContain('Mover todos');
    expect(markup).not.toContain('role="table"');
  });
});
