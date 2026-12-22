import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import type { Intent } from '../src/shared/protocol';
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
  await header.getByRole('button', { name: /^Classe de Armadura:/ }).click();
  const armor = gm.page.getByRole('dialog', { name: 'Classe de Armadura', exact: true });
  await expect(armor).toContainText('CA efetiva');
  await armor.getByRole('button', { name: 'Fechar' }).click();
  await expect(header.locator('.abilities-container-inner > .ability').first()).toHaveClass(/initiative/);
  await expect(header.locator('.proficiency-bonus')).toContainText('3');
  await expect(header.locator('.npc-header-xp')).toContainText('XP');
  await expect(header.getByRole('button', { name: 'Rolar salvaguarda de concentração' })).toBeVisible();
  await expect(header.getByRole('button', { name: 'Exaustão: nível 0' })).toBeVisible();
  await gm.page.screenshot({ path: testInfo.outputPath('npc-header-vitals.png') });
  await header.getByRole('button', { name: 'Exaustão: nível 0' }).click();
  await header.getByRole('button', { name: 'Exaustão nível 2', exact: true }).click();
  await expect(header.getByRole('button', { name: 'Exaustão: nível 2' })).toBeVisible();
  await expect.poll(async () => (await stateOf(player)).tokens[token.id]?.conditions.exhaustion).toBe(2);
  await expect(header.locator('[title="Deslocamento efetivo do token"]')).toContainText('20 ft');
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
  await dialog.getByRole('combobox', { name: 'Modo de rolagem' }).selectOption('advantage');
  await dialog.getByRole('button', { name: 'Rolar salvaguarda' }).click();
  await expect.poll(async () => (await stateOf(gm)).chat.findLast(e => e.kind === 'concentration_save')).toMatchObject({ kind: 'concentration_save', mode: 'advantage' });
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

test('NPC rests recover the correct resources and header labels follow the shared preference', async ({ table: { gm, player } }, testInfo) => {
  await gm.page.setViewportSize({ width: 1500, height: 1000 });
  await createMap(gm, 'Arena');
  await placeMonster(gm, 'Mage', { name: 'Mago', owner: 'Ana' });
  const token = await tokenOf(gm, 'Mago');
  if (!token?.hp) throw new Error('Missing NPC');
  const state = await stateOf(gm);
  const gmId = Object.entries(state.players).find(([, entry]) => entry.role === 'gm')?.[0];
  if (!gmId) throw new Error('Missing GM');
  await gm.page.evaluate(({ campaignId, playerId }) => {
    localStorage.setItem('tidy5e:projeto-rpg:settings:v1:v2:' + JSON.stringify([campaignId, playerId]), JSON.stringify({ swapAbilityScoreAndBonus: true }));
  }, { campaignId: state.campaign.id, playerId: gmId });
  const send = async (intent: Intent) => {
    const result = await gm.page.evaluate(request => (window as unknown as { vtt: VttApi }).vtt.sendIntent(request), intent);
    expect(result).toMatchObject({ ok: true, value: { status: 'applied' } });
  };
  await send({ kind: 'monster.cast', data: { tokenId: token.id, spellId: 'fireball' } });
  await send({ kind: 'hp.change', data: { target: { tokenId: token.id }, change: { kind: 'damage', amount: 5 } } });
  await send({ kind: 'hp.change', data: { target: { tokenId: token.id }, change: { kind: 'temp', amount: 3 } } });
  await (await openHud(gm, 'Mago')).getByRole('button', { name: 'Ver bloco', exact: true }).click();
  const sheet = gm.page.getByRole('dialog', { name: 'Mago', exact: true });
  const header = sheet.locator('.sheet-header');
  await expect(header.locator('.ability-score-container.modifier-swapped')).toHaveCount(6);
  await expect(header.locator('.initiative .ability-labels')).toContainText('Mod.');
  await header.getByRole('button', { name: 'Descanso curto', exact: true }).click();
  await expect(header.getByRole('button', { name: 'Descanso curto', exact: true })).toBeEnabled();
  await expect(sheet.getByRole('alert')).toHaveCount(0);
  expect((await stateOf(gm)).tokens[token.id]?.uses.spent['spell_fireball']).toBe(1);
  expect((await stateOf(gm)).tokens[token.id]?.hp).toMatchObject({ damage: 5, temp: 3 });
  await header.getByRole('button', { name: 'Descanso longo', exact: true }).click();
  await expect.poll(async () => (await stateOf(player)).tokens[token.id]?.uses.spent['spell_fireball']).toBeUndefined();
  await expect.poll(async () => (await stateOf(player)).tokens[token.id]?.hp).toMatchObject({ damage: 0, temp: 0 });
  await send({ kind: 'monster.cast', data: { tokenId: token.id, spellId: 'fireball' } });
  await header.getByRole('button', { name: 'Atualizar NPC', exact: true }).click();
  await gm.page.getByRole('alertdialog').getByRole('button', { name: 'Atualizar', exact: true }).click();
  await expect.poll(async () => (await stateOf(player)).tokens[token.id]?.uses.spent['spell_fireball']).toBeUndefined();
  await gm.page.screenshot({ path: testInfo.outputPath('npc-header-swapped-rest.png') });
});

