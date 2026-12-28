import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Asset3dCatalogStatus, VttApi } from '../src/shared/ipc';
import { expect, openTool, test } from './support/app';

test('refreshes local models through the worker and reuses unchanged headers', async ({ hostedTable: { gm } }) => {
  const { page } = gm;
  const profile = await gm.app.evaluate(({ app }) => app.getPath('userData'));
  const folder = join(profile, '3d-assets', 'Teste do catálogo');
  await mkdir(folder, { recursive: true });

  await openTool(gm, 'Mapas');
  await page.getByRole('button', { name: 'Novo mapa 3D', exact: true }).click();
  await page.locator('[data-tool="ASSET"]').click();
  const reload = page.getByRole('button', { name: 'Recarregar', exact: true });
  await expect(reload).toBeVisible();
  await expect.poll(() => page.evaluate(async () => {
    const status = await (window as unknown as { vtt: VttApi }).vtt.get3dAssetCatalogStatus();
    return status.ok ? status.value.phase : 'error';
  })).toBe('idle');
  await writeFile(join(folder, 'Vaso de indexação.obj'), 'v 0 0 0\nv 1 1 1\nv 1 0 0\nf 1 2 3\n');

  await page.evaluate(() => {
    const browser = window as unknown as { vtt: VttApi; catalogEvents: Asset3dCatalogStatus[]; catalogLabels: string[] };
    browser.catalogEvents = [];
    browser.catalogLabels = [];
    browser.vtt.on3dAssetCatalogStatus(event => { browser.catalogEvents.push(event); });
    const inspector = document.querySelector('.vtt3d-editor-root .inspector');
    if (!inspector) throw new Error('Editor 3D não encontrado');
    new MutationObserver(() => {
      const label = inspector.querySelector('#as-index-status:not([hidden]) [role="status"]');
      if (label?.textContent) browser.catalogLabels.push(label.textContent);
    }).observe(inspector, { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden'] });
  });
  await reload.click();
  await expect.poll(() => page.evaluate(() => {
    const events = (window as unknown as { catalogEvents: Asset3dCatalogStatus[] }).catalogEvents;
    return events.map(event => event.phase);
  })).toEqual(expect.arrayContaining(['discovering', 'indexing', 'idle']));
  expect(await page.evaluate(() => (window as unknown as { catalogLabels: string[] }).catalogLabels.some(text => text.startsWith('Indexando ')))).toBe(true);
  await expect(reload).toBeEnabled();
  await page.locator('#as-search').fill('Vaso de indexação');
  await expect(page.locator('[data-asset-key]').filter({ hasText: /Vaso de indexação/ })).toBeVisible();
  await page.evaluate(() => { (window as unknown as { catalogEvents: Asset3dCatalogStatus[] }).catalogEvents.length = 0; });
  await reload.click();
  await expect.poll(() => page.evaluate(() => {
    const events = (window as unknown as { catalogEvents: Asset3dCatalogStatus[] }).catalogEvents;
    return events.some(event => event.phase === 'indexing' && event.processed === event.total && event.total > 0 && event.reused === event.total);
  })).toBe(true);
  await expect(reload).toBeEnabled();
});

test('sculpt height mask keeps the range and live readouts in sync', async ({ hostedTable: { gm } }) => {
  const { page } = gm;
  await openTool(gm, 'Mapas');
  await page.getByRole('button', { name: 'Novo mapa 3D', exact: true }).click();
  await page.locator('[data-tool="SCULPT"]').click();

  const radius = page.locator('#sc-radius');
  await radius.press('End');
  await expect(radius.locator('..').locator('strong')).toHaveText('10 células (50 ft)');

  await page.locator('#sc-mask-mode').selectOption('HEIGHT');
  const min = page.locator('#sc-mask-min-h');
  const max = page.locator('#sc-mask-max-h');
  await min.press('End');
  await max.press('Home');
  await expect(max).toHaveValue(await min.inputValue());
  await expect(max.locator('..').locator('strong')).toHaveText('80,0 ft');
  await min.press('Home');
  await max.press('Home');
  await min.press('End');
  await expect(min).toHaveValue(await max.inputValue());
  await expect(min.locator('..').locator('strong')).toHaveText('-40,0 ft');
});

test('3D editor localizes new-map presets and terrain painting', async ({ hostedTable: { gm } }) => {
  const { page } = gm;
  await openTool(gm, 'Mapas');
  await page.getByRole('button', { name: 'Novo mapa 3D', exact: true }).click();
  await page.locator('[data-action="new-map"]').click();
  await expect(page.getByText('Escaramuça', { exact: true })).toBeVisible();
  await expect(page.locator('#nm-underlay option[value="1"]')).toHaveText('Grama de prado');
  await page.locator('#nm-cancel').click();
  await page.locator('[data-tool="PAINT"]').click();
  await page.locator('[data-layer="UNDERLAY"]').click();
  await expect(page.locator('[data-layer="UNDERLAY"]')).toHaveText('Solo base');
  await expect(page.getByText('Materiais do solo base', { exact: true })).toBeVisible();
  await expect(page.locator('[data-layer="OVERLAY"]')).toHaveText('Revestimento');
  await page.locator('[data-layer="OVERLAY"]').click();
  await expect(page.getByText('Materiais de revestimento', { exact: true })).toBeVisible();
  await expect(page.locator('[data-mat="102"]')).toContainText('Piso de madeira');
  await page.locator('[data-layer="ERASE_OVERLAY"]').click();
  await expect(page.getByText('Remova o revestimento para expor o solo base.', { exact: true })).toBeVisible();
});

// Keep independent UI paths separate: CI renders 3D frames in software and
// a long sequence of unrelated controls can exhaust the entire test budget.
test('3D editor localizes sculpt filters and liquid presets', async ({ hostedTable: { gm } }) => {
  const { page } = gm;
  await openTool(gm, 'Mapas');
  await page.getByRole('button', { name: 'Novo mapa 3D', exact: true }).click();
  await page.locator('[data-tool="SCULPT"]').click();
  await page.locator('#sc-mask-mode').selectOption('UNDERLAY');
  await expect(page.locator('#sc-mask-mode option[value="UNDERLAY"]')).toHaveText('Por material do solo base');
  await page.locator('#sc-mask-mode').selectOption('OVERLAY');
  await expect(page.locator('#sc-mask-mode option[value="OVERLAY"]')).toHaveText('Por material do revestimento');
  await page.locator('[data-tool="LIQUID"]').click();
  await expect(page.locator('[data-lq-preset="clear_water"]')).toContainText('Água cristalina');
  await expect(page.locator('[data-lq-step="0.25"]')).toHaveText('0,25 cél.');
});

test('3D editor searches localized and original model names without changing catalog identity', async ({ hostedTable: { gm } }) => {
  const { page } = gm;
  await openTool(gm, 'Mapas');
  await page.getByRole('button', { name: 'Novo mapa 3D', exact: true }).click();
  await page.locator('[data-tool="ASSET"]').click();
  await page.locator('#as-search').fill('tocha de parede');
  const torch = page.locator('[data-asset-key="greyvein.wall_torch"]');
  await expect(torch).toContainText('Tocha de parede');
  await page.locator('#as-search').fill('wall torch');
  await expect(torch).toBeVisible();
  await torch.click();
  await expect(page.locator('.asset-active-name')).toHaveText('Tocha de parede');
  await expect(page.locator('.asset-active-name')).toHaveAttribute('title', 'Tocha de parede (Wall torch)');
});


test('terrain blend controls preserve independent layer presets and support undo', async ({ hostedTable: { gm } }) => {
  const { page } = gm;
  await openTool(gm, 'Mapas');
  await page.getByRole('button', { name: 'Novo mapa 3D', exact: true }).click();
  await page.locator('[data-tool="PAINT"]').click();
  await page.locator('[data-layer="UNDERLAY"]').click();
  const preset = page.locator('#pt-blend-preset');
  await expect(preset).toHaveValue('classic');
  await expect(preset.locator('option:checked')).toHaveText('Clássico');
  await expect(preset.locator('option:not([disabled])')).toHaveCount(6);
  await preset.selectOption('wide');
  await expect(page.locator('#pt-blend-window')).toHaveValue('17');
  await page.locator('#pt-blend-strength').press('Home');
  await expect(preset).toHaveValue('custom');
  await expect(page.locator('#pt-blend-strength')).toHaveValue('0');
  await page.locator('[data-action="undo"]').click();
  await expect(preset).toHaveValue('wide');
  await expect(page.locator('#pt-blend-strength')).toHaveValue('100');
  await page.locator('[data-maplayer="interior"]').click();
  await expect(preset).toHaveValue('classic');
  await preset.selectOption('subtle');
  await page.locator('[data-maplayer="surface"]').click();
  await expect(preset).toHaveValue('wide');
  await page.locator('[data-maplayer="interior"]').click();
  await expect(preset).toHaveValue('subtle');
  await page.locator('[data-action="undo"]').click();
  await expect(preset).toHaveValue('classic');
  await page.locator('[data-action="redo"]').click();
  await expect(preset).toHaveValue('subtle');
});

test('organic terrain preset and color variation controls support undo', async ({ hostedTable: { gm } }) => {
  const { page } = gm;
  await openTool(gm, 'Mapas');
  await page.getByRole('button', { name: 'Novo mapa 3D', exact: true }).click();
  await page.locator('[data-tool="PAINT"]').click();
  await page.locator('[data-layer="UNDERLAY"]').click();
  const preset = page.locator('#pt-blend-preset');
  await preset.selectOption('organic');
  await expect(page.locator('#pt-blend-variation')).toHaveValue('180');
  await expect(page.locator('#pt-blend-patch-scale')).toHaveValue('65');
  await page.locator('#pt-blend-variation').press('Home');
  await expect(preset).toHaveValue('custom');
  await page.locator('[data-action="undo"]').click();
  await expect(preset).toHaveValue('organic');
});

test('terrain blend presets and color variation persist independently after reopening a saved map', async ({ hostedTable: { gm } }) => {
  const { page } = gm;
  await openTool(gm, 'Mapas');
  await page.getByRole('button', { name: 'Novo mapa 3D', exact: true }).click();
  await page.locator('[data-tool="PAINT"]').click();
  await page.locator('[data-layer="UNDERLAY"]').click();
  const preset = page.locator('#pt-blend-preset');
  await preset.selectOption('wide');
  await page.locator('[data-maplayer="interior"]').click();
  await preset.selectOption('organic');
  // Save in the disposable campaign and reopen the editor from the actual map.
  await page.locator('[data-action="vtt-save"]').click();
  await expect(page.getByRole('dialog', { name: 'Editor de mapa 3D' })).toHaveCount(0);
  await expect(page.locator('.map canvas')).toBeVisible();
  await expect(page.locator('.map-loading')).toHaveCount(0);
  await page.getByRole('button', { name: 'Editar mapa 3D', exact: true }).click();
  await page.locator('[data-tool="PAINT"]').click();
  await page.locator('[data-layer="UNDERLAY"]').click();
  await expect(preset).toHaveValue('wide');
  await page.locator('[data-maplayer="interior"]').click();
  await expect(preset).toHaveValue('organic');
  await expect(page.locator('#pt-blend-variation')).toHaveValue('180');
  await expect(page.locator('#pt-blend-patch-scale')).toHaveValue('65');
});
