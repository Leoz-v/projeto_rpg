import { dirname, join, resolve } from 'node:path';
import { cp, mkdir, readFile, writeFile } from 'node:fs/promises';
import { breakPackage } from '../src/shared/fixtures/studio-counter';
import { shiftPackage } from '../src/shared/fixtures/studio-reroll';
import { elementalPackage } from '../src/shared/fixtures/studio-elements';
import { ContentPayloadSchema } from '../src/shared/protocol/content';
import { StudioCatalogSchema, StudioManifestSchema, StudioPackRecordsSchema, StudioReportSchema } from '../src/shared/compendium-studio';
import { CharacterSchema } from 'rules-engine/schemas';
import type { VttApi } from '../src/shared/ipc';
import type { Intent } from '../src/shared/protocol';
import { type Person, confirm, expect, joinTable, openTool, test } from './support/app';
import { createMap, placeMonster, stateOf, tokenOf } from './support/map';

test('GM previews and installs the nested package from a Studio export directory', async ({ hostedTable: { gm } }) => {
  const parent = test.info().outputPath('prism_export');
  await cp(resolve('src/main/compendium-studio/fixtures/v2-artwork'), join(parent, 'projeto_rpg'), { recursive: true });
  await writeFile(join(parent, 'summary.json'), '{}');
  await gm.app.evaluate(({ dialog }, path) => {
    dialog.showOpenDialog = (...args: [Electron.OpenDialogOptions] | [Electron.BaseWindow, Electron.OpenDialogOptions]) => {
      const options = args.length === 2 ? args[1] : args[0];
      if (!options.properties?.includes('openDirectory')) throw new Error('Expected directory picker');
      return Promise.resolve({ canceled: false, filePaths: [path] });
    };
  }, parent);
  await openTool(gm, 'Compêndio');
  await gm.page.getByRole('button', { name: 'Importar', exact: true }).click();
  const studio = gm.page.getByRole('region', { name: 'Compendium Studio', exact: true });
  await studio.getByRole('button', { name: 'Escolher pasta…' }).click();
  await expect(studio.getByText('fixture · 1.0.0', { exact: true })).toBeVisible();
  await studio.getByRole('button', { name: 'Instalar na biblioteca local' }).click();
  await expect(studio.getByText('Revisão instalada: fixture · 1.0.0')).toBeVisible();
  expect((await stateOf(gm)).compendiumPackages ?? []).toEqual([]);
});

test('GM reviews a missing class against an installed Studio revision', async ({ hostedTable: { gm } }) => {
  const root = test.info().outputPath('consumer');
  await cp(resolve('src/main/compendium-studio/fixtures/v2'), root, { recursive: true });
  const spells = join(root, 'packs/spells.json');
  const records = StudioPackRecordsSchema.parse(JSON.parse(await readFile(spells, 'utf8')));
  if (!records[0]) throw new Error('Missing spell');
  records[0].classes = ['missing_class'];
  await writeFile(spells, JSON.stringify(records));
  await gm.app.evaluate(({ dialog }, paths) => {
    dialog.showOpenDialog = () => Promise.resolve({ canceled: false, filePaths: paths.splice(0, 1) });
  }, [resolve('src/main/compendium-studio/fixtures/v2-contract/manifest.json'), join(root, 'manifest.json')]);
  await openTool(gm, 'Compêndio');
  await gm.page.getByRole('button', { name: 'Importar', exact: true }).click();
  const studio = gm.page.getByRole('region', { name: 'Compendium Studio', exact: true });
  const open = studio.getByRole('button', { name: 'Escolher pacote…' });
  const install = studio.getByRole('button', { name: 'Instalar na biblioteca local' });
  await open.click();
  await install.click();
  await expect(studio.getByText(/Revisão instalada: Signal Tower/)).toBeVisible();
  await open.click();
  const choose = async () => {
    const provider = studio.getByLabel('Revisão provedora');
    await provider.selectOption({ index: 1 });
    await studio.getByRole('button', { name: /Vincular a Wayfinder/ }).click();
  };
  await choose();
  const undo = studio.getByRole('button', { name: 'Desfazer vínculo com Wayfinder' });
  await expect(undo).toBeEnabled();
  await expect(studio.getByRole('button', { name: 'Importar 1 como rascunhos' })).toBeVisible();
  await undo.click();
  await choose();
  await expect(undo).toBeEnabled();
  await install.click();
  await expect(studio.getByText(/Revisão instalada: fixture/)).toBeVisible();
  const installed = await gm.page.evaluate(() => (window as unknown as { vtt: VttApi }).vtt.listStudioPackages());
  if (!installed.ok) throw new Error(installed.error.message);
  const provider = installed.value.find(pkg => pkg.title === 'Signal Tower');
  expect(installed.value.find(pkg => pkg.title === 'fixture')?.externalDependencies).toMatchObject([
    { revision: provider?.revision, kind: 'class' },
  ]);
  await writeFile(spells, JSON.stringify(records, null, 2));
  await undo.click();
  await expect(studio.getByRole('alert')).toContainText('O pacote mudou');
  expect((await stateOf(gm)).compendiumPackages ?? []).toEqual([]);
});

test('GM previews and imports a Compendium Studio package as private drafts', async ({ table: { gm, player } }) => {
  const manifest = resolve('src/main/compendium-studio/fixtures/v2/manifest.json');
  await gm.app.evaluate(({ dialog }, path) => {
    dialog.showOpenDialog = () => Promise.resolve({ canceled: false, filePaths: [path] });
  }, manifest);
  await openTool(gm, 'Compêndio');
  await gm.page.getByRole('button', { name: 'Importar', exact: true }).click();
  const studio = gm.page.getByRole('region', { name: 'Compendium Studio', exact: true });
  await studio.getByRole('button', { name: 'Escolher pacote…' }).click();
  const preview = studio.getByRole('region', { name: 'Prévia do pacote' });
  await expect(preview.getByText('fixture · 1.0.0')).toBeVisible();
  await expect(preview.getByLabel('Resumo do pacote')).toContainText('3entradas');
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
    const result = await gm.page.evaluate(async request => {
      const api = (window as unknown as { vtt: VttApi }).vtt;
      return request.kind === 'item' ? api.searchItems(request.name) : api.spellCatalog(0);
    }, { kind: draft.kind, name: draft.definition.name });
    expect(result).toMatchObject({ ok: true, value: expect.arrayContaining([
      expect.objectContaining({ id: draft.definition.id, name: draft.definition.name }),
    ]) });
  }
  await expect(player.page.locator('#tool-catalog, .compendium-panel')).toHaveCount(0);
  await expect(player.page.getByRole('region', { name: 'Compendium Studio', exact: true })).toHaveCount(0);
  expect(await player.page.evaluate(async () => (window as unknown as { vtt: VttApi }).vtt.previewStudioPackage())).toMatchObject({ ok: false });
});

