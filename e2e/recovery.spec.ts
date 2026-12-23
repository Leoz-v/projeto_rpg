import { join, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { VttApi } from '../src/shared/ipc';
import { chat, confirm, expect, lobbyForm, openTool, say, test } from './support/app';

test('a fresh host profile restores active Studio rules and artwork without installing the book', async ({ hostedTable: { gm, port }, open }) => {
  const file = test.info().outputPath('campaign.vttbackup');
  const manifest = resolve('src/main/compendium-studio/fixtures/v2-artwork/manifest.json');
  await gm.app.evaluate(({ dialog }, paths) => {
    dialog.showOpenDialog = () => Promise.resolve({ canceled: false, filePaths: [paths.manifest] });
    dialog.showSaveDialog = () => Promise.resolve({ canceled: false, filePath: paths.file });
  }, { manifest, file });
  await openTool(gm, 'Compêndio');
  await gm.page.getByRole('button', { name: 'Importar', exact: true }).click();
  const importWin = gm.page.getByRole('dialog', { name: 'Importar e pacotes', exact: true });
  const studio = importWin.getByRole('region', { name: 'Compendium Studio', exact: true });
  await studio.getByRole('button', { name: /Escolher pacote/ }).click();
  await studio.getByRole('button', { name: 'Instalar na biblioteca local' }).click();
  await studio.getByRole('button', { name: /Abrir em Pacotes/ }).click();
  await importWin.getByRole('button', { name: 'Ativar pacote na campanha' }).click();
  await confirm(gm, 'Ativar');
  await importWin.getByRole('button', { name: 'Fechar', exact: true }).click();
  await openTool(gm, 'Sessão');
  await gm.page.getByRole('button', { name: 'Exportar campanha com pacotes ativos' }).click();
  await expect(gm.page.getByText(/Cópia com pacotes ativos exportada/)).toBeVisible();
  await gm.app.close();

  const fresh = await open('Outro mestre');
  await fresh.app.evaluate(({ dialog }, path) => {
    dialog.showOpenDialog = () => Promise.resolve({ canceled: false, filePaths: [path] });
  }, file);
  const form = lobbyForm(fresh, 'Hospedar mesa');
  await form.getByRole('button', { name: /Restaurar cópia/ }).click();
  await confirm(fresh, 'Criar cópia', 'Pacotes ativos incluídos (1), com 4 imagem');
  await expect(form.getByRole('option', { name: /Recuperada/ })).toHaveCount(1);
  await form.getByLabel('Seu nome').fill(fresh.name);
  await form.getByLabel('Porta', { exact: true }).fill(String(port));
  await form.getByRole('button', { name: 'Hospedar' }).click();
  await expect(fresh.page.getByRole('heading', { name: /Recuperada/ })).toBeVisible();
  const width = await fresh.page.evaluate(async () => {
    const result = await (window as unknown as { vtt: VttApi }).vtt.searchItems('Sample gear');
    const url = result.ok && result.value.find(item => item.name === 'Sample gear')?.image;
    if (!url) throw new Error('Missing restored artwork');
    const image = new Image();
    image.src = url;
    await image.decode();
    return image.naturalWidth;
  });
  expect(width).toBe(1);
});

test('a GM can restore an emergency export as a separate campaign after restarting', async ({ hostedTable: { gm }, open }) => {
  const file = test.info().outputPath('recovery.json');
  const profile = await gm.app.evaluate(({ app, dialog }, path) => {
    dialog.showSaveDialog = () => Promise.resolve({ canceled: false, filePath: path });
    return app.getPath('userData');
  }, file);
  const result = await gm.page.evaluate(() => (window as unknown as { vtt: VttApi }).vtt.getTable());
  if (!result.ok || !result.value) throw new Error('Missing test campaign');
  const id = result.value.state.campaign.id;
  // Reserve the temporary profile's writer to simulate a failed save without modifying the database.
  const lock = new DatabaseSync(join(profile, 'campaigns', id + '.db'));
  try {
    lock.exec('BEGIN IMMEDIATE');
    await say(gm, 'Retomar daqui');
    await gm.page.getByRole('button', { name: 'Exportar recuperação' }).click();
    await expect(gm.page.getByText(/Estado exportado/)).toBeVisible();
  } finally { lock.close(); }
  await gm.app.close();
  const back = await open('Mestre');
  await back.app.evaluate(({ dialog }, path) => {
    dialog.showOpenDialog = () => Promise.resolve({ canceled: false, filePaths: [path] });
  }, file);
  const form = lobbyForm(back, 'Hospedar mesa');
  await form.getByRole('button', { name: /Restaurar cópia/ }).click();
  await confirm(back, 'Criar cópia', 'A original será preservada.');
  await expect(form.getByRole('option', { name: /Recuperada/ })).toHaveCount(1);
  await form.getByRole('button', { name: 'Hospedar' }).click();
  await expect(chat(back).getByText('Retomar daqui')).toBeVisible();
  const copy = await back.page.evaluate(() => (window as unknown as { vtt: VttApi }).vtt.getTable());
  expect(copy.ok && copy.value?.state.campaign.id !== id).toBe(true);
});
