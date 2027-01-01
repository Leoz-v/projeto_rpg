import type { VttApi } from '../src/shared/ipc';
import type { Intent } from '../src/shared/protocol';
import { captureStep, chat, confirm, expect, say, test } from './support/app';
import { createMap, placeMonster, tokenOf } from './support/map';

test('shared rules, player signatures and formatted messages survive the trip to the other client', async ({ table: { gm, player } }) => {
  await gm.page.setViewportSize({ width: 1600, height: 900 });
  await player.page.setViewportSize({ width: 1920, height: 1080 });
  await say(gm, 'A ponte está cedendo. **O que vocês fazem?**');
  const box = chat(player).getByLabel('Mensagem');
  await box.fill('Segundo fôlego');
  await box.selectText();
  await chat(player).getByRole('button', { name: 'Negrito' }).click();
  await expect(box).toHaveValue('**Segundo fôlego**');
  await box.press('Control+b');
  await expect(box).toHaveValue('Segundo fôlego');
  await box.press('Control+b');
  await box.press('Enter');
  await expect(chat(gm).locator('.chat-text strong').last()).toHaveText('Segundo fôlego');
  await say(player, 'Característica: Second Wind\n\nFighter\n\nAs a Bonus Action, you can regain Hit Points equal to 1d10 plus your Fighter level.');
  for (const person of [gm, player]) {
    const log = chat(person);
    const authors = log.locator('.chat-author');
    await expect(authors).toHaveCount(3);
    await expect(authors.first()).toHaveAttribute('data-tone', 'gm');
    await expect(authors.nth(1)).toHaveAttribute('data-tone', '0');
    await expect(authors.last()).toHaveAttribute('data-tone', '0');
    await expect(log.locator('.shared-rule h3')).toHaveText('Second Wind');
    await expect(log.locator('.rule-source')).toHaveText('Fighter');
    await expect(log.locator('.rule-value')).toHaveText('1d10');
  }
  await say(gm, 'Magia: Acid Splash\n\nTruque · Action · 60 feet · V, S\n\nEach creature must make a Dexterity saving throw or take 1d6 Acid damage.\nCantrip Upgrade. The damage increases by 1d6.');
  await expect(chat(player).locator('.shared-rule strong')).toHaveText('Cantrip Upgrade.');
  await say(gm, 'Item: Kit de viagem\n\n**Primeira parte.**\n\n# Usos\n1. *Abrir*\n2. Rolar 2d6\n- ~~Descartado~~');
  for (const person of [gm, player]) {
    const item = chat(person).locator('.shared-rule').filter({ has: person.page.getByRole('heading', { name: 'Kit de viagem', exact: true }) });
    await expect(item.locator('.rule-kind')).toHaveText('Item');
    await expect(item.locator('.rules-text p strong')).toHaveText('Primeira parte.');
    await expect(item.locator('h4')).toHaveText('Usos');
    await expect(item.locator('ol li em')).toHaveText('Abrir');
    await expect(item.locator('.rule-value')).toHaveText('2d6');
    await expect(item.locator('ul li s')).toHaveText('Descartado');
    await expect(item.locator('.rule-source')).toHaveCount(0);
  }
  await say(player, '> Eu seguro a corda!\n- *Ana*\n- <img src="user">');
  await expect(chat(gm).locator('.entry.message > .chat-text blockquote')).toHaveText('Eu seguro a corda!');
  await expect(chat(gm).locator('.entry.message > .chat-text li em')).toHaveText('Ana');
  await expect(chat(gm).locator('.entry.message > .chat-text li').last()).toHaveText('<img src="user">');
  await expect(chat(gm).locator('.chat-text img')).toHaveCount(0);
  await box.fill('Luz\nNevoeiro');
  await box.selectText();
  await chat(player).getByRole('button', { name: 'Lista', exact: true }).click();
  await expect(box).toHaveValue('- Luz\n- Nevoeiro');
  await chat(player).getByRole('button', { name: 'Lista', exact: true }).click();
  await expect(box).toHaveValue('Luz\nNevoeiro');
  await box.press('Control+Shift+7');
  await expect(box).toHaveValue('1. Luz\n2. Nevoeiro');
  await box.press('Control+Shift+8');
  await expect(box).toHaveValue('- Luz\n- Nevoeiro');
  await chat(player).getByRole('button', { name: 'Mais opções de formatação' }).click();
  await chat(player).getByText('Tabela', {exact: true}).click();
  await expect(box).toHaveValue(/^\| d6 .*\n[^]*- Luz\n- Nevoeiro$/u);
});