test('GM installs an indexed library, reads journal and copies selected entries', async ({ table: { gm, player } }) => {
  const manifest = resolve('src/main/compendium-studio/fixtures/v2/manifest.json');
  await gm.app.evaluate(({ dialog }, path) => {
    dialog.showOpenDialog = () => Promise.resolve({ canceled: false, filePaths: [path] });
  }, manifest);
  await openTool(gm, 'Compêndio');
  await gm.page.getByRole('button', { name: 'Importar', exact: true }).click();
  const studio = gm.page.getByRole('region', { name: 'Compendium Studio', exact: true });
  await studio.getByRole('button', { name: 'Escolher pacote…' }).click();
  await studio.getByRole('button', { name: 'Instalar na biblioteca local' }).click();
  await expect(studio.getByText('Revisão instalada: fixture · 1.0.0')).toBeVisible();
  await studio.getByRole('button', { name: /Abrir em Pacotes/ }).click();
  const library = gm.page.getByRole('region', { name: 'Biblioteca de pacotes instalados' });
  await library.locator('.studio-entry-card').filter({ hasText: 'Sample journal' }).click();
  await expect(library.getByText('Sample notes.')).toBeVisible();
  await library.getByRole('checkbox', { name: 'Sample gear' }).check();
  await library.getByRole('checkbox', { name: 'Sample spell' }).check();
  await library.getByRole('button', { name: 'Copiar selecionados (2)' }).click();
  await expect(library.getByText(/2 rascunhos criados/)).toBeVisible();
  await expect.poll(async () => Object.values((await stateOf(gm)).content ?? {}).length).toBe(2);
  expect(Object.values((await stateOf(player)).content ?? {})).toHaveLength(0);
  await gm.page.getByRole('button', { name: 'Homebrew…' }).click();
  const homebrewWin = gm.page.getByRole('dialog', { name: 'Homebrew', exact: true });
  await homebrewWin.getByRole('button', { name: 'Publicar em lote', exact: true }).click();
  const batch = homebrewWin.getByRole('region', { name: 'Publicar rascunhos em conjunto' });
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
  await gm.page.getByRole('button', { name: 'Importar', exact: true }).click();
  const studio = gm.page.getByRole('region', { name: 'Compendium Studio', exact: true });
  await studio.getByRole('button', { name: 'Escolher pacote…' }).click();
  await studio.getByRole('button', { name: 'Instalar na biblioteca local' }).click();
  await expect(studio.getByText('Revisão instalada: fixture · 1.0.0')).toBeVisible();
  await studio.getByRole('button', { name: /Abrir em Pacotes/ }).click();
  const library = gm.page.getByRole('region', { name: 'Biblioteca de pacotes instalados' });
  await library.getByRole('button', { name: 'Ativar pacote na campanha' }).click();
  await confirm(gm, 'Ativar');
  await expect.poll(async () => (await stateOf(player)).compendiumPackages?.length).toBe(1);
  const activeRevision = (await stateOf(gm)).compendiumPackages?.[0]?.revision;
  if (!activeRevision) throw new Error('Missing active revision');
  for (const client of [gm, player]) {
    const removal = await client.page.evaluate(revision =>
      (window as unknown as { vtt: VttApi }).vtt.removeStudioRevision(revision), activeRevision);
    expect(removal.ok).toBe(false);
  }
  expect(Object.values((await stateOf(gm)).content ?? {})).toHaveLength(0);
  expect(Object.values((await stateOf(player)).content ?? {})).toHaveLength(0);
  const gear = await player.page.evaluate(async () => (window as unknown as { vtt: VttApi }).vtt.searchItems('Sample gear'));
  expect(gear).toEqual({ ok: true, value: [] });
  const third = await open('Bruno');
  await joinTable(third, port);
  const spells = await third.page.evaluate(async () => (window as unknown as { vtt: VttApi }).vtt.spellCatalog(0));
  expect(spells.ok).toBe(false);
  await expect(third.page.locator('#tool-catalog')).toHaveCount(0);
  await gm.page.getByRole('dialog', { name: 'Importar e pacotes', exact: true }).getByRole('button', { name: 'Fechar', exact: true }).click();
  const browser = gm.page.getByRole('region', { name: 'Biblioteca do compêndio' });
  await browser.getByRole('region', { name: 'Livros ativos' }).getByRole('button', { name: /fixture/ }).click();
  const book = (await stateOf(third)).compendiumPackages?.[0];
  if (!book) throw new Error('Expected an active book');
  await expect(browser.getByLabel('Fonte')).toHaveValue(book.revision);
  await expect(browser.getByText('Sample gear')).toBeVisible();
  await browser.getByLabel('Categoria').selectOption('spells');
  await expect(browser.getByText('Sample spell')).toBeVisible();
  await expect(browser.getByText('Sample gear')).toHaveCount(0);
  await browser.getByLabel('Fonte').selectOption('homebrew');
  await expect(browser.getByText('Nenhuma entrada encontrada.')).toBeVisible();
  await browser.getByLabel('Fonte').selectOption(book.revision);
  await expect(browser.getByText('Sample spell')).toBeVisible();
  await gm.page.getByRole('button', { name: 'Importar', exact: true }).click();
  await gm.page.getByRole('button', { name: /Pacotes e livros ativos/ }).click();
  await library.getByRole('button', { name: 'Desativar fixture' }).click();
  await confirm(gm, 'Desativar');
  await expect.poll(async () => (await stateOf(player)).compendiumPackages ?? []).toEqual([]);
  await expect.poll(async () => (await stateOf(third)).compendiumPackages ?? []).toEqual([]);
  await expect(browser.getByText(/Esta revisão deixou de estar ativa/)).toBeVisible();
  await expect(browser.getByText('Sample spell')).toHaveCount(0);
  const absent = await player.page.evaluate(async () => (window as unknown as { vtt: VttApi }).vtt.searchItems('Sample gear'));
  expect(absent).toMatchObject({ ok: true, value: [] });
  await library.getByText('Identidade da revisão').click();
  await library.getByRole('button', { name: 'Remover revisão da biblioteca…' }).click();
  await confirm(gm, 'Remover revisão');
  await expect(library.getByText('Revisão removida da biblioteca local.', { exact: true })).toBeVisible();
  await expect(library.getByText(/Nenhum pacote instalado/)).toBeVisible();
});

test('active artwork is visible to players and creature tokens use packaged variants', async ({ table: { gm, player } }) => {
  const manifest = resolve('src/main/compendium-studio/fixtures/v2-artwork/manifest.json');
  const portrait = 'e0f73b30848c1f8e98e1438530a49b2890262308666531a76381b6d70b351555';
  const variants = ['b4f1acdfd6aa2a1a71c2ef3ee0959754bc7f145cfa2a56fe8bcff61d2ab5879b', '93d9b1f4be959acb69b34864d7b0ce526f6707a97c93f718f2b8f21f0aa869ff'] as const;
  await gm.app.evaluate(({ dialog }, path) => {
    dialog.showOpenDialog = () => Promise.resolve({ canceled: false, filePaths: [path] });
  }, manifest);
  await openTool(gm, 'Compêndio');
  await gm.page.getByRole('button', { name: 'Importar', exact: true }).click();
  const studio = gm.page.getByRole('region', { name: 'Compendium Studio', exact: true });
  await studio.getByRole('button', { name: /Escolher pacote/ }).click();
  await studio.getByRole('button', { name: 'Instalar na biblioteca local' }).click();
  await expect(studio.getByText('Revisão instalada: fixture · 1.0.0')).toBeVisible();
  await studio.getByRole('button', { name: /Abrir em Pacotes/ }).click();
  const library = gm.page.getByRole('region', { name: 'Biblioteca de pacotes instalados' });
  await library.getByRole('button', { name: 'Ativar pacote na campanha' }).click();
  await confirm(gm, 'Ativar');
  await expect.poll(async () => (await stateOf(player)).compendiumPackages?.length).toBe(1);
  const result = await gm.page.evaluate(async () => {
    const api = (window as unknown as { vtt: VttApi }).vtt;
    const [gear, spells, browser] = await Promise.all([
      api.searchItems('Sample gear'), api.spellCatalog(0),
      api.browseCompendium({ query: 'Sample creature', category: 'all', source: 'all', page: 0 }),
    ]);
    return { gear, spells, browser };
  });
  expect(result.gear).toMatchObject({ ok: true, value: expect.arrayContaining([expect.objectContaining({ name: 'Sample gear', image: 'vtt-asset://' + portrait })]) });
  expect(result.spells).toMatchObject({ ok: true, value: expect.arrayContaining([expect.objectContaining({ name: 'Sample spell', presentation: expect.objectContaining({ image: expect.stringMatching(/^vtt-asset:\/\/[a-f0-9]{64}$/) }) })]) });
  expect(result.browser).toMatchObject({ ok: true, value: { entries: expect.arrayContaining([expect.objectContaining({ name: 'Sample creature', image: 'vtt-asset://' + portrait })]) } });
  const loaded = await player.page.evaluate(async hash => {
    const img = new Image();
    img.src = 'vtt-asset://' + hash;
    await img.decode();
    return img.naturalWidth;
  }, portrait);
  expect(loaded).toBe(1);
  if (!result.spells.ok) throw new Error('Spell catalog unavailable');
  const spellImage = result.spells.value.find(entry=>entry.name==='Sample spell')?.presentation?.image;
  if (!spellImage) throw new Error('SVG spell icon missing');
  expect(spellImage).toBe('vtt-asset://abf3c3e4e877ac5f66e2dd5e7302972539e367db4974ed9113a740b7b67f128f');
  const svgMime=await player.page.evaluate(async src=>(await fetch(src)).headers.get('content-type'),spellImage);
  expect(svgMime).toBe('image/svg+xml');
  const dimensions=await player.page.evaluate(async src=>{
    const img=new Image(); img.src=src; await img.decode();
    return [img.naturalWidth,img.naturalHeight];
  },spellImage);
  expect(dimensions).toEqual([64,32]);
  await gm.page.getByRole('dialog', { name: 'Importar e pacotes', exact: true }).getByRole('button', { name: 'Fechar', exact: true }).click();
  await createMap(gm, 'Artwork map');
  await placeMonster(gm, 'Sample creature', { name: 'Painted creature', owner: 'Ana' });
  const token = await tokenOf(gm, 'Painted creature');
  expect(token?.npcPortrait).toBe(portrait);
  expect(variants).toContain(token?.image);
  await expect.poll(() => tokenOf(player, 'Painted creature')).toMatchObject({ npcPortrait: portrait, image: token?.image });
});

