import { resolve } from 'node:path';
import type { VttApi } from '../src/shared/ipc';
import { expect, openTool, test } from './support/app';
import { stateOf } from './support/map';

test('GM previews a Compendium Studio package without importing or exposing it', async ({ table: { gm, player } }) => {
  const manifest = resolve('src/main/compendium-studio/fixtures/v2/manifest.json');
  await gm.app.evaluate(({ dialog }, path) => {
    dialog.showOpenDialog = () => Promise.resolve({ canceled: false, filePaths: [path] });
  }, manifest);
  await openTool(gm, 'Compêndio');
  await gm.page.getByRole('button', { name: 'Homebrew', exact: true }).click();
  const studio = gm.page.getByRole('region', { name: 'Compendium Studio', exact: true });
  await studio.getByRole('button', { name: 'Escolher pacote…' }).click();
  const preview = studio.getByRole('region', { name: 'Prévia do pacote' });
  await expect(preview.getByText('fixture · 1.0.0')).toBeVisible();
  await expect(preview.getByText('3 entradas · 0 imagens · 0 dependências · 0 programas de automação')).toBeVisible();
  await expect(preview.getByText('Equipment (1)')).toBeVisible();
  await expect(preview.getByText('Spells (1)')).toBeVisible();
  await expect(preview.getByText('Journals (1)')).toBeVisible();
  expect(Object.values((await stateOf(gm)).content ?? {})).toEqual([]);
  expect(Object.values((await stateOf(player)).content ?? {})).toEqual([]);
  await openTool(player, 'Compêndio');
  await expect(player.page.getByRole('region', { name: 'Compendium Studio', exact: true })).toHaveCount(0);
  expect(await player.page.evaluate(async () => (window as unknown as { vtt: VttApi }).vtt.previewStudioPackage())).toMatchObject({ ok: false });
});