test('any die from 1 to 100 sides rolls from the quick field and the formula', async ({ table: { gm, player } }) => {
  const tray = chat(player).getByRole('group', { name: 'Rolagem rápida' });
  const sides = tray.getByLabel('Lados do dado, de 1 a 100');
  await sides.fill('101');
  await expect(sides).toHaveAttribute('aria-invalid', 'true');
  await expect(tray.getByRole('button', { name: 'Digite de 1 a 100 lados' })).toBeDisabled();
  await sides.fill('37');
  await captureStep(player.page, 'dado-livre.png');
  await tray.getByRole('button', { name: 'Rolar d37 em público' }).click();
  await expect(chat(gm).locator('.log')).toContainText('1d37');
  // O campo não empurra o botão de visibilidade para fora do painel.
  await tray.getByRole('button', { name: 'Pública' }).click();
  const secret = tray.getByRole('button', { name: 'Secreta' });
  expect(await secret.evaluate((node) => node.getBoundingClientRect().right <= window.innerWidth)).toBe(true);
  await captureStep(player.page, 'dado-livre-secreta.png');
  await secret.click();
  await sides.fill('7');
  await sides.press('Enter');
  await expect(chat(gm).locator('.log')).toContainText('1d7');
  await say(player, '/r 2d13+1d20+1');
  await expect(chat(gm).locator('.log')).toContainText('2d13+1d20+1');
  await captureStep(gm.page, 'dado-livre-chat.png');
});

test('roll details stay aligned at every width of the chat column', async ({ hostedTable: { gm } }) => {
  await gm.page.setViewportSize({ width: 1600, height: 1000 });
  await createMap(gm, 'Ninho');
  await placeMonster(gm, 'Adult Black Dragon', { name: 'Adult Black Dragon 1' });
  await placeMonster(gm, 'Air Elemental', { name: 'Air Elemental 1' });
  const [dragon, target] = [await tokenOf(gm, 'Adult Black Dragon 1'), await tokenOf(gm, 'Air Elemental 1')];
  if (!dragon || !target) throw new Error('Token ausente');
  const send = (intent: Intent) => gm.page.evaluate(request => (window as unknown as { vtt: VttApi }).vtt.sendIntent(request), intent);
  const feed = chat(gm);
  const attacks = feed.locator('.entry.attack');
  // O dragão tem +11: poucas tentativas bastam para um acerto com os dois tipos de dano.
  await expect(async () => {
    expect(await send({ kind: 'attack.make', data: { attacker: { tokenId: dragon.id, actionId: 'rend' }, targetTokenId: target.id, visibility: 'public' } })).toMatchObject({ ok: true });
    await expect(attacks.filter({ has: gm.page.locator('.damage-groups') }).first()).toBeAttached({ timeout: 1_500 });
  }).toPass();
  expect(await send({ kind: 'save.force', data: {
    source: { custom: { name: 'Sopro ácido', ability: 'dex', dc: 40, damage: [{ dice: '12d8', type: 'acid' }, { dice: '2d6+6', type: 'slashing' }], onSuccess: 'half' } },
    targetTokenIds: [dragon.id, target.id], visibility: 'public',
  } })).toMatchObject({ ok: true, value: { status: 'applied' } });
  await expect(feed.locator('.save-results .damage-total')).toHaveCount(2);

  // A menor largura, uma do meio e a maior que o divisor permite.
  for (const width of [308, 400, 540]) {
    await gm.page.locator('.table').evaluate((node, px) => { node.style.setProperty('--activity', `${String(px)}px`); }, width);
    await feed.locator('.log').evaluate((node) => { node.scrollTop = node.scrollHeight; });
    await captureStep(gm.page.locator('.feed'), `rolagens-${String(width)}.png`);
    await captureStep(attacks.filter({ has: gm.page.locator('.damage-groups') }).first(), `ataque-${String(width)}.png`);
    const cards = await feed.locator('.entry.roll').evaluateAll(nodes => nodes.map(card => {
      const edge = (node: Element) => Math.round(node.getBoundingClientRect().right);
      const box = card.getBoundingClientRect();
      return {
        rights: [...card.querySelectorAll('.total, .damage-kind')].map(edge),
        overflow: [...card.querySelectorAll('*')].some(node => node.getBoundingClientRect().right > box.right + 1),
      };
    }));
    expect(cards.length).toBeGreaterThan(1);
    for (const { rights, overflow } of cards) {
      expect(overflow).toBe(false);
      // Totais e subtotais terminam todos na mesma margem.
      expect(Math.max(...rights) - Math.min(...rights)).toBeLessThanOrEqual(1);
    }
  }
});

