import { writeFileSync } from 'node:fs';
import { expect, freePort, hostCampaign, openTool, test } from './support/app';
import { canvas, createSceneMap, placeMonster, tokenOf } from './support/map';

test('About keeps focus inside, hides the lobby and restores its trigger on dismissal', async ({ open }) => {
  const { page } = await open('Lia');
  const trigger = page.getByRole('button', { name: 'Sobre', exact: true });
  await trigger.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Sobre o VTT' });
  await expect(dialog).toBeVisible();
  await expect(page.locator('#root')).toHaveJSProperty('inert', true);
  await expect(dialog).toBeFocused();
  const close = dialog.getByRole('button', { name: 'Fechar' });
  await page.keyboard.press('Tab');
  await expect(close).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(dialog.getByRole('link').last()).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(close).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.locator('#root')).toHaveJSProperty('inert', false);
  await expect(trigger).toBeFocused();
  await trigger.click();
  await dialog.getByRole('heading', { name: 'Sobre o VTT' }).click();
  await expect(dialog).toBeVisible();
  await page.mouse.click(5, 5);
  await expect(dialog).toBeHidden();
  await expect(trigger).toBeFocused();
});

test('sidebar disclosures keep a named target and save keyboard changes', async ({ open }) => {
  const gm = await open('Mestre');
  await hostCampaign(gm, 'Seções', await freePort());
  const { page } = gm;
  await openTool(gm, 'Mapas');
  const section = page.getByRole('region', { name: 'Mapas', exact: true });
  await expect(section).toHaveJSProperty('tagName', 'DIV');
  const toggle = section.getByRole('button', { name: 'Cenas da campanha' });
  const panel = section.getByRole('group', { name: 'Cenas da campanha', includeHidden: true });
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  const id = await panel.getAttribute('id');
  if (!id) throw new Error('Painel sem identificador');
  await toggle.press('Space');
  await expect(toggle).toBeFocused();
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await expect(toggle).toHaveAttribute('aria-controls', id);
  await expect(section.locator('.sidebar-section-body')).toHaveAttribute('id', id);
  await expect(section.locator('.sidebar-section-body')).toBeHidden();
  await expect.poll(() => page.evaluate(() => localStorage.getItem('vtt:sidebar:maps'))).toBe('0');
  await page.keyboard.press('Enter');
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await expect(panel.getByRole('button', { name: 'Novo mapa 2D' })).toBeVisible();
  await expect.poll(() => page.evaluate(() => localStorage.getItem('vtt:sidebar:maps'))).toBe('1');
});

test('map toolbar navigates the same way in 2D and 3D and returns focus from its panels', async ({ open }) => {
  const gm = await open('Mestre');
  await hostCampaign(gm, 'Cartografia', await freePort());
  await createSceneMap(gm, 'Porto');
  const { page } = gm;
  for (const mode of ['2D', '3D']) {
    const map = page.getByRole('region', { name: `Mapa ${mode}: Porto` });
    const toolbar = map.getByRole('toolbar');
    const targets = toolbar.getByRole('button', { name: 'Alvos' });
    const ruler = toolbar.getByRole('button', { name: 'Régua' });
    await expect(toolbar).toHaveAttribute('aria-orientation', 'vertical');
    await targets.press('ArrowDown');
    await expect(ruler).toBeFocused();
    await expect(ruler).toHaveAttribute('aria-expanded', 'false');
    await page.keyboard.press('Enter');
    await expect(ruler).toHaveAttribute('aria-expanded', 'true');
    await page.keyboard.press('Tab');
    await expect(map.getByRole('button', { name: 'Linha', exact: true })).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(ruler).toBeFocused();
    await expect(ruler).toHaveAttribute('aria-expanded', 'false');
    if (mode === '2D') {
      await toolbar.getByRole('group', { name: 'Visualizador' }).getByRole('button', { name: '3D' }).click();
    } else {
      await expect(page.getByText('Carregando mapa 3D…')).toBeHidden();
      await toolbar.getByRole('button', { name: 'Topo' }).click();
      await expect(toolbar.getByRole('button', { name: 'Topo' })).toHaveAttribute('aria-pressed', 'true');
    }
  }
});

test('toolbar navigation and dialog keys leave the 3D map selection and targets alone', async ({ open }) => {
  const gm = await open('Mestre');
  await hostCampaign(gm, 'Atalhos', await freePort());
  await createSceneMap(gm, 'Salão');
  await placeMonster(gm, 'Wolf', { name: 'Lobo' });
  const { page } = gm;
  await canvas(gm).click();
  await canvas(gm).click({ modifiers: ['Alt'] });
  const position = (await tokenOf(gm, 'Lobo'))?.position;
  await page.getByRole('group', { name: 'Visualizador' }).getByRole('button', { name: '3D' }).click();
  const toolbar = page.getByRole('toolbar', { name: 'Controles da câmera 3D' });
  await expect(toolbar).toBeVisible();
  await expect(page.getByText('Carregando mapa 3D…')).toBeHidden();
  const targets = toolbar.getByRole('button', { name: 'Alvos (1)' });
  await targets.press('ArrowUp');
  await openTool(gm, 'Opções');
  await page.getByRole('button', { name: 'VTT', exact: true }).press('Enter');
  const dialog = page.getByRole('dialog', { name: 'VTT', exact: true });
  await dialog.getByRole('button', { name: 'Sobre', exact: true }).click();
  await expect(dialog.getByRole('button', { name: 'Sobre', exact: true })).toBeFocused();
  await page.keyboard.press('r');
  await page.keyboard.press('Alt+c');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(targets).toBeVisible();
  await expect(toolbar.getByRole('button', { name: 'Régua' })).toHaveAttribute('aria-expanded', 'false');
  await expect(page.locator('.table-header .selected')).toContainText('Lobo');
  expect((await tokenOf(gm, 'Lobo'))?.position).toEqual(position);
});

