import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import { SheetProse, plainSheetProse } from './components/SheetProse';
it('renders safe presentation primitives and copies without syntax', () => {
  const value = '# Lore\n\n**Bold** and *italic*\n- First\n- Second\n1. One\n2. Two\n<img src=x onerror=x> @UUID[x]';
  const html = renderToStaticMarkup(createElement(SheetProse, { value }));
  expect(html).toContain('<h5');
  expect(html).toContain('<strong>Bold</strong>');
  expect(html).toContain('<em>italic</em>');
  expect(html).toContain('<ul><li>First</li><li>Second</li></ul>');
  expect(html).toContain('<ol><li>One</li><li>Two</li></ol>');
  expect(html).toContain('&lt;img');
  expect(html).not.toContain('<img ');
  expect(plainSheetProse(value)).toContain('Lore\n\nBold and italic\nFirst');
});
