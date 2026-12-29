import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { chatAuthors } from './ChatAuthor';
import { lineExcerpt } from './ChatInline';
import { ChatMessage } from './ChatText';
import { applyProseFormat, proseShortcut } from './prose-format';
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

it('renders labeled spell facts, local conditions and explicit rolls without activating quoted or hidden examples', () => {
  const html = render('Magia: Névoa\n\nNível: 2º círculo\nDuração: 1 minuto\n\nO alvo fica Cego. Dano de fogo. **[[/gr 2d6]]{Dano}**');
  expect(html).toContain('<dt>Duração</dt>');
  expect(html).toContain('Consultar condição');
  expect(html).toContain('Rolar em segredo para o mestre');
  expect(html).toContain('data-damage="fire"');
  const hidden = render('||[[/r 1d20]]|| e `[[/r 1d8]]`');
  expect(hidden).toContain('Revelar spoiler');
  expect(hidden).not.toContain('chat-inline-roll');
  expect(hidden).not.toContain('1d20');
});

it('keeps table values inert, pads short GFM rows, and preserves malformed tables as prose', () => {
  const html = render('| d6 | Efeito |\n| --- | --- |\n| 1 | **Cura** 1d4 |\n| Linha incompleta |');
  expect(html).toContain('<table>');
  expect(html).toContain('<strong>Cura</strong>');
  expect(html).toContain('<td>Linha incompleta</td><td></td>');
  const malformed = render('| Coluna | Efeito |\n| --- |\n| 1 | Texto |');
  expect(malformed).not.toContain('<table>');
  expect(malformed).toContain('| Coluna | Efeito |');
});

it('disallows markdown links, autolinks, images and setext headings while preserving dividers', () => {
  const html = render('[clique](https://example.com) https://example.com ![alt](https://example.com/a.png)\nAlguma linha\n---');
  expect(html).not.toContain('<a ');
  expect(html).not.toContain('<img');
  expect(html).toContain('clique');
  expect(html).toContain('<hr/>');
  expect(html).not.toContain('<h5');
});

it('keeps spoilers opaque in emphasis, table cells and compact roll labels', () => {
  const html = render('**Pista ||segredo||** ~~`[[/r 1d20]]`~~\nDado | Pista\n:---: | ---:\n1 | ||segredo|| e `A|B`');
  expect(html.match(/Revelar spoiler/g)).toHaveLength(2);
  expect(html).not.toContain('segredo');
  expect(html).not.toContain('chat-inline-roll');
  expect(html).toContain('<code>A|B</code>');
  expect(html).toContain('text-align:right');
  expect(render('Item: ||segredo||\n\nDano: 1d8')).not.toContain('segredo');
});

it('rolls the complete formula and never silently drops a modifier', () => {
  const html = render('Item: Espada\n\nRaridade: Raro\nDano: 2d6 + 1d4 − 2 Cortante\nVersátil: d10 + FOR\nCargas: 2 / 3');
  expect(html.match(/class="chat-inline-roll"/g)).toHaveLength(1);
  expect(html).toContain('Espada · Dano · 2d6+1d4-2');
  expect(html).toContain('data-damage="slashing"');
  expect(html).toContain('FOR');
  const choices = render('Magia: Faísca\n\nFórmula: 2d6 / d8 + 4');
  expect(choices.match(/class="chat-inline-roll"/g)).toHaveLength(2);
  expect(choices).toContain('1d8+4');
  expect(html.match(/data-filled="true"/g)).toHaveLength(2);
  expect(html).toContain('data-filled="false"');
});

it('keeps the introduction readable and separates higher-level effects in long spell cards', () => {
  const html = render('Magia: Névoa\n\nNível: 2º círculo\nEscola: Ilusão\n\n**Efeito.** As criaturas ficam Cegas. ||' + 'segredo '.repeat(80) + '||\n\n**Em círculos superiores.** Some 1d6.');
  expect(html).toContain('<strong>Efeito.</strong>');
  expect(html).toContain('Consultar condição');
  expect(html).not.toContain('segredo');
  expect(html).toContain('Ler descrição completa');
  expect(html).toContain('<summary>Em círculos superiores</summary>');
});

it('renders fenced code blocks literally, keeps plain fast-path highlighting, and preserves underscore emphasis on excerpt', () => {
  const plain = render('Turno 12. Role 2d6 para iniciativa.');
  expect(plain).toContain('<p>Turno 12. Role <span data-rule="dice" class="rule-value">2d6</span> para iniciativa.</p>');

  const fenced = render('```\n||segredo|| [[/r 1d20]]\n```');
  expect(fenced).toContain('<pre><code>||segredo|| [[/r 1d20]]');
  expect(fenced).not.toContain('chat-inline-roll');
  expect(fenced).not.toContain('Revelar spoiler');

  const cut = lineExcerpt('Inicio __' + 'palavra '.repeat(45) + '__ fim', 60);
  expect(cut).toBe('Inicio ');
});

it('shares textarea prose formatting and shortcuts consistently', () => {
  expect(applyProseFormat('**texto**', 2, 7, 'italic')).toEqual({ value: '***texto***', start: 3, end: 8 });
  expect(applyProseFormat('- Luz\n- Nevoeiro', 0, 14, 'bullet').value).toBe('Luz\nNevoeiro');
  expect(applyProseFormat('2d6', 0, 3, 'secret-roll')).toEqual({ value: '[[/gr 2d6]]', start: 6, end: 9 });
  expect(proseShortcut({ key: 'b', code: 'KeyB', ctrlKey: true, metaKey: false, altKey: false, shiftKey: false })).toBe('bold');
  expect(proseShortcut({ key: 'x', code: 'KeyX', ctrlKey: true, metaKey: false, altKey: false, shiftKey: true })).toBe('strike');
});