test('first edit of an active Studio spell preserves its published SVG portrait', async ({ hostedTable: { gm } }) => {
  const manifest = resolve('src/main/compendium-studio/fixtures/v2-artwork/manifest.json');
  await gm.app.evaluate(({ dialog }, path) => {
    dialog.showOpenDialog = () => Promise.resolve({ canceled: false, filePaths: [path] });
  }, manifest);
  await openTool(gm, 'Compêndio');
  await gm.page.getByRole('button', { name: 'Importar', exact: true }).click();
  const studio = gm.page.getByRole('region', { name: 'Compendium Studio', exact: true });
  await studio.getByRole('button', { name: /Escolher pacote/ }).click();
  await studio.getByRole('button', { name: 'Instalar na biblioteca local' }).click();
  await expect(studio.getByText('Revisão instalada: fixture · 1.0.0')).toBeVisible();
  await studio.getByRole('button', { name: /Abrir em Pacotes/ }).click();
  await gm.page.getByRole('region', { name: 'Biblioteca de pacotes instalados' }).getByRole('button', { name: 'Ativar pacote na campanha' }).click();
  await confirm(gm,'Ativar');
  await expect.poll(async()=> (await stateOf(gm)).compendiumPackages?.length).toBe(1);
  await gm.page.getByRole('dialog', { name: 'Importar e pacotes', exact: true }).getByRole('button', { name: 'Fechar', exact: true }).click();
  const library=gm.page.getByRole('region',{name:'Biblioteca do compêndio'});
  await library.getByRole('button',{name:'Ver todas as entradas'}).click();
  await library.getByLabel('Buscar no compêndio').fill('Sample spell');
  const card=library.getByRole('list',{name:'Entradas do compêndio'}).locator('.compendium-sheet-card').filter({hasText:'Sample spell'});
  await card.dblclick();
  const reference=gm.page.getByRole('dialog',{name:'Sample spell',exact:true});
  const image=reference.locator('.item-image-container img');
  const src=await image.getAttribute('src');
  if (!src) throw new Error('Missing source portrait');
  expect(src).toMatch(/^vtt-asset:/);
  await reference.getByRole('button',{name:'Ações da definição da magia',exact:true}).click();
  await gm.page.getByRole('menuitem',{name:'Editar entrada',exact:true}).click();
  const edit=gm.page.getByRole('dialog',{name:'Sample spell',exact:true}).filter({has:gm.page.getByRole('region',{name:'Editar magia',exact:true})});
  await expect(edit.locator('.item-image-container img')).toHaveAttribute('src',src);
  await edit.getByRole('button',{name:'Fechar ficha'}).click();
  await expect(reference.locator('.item-image-container img')).toHaveAttribute('src',src);
  expect(Object.values((await stateOf(gm)).content??{})).toHaveLength(0);
});

test('GM reads verified journal artwork and returns from a linked entry', async ({ hostedTable: { gm } }) => {
  const root = test.info().outputPath('illustrated');
  await cp(resolve('src/main/compendium-studio/fixtures/v2-artwork'), root, { recursive: true });
  const file = join(root, 'packs/journals.json');
  const journals = StudioPackRecordsSchema.parse(JSON.parse(await readFile(file, 'utf8')));
  if (!journals[0]) throw new Error('Missing fixture journal');
  journals[0].pages = [
    { name: 'Mapa da torre', image: 'assets/e0f73b30848c1f8e98e1438530a49b2890262308666531a76381b6d70b351555.png', item: 'fixture_d8deac9f5dd3cb8616d1' },
    { name: 'Notas', text: 'Texto preservado', image: 'https://example.invalid/never-fetch' },
  ];
  await writeFile(file, JSON.stringify(journals));
  await gm.app.evaluate(({ dialog }, path) => {
    dialog.showOpenDialog = () => Promise.resolve({ canceled: false, filePaths: [path] });
  }, join(root, 'manifest.json'));
  await openTool(gm, 'Compêndio');
  await gm.page.getByRole('button', { name: 'Importar', exact: true }).click();
  await gm.page.getByRole('button', { name: 'Escolher pacote…' }).click();
  await gm.page.getByRole('button', { name: 'Instalar na biblioteca local' }).click();
  await gm.page.getByRole('button', { name: /Abrir em Pacotes/ }).click();
  const library = gm.page.getByRole('region', { name: 'Biblioteca de pacotes instalados' });
  await library.locator('.studio-entry-card').filter({ hasText: 'Sample journal' }).click();
  const detail = library.getByRole('region', { name: 'Detalhes da entrada' });
  const picture = detail.getByRole('img', { name: 'Mapa da torre' });
  await picture.scrollIntoViewIfNeeded();
  await expect.poll(() => picture.evaluate(node => node instanceof HTMLImageElement && node.naturalWidth > 0)).toBe(true);
  await expect(detail.getByText('Imagem indisponível nesta revisão.')).toBeVisible();
  await detail.getByRole('button', { name: 'Sample gear' }).click();
  await detail.getByRole('button', { name: 'Voltar à referência' }).click();
  await expect(detail.getByText('Texto preservado')).toBeVisible();
});

