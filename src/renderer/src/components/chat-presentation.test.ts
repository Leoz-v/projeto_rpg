import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { chatAuthors } from './ChatAuthor';
import { ChatMessage } from './ChatText';
import { itemDescriptionChatMessage, itemSheetChatMessage } from '../tidy/quadrone/features/item-description-chat';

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

  it('renders shared items like spell cards while retaining all description paragraphs', () => {
    const text = itemSheetChatMessage({ name: 'Kit de viagem', description: 'Old description', chatDescription:
      '**Primeira parte.**\r\n\r\n# Usos\r\n1. *Abrir*\r\n3. Rolar 2d6\r\n- ~~Descartado~~\r\n---\r\n> Fim <img src="javascript:document.body.dataset.injected=1">' });
    const html = render(text);
    expect(html).toContain('<article class="shared-rule">');
    expect(html).toContain('<h3>Kit de viagem</h3>');
    expect(html).toContain('<strong>Primeira parte.</strong>');
    expect(html).toContain('<h4>Usos</h4>');
    expect(html).toContain('<ol><li><em>Abrir</em></li><li value="3">');
    expect(html).toContain('class="rule-value">2d6');
    expect(html).toContain('<ul><li><s>Descartado</s></li></ul>');
    expect(html).toContain('<hr/>');
    expect(html).toContain('&lt;img');
    expect(html).not.toContain('<img');
    expect(html).not.toContain('Old description');
    expect(html).not.toContain('rule-source');
    expect(html).not.toContain('roll-outcome');
  });

  it('renders only unidentified item prose, never the GM name or chat override', () => {
    const text = itemSheetChatMessage({ name: 'Segredo', description: 'Mecânica secreta', chatDescription: 'Outra descrição secreta' },
      { identified: false, name: 'Anel antigo', description: '**Metal escuro.**\n\nUma pedra.' });
    const html = render(text);
    expect(html).toContain('<h3>Anel antigo</h3>');
    expect(html).toContain('<strong>Metal escuro.</strong>');
    expect(html).toContain('<p>Uma pedra.</p>');
    expect(html).not.toContain('Segredo');
    expect(html).not.toContain('secreta');
    expect(render('Item: sem contexto')).not.toContain('<article');
    expect(render('Item: Livro\n\n' + 'Muito texto. '.repeat(50))).toContain('Ler descrição completa');
  });

  it('distinguishes explicit and legacy feature sources from multi-paragraph compendium feat prose', () => {
    const featText = itemSheetChatMessage({
      name: 'Alert',
      subtype: 'feat',
      description: '**Initiative Proficiency.** When you roll Initiative, you can add your Proficiency Bonus.\n\n**Initiative Swap.** Immediately after you roll Initiative, you can swap it.',
    });
    const featHtml = render(featText);
    expect(featHtml).toContain('<h3>Alert</h3>');
    expect(featHtml).not.toContain('rule-source');
    expect(featHtml).toContain('<strong>Initiative Proficiency.</strong>');
    expect(featHtml).toContain('<strong>Initiative Swap.</strong>');

    const withSource = itemDescriptionChatMessage('Característica: Second Wind', 'Guerreiro', 'Recupere 1d10 + nível.');
    const sourceHtml = render(withSource);
    expect(sourceHtml).toContain('<div class="rule-source">Guerreiro</div>');
    expect(sourceHtml).toContain('class="rule-value">1d10');

    const legacyHtml = render('Característica: Second Wind\n\nFighter\n\nRegain 1d10 Hit Points.');
    expect(legacyHtml).toContain('<div class="rule-source">Fighter</div>');
    expect(legacyHtml).toContain('class="rule-value">1d10');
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