test('NPC portrait edit uses native asset import, shape and per-token ownership', async ({ table: { gm, player } }, testInfo) => {
  await gm.page.setViewportSize({ width: 1500, height: 1000 });
  await createMap(gm, 'Arena');
  await placeMonster(gm, 'Mage', { name: 'Mago', owner: 'Ana' });
  await placeMonster(gm, 'Mage', { name: 'Outro' });
  const token = await tokenOf(gm, 'Mago');
  const other = await tokenOf(gm, 'Outro');
  if (!token || !other) throw new Error('Missing NPCs');
  const moved = await gm.page.evaluate(tokenId => (window as unknown as { vtt: VttApi }).vtt.sendIntent({
    kind: 'token.move', data: { tokenId, to: { x: 100, y: 100 } },
  }), other.id);
  expect(moved).toMatchObject({ ok: true, value: { status: 'applied' } });
  const path = testInfo.outputPath('test-portrait.png');
  mkdirSync(dirname(path), { recursive: true });
  const png = await gm.app.evaluate(({ nativeImage }) => nativeImage
    .createFromBitmap(Buffer.from([255, 0, 0, 255, 120, 120, 120, 255]), { width: 2, height: 1 }).toPNG().toString('base64'));
  writeFileSync(path, Buffer.from(png, 'base64'));
  await gm.app.evaluate(({ dialog }, file) => {
    dialog.showOpenDialog = () => Promise.resolve({ canceled: false, filePaths: [file] });
  }, path);
  await (await openHud(gm, 'Mago')).getByRole('button', { name: 'Ver bloco', exact: true }).click();
  const sheet = gm.page.getByRole('dialog', { name: 'Mago', exact: true });
  await sheet.getByTitle('Alternar para Modo Edição').click();
  const xp = sheet.getByRole('spinbutton', { name: 'XP do bloco' });
  await expect(xp).toHaveValue('2300');
  const xpBox = await xp.boundingBox();
  expect(xpBox?.width ?? 0).toBeGreaterThan(45);
  await sheet.getByRole('button', { name: 'Escolher retrato', exact: true }).click();
  await expect.poll(async () => (await stateOf(gm)).tokens[token.id]?.image).not.toBeNull();
  const sha = (await stateOf(gm)).tokens[token.id]?.image;
  if (!sha) throw new Error('Missing imported portrait');
  await expect.poll(async () => (await stateOf(player)).tokens[token.id]?.image).toBe(sha);
  expect((await stateOf(gm)).tokens[other.id]?.image).toBe(other.image);
  const portrait = sheet.locator('.actor-image');
  await expect(portrait.locator('img')).toHaveAttribute('src', 'vtt-asset://' + sha);
  await sheet.getByRole('button', { name: /Formato do retrato:/ }).focus();
  await sheet.getByRole('button', { name: 'Quadrado', exact: true }).click();
  await expect(portrait).toHaveClass(/\bsquare\b/);
  await sheet.getByRole('button', { name: /Formato do retrato:/ }).focus();
  await sheet.getByRole('button', { name: 'Remover retrato', exact: true }).click();
  await expect.poll(async () => (await stateOf(player)).tokens[token.id]?.image).toBeNull();
  await expect(portrait.locator('.portrait-placeholder')).toBeVisible();
  await gm.page.screenshot({ path: testInfo.outputPath('npc-portrait-editor.png') });
});