test('GM materializes reference journals, roll tables and actor drafts without exposing private rolls', async ({ table: { gm, player } }) => {
  const manifest = resolve('src/main/compendium-studio/fixtures/v2-artwork/manifest.json');
  await gm.app.evaluate(({ dialog }, path) => {
    dialog.showOpenDialog = () => Promise.resolve({ canceled: false, filePaths: [path] });
  }, manifest);
  await openTool(gm, 'Compêndio');
  await gm.page.getByRole('button', { name: 'Importar', exact: true }).click();
  const studio = gm.page.getByRole('region', { name: 'Compendium Studio', exact: true });
  await studio.getByRole('button', { name: /Escolher pacote/ }).click();
  await studio.getByRole('button', { name: 'Instalar na biblioteca local' }).click();
  await expect(studio.getByText('Revisão instalada: fixture · 1.0.0')).toBeVisible();
  await studio.getByRole('button', { name: /Abrir em Pacotes/ }).click();
  const library = gm.page.getByRole('region', { name: 'Biblioteca de pacotes instalados' });
  await library.locator('.studio-entry-card').filter({ hasText: 'Sample actor' }).click();
  let actions = library.getByRole('region', { name: 'Usar na campanha' });
  await actions.getByRole('button', { name: 'Criar personagem a partir do modelo' }).click();
  await confirm(gm, 'Confirmar');
  await expect(actions.getByRole('status')).toContainText('Rascunho de personagem criado');
  const actor = Object.values((await stateOf(gm)).characters).find(entry=>entry.name==='Sample actor');
  expect(actor).toMatchObject({baseScores:null,steps:[],inventory:{items:[]},portrait:'e0f73b30848c1f8e98e1438530a49b2890262308666531a76381b6d70b351555'});
  expect(actor?.journal?.[0]?.content).toContain('Imported gear');
  if (!actor) throw new Error('Actor missing');
  await library.locator('.studio-entry-card').filter({ hasText: 'Sample journal' }).click();
  actions=library.getByRole('region',{name:'Usar na campanha'});
  await actions.getByLabel('Diário de destino').selectOption(actor.id);
  await actions.getByRole('button',{name:'Copiar páginas para a ficha'}).click();
  await confirm(gm,'Confirmar');
  await expect(actions.getByRole('status')).toContainText('Páginas copiadas');
  expect((await stateOf(gm)).characters[actor.id]?.journal?.[0]?.content).toBe('Sample notes.');
  await library.locator('.studio-entry-card').filter({ hasText: 'Sample folder' }).click();
  await library.locator('.studio-entry-card').filter({ hasText: 'Nested folder' }).click();
  await expect(library.getByRole('navigation',{name:'Pasta do pacote'})).toContainText('Nested folder');
  await library.locator('.studio-entry-card').filter({ hasText: 'Sample table' }).click();
  actions=library.getByRole('region',{name:'Usar na campanha'});
  await actions.getByRole('button',{name:'Rolar tabela'}).click();
  await confirm(gm,'Confirmar');
  await expect(actions.getByRole('status')).toContainText('Resultado registrado');
  expect((await stateOf(gm)).chat.at(-1)).toMatchObject({kind:'roll',visibility:'gm',tableResult:'A secret reward.'});
  await expect.poll(async ()=>(await stateOf(player)).chat.at(-1)).toMatchObject({kind:'hidden_roll'});
  expect(JSON.stringify((await stateOf(player)).chat)).not.toContain('A secret reward.');
  await actions.getByLabel('Resultado público').check();
  await actions.getByRole('button',{name:'Rolar tabela'}).click();
  await confirm(gm,'Confirmar');
  await expect.poll(async ()=>(await stateOf(player)).chat.at(-1)).toMatchObject({kind:'roll',visibility:'public',tableResult:'A secret reward.'});
  await library.getByRole('button',{name:'Todas as pastas',exact:true}).click();
  await library.locator('.studio-entry-card').filter({ hasText: 'Unique table' }).click();
  await expect(library.getByText(/Tabela sem reposição/)).toBeVisible();
  await expect(library.getByRole('button',{name:'Rolar tabela'})).toHaveCount(0);
  const unauthorized=await player.page.evaluate(async ()=>(window as unknown as {vtt:VttApi}).vtt.sendIntent({kind:'studio.reference',data:{action:'table',table:{name:'Forbidden',formula:'1d6',rows:[{range:[1,6],text:'Forbidden'}]},visibility:'public'}}));
  expect(unauthorized).toMatchObject({ok:true,value:{status:'rejected'}});
});

test('GM previews and replaces an active package revision without losing rules or art', async ({ table: { gm, player } }) => {
  const selectManifest = async (folder: string) => {
    await gm.app.evaluate(({ dialog }, path) => {
      dialog.showOpenDialog = () => Promise.resolve({ canceled: false, filePaths: [path] });
    }, resolve('src/main/compendium-studio/fixtures', folder, 'manifest.json'));
  };
  await selectManifest('v2');
  await openTool(gm, 'Compêndio');
  await gm.page.getByRole('button', { name: 'Importar', exact: true }).click();
  const studio = gm.page.getByRole('region', { name: 'Compendium Studio', exact: true });
  const library = gm.page.getByRole('region', { name: 'Biblioteca de pacotes instalados' });
  const install = async () => {
    await gm.page.getByRole('button', { name: 'Importar pacote', exact: true }).click();
    await studio.getByRole('button', { name: /Escolher pacote/ }).click();
    await studio.getByRole('button', { name: 'Instalar na biblioteca local' }).click();
    await expect(studio.getByText('Revisão instalada: fixture · 1.0.0')).toBeVisible();
    await studio.getByRole('button', { name: /Abrir em Pacotes/ }).click();
  };
  await install();
  await library.getByRole('button', { name: 'Ativar pacote na campanha' }).click();
  await confirm(gm, 'Ativar');
  await expect.poll(async () => (await stateOf(player)).compendiumPackages?.[0]?.records).toBe(2);
  const first = (await stateOf(player)).compendiumPackages?.[0];
  if (!first) throw new Error('Missing active revision');
  await selectManifest('v2-artwork');
  await install();
  await expect(library.getByLabel('Pacote e revisão').locator('option')).toHaveCount(2);
  const installed = await gm.page.evaluate(() => (window as unknown as { vtt: VttApi }).vtt.listStudioPackages());
  if (!installed.ok) throw new Error('Missing installed packages');
  const second = installed.value.find(pkg => pkg.revision !== first.revision);
  if (!second) throw new Error('Missing second revision');
  await library.getByLabel('Pacote e revisão').selectOption(second.revision);
  await library.getByRole('button', { name: 'Trocar revisão ativa' }).click();
  await expect(gm.page.getByText(/1 novas, 0 alteradas, 0 removidas e 2 preservadas/)).toBeVisible();
  expect((await stateOf(player)).compendiumPackages).toEqual([first]);
  await confirm(gm, 'Trocar revisão');
  await expect.poll(async () => (await stateOf(player)).compendiumPackages?.[0]?.revision).toBe(second.revision);
  const result = await gm.page.evaluate(() => (window as unknown as { vtt: VttApi }).vtt.searchItems('Sample gear'));
  expect(result).toMatchObject({ ok: true, value: expect.arrayContaining([expect.objectContaining({
    name: 'Sample gear', image: 'vtt-asset://e0f73b30848c1f8e98e1438530a49b2890262308666531a76381b6d70b351555',
  })]) });
  expect(Object.values((await stateOf(gm)).content ?? {})).toHaveLength(0);
  await library.getByLabel('Pacote e revisão').selectOption(first.revision);
  await library.getByRole('button', { name: 'Trocar revisão ativa' }).click();
  await confirm(gm, 'Trocar revisão');
  await expect.poll(async () => (await stateOf(player)).compendiumPackages?.[0]?.revision).toBe(first.revision);
});

