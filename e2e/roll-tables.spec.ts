import { readFileSync } from 'node:fs';
import type { VttApi } from '../src/shared/ipc';
import { confirm, expect, openTool, test } from './support/app';
import { createMap, stateOf } from './support/map';

/** Tabelas aleatórias (nota 0324): colar, revisar, rolar em segredo e em público, e levar para um arquivo. */
test('the GM pastes a table, rolls it and moves it through a file', async ({ table: { gm, player } }, info) => {
  await openTool(gm, 'Encontros');
  const panel = gm.page.getByRole('region', { name: 'Tabelas aleatórias' });
  await panel.getByRole('button', { name: 'Tabelas aleatórias' }).click();
  await panel.getByRole('button', { name: 'Nova tabela' }).click();
  const editor = gm.page.getByRole('dialog', { name: 'Nova tabela' });

  await editor.getByRole('button', { name: 'Salvar', exact: true }).click();
  await expect(editor.getByText('Dê um nome à tabela.')).toBeVisible();
  await expect(editor.getByRole('combobox', { name: 'Linha 1, resultado 1: tipo' })).toBeVisible();
  await editor.getByLabel('Texto da tabela').fill('Mata fechada\nd4 Encontro\n1–2 2d4 wolves and 3d6 PO\n3–4 1 Bicho do Livro');
  // Os nomes do compêndio chegam pelo IPC depois que a janela abre.
  await expect(editor.locator('#roll-table-creatures option[value="Wolf"]')).toBeAttached();
  await editor.getByRole('button', { name: 'Converter' }).click();
  await expect(editor.getByLabel('Nome da tabela')).toHaveValue('Mata fechada');
  await expect(editor.getByRole('combobox', { name: 'Linha 1, resultado 1: criatura' })).toHaveValue('Wolf');
  await expect(editor.getByRole('textbox', { name: 'Linha 1, resultado 2: quantidade' })).toHaveValue('3d6');
  await editor.getByRole('combobox', { name: 'Linha 2, resultado 1: tipo' }).selectOption('creature');
  await editor.getByRole('combobox', { name: 'Linha 2, resultado 1: criatura' }).fill('Bicho do Livro');
  await expect(editor.getByText('Não está no compêndio da campanha')).toBeVisible();
  if (process.env['E2E_SCREENSHOTS'] === '1') await gm.page.screenshot({ path: info.outputPath('editor.png') });
  await editor.getByRole('button', { name: 'Salvar', exact: true }).click();
  await expect(editor).toBeHidden();

  const feed = (person: typeof gm) => person.page.locator('.chat .table-roll-result');
  await panel.getByRole('button', { name: 'Rolar Mata fechada' }).click();
  await expect(feed(gm)).toHaveCount(1);
  await expect(feed(gm)).toContainText(/× (Wolf|Bicho do Livro)/);
  await panel.getByLabel('Rolar em segredo').uncheck();
  await panel.getByRole('button', { name: 'Rolar Mata fechada' }).click();
  await expect(feed(gm)).toHaveCount(2);
  await expect(feed(player)).toHaveCount(1);
  if (process.env['E2E_SCREENSHOTS'] === '1') await gm.page.screenshot({ path: info.outputPath('panel.png') });

  const path = info.outputPath('tabelas.json');
  await gm.app.evaluate(({ dialog }, file) => {
    dialog.showSaveDialog = () => Promise.resolve({ canceled: false, filePath: file });
    dialog.showOpenDialog = () => Promise.resolve({ canceled: false, filePaths: [file] });
  }, path);
  await panel.getByRole('button', { name: 'Exportar todas' }).click();
  await expect(panel.getByText('1 tabela exportada.')).toBeVisible();
  expect(JSON.parse(readFileSync(path, 'utf8'))).toMatchObject({ format: 'vtt-roll-tables', tables: [{ table: { name: 'Mata fechada' } }] });
  await panel.getByRole('button', { name: 'Editar Mata fechada' }).click();
  await gm.page.getByRole('dialog', { name: 'Editar tabela' }).getByRole('button', { name: 'Excluir', exact: true }).click();
  await confirm(gm, 'Excluir', 'Mata fechada');
  await expect(panel.getByRole('button', { name: 'Rolar Mata fechada' })).toHaveCount(0);
  await panel.getByRole('button', { name: 'Importar arquivo…' }).click();
  await panel.getByRole('button', { name: 'Importar 1 tabela' }).click();
  await expect(panel.getByRole('button', { name: 'Rolar Mata fechada' })).toBeVisible();

  await panel.getByLabel('Começar de uma tabela pronta').selectOption('Tesouro de covil');
  const starter = gm.page.getByRole('dialog', { name: 'Nova tabela' });
  await expect(starter.getByRole('combobox', { name: 'Linha 3, resultado 2: versão' })).toHaveValue('healing');
  if (process.env['E2E_SCREENSHOTS'] === '1') await gm.page.screenshot({ path: info.outputPath('starter.png') });
  await starter.getByRole('button', { name: 'Fechar' }).click();
  await expect(starter).toBeHidden();
});

