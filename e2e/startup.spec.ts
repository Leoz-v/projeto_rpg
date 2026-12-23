import type { Page } from '@playwright/test';
import { chat, expect, freePort, hostCampaign, test } from './support/app';

/** A abertura com barra de progresso (nota 0318): a mesa carrega depois da tela inicial. */

const opening = (page: Page) => page.locator('#opening');
const stages = (page: Page) => page.evaluate(() => Object.keys(JSON.parse(localStorage.getItem('vtt:opening-times') ?? '{}') as object));

test('the app opens on the lobby and loads the table in the background', async ({ open }) => {
  const { page } = await open('Mestre');
  await expect(page.getByRole('heading', { name: 'Hospedar mesa' })).toBeVisible();
  await expect(opening(page)).toBeHidden();
  await expect.poll(() => stages(page)).toEqual(['base', 'app', 'state', 'maps', 'dice', 'sheets', 'table']);
  await expect(opening(page)).toBeHidden();
});

test('a table opened before its screen is ready waits with the progress bar', async ({ open }) => {
  const gm = await open('Mestre');
  let release = () => {};
  const held = new Promise<void>((resolve) => { release = resolve; });
  await gm.page.route(/TableScreen-.*\.js/, async (route) => { await held; await route.continue(); });
  await gm.page.reload();
  const hosting = hostCampaign(gm, 'Mina Perdida', await freePort());
  await expect(opening(gm.page)).toContainText('Abrindo a mesa…');
  const bar = gm.page.getByRole('progressbar', { name: 'Progresso da abertura' });
  await expect.poll(async () => Number(await bar.getAttribute('aria-valuenow'))).toBeGreaterThan(20);
  if (process.env['SHOTS']) await gm.page.screenshot({ path: `${process.env['SHOTS']}/opening.png` });
  release();
  await hosting;
  await expect(opening(gm.page)).toBeHidden();
  await expect(chat(gm)).toBeVisible();
  // Recarregar com a mesa aberta volta direto para ela.
  await gm.page.reload();
  await expect(chat(gm)).toBeVisible();
  await expect(opening(gm.page)).toBeHidden();
});