test('resolved saves show opposite outcomes, manual dice stay neutral', async ({ table: { gm, player } }) => {
  await gm.page.setViewportSize({ width: 1600, height: 900 });
  await player.page.setViewportSize({ width: 1920, height: 1080 });
  await createMap(gm, 'Ponte de pedra');
  await placeMonster(gm, 'Wolf', { name: 'Lobo' });
  const target = await tokenOf(gm, 'Lobo');
  if (!target) throw new Error('Token ausente');
  await say(player, 'Vou tentar imobilizar o **lobo**.');
  await say(player, '/r 1d20+3 Atletismo');
  for (const dc of [1, 40]) {
    const intent: Intent = {
      kind: 'save.force',
      data: {
        source: { custom: { name: dc === 1 ? 'Teia' : 'Vinhas', ability: 'dex', dc, damage: [], onSuccess: 'none', conditions: ['restrained'] } },
        targetTokenIds: [target.id], visibility: 'public',
      },
    };
    const result = await gm.page.evaluate(request => (window as unknown as { vtt: VttApi }).vtt.sendIntent(request), intent);
    expect(result).toMatchObject({ ok: true, value: { status: 'applied' } });
  }
  const feed = chat(gm);
  await expect(feed.locator('.manual .roll-outcome')).toHaveCount(0);
  await expect(feed.locator('.save-results .hit-tag')).toHaveText('sucesso');
  await expect(feed.locator('.save-results .miss-tag')).toHaveText('falha');
  await expect(feed.locator('.save-results .total').first()).toHaveCSS('color', 'rgb(119, 213, 174)');
  await expect(feed.locator('.save-results .total').last()).toHaveCSS('color', 'rgb(255, 147, 134)');
});

test('reading a long description keeps the scroll position until the reader catches up', async ({ table: { gm, player } }) => {
  await player.page.setViewportSize({ width: 1600, height: 900 });
  const log = chat(player).locator('.log');
  await say(gm, 'Característica: Passo da bruma\n\nViajante\n\n' + 'Enquanto você estiver na névoa, faça um teste de Percepção.\n'.repeat(20));
  await chat(player).getByRole('button', { name: 'Ler descrição completa' }).click();
  await expect(chat(player).getByRole('button', { name: 'Recolher descrição' })).toBeVisible();
  await log.evaluate((element) => { element.scrollTop = 160; });
  await expect.poll(() => log.evaluate((element) => element.scrollTop)).toBe(160);
  await say(gm, 'A passagem se abriu.');
  const jump = chat(player).getByRole('button', { name: 'Novas mensagens' });
  await expect(jump).toBeVisible();
  expect(await log.evaluate((element) => element.scrollTop)).toBe(160);
  await jump.click();
  await expect(jump).toHaveCount(0);
  await expect(chat(player).getByText('A passagem se abriu.')).toBeInViewport();
});