test('GM confirms live item reconciliation and both clients retain the same inventory instance', async ({ table: { gm, player } }, testInfo) => {
  // Two synthetic revisions use the SRD ring mechanics with the stable fixture source identity.
  const source = resolve('src/main/compendium-studio/fixtures/v2');
  const files = await readFile(resolve('packages/rules-engine/src/srd/data/magic-items.json'), 'utf8');
  const ring = StudioPackRecordsSchema.parse(JSON.parse(files)).find(entry => entry.id === 'ring_of_protection');
  if (!ring) throw new Error('Ring fixture missing');
  const identity = StudioPackRecordsSchema.parse(JSON.parse(await readFile(join(source, 'packs/equipment.json'), 'utf8')))[0];
  if (!identity) throw new Error('Gear fixture missing');
  const first = ContentPayloadSchema.parse({ kind: 'item', definition: { ...ring, id: 'homebrew_ring_fixture', name: identity.name } });
  if (first.kind !== 'item' || first.definition.kind !== 'magic_item') throw new Error('Invalid ring fixture');
  const versions = await Promise.all(['1.0.0', '1.0.1'].map(async (version, index) => {
    const folder = testInfo.outputPath('revision-' + String(index));
    await cp(source, folder, { recursive: true });
    const manifest = StudioManifestSchema.parse(JSON.parse(await readFile(join(folder, 'manifest.json'), 'utf8')));
    await writeFile(join(folder, 'manifest.json'), JSON.stringify({ ...manifest, version }));
    const definition = { ...first.definition, id: identity.id, ...(index ? { attunement: undefined, activation: 'equipped' } : {}) };
    await writeFile(join(folder, 'packs/equipment.json'), JSON.stringify([definition]));
    return join(folder, 'manifest.json');
  }));
  const [oldManifest, newManifest] = versions;
  if (!oldManifest || !newManifest) throw new Error('Missing revisions');
  const choose = async (path: string) => gm.app.evaluate(({ dialog }, file) => {
    dialog.showOpenDialog = () => Promise.resolve({ canceled: false, filePaths: [file] });
  }, path);
  await choose(oldManifest);
  await openTool(gm, 'Compêndio');
  await gm.page.getByRole('button', { name: 'Importar', exact: true }).click();
  const studio = gm.page.getByRole('region', { name: 'Compendium Studio', exact: true });
  const library = gm.page.getByRole('region', { name: 'Biblioteca de pacotes instalados' });
  const install = async (version: string) => {
    await gm.page.getByRole('button', { name: 'Importar pacote', exact: true }).click();
    await studio.getByRole('button', { name: /Escolher pacote/ }).click();
    await studio.getByRole('button', { name: 'Instalar na biblioteca local' }).click();
    await expect(studio.getByText('Revisão instalada: fixture · ' + version)).toBeVisible();
    await studio.getByRole('button', { name: /Abrir em Pacotes/ }).click();
  };
  await install('1.0.0');
  await library.getByRole('button', { name: 'Ativar pacote na campanha' }).click();
  await confirm(gm, 'Ativar');
  await expect.poll(async () => (await stateOf(player)).compendiumPackages?.[0]?.version).toBe('1.0.0');
  const search = await gm.page.evaluate(() => (window as unknown as { vtt: VttApi }).vtt.searchItems('Sample gear'));
  if (!search.ok || !search.value[0]) throw new Error('Imported item missing');
  const itemId = search.value[0].id;
  expect(await player.page.evaluate(() => (window as unknown as { vtt: VttApi }).vtt.sendIntent({ kind: 'character.create', data: { name: 'Ana migration' } })))
    .toMatchObject({ ok: true, value: { status: 'applied' } });
  // A resposta do Host pode chegar antes do estado novo: espera a tela do jogador recebê-lo.
  const findCharacter = async () => Object.values((await stateOf(player)).characters).find(character => character.name === 'Ana migration')?.id;
  await expect.poll(findCharacter).toBeDefined();
  const characterId = await findCharacter();
  if (!characterId) throw new Error('Missing character');
  expect(await player.page.evaluate(data => (window as unknown as { vtt: VttApi }).vtt.sendIntent({ kind: 'inventory.add', data }), { characterId, itemId }))
    .toMatchObject({ ok: true, value: { status: 'applied' } });
  const findCopy = async () => (await stateOf(player)).characters[characterId]?.inventory.items.find(row => row.itemId === itemId);
  await expect.poll(findCopy).toBeDefined();
  const copy = await findCopy();
  if (!copy) throw new Error('Missing inventory instance');
  expect(await player.page.evaluate(data => (window as unknown as { vtt: VttApi }).vtt.sendIntent({ kind: 'inventory.update', data }),
    { characterId, instanceId: copy.instanceId, attuned: true, equipped: true })).toMatchObject({ ok: true, value: { status: 'applied' } });
  await choose(newManifest);
  await install('1.0.1');
  await expect(library.getByLabel('Pacote e revisão').locator('option')).toHaveCount(2);
  const installed = await gm.page.evaluate(() => (window as unknown as { vtt: VttApi }).vtt.listStudioPackages());
  if (!installed.ok) throw new Error('Missing package list');
  const second = installed.value.find(pkg => pkg.version === '1.0.1');
  if (!second) throw new Error('Missing target revision');
  await library.getByLabel('Pacote e revisão').selectOption(second.revision);
  await library.getByRole('button', { name: 'Trocar revisão ativa' }).click();
  await expect(gm.page.getByText(/Sample gear .*sintonização foi desfeita/)).toBeVisible();
  expect((await stateOf(gm)).characters[characterId]?.inventory.items[0]).toMatchObject({ instanceId: copy.instanceId, attuned: true });
  await confirm(gm, 'Trocar revisão');
  await expect.poll(async () => (await stateOf(player)).compendiumPackages?.[0]?.revision).toBe(second.revision);
  const migrated = { instanceId: copy.instanceId, itemId, equipped: true, attuned: false, quantity: copy.quantity };
  await expect.poll(async () => (await stateOf(player)).characters[characterId]?.inventory.items[0]).toMatchObject(migrated);
  await expect.poll(async () => (await stateOf(gm)).characters[characterId]?.inventory.items[0]).toMatchObject(migrated);
});

test('GM upgrades creature statistics and retains the placed NPC state on both clients', async ({ table: { gm, player } }, testInfo) => {
  const source = resolve('src/main/compendium-studio/fixtures/v2-artwork');
  const folder = testInfo.outputPath('creature-revision');
  await cp(source, folder, { recursive: true });
  const manifest = StudioManifestSchema.parse(JSON.parse(await readFile(join(folder, 'manifest.json'), 'utf8')));
  await writeFile(join(folder, 'manifest.json'), JSON.stringify({ ...manifest, version: '1.1.0' }));
  const creatures = StudioPackRecordsSchema.parse(JSON.parse(await readFile(join(folder, 'packs/creatures.json'), 'utf8')));
  await writeFile(join(folder, 'packs/creatures.json'), JSON.stringify(creatures.map(creature => ({
    ...creature, ac: 17, hp: { average: 20, formula: '4d8+2' }, size: ['medium', 'small'],
  }))));
  const choose = async (path: string) => gm.app.evaluate(({ dialog }, file) => {
    dialog.showOpenDialog = () => Promise.resolve({ canceled: false, filePaths: [file] });
  }, path);
  await choose(join(source, 'manifest.json'));
  await openTool(gm, 'Compêndio');
  await gm.page.getByRole('button', { name: 'Importar', exact: true }).click();
  const studio = gm.page.getByRole('region', { name: 'Compendium Studio', exact: true });
  const library = gm.page.getByRole('region', { name: 'Biblioteca de pacotes instalados' });
  const install = async (version: string) => {
    await gm.page.getByRole('button', { name: 'Importar pacote', exact: true }).click();
    await studio.getByRole('button', { name: /Escolher pacote/ }).click();
    await studio.getByRole('button', { name: 'Instalar na biblioteca local' }).click();
    await expect(studio.getByText('Revisão instalada: fixture · ' + version)).toBeVisible();
    await studio.getByRole('button', { name: /Abrir em Pacotes/ }).click();
  };
  await install('1.0.0');
  await library.getByRole('button', { name: 'Ativar pacote na campanha' }).click();
  await confirm(gm, 'Ativar');
  await expect.poll(async () => (await stateOf(player)).compendiumPackages?.[0]?.version).toBe('1.0.0');
  await gm.page.getByRole('dialog', { name: 'Importar e pacotes', exact: true }).getByRole('button', { name: 'Fechar', exact: true }).click();
  await createMap(gm, 'Migration map');
  await placeMonster(gm, 'Sample creature', { name: 'Existing NPC', owner: 'Ana' });
  const original = await tokenOf(gm, 'Existing NPC');
  if (!original?.monsterId) throw new Error('Missing NPC');
  expect(original.hp?.max).toBe(8);
  await openTool(gm, 'Compêndio');
  await gm.page.getByRole('button', { name: 'Importar', exact: true }).click();
  await choose(join(folder, 'manifest.json'));
  await install('1.1.0');
  await expect(library.getByLabel('Pacote e revisão').locator('option')).toHaveCount(2);
  const installed = await gm.page.evaluate(() => (window as unknown as { vtt: VttApi }).vtt.listStudioPackages());
  if (!installed.ok) throw new Error('Missing packages');
  const second = installed.value.find(pkg => pkg.version === '1.1.0');
  if (!second) throw new Error('Missing new revision');
  await library.getByLabel('Pacote e revisão').selectOption(second.revision);
  await library.getByRole('button', { name: 'Trocar revisão ativa' }).click();
  await expect(gm.page.getByText(/Criaturas em uso: Sample creature .*PV das instâncias preservados/)).toBeVisible();
  await confirm(gm, 'Trocar revisão');
  await expect.poll(async () => (await stateOf(player)).compendiumPackages?.[0]?.revision).toBe(second.revision);
  await expect.poll(() => tokenOf(gm, 'Existing NPC')).toEqual(original);
  await expect.poll(() => tokenOf(player, 'Existing NPC')).toMatchObject({ id: original.id, hp: original.hp, npcPortrait: original.npcPortrait, image: original.image });
  const block = await player.page.evaluate(id => (window as unknown as { vtt: VttApi }).vtt.monsterBlock(id), original.monsterId);
  expect(block).toMatchObject({ ok: true, value: { creature: { ac: 17, hp: { average: 20 }, size: ['medium', 'small'] } } });
});