test('Important NPC portrait tracks death saves, stability and healing across clients', async ({ table: { gm, player } }, testInfo) => {
  await gm.page.setViewportSize({ width: 1500, height: 1000 });
  await createMap(gm, 'Arena NPC importante');
  await placeMonster(gm, 'Mage', { name: 'Mago', owner: 'Ana' });
  const token = await tokenOf(gm, 'Mago');
  if (!token?.hp) throw new Error('Missing NPC');
  await (await openHud(gm, 'Mago')).getByRole('button', { name: 'Ver bloco', exact: true }).click();
  const sheet = gm.page.getByRole('dialog', { name: 'Mago', exact: true });
  await sheet.getByTitle('Alternar para Modo Edição').click();
  await sheet.getByRole('button', { name: 'Configurar salvaguardas contra a morte' }).click();
  await sheet.getByRole('checkbox', { name: 'PdM importante' }).check();
  await expect.poll(async () => (await stateOf(player)).tokens[token.id]?.npcDeathSaves).toMatchObject({ dead: false });
  await sheet.getByTitle('Alternar para Modo Jogo').click();
  const deathToggle = sheet.getByRole('button', { name: 'Mostrar salvaguardas contra a morte' });
  await deathToggle.click();
  await expect(sheet.getByRole('group', { name: 'Salvaguardas contra a morte' })).toContainText('Sem teste');
  await sheet.getByRole('button', { name: 'Ocultar salvaguardas contra a morte' }).click();
  const changeHp = async (kind: 'damage' | 'healing', amount: number) => gm.page.evaluate(intent => (window as unknown as { vtt: VttApi }).vtt.sendIntent(intent), { kind: 'hp.change', data: { target: { tokenId: token.id }, change: { kind, amount } } } satisfies Intent);
  expect(await changeHp('damage', token.hp.max)).toMatchObject({ ok: true, value: { status: 'applied' } });
  const tray = sheet.getByRole('group', { name: 'Salvaguardas contra a morte' });
  await expect(tray).toBeVisible();
  const success = tray.getByRole('button', { name: 'Sucesso na salvaguarda contra a morte' }).first();
  await success.click();
  await expect.poll(async () => (await stateOf(player)).tokens[token.id]?.npcDeathSaves?.successes).toBe(1);
  await tray.getByRole('button', { name: 'Sucesso na salvaguarda contra a morte' }).nth(1).click();
  await expect.poll(async () => (await stateOf(player)).tokens[token.id]?.npcDeathSaves?.successes).toBe(2);
  await tray.getByRole('button', { name: 'Sucesso na salvaguarda contra a morte' }).nth(2).click();
  await expect(tray).toContainText('Estável');
  await gm.page.screenshot({ path: testInfo.outputPath('npc-death-saves.png') });
  await sheet.getByRole('button', { name: 'Ocultar salvaguardas contra a morte' }).click();
  await expect(tray).not.toBeVisible();
  await sheet.getByRole('button', { name: 'Mostrar salvaguardas contra a morte' }).click();
  await expect(tray).toContainText('Estável');
  await sheet.getByRole('button', { name: 'Ocultar salvaguardas contra a morte' }).click({ button: 'right' });
  await expect.poll(async () => (await stateOf(player)).tokens[token.id]?.npcDeathSaves?.stable).toBe(false);
  expect(await changeHp('healing', 1)).toMatchObject({ ok: true, value: { status: 'applied' } });
  await expect(tray).not.toBeVisible();
  await expect.poll(async () => (await stateOf(player)).tokens[token.id]?.npcDeathSaves).toMatchObject({ stable: false, failures: 0, successes: 0 });
});

