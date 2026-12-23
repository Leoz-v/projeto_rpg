import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { VttApi } from '../src/shared/ipc';
import type { Intent } from '../src/shared/protocol';
import { confirm, expect, openTool, test, type Person } from './support/app';
import { createMap, placeMonster, stateOf } from './support/map';

async function send(gm: Person, intent: Intent) {
  const result = await gm.page.evaluate(i => (window as unknown as { vtt: VttApi }).vtt.sendIntent(i), intent);
  expect(result).toMatchObject({ ok: true, value: { status: 'applied' } });
}

test('encounter sheet shows the party XP budget and native member traits without mixing a saved roster with the map', async ({ hostedTable: { gm } }) => {
  const { page } = gm;
  await page.setViewportSize({ width: 1600, height: 900 });
  await createMap(gm, 'Oficina');
  await send(gm, { kind: 'character.create', data: { name: 'Lia' } });
  const id = Object.values((await stateOf(gm)).characters)[0]?.id;
  if (!id) throw new Error('Personagem não criado');
  const { character } = JSON.parse(readFileSync('packages/rules-engine/tests/fixtures/dwarf-fighter-5.json', 'utf8')) as {
    character: Pick<Extract<Intent, { kind: 'character.update' }>['data'], 'baseScores' | 'steps'>;
  };
  await send(gm, { kind: 'character.update', data: { characterId: id, baseScores: character.baseScores, steps: character.steps } });
  await send(gm, { kind: 'group.create', data: { name: 'Batedores', description: '', memberIds: [id] } });
  await placeMonster(gm, 'Goblin Warrior', { name: 'Goblin A' });
  await placeMonster(gm, 'Wolf', { name: 'Lobo' });
  await openTool(gm, 'Encontros');
  await page.getByRole('button', { name: 'Ficha de encontro' }).click();
  const sheet = page.locator('.tidy5e-sheet.encounter');
  await sheet.getByLabel('Grupo de referência').selectOption({ label: 'Batedores' });
  await expect(sheet.getByRole('meter', { name: 'XP do encontro' })).toHaveAttribute('aria-valuenow', '100');
  await expect(sheet.locator('.difficulty-block')).toHaveText('Baixa');
  await expect(sheet.locator('.traits-speeds')).toContainText('Caminhada');
  await expect(sheet.locator('.encounter-member-table')).toContainText('Feérico');
  const first = sheet.locator('.encounter-member-table .secondary-member-name-cell').first();
  await expect(first).toContainText('Goblin A');
  const horizontal = await first.evaluate(el => {
    const portrait = el.querySelector('.secondary-actor-image')?.getBoundingClientRect();
    const name = el.querySelector('.item-name')?.getBoundingClientRect();
    return !!portrait && !!name && name.left >= portrait.right - 1;
  });
  expect(horizontal).toBe(true);
  const columns = await sheet.locator('.tidy-tab.members').evaluate(el => { const sidebar = el.querySelector('.sidebar')?.getBoundingClientRect(); const content = el.querySelector('.tab-right-column')?.getBoundingClientRect(); return !!sidebar && !!content && content.left >= sidebar.right - 1; });
  expect(columns).toBe(true);
  await sheet.getByLabel('Novo encontro', { exact: true }).fill('Vazio');
  await sheet.getByRole('button', { name: 'Criar', exact: true }).click();
  await sheet.getByRole('combobox', { name: 'Encontro', exact: true }).selectOption({ label: 'Vazio' });
  await sheet.getByRole('tab', { name: 'Combate' }).click();
  await expect(sheet.getByRole('button', { name: 'Iniciar combate', exact: true })).toHaveCount(0);
  await expect(sheet.getByText('Ponha tokens no mapa para iniciar um combate.')).toBeVisible();
  expect((await stateOf(gm)).combat).toBeNull();
});

test('mode lock retains an unsaved model and changing encounters requires discarding it', async ({ hostedTable: { gm } }) => {
  const { page } = gm;
  await createMap(gm, 'Oficina');
  await openTool(gm, 'Encontros');
  await page.getByRole('button', { name: 'Ficha de encontro' }).click();
  const sheet = page.locator('.tidy5e-sheet.encounter');
  await sheet.getByLabel('Novo encontro', { exact: true }).fill('Rascunho');
  await sheet.getByRole('button', { name: 'Criar', exact: true }).click();
  const selector = sheet.getByRole('combobox', { name: 'Encontro', exact: true });
  await selector.selectOption({ label: 'Rascunho' });
  await sheet.getByRole('button', { name: 'Editar composição', exact: true }).click();
  await sheet.getByLabel('Buscar criatura no compêndio').fill('Goblin Warrior');
  await sheet.getByRole('button', { name: /Goblin Warrior · ND/ }).click();
  const count = sheet.getByLabel('Quantidade máxima de Goblin Warrior');
  await count.fill('3');
  await sheet.getByRole('button', { name: 'Alternar para Modo Jogo' }).click();
  await expect(count).toBeHidden();
  await sheet.getByRole('button', { name: 'Alternar para Modo Edição' }).click();
  await expect(count).toHaveValue('3');
  await selector.selectOption({ label: 'Resumo ao vivo do mapa' });
  await confirm(gm, 'Descartar');
  await expect(sheet.locator('h1.actor-name')).toHaveText('Encontro · Oficina');
  expect(Object.values((await stateOf(gm)).encounters ?? {})[0]?.blueprint).toBeUndefined();
});

