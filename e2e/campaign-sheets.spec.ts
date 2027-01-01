import { writeFileSync } from 'node:fs';
import type { VttApi } from '../src/shared/ipc';
import { captureStep, expect, openTool, test } from './support/app';
import { canvas, createMap, placeMonster, stateOf } from './support/map';

test('GM shares campaign copies and revokes read access without exposing the library', async ({ table: { gm, player } }) => {
  const library = gm.page.getByRole('region', { name: 'Biblioteca do compêndio' });
  await expect(player.page.locator('#tool-catalog, .compendium-panel')).toHaveCount(0);
  const denied = await player.page.evaluate(async () => {
    const api = (window as unknown as { vtt: VttApi }).vtt;
    return [(await api.browseCompendium({ query: 'Goblin', category: 'all', source: 'all', page: 0 })).ok,
      (await api.monsterBlock('goblin_warrior')), (await api.searchItems('Rope')), (await api.searchItems('id:rope'))];
  });
  expect(denied).toEqual([false, { ok: true, value: null }, { ok: true, value: [] }, { ok: true, value: [] }]);
  await openTool(gm, 'Compêndio');
  await library.getByRole('button', { name: 'Ver todas as entradas' }).click();
  for (const name of ['Fireball', 'Goblin Warrior', 'Rope']) {
    await library.getByLabel('Buscar no compêndio').fill(name);
    await library.getByRole('button', { name: 'Copiar ' + name + ' para Fichas', exact: true }).click();
    await expect(library.getByText(name + ' adicionado às fichas da campanha.')).toBeVisible();
  }
  await openTool(gm, 'Fichas');
  await openTool(player, 'Fichas');
  const directory = gm.page.locator('.characters');
  const reader = player.page.locator('.characters');
  const folder = reader.locator('.sheet-folder > summary').filter({ hasText: 'Torre' });
  await expect(directory.getByText('Goblin Warrior', { exact: true })).toBeVisible();
  await expect(directory.getByRole('button', { name: 'Do compêndio' })).toHaveCount(0);
  await expect(directory.getByLabel('Filtrar por pasta')).toHaveCount(0);
  await captureStep(directory, 'campaign-directory.png');
  await expect(reader.getByText('Fireball')).toHaveCount(0);
  await expect(folder).toHaveCount(0);
  await directory.getByRole('button', { name: 'Organizar e compartilhar Fireball' }).click();
  await directory.getByLabel('Pasta', { exact: true }).fill('Torre');
  await directory.locator('.sheet-role select').selectOption('read');
  await directory.getByRole('button', { name: 'Salvar' }).click();
  await folder.focus();
  await folder.press('Enter');
  await expect(reader.getByRole('button', { name: 'Fireball', exact: true })).toBeHidden();
  await folder.click();
  await reader.getByRole('button', { name: 'Fireball', exact: true }).click();
  const preview = player.page.getByRole('dialog', { name: 'Fireball', exact: true });
  await expect(preview).toBeVisible();
  await directory.getByRole('button', { name: 'Organizar e compartilhar Fireball' }).click();
  await expect(directory.getByLabel('Pasta', { exact: true })).toBeFocused();
  await captureStep(gm.page.locator('.tool-drawer'), 'campaign-access.png');
  await gm.page.keyboard.press('Escape');
  const settings = directory.getByRole('button', { name: 'Organizar e compartilhar Fireball' });
  await expect(settings).toBeFocused();
  await settings.press('Enter');
  await directory.locator('.sheet-role select').selectOption('none');
  await directory.getByRole('button', { name: 'Salvar' }).click();
  await expect(preview).toHaveCount(0);
  await expect(reader.getByText('Fireball')).toHaveCount(0);
  await expect(folder).toHaveCount(0);
  const state = await stateOf(gm);
  expect(Object.values(state.storedNpcs ?? {})).toHaveLength(1);
  expect(Object.values(state.campaignSheets ?? {})).toHaveLength(2);
});