test('NPC uses the shared HP input and rejects a stale absolute health edit', async ({ table: { gm, player } }, testInfo) => {
  await createMap(gm, 'Arena PV');
  await placeMonster(gm, 'Mage', { name: 'Mago', owner: 'Ana' });
  const token = await tokenOf(gm, 'Mago');
  if (!token?.hp) throw new Error('Missing NPC');
  await (await openHud(gm, 'Mago')).getByRole('button', { name: 'Ver bloco', exact: true }).click();
  const sheet = gm.page.getByRole('dialog', { name: 'Mago', exact: true });
  const hp = sheet.getByRole('button', { name: /^PV atuais:/ });
  await hp.click();
  const input = sheet.getByRole('textbox', { name: /Alterar pontos de vida/ });
  await input.fill(String(token.hp.max - 5));
  const damage = async (amount: number) => player.page.evaluate(intent => (window as unknown as { vtt: VttApi }).vtt.sendIntent(intent),
    { kind: 'hp.change', data: { target: { tokenId: token.id }, change: { kind: 'damage', amount } } } satisfies Intent);
  expect(await damage(2)).toMatchObject({ ok: true, value: { status: 'applied' } });
  await expect.poll(async () => (await stateOf(gm)).tokens[token.id]?.hp?.damage).toBe(2);
  await input.press('Enter');
  await expect(sheet.getByRole('alert')).toContainText('mudaram durante a edição');
  await expect.poll(async () => (await stateOf(gm)).tokens[token.id]?.hp?.damage).toBe(2);
  await hp.click();
  await input.fill('-3');
  await input.press('Enter');
  await expect.poll(async () => (await stateOf(player)).tokens[token.id]?.hp?.damage).toBe(5);
  const temp = sheet.getByRole('button', { name: 'PV temporários', exact: true });
  await expect(temp.locator('i')).toHaveClass(/fa-hand-holding-heart/);
  await temp.click();
  await sheet.getByRole('textbox', { name: 'PV temporários', exact: true }).fill('+4');
  await sheet.getByRole('button', { name: 'Aplicar PV temporários' }).click();
  await expect.poll(async () => (await stateOf(player)).tokens[token.id]?.hp?.temp).toBe(4);
  await expect(sheet.getByRole('button', { name: 'PV temporários: 4' })).toContainText('+4');
  await sheet.getByRole('button', { name: 'Alterar PV máximos' }).click();
  await sheet.getByRole('textbox', { name: 'PV máximos', exact: true }).fill(String(token.hp.max + 2));
  await sheet.getByRole('button', { name: 'Aplicar PV máximos' }).click();
  await expect.poll(async () => (await stateOf(player)).tokens[token.id]?.hp?.max).toBe(token.hp.max + 2);
  await gm.page.screenshot({ path: testInfo.outputPath('npc-shared-hp.png') });
  await sheet.getByTitle('Alternar para Modo Edição').click();
  await expect(sheet.locator('.npc-edit-ability .ability-bonus-container')).toHaveCount(6);
  await expect(sheet.locator('.npc-edit-ability .ability-score input')).toHaveCount(6);
  await gm.page.screenshot({ path: testInfo.outputPath('npc-hex-edit.png') });
});

test('NPC Ghost subtitle keeps movement, senses and identity separate at normal and compact widths', async ({ hostedTable: { gm } }, testInfo) => {
  await gm.page.setViewportSize({ width: 1500, height: 1000 });
  await createMap(gm, 'Arena Ghost');
  await placeMonster(gm, 'Ghost', { name: 'Fantasma' });
  await (await openHud(gm, 'Fantasma')).getByRole('button', { name: 'Ver bloco', exact: true }).click();
  const sheet = gm.page.getByRole('dialog', { name: 'Fantasma', exact: true });
  const subtitle = sheet.locator('.actor-subtitle');
  await expect(subtitle.locator('.npc-header-speed')).toHaveCount(2);
  await expect(subtitle.locator('.npc-header-speed').first()).toContainText('Caminhada');
  await expect(subtitle.locator('.npc-header-speed').nth(1)).toContainText('40');
  await expect(subtitle.locator('.npc-header-sense')).toContainText('60');
  const measure = () => subtitle.evaluate(element => {
    const fields = Array.from(element.children).filter(child => child.tagName === 'SPAN' || child.tagName === 'BUTTON').map(child => child.getBoundingClientRect());
    return fields.every((field, i) => fields.slice(i + 1).every(other =>
      field.right <= other.left + 1 || field.left >= other.right - 1 || field.bottom <= other.top + 1 || field.top >= other.bottom - 1));
  });
  expect(await measure()).toBe(true);
  await gm.page.screenshot({ path: testInfo.outputPath('npc-ghost-header.png') });
  const frame = sheet.locator('xpath=ancestor::*[@data-compendium-frame][1]');
  const before = await frame.boundingBox();
  if (!before) throw new Error('Missing floating frame');
  await gm.page.mouse.move(before.x + before.width - 4, before.y + before.height - 4);
  await gm.page.mouse.down();
  await gm.page.mouse.move(before.x + before.width - 310, before.y + before.height - 4, { steps: 10 });
  await gm.page.mouse.up();
  await expect.poll(async () => (await frame.boundingBox())?.width ?? before.width).toBeLessThan(before.width - 150);
  await expect(sheet.locator('.abilities-container')).toHaveClass(/abilities-size-compact/);
  expect(await measure()).toBe(true);
  expect(await sheet.locator('.actor-name').evaluate(name => name.scrollWidth <= name.clientWidth + 1)).toBe(true);
  await gm.page.screenshot({ path: testInfo.outputPath('npc-ghost-compact.png') });
});
