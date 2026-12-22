import type { VttApi } from '../src/shared/ipc';
import { expect, test } from './support/app';
import { createMap, openHud, placeMonster, stateOf, tokenOf } from './support/map';

test('NPC header has portrait AC, initiative first, proficiency, XP and synchronized vitals', async ({ table: { gm, player } }, testInfo) => {
  await gm.page.setViewportSize({ width: 1500, height: 1000 });
  await player.page.setViewportSize({ width: 1500, height: 1000 });
  await createMap(gm, 'Arena NPC');
  await placeMonster(gm, 'Mage', { name: 'Mago', owner: 'Ana' });
  const token = await tokenOf(gm, 'Mago');
  if (!token?.hp) throw new Error('Missing NPC');
  await expect.poll(() => tokenOf(player, 'Mago')).toBeDefined();
  await (await openHud(gm, 'Mago')).getByRole('button', { name: 'Ver bloco', exact: true }).click();
  const sheet = gm.page.getByRole('dialog', { name: 'Mago', exact: true });
  const header = sheet.locator('.sheet-header');
  await expect(header.locator('.actor-vitals-container .shield')).toContainText('CA');
  await expect(header.locator('.abilities-container-inner > .ability').first()).toHaveClass(/initiative/);
  await expect(header.locator('.proficiency-bonus')).toContainText('3');
  await expect(header.locator('.npc-header-xp')).toContainText('XP');
  await expect(header.getByRole('button', { name: 'Rolar salvaguarda de concentração' })).toBeVisible();
  await expect(header.getByRole('button', { name: 'Exaustão: nível 0' })).toBeVisible();
  await gm.page.screenshot({ path: testInfo.outputPath('npc-header-vitals.png') });
  await header.getByRole('button', { name: 'Exaustão: nível 0' }).click();
  await header.getByRole('combobox', { name: 'Definir nível de exaustão' }).selectOption('2');
  await expect(header.getByRole('button', { name: 'Exaustão: nível 2' })).toBeVisible();
  await expect.poll(async () => (await stateOf(player)).tokens[token.id]?.conditions.exhaustion).toBe(2);
  await header.getByRole('button', { name: 'Rolar PV máximos' }).click();
  await gm.page.getByRole('button', { name: 'Rolar', exact: true }).click();
  await expect.poll(async () => (await stateOf(gm)).chat.findLast(e => e.kind === 'roll' && e.label?.startsWith('PV máximos:'))?.kind).toBe('roll');
  await expect.poll(async () => (await stateOf(player)).tokens[token.id]?.hp?.max).toBe((await stateOf(gm)).tokens[token.id]?.hp?.max);
  await header.getByRole('button', { name: 'Rolar PV máximos' }).click({ button: 'right' });
  await gm.page.getByRole('button', { name: 'Aplicar média', exact: true }).click();
  await expect.poll(async () => (await stateOf(player)).tokens[token.id]?.hp?.max).toBe(token.hp.max);
  await expect.poll(async () => (await stateOf(player)).tokens[token.id]?.hp?.damage).toBe(0);
  const result = await gm.page.evaluate(tokenId => (window as unknown as { vtt: VttApi }).vtt.sendIntent({
    kind: 'monster.cast', data: { tokenId, spellId: 'invisibility' },
  }), token.id);
  expect(result).toMatchObject({ ok: true, value: { status: 'applied' } });
  await header.getByRole('button', { name: 'Teste de concentração no cabeçalho' }).click();
  const dialog = gm.page.getByRole('dialog', { name: 'Teste de concentração' });
  await dialog.getByRole('button', { name: 'Rolar salvaguarda' }).click();
  await expect.poll(async () => (await stateOf(gm)).chat.findLast(e => e.kind === 'concentration_save')?.kind).toBe('concentration_save');
});

test('NPC header displays published sensory ranges and keeps the ability row within the sheet', async ({ hostedTable: { gm } }, testInfo) => {
  await gm.page.setViewportSize({ width: 1240, height: 870 });
  await createMap(gm, 'Arena');
  await placeMonster(gm, 'Goblin Warrior', { name: 'Goblin' });
  await (await openHud(gm, 'Goblin')).getByRole('button', { name: 'Ver bloco', exact: true }).click();
  const header = gm.page.getByRole('dialog', { name: 'Goblin', exact: true }).locator('.sheet-header');
  await expect(header.locator('.npc-header-sense')).toContainText('60');
  await expect(header.locator('.proficiency-bonus')).toContainText('2');
  await expect(header.locator('.npc-header-xp')).toContainText('50');
  await expect(header.locator('.actor-vitals-container .npc-header-ac')).toBeVisible();
  const geometry = await header.evaluate(element => {
    const shield = element.querySelector('.npc-header-ac')?.getBoundingClientRect();
    const portrait = element.querySelector('.actor-image')?.getBoundingClientRect();
    if (!shield || !portrait) throw new Error('Missing vitals');
    return { shieldLeft: shield.left, portraitLeft: portrait.left, shieldRight: shield.right, portraitRight: portrait.right };
  });
  expect(geometry.shieldLeft).toBeLessThan(geometry.portraitRight);
  expect(geometry.shieldRight).toBeGreaterThan(geometry.portraitLeft);
  await gm.page.screenshot({ path: testInfo.outputPath('npc-header-senses.png') });
});