test('GM updates a character class revision and both clients derive the new sheet from unchanged choices', async ({ table: { gm, player } }, testInfo) => {
  const source = resolve('src/main/compendium-studio/fixtures/v2');
  const rules = StudioPackRecordsSchema.parse(JSON.parse(await readFile(resolve('packages/rules-engine/src/srd/data/classes.json'), 'utf8')));
  const fighter = rules.find(entry => entry.id === 'fighter');
  if (!fighter) throw new Error('Missing fighter fixture');
  const alias = 'fixture_class';
  const name = 'Package fighter';
  const first = ContentPayloadSchema.parse({ kind: 'class', definition: { ...fighter, id: 'homebrew_fixture_class', name } });
  if (first.kind !== 'class') throw new Error('Wrong class fixture');
  const manifests = await Promise.all(['1.0.0', '1.0.1'].map(async (version, index) => {
    const folder = testInfo.outputPath('class-revision-' + String(index));
    await cp(source, folder, { recursive: true });
    const manifest = StudioManifestSchema.parse(JSON.parse(await readFile(join(folder, 'manifest.json'), 'utf8')));
    const pack = { id: 'classes', title: 'Classes', type: 'class', count: 1, format: 'rules-engine', path: 'packs/classes.json', supplement: 'supplements/classes.json' };
    await writeFile(join(folder, 'manifest.json'), JSON.stringify({ ...manifest, version, packs: [...manifest.packs, pack] }));
    const catalog = StudioCatalogSchema.parse(JSON.parse(await readFile(join(folder, 'catalog.json'), 'utf8')));
    catalog[alias] = { name, collection: 'classes', sourcePack: 'classes', sourceId: 'synthetic_fighter', links: {} };
    await writeFile(join(folder, 'catalog.json'), JSON.stringify(catalog));
    const report = StudioReportSchema.parse(JSON.parse(await readFile(join(folder, 'conversion-report.json'), 'utf8')));
    await writeFile(join(folder, 'conversion-report.json'), JSON.stringify({ ...report, converted: { ...report.converted, classes: 1 } }));
    await writeFile(join(folder, pack.path), JSON.stringify([{ ...first.definition, id: alias, ...(index ? { hitDie: 12 } : {}) }]));
    await writeFile(join(folder, pack.supplement), JSON.stringify({ [alias]: { _id: 'synthetic_fighter' } }));
    return join(folder, 'manifest.json');
  }));
  const [oldManifest, newManifest] = manifests;
  if (!oldManifest || !newManifest) throw new Error('Missing package revisions');
  const choose = async (path: string) => gm.app.evaluate(({ dialog }, file) => {
    dialog.showOpenDialog = () => Promise.resolve({ canceled: false, filePaths: [file] });
  }, path);
  await choose(oldManifest);
  await openTool(gm, 'Compêndio');
  await gm.page.getByRole('button', { name: 'Importar', exact: true }).click();
  const studio = gm.page.getByRole('region', { name: 'Compendium Studio', exact: true });
  const library = gm.page.getByRole('region', { name: 'Biblioteca de pacotes instalados' });
  const install = async (version: string) => {
    await gm.page.getByRole('button', { name: 'Importar pacote', exact: true }).click();
    await studio.getByRole('button', { name: /Escolher pacote/ }).click();
    await studio.getByRole('button', { name: 'Instalar na biblioteca local' }).click();
    await expect(studio.getByText('Revisão instalada: fixture · ' + version)).toBeVisible();
    await studio.getByRole('button', { name: /Abrir em Pacotes/ }).click();
  };
  await install('1.0.0');
  await library.getByRole('button', { name: 'Ativar pacote na campanha' }).click();
  await confirm(gm, 'Ativar');
  await expect.poll(async () => (await stateOf(player)).compendiumPackages?.[0]?.version).toBe('1.0.0');
  const options = await player.page.evaluate(() => (window as unknown as { vtt: VttApi }).vtt.creationOptions());
  if (!options.ok) throw new Error(options.error.message);
  const classId = options.value.classes.find(entry => entry.name === name)?.id;
  if (!classId) throw new Error('Missing imported class');
  expect(await player.page.evaluate(() => (window as unknown as { vtt: VttApi }).vtt.sendIntent({ kind: 'character.create', data: { name: 'Migrating character' } })))
    .toMatchObject({ ok: true, value: { status: 'applied' } });
  const characterId = Object.values((await stateOf(player)).characters).find(character => character.name === 'Migrating character')?.id;
  if (!characterId) throw new Error('Missing character');
  const fixture = CharacterSchema.parse((JSON.parse(await readFile(resolve('packages/rules-engine/tests/fixtures/dwarf-fighter-5.json'), 'utf8')) as { character: unknown }).character);
  const steps = CharacterSchema.shape.steps.parse(JSON.parse(JSON.stringify(fixture.steps.slice(0, 3)).replaceAll('"fighter"', JSON.stringify(classId))));
  expect(await player.page.evaluate(data => (window as unknown as { vtt: VttApi }).vtt.sendIntent({ kind: 'character.update', data }),
    { characterId, baseScores: fixture.baseScores, steps })).toMatchObject({ ok: true, value: { status: 'applied' } });
  const original = (await stateOf(gm)).characters[characterId];
  if (!original) throw new Error('Missing GM character');
  const originalSheet = await player.page.evaluate(id => (window as unknown as { vtt: VttApi }).vtt.characterSheet(id), characterId);
  if (!originalSheet.ok || !originalSheet.value.sheet) throw new Error('Missing initial sheet');
  const expectedHp = originalSheet.value.sheet.hpMax.total + 2;
  await choose(newManifest);
  await install('1.0.1');
  await expect(library.getByLabel('Pacote e revisão').locator('option')).toHaveCount(2);
  const installed = await gm.page.evaluate(() => (window as unknown as { vtt: VttApi }).vtt.listStudioPackages());
  if (!installed.ok) throw new Error('Missing package list');
  const next = installed.value.find(pkg => pkg.version === '1.0.1');
  if (!next) throw new Error('Missing new revision');
  await library.getByLabel('Pacote e revisão').selectOption(next.revision);
  await library.getByRole('button', { name: 'Trocar revisão ativa' }).click();
  await expect(gm.page.getByText(/Personagens em uso: Migrating character .*PV máximos/)).toBeVisible();
  await confirm(gm, 'Trocar revisão');
  await expect.poll(async () => (await stateOf(player)).compendiumPackages?.[0]?.revision).toBe(next.revision);
  expect((await stateOf(gm)).characters[characterId]).toEqual(original);
  await expect.poll(() => player.page.evaluate(id => (window as unknown as { vtt: VttApi }).vtt.characterSheet(id), characterId))
    .toMatchObject({ ok: true, value: { sheet: { complete: true, hpMax: { total: expectedHp } } } });
});