test('encounter formulas are pre-rolled on the Host and independent portrait is inherited by placed encounter', async ({ hostedTable: { gm } }) => {
  const { page } = gm;
  await createMap(gm, 'Patrulha');
  await openTool(gm, 'Encontros');
  await page.getByRole('button', { name: 'Ficha de encontro' }).click();
  const sheet = page.locator('.tidy5e-sheet.encounter');
  await sheet.getByLabel('Novo encontro', { exact: true }).fill('Guardas');
  await sheet.getByRole('button', { name: 'Criar', exact: true }).click();
  const selector = sheet.getByRole('combobox', { name: 'Encontro', exact: true });
  await selector.selectOption({ label: 'Guardas' });
  await sheet.getByRole('button', { name: 'Editar composição', exact: true }).click();
  await sheet.getByLabel('Buscar criatura no compêndio').fill('Goblin Warrior');
  await sheet.getByRole('button', { name: /Goblin Warrior · ND/ }).click();
  await sheet.getByLabel('Fórmula de quantidade de Goblin Warrior').fill('d3');
  await sheet.getByRole('button', { name: 'Aplicar fórmula' }).click();
  await expect(sheet.getByLabel('Quantidade máxima de Goblin Warrior')).toHaveValue('3');
  await expect(sheet.getByLabel('Quantidade mínima de Goblin Warrior')).toHaveValue('1');
  await sheet.getByRole('button', { name: 'Salvar modelo' }).click();
  const source = () => stateOf(gm).then(state => Object.values(state.encounters ?? {}).find(e => e.name === 'Guardas'));
  await expect.poll(async () => (await source())?.blueprint?.variants[0]?.enemies[0]?.quantityFormula).toBe('1d3');
  const scratch = mkdtempSync(join(tmpdir(), 'tidy-encounter-art-'));
  try {
    const png = await gm.app.evaluate(({ nativeImage }) => nativeImage.createFromBitmap(Buffer.from([255,0,0,255,120,120,120,255]), {width:2,height:1}).toPNG().toString('base64'));
    const file = join(scratch, 'encounter.png');
    writeFileSync(file, Buffer.from(png, 'base64'));
    await gm.app.evaluate(({ dialog }, path) => { dialog.showOpenDialog = () => Promise.resolve({canceled:false,filePaths:[path]}); }, file);
    await sheet.getByRole('button', { name: 'Alterar retrato do encontro' }).click();
    await expect.poll(async () => (await source())?.image).toMatch(/^[a-f0-9]{64}$/);
    const image = (await source())?.image;
    const portrait = sheet.locator('.secondary-actor-portrait img');
    await expect(portrait).toHaveAttribute('src', 'vtt-asset://' + String(image));
    await expect.poll(() => portrait.evaluate(img => (img as HTMLImageElement).naturalWidth)).toBe(2);
    await sheet.getByRole('button', { name: 'Alternar para Modo Jogo' }).click();
    await sheet.getByRole('button', { name: 'Rolar quantidades', exact: true }).click();
    await expect.poll(async () => (await source())?.blueprint?.variants[0]?.rolledQuantities?.length).toBe(1);
    const count = (await source())?.blueprint?.variants[0]?.rolledQuantities?.[0];
    if (!count) throw new Error('No Host pre-roll');
    await expect(sheet.locator('.encounter-member-table .secondary-quantity-column').last()).toHaveText('×' + String(count));
    await expect(sheet.getByText('Quantidades pré-roladas pelo Host.')).toBeVisible();
    await sheet.getByRole('button', { name: 'Colocar membros' }).click();
    await sheet.getByRole('combobox', { name: 'Modelo', exact: true }).selectOption({ label: 'Guardas' });
    await sheet.getByRole('button', { name: 'Instanciar no mapa' }).click();
    await expect.poll(async () => Object.keys((await stateOf(gm)).tokens).length).toBe(count);
    const instance = () => stateOf(gm).then(state => Object.values(state.encounters ?? {}).find(e => e.name === 'Guardas — Normal'));
    await expect.poll(async () => (await instance())?.image).toBe(image);
    const instanceId = (await instance())?.id;
    if (!instanceId) throw new Error('No saved instance');
    await expect(selector.locator('option[value="' + instanceId + '"]')).toHaveCount(1);
    await selector.selectOption(instanceId);
    await expect(portrait).toHaveAttribute('src', 'vtt-asset://' + String(image));
    await sheet.getByRole('button', { name: 'Editar composição', exact: true }).click();
    await sheet.getByRole('button', { name: 'Remover retrato do encontro' }).click();
    await expect(sheet.locator('.secondary-actor-portrait .portrait-placeholder')).toBeVisible();
    expect((await source())?.image).toBe(image);
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
});
