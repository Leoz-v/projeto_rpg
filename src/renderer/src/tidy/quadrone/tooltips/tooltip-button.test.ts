import { createElement, createRef } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { TooltipButton } from './TooltipButton';

describe('Quadrone action tooltip trigger', () => {
  it('preserves the native button and action semantics without a wrapper or competing title', () => {
    const html = renderToStaticMarkup(createElement(TooltipButton, {
      type: 'button', className: 'button button-icon-only', 'aria-label': 'Fixar nos favoritos',
      'aria-pressed': false, 'aria-describedby': 'existing',
    }, '★'));
    expect(html).toMatch(/^<button .*?>★<\/button>$/);
    expect(html).toContain('aria-pressed="false"');
    expect(html).toContain('aria-describedby="existing"');
    expect(html).not.toContain('title=');
  });

  it('accepts caller-owned button refs without introducing layout wrappers', () => {
    const ref = createRef<HTMLButtonElement>();
    const html = renderToStaticMarkup(createElement(TooltipButton, { ref, 'aria-label': 'Configurar pontos de vida' }));
    expect(html).toMatch(/^<button .*?><\/button>$/);
  });

  it('exposes a distinct action hint to assistive technology', () => {
    const html = renderToStaticMarkup(createElement(TooltipButton, { 'aria-label': 'Iniciativa', title: 'Clique para rolar' }));
    expect(html).toContain('aria-describedby=');
    expect(html).toContain('hidden="" style="display:none">Clique para rolar</span>');
  });

  it('keeps disabled controls with rich references native and non-interactive', () => {
    const html = renderToStaticMarkup(createElement(TooltipButton, {
      disabled: true, title: 'Rolar perícia', referenceText: 'Modificador: +5',
    }));
    expect(html).toContain('disabled=""');
    expect(html).toContain('Modificador: +5');
    expect(html).not.toContain('role="tooltip"');
  });

  it('keeps disabled semantics and a native fallback using the explicit title', () => {
    const html = renderToStaticMarkup(createElement(TooltipButton, {
      type: 'button', disabled: true, title: 'Gastar espaço', 'aria-label': 'Gastar',
    }));
    expect(html).toContain('disabled=""');
    expect(html).toContain('title="Gastar espaço"');
    expect(html).toContain('aria-label="Gastar"');
  });
});
