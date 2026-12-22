import { resolve } from 'node:path';
import type { VttApi } from '../src/shared/ipc';
import { confirm, expect, joinTable, openTool, test } from './support/app';
import { stateOf } from './support/map';

test('GM previews and imports a Compendium Studio package as private drafts', async ({ table: { gm, player } }) => {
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
  await preview.getByRole('button', { name: 'Importar 2 como rascunhos' }).click();
  await expect(studio.getByRole('status')).toContainText('2 rascunhos criados');
  await expect.poll(async () => Object.values((await stateOf(gm)).content ?? {}).map(record => record.status)).toEqual(['draft', 'draft']);
  expect(Object.values((await stateOf(player)).content ?? {})).toEqual([]);
  await studio.getByRole('button', { name: 'Escolher pacote…' }).click();
  await preview.getByRole('button', { name: 'Importar 2 como rascunhos' }).click();
  await expect(studio.getByRole('status')).toContainText('0 rascunhos criados · 2 entradas idênticas preservadas.');
  const drafts = Object.values((await stateOf(gm)).content ?? {});
  expect(drafts).toHaveLength(2);
  for (const draft of drafts) {
    const published = await gm.page.evaluate(async data => (window as unknown as { vtt: VttApi }).vtt.sendIntent({
      kind: 'content.publish', data,
    }), { id: draft.id, expectedRevision: draft.revision });
    expect(published).toMatchObject({ ok: true, value: { status: 'applied' } });
  }
  await expect.poll(async () => Object.values((await stateOf(player)).content ?? {}).map(record => record.status)).toEqual(['published', 'published']);
  for (const draft of drafts) {
    const result = await player.page.evaluate(async request => {
      const api = (window as unknown as { vtt: VttApi }).vtt;
      return request.kind === 'item' ? api.searchItems(request.name) : api.spellCatalog(0);
    }, { kind: draft.kind, name: draft.definition.name });
    expect(result).toMatchObject({ ok: true, value: expect.arrayContaining([
      expect.objectContaining({ id: draft.definition.id, name: draft.definition.name }),
    ]) });
  }
  await openTool(player, 'Compêndio');
  await expect(player.page.getByRole('region', { name: 'Compendium Studio', exact: true })).toHaveCount(0);
  expect(await player.page.evaluate(async () => (window as unknown as { vtt: VttApi }).vtt.previewStudioPackage())).toMatchObject({ ok: false });
});

test('GM installs an indexed library, reads journal and copies selected entries', async ({ table: { gm, player } }) => {
  const manifest = resolve('src/main/compendium-studio/fixtures/v2/manifest.json');
  await gm.app.evaluate(({ dialog }, path) => {
    dialog.showOpenDialog = () => Promise.resolve({ canceled: false, filePaths: [path] });
  }, manifest);
  await openTool(gm, 'Compêndio');
  await gm.page.getByRole('button', { name: 'Homebrew', exact: true }).click();
  const studio = gm.page.getByRole('region', { name: 'Compendium Studio', exact: true });
  await studio.getByRole('button', { name: 'Escolher pacote…' }).click();
  await studio.getByRole('button', { name: 'Instalar na biblioteca local' }).click();
  await expect(studio.getByText('Revisão instalada: fixture · 1.0.0')).toBeVisible();
  const library = gm.page.getByRole('region', { name: 'Biblioteca de pacotes instalados' });
  await library.getByRole('button', { name: 'Ver Sample journal' }).click();
  await expect(library.getByText('Sample notes.')).toBeVisible();
  await library.getByRole('checkbox', { name: 'Sample gear' }).check();
  await library.getByRole('checkbox', { name: 'Sample spell' }).check();
  await library.getByRole('button', { name: 'Copiar selecionados (2)' }).click();
  await expect(library.getByText(/2 rascunhos criados/)).toBeVisible();
  await expect.poll(async () => Object.values((await stateOf(gm)).content ?? {}).length).toBe(2);
  expect(Object.values((await stateOf(player)).content ?? {})).toHaveLength(0);
  const batch = gm.page.getByRole('region', { name: 'Publicar rascunhos em conjunto' });
  await batch.getByRole('button', { name: 'Publicar rascunhos em conjunto' }).click();
  await batch.getByRole('button', { name: 'Marcar tudo' }).click();
  await batch.getByRole('button', { name: 'Publicar selecionados (2)' }).click();
  await confirm(gm, 'Publicar');
  await expect.poll(async () => Object.values((await stateOf(player)).content ?? {}).map(entry => entry.status)).toEqual(['published', 'published']);
});

test('active package rules synchronize to connected and newly joined players without drafts', async ({ table: { gm, player, port }, open }) => {
  const manifest = resolve('src/main/compendium-studio/fixtures/v2/manifest.json');
  await gm.app.evaluate(({ dialog }, path) => {
    dialog.showOpenDialog = () => Promise.resolve({ canceled: false, filePaths: [path] });
  }, manifest);
  await openTool(gm, 'Compêndio');
  await gm.page.getByRole('button', { name: 'Homebrew', exact: true }).click();
  const studio = gm.page.getByRole('region', { name: 'Compendium Studio', exact: true });
  await studio.getByRole('button', { name: 'Escolher pacote…' }).click();
  await studio.getByRole('button', { name: 'Instalar na biblioteca local' }).click();
  await expect(studio.getByText('Revisão instalada: fixture · 1.0.0')).toBeVisible();
  const library = gm.page.getByRole('region', { name: 'Biblioteca de pacotes instalados' });
  await library.getByRole('button', { name: 'Ativar pacote na campanha' }).click();
  await confirm(gm, 'Ativar');
  await expect.poll(async () => (await stateOf(player)).compendiumPackages?.length).toBe(1);
  expect(Object.values((await stateOf(gm)).content ?? {})).toHaveLength(0);
  expect(Object.values((await stateOf(player)).content ?? {})).toHaveLength(0);
  const gear = await player.page.evaluate(async () => (window as unknown as { vtt: VttApi }).vtt.searchItems('Sample gear'));
  expect(gear).toMatchObject({ ok: true, value: expect.arrayContaining([expect.objectContaining({ name: 'Sample gear' })]) });
  const third = await open('Bruno');
  await joinTable(third, port);
  const spells = await third.page.evaluate(async () => (window as unknown as { vtt: VttApi }).vtt.spellCatalog(0));
  expect(spells).toMatchObject({ ok: true, value: expect.arrayContaining([expect.objectContaining({ name: 'Sample spell' })]) });
  await library.getByRole('button', { name: 'Desativar fixture' }).click();
  await confirm(gm, 'Desativar');
  await expect.poll(async () => (await stateOf(player)).compendiumPackages ?? []).toEqual([]);
  await expect.poll(async () => (await stateOf(third)).compendiumPackages ?? []).toEqual([]);
  const absent = await player.page.evaluate(async () => (window as unknown as { vtt: VttApi }).vtt.searchItems('Sample gear'));
  expect(absent).toMatchObject({ ok: true, value: [] });
});
