import type { VttApi } from '../src/shared/ipc';
import type { Intent } from '../src/shared/protocol';
import { chat, expect, say, test } from './support/app';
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
  await say(player, '> Eu seguro a corda!\n- *Ana*\n- <img src="user">');
  await expect(chat(gm).locator('.chat-text blockquote')).toHaveText('Eu seguro a corda!');
  await expect(chat(gm).locator('.chat-text li em')).toHaveText('Ana');
  await expect(chat(gm).locator('.chat-text li').last()).toHaveText('<img src="user">');
  await expect(chat(gm).locator('.chat-text img')).toHaveCount(0);
  await box.fill('Luz\nNevoeiro');
  await box.selectText();
  await chat(player).getByRole('button', { name: 'Lista', exact: true }).click();
  await expect(box).toHaveValue('- Luz\n- Nevoeiro');
  await chat(player).getByRole('button', { name: 'Lista', exact: true }).click();
  await expect(box).toHaveValue('Luz\nNevoeiro');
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
