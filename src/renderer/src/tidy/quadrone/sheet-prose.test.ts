import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import { CollapsibleSheetDescription } from './components/CollapsibleSheetDescription';
import { ItemReferenceDescription } from './components/ItemReferenceDescription';
import { formatProse } from './components/SheetProseEditor';
import { SheetProse, plainSheetProse, InlineSheetProse } from './components/SheetProse';
it('renders safe presentation primitives and copies without syntax', () => {
  const value = '# Lore\n\n**Bold** and *italic*\n- First\n- Second\n1. One\n2. Two\n\n<img src=x onerror=x> @UUID[x]';
  const html = renderToStaticMarkup(createElement(SheetProse, { value }));
  expect(html).toContain('<h4');
  expect(html).toContain('<strong>Bold</strong>');
  expect(html).toContain('<em>italic</em>');
  expect(html).toContain('<ul><li>First</li><li>Second</li></ul>');
  expect(html).toContain('<ol><li>One</li><li>Two</li></ol>');
  expect(html).toContain('&lt;img');
  expect(html).not.toContain('<img ');
  expect(plainSheetProse(value)).toContain('Lore\n\nBold and italic\nFirst');
});

it('formats selected text and selected lines without HTML', () => {
  expect(formatProse('one two', 4, 7, 'bold')).toEqual({ value:'one **two**', start:6,end:9 });
  expect(formatProse('One\nTwo', 0, 7, 'bullet').value).toBe('- One\n- Two');
  expect(formatProse('- One\n- Two', 0, 11, 'numbered').value).toBe('1. One\n2. Two');
});

it('renders richer blocks and keeps selected text formatting reversible', () => {
  const value = '## Subtítulo\n\n***Ambos*** e ~~riscado~~\n> Citação\n> Continua\n---\n4. Quatro\n6. Seis';
  const html = renderToStaticMarkup(createElement(SheetProse, {value}));
  expect(html).toContain('<h5');
  expect(html).toContain('<strong><em>Ambos</em></strong>');
  expect(html).toContain('<s>riscado</s>');
  expect(html).toContain('<blockquote>Citação');
  expect(html).toContain('<hr');
  expect(html).toContain('<li value="4">Quatro</li><li value="6">Seis</li>');
  expect(plainSheetProse(value)).toContain('Ambos e riscado\nCitação');
  expect(formatProse('**texto**',2,7,'bold').value).toBe('texto');
  expect(formatProse('One\nTwo',0,4,'quote').value).toBe('> One\nTwo');
  expect(formatProse('## Name',0,7,'paragraph').value).toBe('Name');
});

it('preserves authorized inline rolls inside rich formatting and never activates unknown markers', () => {
  const allowed = '[[/r 1d6]]{*Teste*}';
  const unknown = '[[/r 1d8]]{Outro}';
  const text = '**Dano ' + allowed + '** e ' + unknown;
  const html = renderToStaticMarkup(createElement(ItemReferenceDescription, {
    text, rollDescription: async () => null, rollMarkers: new Set([allowed]),
  }));
  expect(html).toContain('<strong>Dano ');
  expect(html).toContain('Rolar: *Teste* (1d6)');
  expect(html).not.toContain('Rolar: Outro');
  expect(html).toContain(unknown);
  const protectedText = '**Olá ' + allowed + '**';
  const range = { start: protectedText.indexOf(allowed), end: protectedText.indexOf(allowed) + allowed.length };
  expect(renderToStaticMarkup(createElement(InlineSheetProse, {value:protectedText, protectedRanges:[range]}))).toBe('<strong>Olá '+allowed+'</strong>');
});

it('keeps description actions visible when collapsed and always shows the active editor', () => {
  const section = {label:'Descrição não identificada', defaultOpen:false, children:'Texto', controls:createElement('button',null,'Copiar')};
  const closed = renderToStaticMarkup(createElement(CollapsibleSheetDescription, section));
  expect(closed).toContain('aria-expanded="false"');
  expect(closed).toContain('Copiar');
  expect(closed).not.toContain('Texto');
  const editing = renderToStaticMarkup(createElement(CollapsibleSheetDescription, {...section, editing:true}));
  expect(editing).toContain('aria-expanded="true"');
  expect(editing).toContain('Texto');
});

it('presents native spell lines as distinct paragraphs without changing the source or other prose', () => {
  const value = 'First paragraph.\n**Second paragraph.**\n- One\n- Two';
  const ordinary = renderToStaticMarkup(createElement(SheetProse, {value}));
  const spell = renderToStaticMarkup(createElement(SheetProse, {value,lineParagraphs:true}));
  expect((ordinary.match(/<p /g)??[]).length).toBe(1);
  expect((spell.match(/<p /g)??[]).length).toBe(2);
  expect(spell).toContain('<strong>Second paragraph.</strong>');
  expect(spell).toContain('<ul><li>One</li><li>Two</li></ul>');
  expect(plainSheetProse(value)).toContain('First paragraph.\nSecond paragraph.');
});

it('renders a sheet table with the same inline formatting as the description', () => {
  const source = formatProse('', 0, 0, 'table').value.replace('Texto', '**Cura**');
  const html = renderToStaticMarkup(createElement(SheetProse, {value:source}));
  expect(html).toContain('<th scope="col">Efeito</th>');
  expect(html).toContain('<td><strong>Cura</strong></td>');
  const plain = plainSheetProse(source);
  expect(plain).toContain('d6\tEfeito\n1–3\tCura');
  expect(plain).not.toContain('---');
});

it('renders fenced code, nested lists and multi-paragraph quotes, and strips links/underscores in plain text', () => {
  const source = '```\nnota_literal\n```\n\n- Pai\n  - Filho\n\n> Primeiro\n>\n> Segundo\n\n[Guia](https://example.com) _ênfase_ snake_case';
  const html = renderToStaticMarkup(createElement(SheetProse, { value: source }));
  expect(html).toContain('<pre><code>nota_literal');
  expect(html).toContain('<ul><li>Pai<ul><li>Filho</li></ul></li></ul>');
  expect(html).toContain('<blockquote><p style="white-space:pre-wrap">Primeiro</p><p style="white-space:pre-wrap">Segundo</p></blockquote>');
  expect(html).not.toContain('<a ');
  const plain = plainSheetProse(source);
  expect(plain).toContain('nota_literal');
  expect(plain).not.toContain('```');
  expect(plain).toContain('Guia ênfase snake_case');
});