test('exploring score methods keeps the active assignment until a tab is activated', async ({ open }) => {
  const gm = await open('Mestre');
  await hostCampaign(gm, 'Atributos', await freePort());
  const { page } = gm;
  await page.getByLabel('Novo personagem').fill('Lia');
  await page.getByRole('button', { name: 'Criar personagem' }).click();
  const editor = page.getByRole('region', { name: 'Atributos base' });
  const standard = editor.getByRole('tab', { name: 'Conjunto padrão' });
  const points = editor.getByRole('tab', { name: 'Compra de pontos' });
  const score = editor.getByRole('tabpanel', { name: 'Conjunto padrão' }).getByRole('combobox').first();
  await score.selectOption('15');
  await standard.press('ArrowRight');
  await expect(points).toBeFocused();
  await expect(score).toHaveValue('15');
  await page.keyboard.press('Enter');
  await expect(editor.getByRole('tabpanel', { name: 'Compra de pontos' })).toContainText('Pontos: 0');
});

test('table toolbar and grid controls support keyboard selection without closing the drawer', async ({ open }, info) => {
  const gm = await open('Mestre');
  await hostCampaign(gm, 'Gruta', await freePort());
  const { page } = gm;
  const tools = page.getByRole('toolbar', { name: 'Painéis da mesa' });
  await tools.getByRole('button', { name: 'Fichas' }).press('ArrowRight');
  const maps = tools.getByRole('button', { name: 'Mapas' });
  await expect(maps).toBeFocused();
  await expect(maps).toHaveAttribute('aria-pressed', 'false');
  await page.keyboard.press('Enter');
  await page.getByRole('button', { name: 'Novo mapa 2D' }).click();

  const path = info.outputPath('grid.png');
  const png = await gm.app.evaluate(({ nativeImage }) =>
    nativeImage.createFromBitmap(Buffer.alloc(280 * 280 * 4, 255), { width: 280, height: 280 }).toPNG().toString('base64'));
  writeFileSync(path, Buffer.from(png, 'base64'));
  await gm.app.evaluate(({ dialog }, file) => {
    dialog.showOpenDialog = () => Promise.resolve({ canceled: false, filePaths: [file] });
  }, path);
  await page.getByRole('button', { name: 'Escolher imagem…' }).click();
  const grid = page.getByRole('dialog', { name: 'Ajustar grid do mapa' });
  const recommended = grid.getByRole('tab', { name: /Recomendados/ });
  const free = grid.getByRole('tab', { name: 'Seleção livre' });
  await recommended.press('ArrowRight');
  await expect(free).toBeFocused();
  await expect(recommended).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('Space');
  const panel = grid.getByRole('tabpanel', { name: 'Seleção livre' });
  await expect(panel.getByRole('spinbutton', { name: 'Tamanho da célula (px)' })).toHaveValue('70');
  await free.press('ArrowLeft');
  await page.keyboard.press('Enter');
  const sizes = grid.getByRole('listbox', { name: 'Tamanhos recomendados em pixels' });
  await page.keyboard.press('Tab');
  await expect(sizes.getByRole('option', { selected: true })).toBeFocused();
  await page.keyboard.press('ArrowUp');
  await expect(sizes.getByRole('option', { selected: true })).toContainText('56 px');
  await grid.getByRole('button', { name: 'Aplicar grid' }).click();
  await expect(page.getByText(/56 px \/ célula/)).toBeVisible();
  const edit = page.getByRole('button', { name: 'Ajustar grid…' });
  await edit.press('Enter');
  await expect(grid).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(edit).toBeFocused();
  await expect(maps).toHaveAttribute('aria-pressed', 'true');
});

test('confirmations open inside the app, start on the safe button and return focus', async ({ hostedTable: { gm } }) => {
  const { page } = gm;
  const leave = page.getByRole('button', { name: 'Encerrar mesa', exact: true });
  const question = page.getByRole('alertdialog', { name: 'Encerrar a mesa para todos os jogadores?' });
  const cancel = question.getByRole('button', { name: 'Cancelar' });
  await leave.press('Enter');
  await expect(cancel).toBeFocused();
  if (process.env['E2E_SCREENSHOTS'] === '1') await page.screenshot({ path: test.info().outputPath('confirm.png') });
  await page.keyboard.press('Tab');
  await expect(question.getByRole('button', { name: 'Encerrar mesa' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(question).toBeHidden();
  await expect(leave).toBeFocused();
  await leave.press('Enter');
  await cancel.press('Enter');
  await expect(question).toBeHidden();
  await expect(leave).toBeVisible();
  await leave.click();
  await question.getByRole('button', { name: 'Encerrar mesa' }).click();
  await expect(page.getByRole('heading', { name: 'Hospedar mesa' })).toBeVisible();
  await expect(question).toBeHidden();
});
