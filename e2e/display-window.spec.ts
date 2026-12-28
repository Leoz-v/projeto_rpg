import type { VttApi, WindowDisplayPatch } from '../src/shared/ipc';
import { expect, type Person, openTool, test } from './support/app';
import { createMap, placeMonster, tokenOf } from './support/map';

const nativeDisplay = (person: Person) => person.app.evaluate(({ BrowserWindow }) => {
  const win = BrowserWindow.getAllWindows()[0];
  if (!win) throw new Error('Janela não encontrada.');
  return { fullscreen: win.isFullScreen(), menu: win.isMenuBarVisible(), autoHide: win.isMenuBarAutoHide() };
});

// On Windows, fullscreen moves an offscreen test window onto a monitor. Keep it invisible
// to the developer while running the actual native fullscreen transition.
async function avoidDesktopInterruption(person: Person) {
  await person.app.evaluate(({ BrowserWindow }) => {
    if (process.platform === 'win32' && process.env['VTT_OFFSCREEN_WINDOW']) BrowserWindow.getAllWindows()[0]?.setOpacity(0);
  });
}

async function pressNativeF11(person: Person) {
  await person.app.evaluate(({ BrowserWindow }) => {
    const window = BrowserWindow.getAllWindows()[0];
    if (!window) throw new Error('Janela não encontrada.');
    window.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'F11' });
    window.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'F11' });
  });
}

test('native menu and fullscreen controls stay synchronized and local', async ({ table: { gm, player }, open }) => {
  const { page } = gm;
  await avoidDesktopInterruption(gm);
  await avoidDesktopInterruption(player);
  await expect.poll(() => nativeDisplay(gm)).toEqual({ fullscreen: false, menu: false, autoHide: false });
  await expect.poll(() => nativeDisplay(player)).toEqual({ fullscreen: false, menu: false, autoHide: false });
  const enter = page.getByRole('button', { name: 'Entrar em tela cheia', exact: true });
  const exit = page.getByRole('button', { name: 'Sair da tela cheia', exact: true });
  await expect(enter).toBeEnabled();
  await expect(enter).toHaveAttribute('aria-pressed', 'false');
  const invalidResult = await page.evaluate(async () => (window as unknown as { vtt: VttApi }).vtt.setWindowDisplay({
    fullscreen: 'yes',
  } as unknown as WindowDisplayPatch));
  expect(invalidResult.ok).toBe(false);

  await openTool(gm, 'Opções');
  await page.getByRole('button', { name: 'VTT', exact: true }).click();
  const settings = page.getByRole('dialog', { name: 'VTT', exact: true });
  await settings.getByRole('button', { name: 'Tela e janela' }).click();
  const startup = settings.getByRole('combobox', { name: 'Modo de inicialização' });
  await expect(startup).toHaveValue('maximized');
  await startup.selectOption('normal');
  const menu = settings.getByLabel('Mostrar barra de menu');
  if (process.env['E2E_SCREENSHOTS'] === '1') await page.screenshot({ path: test.info().outputPath('display-settings.png') });
  const fullscreen = settings.getByLabel('Tela cheia (F11)');
  await expect(menu).not.toBeChecked();
  // As caixas só mudam quando a janela nativa confirma: `check` e `uncheck` exigiriam a mudança no próprio clique.
  await menu.click();
  await expect(menu).toBeChecked();
  await expect.poll(() => nativeDisplay(gm)).toEqual({ fullscreen: false, menu: true, autoHide: false });
  await expect.poll(() => nativeDisplay(player)).toEqual({ fullscreen: false, menu: false, autoHide: false });

  // The settings checkbox uses the native window, not DOM fullscreen.
  await fullscreen.click();
  await expect.poll(() => nativeDisplay(gm)).toMatchObject({ fullscreen: true, menu: false });
  await expect(fullscreen).toBeChecked();
  await fullscreen.click();
  await expect.poll(() => nativeDisplay(gm)).toMatchObject({ fullscreen: false, menu: true });
  await expect(fullscreen).not.toBeChecked();
  await settings.getByRole('button', { name: 'Fechar', exact: true }).click();
  await enter.click();
  await expect.poll(() => nativeDisplay(gm)).toMatchObject({ fullscreen: true, menu: false });
  await expect(exit).toHaveAttribute('aria-pressed', 'true');

  // F11 toggles that very same native state instead of a second renderer-only state.
  await pressNativeF11(gm);
  await expect.poll(() => nativeDisplay(gm)).toMatchObject({ fullscreen: false, menu: true });
  await expect(enter).toHaveAttribute('aria-pressed', 'false');
  await pressNativeF11(gm);
  await expect(exit).toBeVisible();
  await exit.click();
  await expect.poll(() => nativeDisplay(gm)).toMatchObject({ fullscreen: false, menu: true });

  await player.page.getByRole('button', { name: 'Entrar em tela cheia' }).click();
  await expect.poll(() => nativeDisplay(player)).toMatchObject({ fullscreen: true, menu: false });
  await player.page.getByRole('button', { name: 'Sair da tela cheia' }).click();
  await expect.poll(() => nativeDisplay(player)).toMatchObject({ fullscreen: false, menu: false });

  // The menu preference survives app restart even outside a table.
  await gm.app.close();
  const reopened = await open(gm.name, { nativeStartup: true });
  await expect.poll(() => nativeDisplay(reopened)).toEqual({ fullscreen: false, menu: true, autoHide: false });
  await expect.poll(() => reopened.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.isMaximized())).toBe(false);
});