test('GM transfers a character, limits it to reading and shares a single NPC', async ({ table: { gm, player } }) => {
  await createMap(gm, 'Vila');
  await placeMonster(gm, 'Goblin Warrior', { name: 'Vigia' });
  await gm.page.evaluate(() => (window as unknown as { vtt: VttApi }).vtt.sendIntent({ kind: 'character.create', data: { name: 'Lua' } }));
  await openTool(gm, 'Fichas');
  await openTool(player, 'Fichas');
  const directory = gm.page.locator('.characters');
  const shared = player.page.locator('.characters');
  const state = await stateOf(gm);
  const owner = Object.keys(state.players).find(id => state.players[id]?.role === 'player') ?? '';
  const master = Object.keys(state.players).find(id => state.players[id]?.role === 'gm') ?? '';
  const settings = directory.getByRole('button', { name: 'Organizar e compartilhar Lua' });
  await settings.click();
  await directory.getByLabel('Dono da ficha').selectOption(owner);
  await directory.getByRole('button', { name: 'Salvar' }).click();
  await shared.getByRole('button', { name: 'Lua', exact: true }).click();
  const edit = player.page.getByRole('button', { name: 'Alternar para Modo Edição' });
  await expect(edit).toBeVisible();
  await settings.click();
  await directory.getByLabel('Dono da ficha').selectOption(master);
  await directory.locator('.sheet-role select').selectOption('read');
  await directory.getByRole('button', { name: 'Salvar' }).click();
  await expect(edit).toHaveCount(0);
  await expect(shared.getByText('Só leitura', { exact: false })).toBeVisible();
  await player.page.getByRole('button', { name: 'Fechar ficha', exact: true }).click();
  await expect(shared.getByRole('button', { name: 'Vigia', exact: true })).toHaveCount(0);
  await directory.getByRole('button', { name: 'Organizar e compartilhar Vigia' }).click();
  await directory.getByLabel('Nome do NPC').fill('Pingo');
  await directory.locator('.sheet-role select').selectOption('read');
  await directory.getByRole('button', { name: 'Salvar' }).click();
  await shared.getByRole('button', { name: 'Pingo', exact: true }).click();
  const npc = player.page.getByRole('dialog', { name: 'Pingo', exact: true });
  await expect(npc.locator('[data-tab="statblock"]').first()).toBeVisible();
  await expect(npc.getByRole('button', { name: 'Alternar para Modo Edição' })).toHaveCount(0);
});

test('directory drags place PCs, restore NPCs and move the same NPC with its portrait', async ({ table: { gm, player } }, testInfo) => {
  await createMap(gm, 'Pátio');
  await gm.page.evaluate(async () => {
    const api = (window as unknown as { vtt: VttApi }).vtt;
    await api.sendIntent({ kind: 'character.create', data: { name: 'Lia' } });
    await api.sendIntent({ kind: 'sheet.copy', data: { kind: 'creature', sourceId: 'goblin_warrior' } });
  });
  await openTool(gm, 'Fichas');
  const directory = gm.page.getByRole('region', { name: 'Personagens', exact: true });
  await expect(directory.getByText('Personagens', { exact: true })).toBeVisible();
  const pc = directory.getByRole('button', { name: 'Lia', exact: true });
  const npc = directory.getByRole('button', { name: 'Goblin Warrior', exact: true });
  const before = await stateOf(gm);
  const id = Object.keys(before.storedNpcs ?? {})[0];
  if (!id) throw new Error('Missing stored NPC');
  await pc.dragTo(canvas(gm), { targetPosition: { x: 100, y: 100 } });
  await expect.poll(async () => Object.values((await stateOf(gm)).tokens).map(t => t.characterId)).toEqual(Object.keys(before.characters));
  await npc.dragTo(canvas(gm));
  await expect.poll(async () => (await stateOf(gm)).tokens[id]?.position).toEqual({ x: 500, y: 300 });
  expect((await stateOf(gm)).storedNpcs?.[id]).toBeUndefined();
  expect((await stateOf(gm)).tokens[id]?.image).toBeNull();

  const file = testInfo.outputPath('goblin.png');
  const png = await gm.app.evaluate(({ nativeImage }) => nativeImage
    .createFromBitmap(Buffer.from([0, 180, 0, 255]), { width: 1, height: 1 }).toPNG().toString('base64'));
  writeFileSync(file, Buffer.from(png, 'base64'));
  await gm.app.evaluate(({ dialog }, path) => {
    dialog.showOpenDialog = () => Promise.resolve({ canceled: false, filePaths: [path] });
  }, file);
  await npc.click();
  const sheet = gm.page.getByRole('dialog', { name: 'Goblin Warrior', exact: true });
  await sheet.getByTitle('Alternar para Modo Edição').click();
  await sheet.getByRole('button', { name: /Formato do retrato:/ }).focus();
  await sheet.getByRole('button', { name: 'Redondo', exact: true }).click();
  await sheet.getByRole('button', { name: 'Escolher retrato', exact: true }).click();
  await expect.poll(async () => (await stateOf(gm)).tokens[id]?.npcPortrait).toBeTruthy();
  const image = (await stateOf(gm)).tokens[id]?.npcPortrait;
  await expect.poll(async () => (await stateOf(player)).tokens[id]?.image).toBe(image);
  await sheet.getByRole('button', { name: 'Fechar ficha', exact: true }).click();
  await npc.locator('img').dragTo(canvas(gm), { targetPosition: { x: 180, y: 180 } });
  await expect.poll(async () => (await stateOf(gm)).tokens[id]?.position).not.toEqual({ x: 500, y: 300 });
  const after = await stateOf(gm);
  expect(after.tokens[id]?.image).toBe(image);
  expect(Object.keys(after.tokens)).toHaveLength(2);

  // Existing campaigns can have a private portrait and a blank map token.
  if (!image) throw new Error('Missing NPC portrait');
  await gm.page.evaluate(({ tokenId, expectedImage }) => (window as unknown as { vtt: VttApi }).vtt.sendIntent({
    kind: 'token.update', data: { tokenId, expectedImage, image: null },
  }), { tokenId: id, expectedImage: image });
  await expect.poll(async () => (await stateOf(player)).tokens[id]?.image).toBeNull();
  await directory.getByRole('button', { name: 'Organizar e compartilhar Goblin Warrior' }).click();
  const apply = directory.getByRole('button', { name: 'Usar retrato no token' });
  await apply.click();
  await expect(apply).toHaveCount(0);
  await expect.poll(async () => (await stateOf(player)).tokens[id]?.image).toBe(image);
});

