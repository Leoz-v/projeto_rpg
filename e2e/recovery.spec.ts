import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { VttApi } from '../src/shared/ipc';
import { chat, expect, lobbyForm, say, test } from './support/app';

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
    dialog.showMessageBox = () => Promise.resolve({ response: 1, checkboxChecked: false });
  }, file);
  const form = lobbyForm(back, 'Hospedar mesa');
  await form.getByRole('button', { name: /Restaurar cópia/ }).click();
  await expect(form.getByRole('option', { name: /Recuperada/ })).toHaveCount(1);
  await form.getByRole('button', { name: 'Hospedar' }).click();
  await expect(chat(back).getByText('Retomar daqui')).toBeVisible();
  const copy = await back.page.evaluate(() => (window as unknown as { vtt: VttApi }).vtt.getTable());
  expect(copy.ok && copy.value?.state.campaign.id !== id).toBe(true);
});
