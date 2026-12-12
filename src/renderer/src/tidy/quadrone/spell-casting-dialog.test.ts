import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { InlineSpellCasting } from './components/InlineSpellCasting';

describe('Quadrone casting window', () => {
  it('uses the actor theme and the shared dialog frame without a duplicate footer', () => {
    const markup = renderToStaticMarkup(createElement(InlineSpellCasting, {
      spellName: 'Fire Bolt', theme: 'theme-light', onClose: () => {},
      children: () => createElement('footer', { className: 'button-bar spell-cast-footer' }, 'Conjurar'),
    }));
    expect(markup).toContain('spell-casting-dialog themed theme-light');
    expect(markup).toContain('role="dialog"');
    expect(markup).toContain('aria-label="Fire Bolt"');
    expect(markup).toContain('data-tidy-sheet-part="spell-casting-row"');
    expect(markup.match(/<footer/g)).toHaveLength(1);
  });

  it('supports a general spell picker without a preselected spell', () => {
    const markup = renderToStaticMarkup(createElement(InlineSpellCasting, {
      theme: 'theme-dark', onClose: () => {}, children: () => 'Escolher magia',
    }));
    expect(markup).toContain('theme-dark');
    expect(markup).toContain('aria-label="Conjurar magia"');
    expect(markup).toContain('Escolher magia');
  });
});