test('GM edits an unplaced NPC and grants an inventory item from the campaign directory', async ({ table: { gm, player } }) => {
  await gm.page.setViewportSize({ width: 1600, height: 960 });
  await gm.page.evaluate(async () => {
    const api = (window as unknown as { vtt: VttApi }).vtt;
    await api.sendIntent({ kind: 'sheet.copy', data: { kind: 'creature', sourceId: 'goblin_warrior' } });
    await api.sendIntent({ kind: 'sheet.copy', data: { kind: 'item', sourceId: 'rope' } });
  });
  await openTool(gm, 'Fichas');
  const directory = gm.page.locator('.characters');
  await directory.getByRole('button', { name: 'Organizar e compartilhar Goblin Warrior' }).click();
  await directory.locator('.sheet-role select').selectOption('edit');
  await directory.getByRole('button', { name: 'Salvar' }).click();
  await directory.getByRole('button', { name: 'Goblin Warrior', exact: true }).click();
  const frame = gm.page.locator('[data-compendium-recipient-kind="npc"]');
  await expect(frame.getByTitle('Alternar para Modo Edição')).toBeVisible();
  const source = directory.getByRole('button', { name: 'Rope', exact: true });
  const from = await source.boundingBox();
  const to = await frame.boundingBox();
  if (!from || !to) throw new Error('Missing drag target');
  await gm.page.mouse.move(from.x + 20, from.y + from.height / 2);
  await gm.page.mouse.down();
  await gm.page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 20 });
  await gm.page.mouse.up();
  await gm.page.getByRole('dialog', { name: 'Adicionar da campanha' }).getByRole('button', { name: 'Adicionar item' }).click();
  await expect.poll(async () => Object.values((await stateOf(player)).storedNpcs ?? {})[0]?.npcInventory?.inventory.items[0]?.itemId).toBe('rope');
  expect(await player.page.evaluate(() => (window as unknown as { vtt: VttApi }).vtt.searchItems('id:rope'))).toMatchObject({ ok: true, value: [{ id: 'rope' }] });
  const stored = Object.values((await stateOf(player)).storedNpcs ?? {})[0];
  if (!stored) throw new Error('Missing shared NPC');
  const result = await player.page.evaluate(tokenId => (window as unknown as { vtt: VttApi }).vtt.sendIntent({
    kind: 'npc.journal.create', data: { tokenId, entry: { title: 'Vila', content: 'Aliado', visibility: 'private' } },
  }), stored.id);
  expect(result).toMatchObject({ ok: true, value: { status: 'applied' } });
  await frame.getByRole('button', { name: 'Fechar ficha', exact: true }).click();
  await createMap(gm, 'Vila');
  await openTool(gm, 'Fichas');
  await directory.getByRole('button', { name: 'Colocar token de Goblin Warrior' }).click();
  await expect.poll(async () => (await stateOf(gm)).tokens[stored.id]?.npcJournal?.[0]?.title).toBe('Vila');
  expect((await stateOf(gm)).tokens[stored.id]?.npcInventory?.inventory.items[0]?.itemId).toBe('rope');
});