test('a fresh app opens maximized without entering fullscreen', async ({ open }) => {
  const person = await open('Janela nova', { nativeStartup: true });
  await expect.poll(() => person.app.evaluate(({ BrowserWindow }) => {
    const win = BrowserWindow.getAllWindows()[0];
    return win ? { maximized: win.isMaximized(), fullscreen: win.isFullScreen() } : null;
  })).toEqual({ maximized: true, fullscreen: false });
});

test('interface scale is local and keeps the manually chosen map zoom', async ({ table: { gm, player } }) => {
  const { page } = gm;
  await page.setViewportSize({ width: 1600, height: 900 });
  await createMap(gm, 'Arena');
  const zoom = page.getByRole('group', { name: 'Zoom do mapa' });
  await zoom.getByRole('button', { name: 'Aproximar' }).click();
  const mapZoom = await zoom.locator('output').innerText();
  await openTool(gm, 'Opções');
  await page.getByRole('button', { name: 'VTT', exact: true }).click();
  const settings = page.getByRole('dialog', { name: 'VTT', exact: true });
  await settings.getByRole('button', { name: 'Tela e janela' }).click();
  const scale = settings.getByRole('combobox', { name: 'Escala da interface' });
  await expect(scale).toHaveValue('100');
  const originalPixelRatio = await page.evaluate(() => window.devicePixelRatio);
  await scale.selectOption('125');
  const nativeScale = (person: Person) => person.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.webContents.getZoomFactor());
  await expect.poll(() => nativeScale(gm)).toBeCloseTo(1.25);
  await expect.poll(() => page.evaluate(() => window.devicePixelRatio)).toBeCloseTo(originalPixelRatio * 1.25);
  await expect.poll(() => nativeScale(player)).toBe(1);
  await expect(scale).toHaveValue('125');
  await settings.getByRole('button', { name: 'Fechar', exact: true }).click();
  await expect(zoom.locator('output')).toHaveText(mapZoom);
  await placeMonster(gm, 'Wolf', { name: 'Lobo' });
  expect(await tokenOf(gm, 'Lobo')).toBeDefined();
});

test('native window reopens at its saved normal size and position with the saved interface scale', async ({ open }) => {
  const person = await open('Posição da janela', { nativeStartup: true });
  const configured = await person.page.evaluate(() => (window as unknown as { vtt: VttApi }).vtt.setWindowDisplay({
    startupMode: 'normal', interfaceScale: 90,
  }));
  expect(configured.ok).toBe(true);
  await person.app.evaluate(({ BrowserWindow }) => { BrowserWindow.getAllWindows()[0]?.unmaximize(); });
  await expect.poll(() => person.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.isMaximized())).toBe(false);
  const bounds = await person.app.evaluate(({ BrowserWindow, screen }) => {
    const win = BrowserWindow.getAllWindows()[0];
    if (!win) throw new Error('Janela não encontrada.');
    const area = screen.getPrimaryDisplay().workArea;
    const requested = { x: area.x + 50, y: area.y + 60, width: Math.min(980, area.width - 50), height: Math.min(650, area.height - 60) };
    win.setBounds(requested);
    return requested;
  });
  await expect.poll(() => person.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.getBounds())).toEqual(bounds);
  await person.app.close();
  const reopened = await open(person.name, { nativeStartup: true });
  await expect.poll(() => reopened.app.evaluate(({ BrowserWindow }) => {
    const win = BrowserWindow.getAllWindows()[0];
    return win ? { bounds: win.getBounds(), scale: win.webContents.getZoomFactor(), maximized: win.isMaximized() } : null;
  })).toEqual({ bounds, scale: 0.9, maximized: false });
});