async function send(client: Person, intent: Intent) {
  const outcome = await client.page.evaluate(i => (window as unknown as { vtt: VttApi }).vtt.sendIntent(i), intent);
  expect(outcome).toMatchObject({ ok: true, value: { status: 'applied' } });
}

async function createCaster(player: Person) {
  await send(player, { kind: 'character.create', data: { name: 'Caster' } });
  const characterId = Object.values((await stateOf(player)).characters).find(c => c.name === 'Caster')?.id;
  if (!characterId) throw new Error('Missing player wizard');
  const fixture = CharacterSchema.parse((JSON.parse(await readFile(resolve('packages/rules-engine/tests/fixtures/elf-wizard-7.json'), 'utf8')) as { character: unknown }).character);
  await send(player, { kind: 'character.update', data: { characterId, baseScores: fixture.baseScores, steps: fixture.steps } });
  return characterId;
}

test('GM activates compiled Studio spells and players receive the native catalog', async ({ table: { gm, player } }) => {
  const manifest = resolve('src/main/compendium-studio/fixtures/v2-combat/manifest.json');
  await gm.app.evaluate(({ dialog }, path) => {
    dialog.showOpenDialog = () => Promise.resolve({ canceled: false, filePaths: [path] });
  }, manifest);
  await openTool(gm, 'Compêndio');
  await gm.page.getByRole('button', { name: 'Importar', exact: true }).click();
  const studio = gm.page.getByRole('region', { name: 'Compendium Studio', exact: true });
  await studio.getByRole('button', { name: 'Escolher pacote…' }).click();
  await expect(studio.getByText('3 compiladas · 0 nativas · 0 manuais')).toBeVisible();
  await studio.getByText('Cobertura da automação de magias').click();
  await expect(studio.getByText(/area_template \+ saving_throw \+ slot_scaling/)).toBeVisible();
  await studio.getByRole('button', { name: 'Instalar na biblioteca local' }).click();
  await studio.getByRole('button', { name: /Abrir em Pacotes/ }).click();
  const library = gm.page.getByRole('region', { name: 'Biblioteca de pacotes instalados' });
  await library.locator('.studio-entry-card').filter({ hasText: 'Tidal Ring' }).click();
  const detail = library.getByRole('region', { name: 'Detalhes da entrada' });
  await expect(detail.getByText('Programa compilado para as regras nativas')).toBeVisible();
  await expect(detail.getByText('Esfera de raio 10 ft')).toBeVisible();
  await expect(detail.getByText(/1d8 por círculo/)).toBeVisible();
  await library.getByRole('button', { name: 'Ativar pacote na campanha' }).click();
  await confirm(gm, 'Ativar');
  await expect.poll(async () => (await stateOf(player)).compendiumPackages?.length).toBe(1);
  const catalog = await gm.page.evaluate(() => (window as unknown as { vtt: VttApi }).vtt.spellCatalog(1));
  if (!catalog.ok) throw new Error('Missing GM spell catalog');
  expect(catalog.value.map(spell => spell.name)).toEqual(expect.arrayContaining(['Tidal Ring', 'Signal Bolt', 'Measured Spark']));
  const spellId = catalog.value.find(spell => spell.name === 'Tidal Ring')?.id;
  if (!spellId) throw new Error('Missing imported sphere');
  await gm.page.getByRole('dialog', { name: 'Importar e pacotes', exact: true }).getByRole('button', { name: 'Fechar', exact: true }).click();
  await createMap(gm, 'Studio spells');
  const mapId = (await stateOf(gm)).activeMapId ?? '';
  const characterId = await createCaster(player);
  await send(gm, { kind: 'adjustment.add', data: { characterId, name: 'Tidal Ring', effects: [
    { type: 'grant_spell', spellId, ability: 'int', uses: 'slot' },
  ] } });
  await send(gm, { kind: 'token.create', data: { mapId, name: 'Caster', characterId, position: { x: 200, y: 300 }, size: 'medium' } });
  await send(gm, { kind: 'token.create', data: { mapId, name: 'Target', monsterId: 'commoner', position: { x: 700, y: 300 }, size: 'medium' } });
  await expect.poll(async () => Object.keys((await stateOf(player)).tokens)).toHaveLength(2);
  await send(player, { kind: 'spell.cast', data: { characterId, spellId, using: { slot: { level: 3 } } } });
  const cast = (await stateOf(gm)).chat.findLast(e => e.kind === 'spell_cast');
  expect(cast?.effect).toMatchObject({ area: { shape: 'sphere', radius: 10 },
    parts: [{ kind: 'save', ability: 'dex', damage: [{ dice: '4d8', type: 'cold' }] }] });
  const entryId = cast?.id ?? '';
  await send(gm, { kind: 'template.place', data: { mapId, at: { x: 7, y: 3 }, source: { entryId, part: 0 } } });
  const template = Object.values((await stateOf(gm)).templates)[0];
  if (!template) throw new Error('Missing Studio template');
  expect(template.targets).toEqual([(await tokenOf(gm, 'Target'))?.id]);
  await send(gm, { kind: 'spell.effect', data: { entryId, part: 0, targetTokenIds: template.targets, templateId: template.id } });
  const resolved = await stateOf(gm);
  expect(resolved.chat.filter(e => e.kind === 'save_roll')).toMatchObject([{ ability: 'dex' }]);
  expect(resolved.characters[characterId]?.spellSlotsSpent.byLevel['3']).toBe(1);
  expect(Object.keys(resolved.templates)).toHaveLength(0);
});

async function installReactions(gm: Person, player: Person, files: Record<string, unknown>, count: number, level = 1) {
  const root = test.info().outputPath('reactions');
  for (const [path, value] of Object.entries(files)) {
    await mkdir(dirname(join(root, path)), { recursive: true });
    await writeFile(join(root, path), JSON.stringify(value));
  }
  await gm.app.evaluate(({ dialog }, path) => {
    dialog.showOpenDialog = () => Promise.resolve({ canceled: false, filePaths: [path] });
  }, join(root, 'manifest.json'));
  await openTool(gm, 'Compêndio');
  await gm.page.getByRole('button', { name: 'Importar', exact: true }).click();
  const studio = gm.page.getByRole('region', { name: 'Compendium Studio', exact: true });
  await studio.getByRole('button', { name: 'Escolher pacote…' }).click();
  await expect(studio.getByText(String(count) + ' compiladas · 0 nativas · 0 manuais')).toBeVisible();
  await studio.getByRole('button', { name: 'Instalar na biblioteca local' }).click();
  await studio.getByRole('button', { name: /Abrir em Pacotes/ }).click();
  await gm.page.getByRole('button', { name: 'Ativar pacote na campanha' }).click();
  await confirm(gm, 'Ativar');
  await gm.page.getByRole('dialog', { name: 'Importar e pacotes', exact: true }).getByRole('button', { name: 'Fechar', exact: true }).click();
  await expect.poll(async () => (await stateOf(player)).compendiumPackages?.length).toBe(1);
  const catalog = await gm.page.evaluate(n => (window as unknown as { vtt: VttApi }).vtt.spellCatalog(n), level);
  if (!catalog.ok) throw new Error('Missing GM spell catalog');
  return catalog.value;
}

