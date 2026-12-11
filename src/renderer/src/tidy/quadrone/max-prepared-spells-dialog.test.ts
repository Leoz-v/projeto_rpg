/// <reference types="node" />
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MaxPreparedSpellsDialog } from './applications/Dialogs';

const render = (examples?: readonly { label: string; value: string }[]) =>
  renderToStaticMarkup(createElement(MaxPreparedSpellsDialog, {
    className: 'Wizard',
    currentFormula: '3',
    examples,
    onSave: async () => ({ ok: true as const }),
    onClose: () => {},
  }));

describe('maximum prepared spells application', () => {
  it('renders the native field and explicit save control without inventing examples or derived values', () => {
    const markup = render();
    expect(markup).toContain('class="form-group"');
    expect(markup).toContain('class="form-fields"');
    expect(markup).toContain('placeholder="0"');
    expect(markup).toContain('value="3"');
    expect(markup).toContain('Salvar alterações');
    expect(markup).not.toContain('sample-formulas');
    expect(markup).not.toContain('Valor calculado');
    expect(markup).not.toContain('<footer');
  });

  it('only displays examples supplied by the caller', () => {
    const markup = render([{ label: 'Fixed value', value: '5' }]);
    expect(markup).toContain('sample-formulas');
    expect(markup).toContain('Fixed value');
    expect(markup).not.toContain('@classes');
  });

  it('uses the upstream application width bounded by the viewport', () => {
    expect(readFileSync(new URL('../css/foundry-bridge.css', import.meta.url), 'utf8'))
      .toContain('width: min(500px, calc(100vw - 2rem))');
  });
});