test('a rolled table becomes a hidden group on the map', async ({ table: { gm, player } }, info) => {
  await createMap(gm, 'Mata');
  await openTool(gm, 'Encontros');
  const panel = gm.page.getByRole('region', { name: 'Tabelas aleatórias' });
  await panel.getByRole('button', { name: 'Tabelas aleatórias' }).click();
  await panel.getByRole('button', { name: 'Nova tabela' }).click();
  const editor = gm.page.getByRole('dialog', { name: 'Nova tabela' });
  await expect(editor.locator('#roll-table-creatures option[value="Wolf"]')).toBeAttached();
  await editor.getByLabel('Texto da tabela').fill('Matilha\nd4 Encontro\n1–4 3 wolves');
  await editor.getByRole('button', { name: 'Converter' }).click();
  await editor.getByText('Ambiente e níveis (opcional)').click();
  await editor.getByRole('checkbox', { name: 'Floresta' }).check();
  await editor.getByLabel('Do nível').fill('1');
  await editor.getByLabel('até o nível').fill('4');
  if (process.env['E2E_SCREENSHOTS'] === '1') await gm.page.screenshot({ path: info.outputPath('tags.png') });
  await editor.getByRole('button', { name: 'Salvar', exact: true }).click();

  const roll = panel.getByRole('button', { name: 'Rolar Matilha' });
  await panel.getByLabel('Nível', { exact: true }).fill('9');
  await expect(roll).toHaveCount(0);
  await panel.getByLabel('Nível', { exact: true }).fill('2');
  await panel.getByLabel('Ambiente').selectOption({ label: 'Floresta' });
  await roll.click();
  await gm.page.locator('.chat').getByRole('button', { name: 'Preparar encontro' }).click();
  const composer = gm.page.getByRole('dialog', { name: 'Preparar encontro' });
  await expect(composer.getByText('150 XP').first()).toBeVisible();
  await composer.getByLabel('Quantos Wolf').fill('5');
  await composer.getByRole('button', { name: 'Sortear de novo' }).click();
  await expect(composer.getByLabel('Quantos Wolf')).toHaveValue('3');
  await composer.getByLabel('Somar criatura').fill('dire wolf');
  await composer.getByRole('button', { name: /^\+ Dire Wolf/ }).click();
  if (process.env['E2E_SCREENSHOTS'] === '1') await gm.page.screenshot({ path: info.outputPath('composer.png') });
  await composer.getByRole('button', { name: 'Colocar 4 criaturas no mapa' }).click();
  await expect(composer).toBeHidden();
  await expect.poll(async () => Object.keys((await stateOf(gm)).tokens).length).toBe(4);
  expect(Object.values((await stateOf(gm)).encounters ?? {})).toMatchObject([{ name: 'Matilha' }]);
  expect((await stateOf(player)).tokens).toEqual({});
  if (process.env['E2E_SCREENSHOTS'] === '1') await gm.page.screenshot({ path: info.outputPath('map.png') });
});

