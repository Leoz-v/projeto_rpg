/// <reference types="node" />
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { SectionSelectorDialog } from './applications/Dialogs';

const render = (currentSection?: string) => renderToStaticMarkup(createElement(SectionSelectorDialog, {
  itemName: 'Sword', currentSection, availableSections: ['Tools', 'Weapons'],
  initialTheme: 'theme-light', onSelectSection: () => {}, onClose: () => {},
}));

describe('Quadrone section selector application', () => {
  it('uses the calling theme, focuses the new-section field and omits the non-native footer', () => {
    const markup = render();
    expect(markup).toContain('tidy-section-selector-application scrollable-window-content themed theme-light');
    expect(markup).toContain('autofocus=""');
    expect(markup).not.toContain('<footer');
    expect(markup).toContain('class="button button-toggle button-primary" aria-pressed="true"');
  });

  it('exposes the selected custom section to assistive technology', () => {
    const markup = render('Weapons');
    expect(markup).toContain('class="button button-toggle active" aria-pressed="true"');
    expect(markup).toContain('value="Weapons"');
  });

  it('uses the upstream default dimensions without overflowing the host viewport', () => {
    const css = readFileSync(new URL('../css/foundry-bridge.css', import.meta.url), 'utf8');
    expect(css).toContain('width: min(360px, calc(100vw - 2rem))');
    expect(css).toContain('height: min(560px, calc(100vh - 2rem))');
  });
});
