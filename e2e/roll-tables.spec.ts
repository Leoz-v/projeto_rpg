import { readFileSync } from 'node:fs';
import { confirm, expect, openTool, test } from './support/app';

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
  await gm.page.screenshot({ path: info.outputPath('editor.png') });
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
  await gm.page.screenshot({ path: info.outputPath('panel.png') });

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

  await panel.getByLabel('Começar de uma tabela pronta').selectOption('Tesouro de covil (níveis 1 a 4)');
  const starter = gm.page.getByRole('dialog', { name: 'Nova tabela' });
  await expect(starter.getByRole('combobox', { name: 'Linha 3, resultado 2: versão' })).toHaveValue('healing');
  await gm.page.screenshot({ path: info.outputPath('starter.png') });
  await starter.getByRole('button', { name: 'Fechar' }).click();
  await expect(starter).toBeHidden();
});