test('older pages preserve the reading position and only the GM can clear the shared log', async ({ table: { gm, player } }) => {
  for (const person of [gm, player]) await person.page.setViewportSize({ width: 1600, height: 900 });
  await gm.page.evaluate(async () => {
    const api = (window as unknown as { vtt: VttApi }).vtt;
    for (let i = 0; i < 414; i++) {
      const result = await api.sendIntent({ kind: 'chat.message', data: { text: `Turno ${i}. ` + 'A ponte está cedendo. '.repeat(i % 6 + 1) } });
      if (!result.ok || result.value.status !== 'applied') throw new Error('Mensagem recusada');
    }
  });
  const feed = chat(player);
  const log = feed.locator('.log');
  await expect(log.getByText(/^Turno 413\./)).toBeInViewport();
  await expect(feed.getByRole('button', { name: 'Limpar histórico' })).toHaveCount(0);
  const older = feed.getByRole('button', { name: 'Carregar mensagens anteriores' });
  for (const first of [214, 14]) {
    await log.evaluate((el) => { el.scrollTop = 0; });
    const anchor = log.getByText(new RegExp(`^Turno ${first}[.]`));
    await expect(anchor).toBeInViewport();
    const top = () => anchor.evaluate((el) => el.getBoundingClientRect().top);
    const before = await top();
    await older.click();
    await expect.poll(() => log.evaluate((el) => el.scrollTop)).toBeGreaterThan(500);
    await expect.poll(async () => Math.abs(await top() - before)).toBeLessThan(2);
    expect(await log.locator('.entry').count()).toBeLessThan(50);
  }
  await expect(older).toHaveCount(0);
  await log.evaluate((el) => { el.scrollTop = 0; });
  await expect(log.getByText(/^Turno 0\./)).toBeInViewport();
  await chat(gm).getByRole('button', { name: 'Limpar histórico' }).click();
  await confirm(gm, 'Apagar tudo');
  for (const person of [gm, player]) await expect(chat(person).getByText('Início da conversa')).toBeVisible();
  await say(player, 'Nova sessão');
  await expect(log.locator('.entry')).toHaveCount(1);
  await expect(log.getByText('Nova sessão')).toBeInViewport();
});

test('players can read complete cards, inspect conditions and request their own manual roll', async ({ table: { gm, player } }) => {
  const feed = chat(player);
  await say(gm, 'Item: Diário\n\n' + 'A passagem segue para o norte. '.repeat(80) + '\n\nÚltimo trecho.');
  await feed.getByRole('button', { name: 'Ler descrição completa' }).click();
  await expect(feed.getByText('Último trecho.')).toBeVisible();
  await feed.getByRole('button', { name: 'Recolher descrição' }).click();
  await say(gm, 'Magia: Bruma\n\nNível: 1º círculo\nFórmula: 2d6\n\nO alvo fica Cego. ||Pista secreta||');
  await expect(feed.getByText('Pista secreta')).toHaveCount(0);
  await feed.getByRole('button', { name: 'Revelar spoiler' }).click();
  await expect(feed.getByText('Pista secreta')).toBeVisible();
  await expect(chat(gm).getByText('Pista secreta')).toHaveCount(0);
  await feed.getByRole('button', { name: 'Cego', exact: true }).click();
  await expect(feed.locator('.rule-definition')).toBeVisible();
  await feed.locator('.chat-inline-roll').click();
  await expect(chat(gm).locator('.entry.manual code')).toHaveText('2d6');
  await expect(feed.locator('.entry.manual .chat-author small')).toHaveText('você');
});