test('the GM draws an encounter from the XP budget and changes where a creature lives', async ({ table: { gm, player } }, info) => {
  await createMap(gm, 'Gelo');
  await openTool(gm, 'Encontros');
  const panel = gm.page.getByRole('region', { name: 'Cálculo de encontro' });
  await panel.getByRole('button', { name: 'Encontro', exact: true }).click();
  const form = panel.getByRole('form', { name: 'Sortear encontro' });

  await form.getByRole('button', { name: 'Ambientes das criaturas…' }).click();
  const places = gm.page.getByRole('dialog', { name: 'Ambientes das criaturas' });
  await expect(places.getByRole('status')).toHaveText('330 criaturas');
  await places.getByLabel('Buscar criatura').fill('ochre');
  await places.getByRole('button', { name: 'Mudar ambientes de Ochre Jelly' }).click();
  await places.getByRole('checkbox', { name: 'Ártico' }).check();
  await expect(places.getByText('mudada', { exact: true })).toBeVisible();
  if (process.env['E2E_SCREENSHOTS'] === '1') await gm.page.screenshot({ path: info.outputPath('environments.png') });
  await places.getByRole('button', { name: 'Fechar' }).click();

  await form.getByLabel('Nível do grupo').fill('3');
  await form.getByLabel('Ambiente').selectOption({ label: 'Ártico' });
  await form.getByLabel('Tipo de criatura').selectOption({ label: 'Limo' });
  if (process.env['E2E_SCREENSHOTS'] === '1') await gm.page.screenshot({ path: info.outputPath('generator.png') });
  await form.getByRole('button', { name: 'Sortear encontro' }).click();
  const composer = gm.page.getByRole('dialog', { name: 'Preparar encontro' });
  await expect(composer.getByLabel('Quantos Ochre Jelly')).toHaveValue('2');
  await expect(composer.getByText('900 XP · dificuldade Moderada')).toBeVisible();
  await composer.getByRole('button', { name: 'Sortear de novo' }).click();
  await expect(gm.page.locator('.chat').getByText('Encontro sorteado')).toHaveCount(2);
  if (process.env['E2E_SCREENSHOTS'] === '1') await gm.page.screenshot({ path: info.outputPath('generated.png') });
  await composer.getByRole('button', { name: 'Colocar 2 criaturas no mapa' }).click();
  await expect.poll(async () => Object.keys((await stateOf(gm)).tokens).length).toBe(2);
  const seen = await stateOf(player);
  expect(seen.tokens).toEqual({});
  expect(JSON.stringify(seen)).not.toContain('Ochre');
  await expect(player.page.locator('.chat').getByText('rolagem secreta')).toHaveCount(0);
});

test('a drawn treasure is reviewed and stored in the loot of an encounter', async ({ table: { gm, player } }, info) => {
  await createMap(gm, 'Covil');
  const mapId = Object.keys((await stateOf(gm)).maps)[0] ?? '';
  await gm.page.evaluate((id) => (window as unknown as { vtt: VttApi }).vtt.sendIntent({ kind: 'encounter.create', data: { name: 'Covil do ogro', description: '', mapId: id, tokenIds: [] } }), mapId);
  await openTool(gm, 'Encontros');
  const panel = gm.page.getByRole('region', { name: 'Tesouro', exact: true });
  await panel.getByRole('button', { name: 'Tesouro', exact: true }).click();
  await panel.getByLabel('Nível do grupo').fill('5');
  await panel.getByLabel('Tamanho').selectOption({ label: 'Tesouro de covil' });
  if (process.env['E2E_SCREENSHOTS'] === '1') await gm.page.screenshot({ path: info.outputPath('treasure-panel.png') });
  await panel.getByRole('button', { name: 'Sortear tesouro' }).click();
  const composer = gm.page.getByRole('dialog', { name: 'Guardar tesouro' });
  await expect(composer.getByLabel('PO', { exact: true })).not.toHaveValue('0');
  await expect(composer.getByLabel('Guardar em')).toHaveValue(/^encounter:/);
  await composer.getByRole('button', { name: 'Sortear de novo' }).click();
  await expect(gm.page.locator('.chat').getByText('Tesouro sorteado')).toHaveCount(2);

  await composer.getByLabel('PO', { exact: true }).fill('77');
  await composer.getByLabel('Somar item').fill('potions of healing');
  await composer.getByRole('button', { name: 'Potions of Healing', exact: true }).click();
  await composer.getByLabel('Variante').selectOption({ label: 'Potion of Healing (greater)' });
  await composer.getByRole('button', { name: 'Somar ao tesouro' }).click();
  await expect(composer.getByLabel('Quantidade de Potion of Healing (greater)').last()).toBeVisible();
  if (process.env['E2E_SCREENSHOTS'] === '1') await gm.page.screenshot({ path: info.outputPath('treasure.png') });
  await composer.getByRole('button', { name: 'Guardar tesouro' }).click();
  await expect(composer).toBeHidden();
  const [encounter] = Object.values((await stateOf(gm)).encounters ?? {});
  expect(encounter?.inventory.currency.gp).toBe(77);
  expect(encounter?.inventory.items.at(-1)).toMatchObject({ itemId: 'potion_of_healing', variantId: 'greater', quantity: 1 });
  expect((await stateOf(player)).chat.every((entry) => entry.kind === 'hidden_roll')).toBe(true);
});