test('Studio interruption offers a check or automatic cancellation for a monster upcast', async ({ table: { gm, player } }) => {
  const catalog = await installReactions(gm, player, breakPackage(), 1, 3);
  const spellId = catalog.find(s => s.name === 'Signal Break')?.id;
  if (!spellId) throw new Error('Missing reaction');
  await createMap(gm, 'Break');
  const mapId = (await stateOf(gm)).activeMapId ?? '';
  const characterId = await createCaster(player);
  await send(gm, { kind: 'adjustment.add', data: { characterId, name: 'Break', effects: [
    { type: 'grant_spell', spellId, ability: 'int', uses: 'slot' },
  ] } });
  await send(gm, { kind: 'token.create', data: { mapId, name: 'Caster', characterId, position: { x: 200, y: 300 }, size: 'medium' } });
  await send(gm, { kind: 'token.create', data: { mapId, name: 'Mage', monsterId: 'mage', position: { x: 600, y: 300 }, size: 'medium' } });
  const caster = (await tokenOf(gm, 'Caster'))?.id ?? '';
  const mage = (await tokenOf(gm, 'Mage'))?.id ?? '';
  await send(gm, { kind: 'combat.start', data: { tokenIds: [caster, mage] } });
  await send(gm, { kind: 'monster.cast', data: { tokenId: mage, spellId: 'fireball' } });
  const target = (await stateOf(gm)).chat.findLast(e => e.kind === 'spell_cast');
  expect(target).toMatchObject({ level: 3, castLevel: 4 });
  const chat = player.page.getByRole('region', { name: 'Chat e rolagens' });
  if (!await chat.isVisible()) await player.page.getByRole('button', { name: 'Chat', exact: true }).click();
  await expect(chat.getByRole('button', { name: 'Signal Break (Caster, 3º) · teste CD 14' })).toBeVisible();
  await chat.getByRole('button', { name: 'Signal Break (Caster, 4º) · automática' }).click();
  await expect.poll(async () => (await stateOf(gm)).chat.findLast(e => e.kind === 'spell_countered')?.entryOf).toBe(target?.id);
  await expect.poll(async () => (await stateOf(player)).characters[characterId]?.spellSlotsSpent.byLevel['4']).toBe(1);
  const resolved = await stateOf(gm);
  expect(resolved.chat.findLast(e => e.kind === 'spell_cast')?.counter).toMatchObject({ kind: 'automatic', targetLevel: 4 });
  expect(resolved.chat.some(e => e.kind === 'save_roll')).toBe(false);
  expect(resolved.combat?.usedReactions).toHaveLength(1);
});

test('GM interrupts a successful NPC check and the player spends the transferred advantage', async ({ table: { gm, player } }) => {
  const catalog = await installReactions(gm, player, shiftPackage(), 1);
  const spellId = catalog.find(s => s.name === 'Signal Shift')?.id;
  if (!spellId) throw new Error('Missing reaction');
  await createMap(gm, 'Shift');
  const mapId = (await stateOf(gm)).activeMapId ?? '';
  const characterId = await createCaster(player);
  await send(gm, { kind: 'adjustment.add', data: { characterId, name: 'Shift', effects: [
    { type: 'grant_spell', spellId, ability: 'int', uses: 'slot' },
  ] } });
  await send(gm, { kind: 'token.create', data: { mapId, name: 'Caster', characterId, position: { x: 200, y: 300 }, size: 'medium' } });
  await send(gm, { kind: 'token.create', data: { mapId, name: 'Scout', monsterId: 'commoner', position: { x: 300, y: 300 }, size: 'medium' } });
  const caster = (await tokenOf(gm, 'Caster'))?.id ?? '';
  const scout = (await tokenOf(gm, 'Scout'))?.id ?? '';
  await send(gm, { kind: 'combat.start', data: { tokenIds: [caster, scout] } });
  await send(gm, { kind: 'roll.npc_d20', data: { tokenId: scout, target: { kind: 'ability', ability: 'str' }, visibility: 'public' } });
  const chat = gm.page.getByRole('region', { name: 'Chat e rolagens' });
  if (!await chat.isVisible()) await gm.page.getByRole('button', { name: 'Chat', exact: true }).click();
  await chat.getByLabel('CD do teste').fill('1');
  await chat.getByLabel('Quem recebe Vantagem').selectOption(caster);
  await chat.getByRole('button', { name: 'Signal Shift · Caster · 1º', exact: true }).click();
  await expect.poll(async () => (await stateOf(player)).combat?.effects.some(e => e.kind === 'roll_advantage')).toBe(true);
  await send(player, { kind: 'roll.d20', data: { characterId, target: { kind: 'skill', skill: 'arcana' }, visibility: 'public' } });
  await expect.poll(async () => (await stateOf(gm)).chat.findLast(e => e.kind === 'd20_roll')?.mode).toBe('advantage');
  expect((await stateOf(gm)).combat?.effects.some(e => e.kind === 'roll_advantage')).toBe(false);
});

test('player intercepts one element of a Studio spell before the GM applies damage', async ({ table: { gm, player } }) => {
  const catalog = await installReactions(gm, player, elementalPackage(), 2);
  const flash = catalog.find(s => s.name === 'Signal Flash')?.id;
  const coil = catalog.find(s => s.name === 'Signal Coil')?.id;
  if (!flash || !coil) throw new Error('Missing spells');
  await createMap(gm, 'Elements');
  const mapId = (await stateOf(gm)).activeMapId ?? '';
  const characterId = await createCaster(player);
  await send(gm, { kind: 'adjustment.add', data: { characterId, name: 'Elements', effects: [
    { type: 'grant_spell', spellId: flash, ability: 'int', uses: 'slot' },
    { type: 'grant_spell', spellId: coil, ability: 'int', uses: 'slot' },
  ] } });
  await send(gm, { kind: 'token.create', data: { mapId, name: 'Caster', characterId, position: { x: 200, y: 300 }, size: 'medium' } });
  const tokenId = (await tokenOf(gm, 'Caster'))?.id ?? '';
  await send(gm, { kind: 'combat.start', data: { tokenIds: [tokenId] } });
  await expect.poll(async () => (await stateOf(player)).combat?.round).toBe(1);
  await send(player, { kind: 'spell.cast', data: { characterId, spellId: flash, using: { slot: { level: 1 } },
    effects: [{ part: 0, targetTokenIds: [tokenId] }] } });
  const pending = Object.values((await stateOf(gm)).proposals)[0];
  if (!pending) throw new Error('Missing proposal');
  const fire = pending.parts.find(p => p.type === 'fire')?.amount ?? 0;
  expect(fire).toBeGreaterThan(0);
  await player.page.getByRole('button', { name: 'Signal Coil · Fogo · 2º', exact: true }).click();
  await expect.poll(async () => (await stateOf(gm)).proposals[pending.id]?.amount).toBe(pending.amount - Math.ceil(fire / 2));
  await expect.poll(async () => (await stateOf(player)).combat?.effects.find(e => e.kind === 'stored_element')?.stored).toEqual({ type: 'fire', dice: '2d6' });
  await send(gm, { kind: 'damage.apply', data: { proposalId: pending.id } });
  await expect.poll(async () => (await stateOf(player)).proposals[pending.id]).toBeUndefined();
});
