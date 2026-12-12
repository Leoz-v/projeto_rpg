import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { chatAuthors } from './ChatAuthor';
import { ChatMessage } from './ChatText';

const render = (text: string) => renderToStaticMarkup(createElement(ChatMessage, { text }));

describe('chat presentation', () => {
  it('keeps authors distinct across disconnects and late arrivals, even for identical names', () => {
    const player = { displayName: 'Ária Alves', role: 'player', connected: true } as const;
    const first = chatAuthors({ a: player, b: player });
    const later = chatAuthors({ a: { ...player, connected: false }, b: player, c: player });
    expect(first.get('a')?.initials).toBe('ÁA');
    expect(first.get('a')?.tone).not.toBe(first.get('b')?.tone);
    expect(first.get('b')).toEqual(later.get('b'));
    expect(later.get('c')?.tone).not.toBe(first.get('a')?.tone);
  });

  it('recognizes historical spell messages with CRLF and preserves subsequent paragraphs', () => {
    const html = render('Magia: Luz\r\n\r\nTruque · Ação\r\n\r\nCD 15\r\n\r\nSegundo parágrafo.');
    expect(html).toContain('<h3>Luz</h3>');
    expect(html).toContain('class="rule-value">CD 15');
    expect(html).toContain('<p>Segundo parágrafo.</p>');
    expect(render('Magia: posso usar?')).not.toContain('<article');
  });

  it('shows markup as text and never turns a typed outcome into an official result', () => {
    const html = render('**sucesso** <img src="x"> `*literal*` ***ambos*** 2d6+4');
    expect(html).toContain('&lt;img');
    expect(html).toContain('<code>*literal*</code>');
    expect(html).toContain('<strong><em>ambos</em></strong>');
    expect(html).toContain('class="rule-value">2d6+4');
    expect(html).not.toContain('roll-outcome');
  });
});
