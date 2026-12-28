import { createHash } from 'node:crypto';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { type AddressInfo, createServer, type Socket } from 'node:net';
import { dirname, join } from 'node:path';
import type { VttApi } from '../src/shared/ipc';
import { chat, expect, lobbyForm, type Person, requestJoin, say, test } from './support/app';
import { createMap, stateOf } from './support/map';

test('joining shows the wait and can be cancelled while the Host is silent', async ({ open }, info) => {
  // Aceita a conexão e nunca responde.
  const sockets: Socket[] = [];
  const silent = createServer((socket) => { sockets.push(socket); socket.on('error', () => undefined); });
  await new Promise<void>((resolve) => { silent.listen(0, '127.0.0.1', resolve); });
  try {
    const player = await open('Ana');
    await requestJoin(player, (silent.address() as AddressInfo).port);
    const form = lobbyForm(player, 'Entrar em mesa');
    await expect(form.getByText('Procurando o Host…')).toBeVisible();
    await expect(form.locator('.loading-notice')).toHaveCSS('opacity', '1');
    if (process.env['E2E_SCREENSHOTS'] === '1') await player.page.screenshot({ path: info.outputPath('joining.png') });
    await form.getByRole('button', { name: 'Cancelar' }).click();
    await expect(form.getByRole('button', { name: 'Entrar na mesa' })).toBeEnabled();
    await expect(form.getByText('Procurando o Host…')).toBeHidden();
    await expect(player.page.getByRole('alert')).toHaveCount(0);
  } finally {
    for (const socket of sockets) socket.destroy();
    silent.close();
  }
});

test('a map image shows its progress, reports a failure and loads on retry', async ({ table: { gm, player } }, info) => {
  const png = Buffer.from(await gm.app.evaluate(({ nativeImage }) =>
    nativeImage.createFromBitmap(Buffer.alloc(280 * 280 * 4, 200), { width: 280, height: 280 }).toPNG().toString('base64')), 'base64');
  const sha256 = createHash('sha256').update(png).digest('hex');
  const file = join(await gm.app.evaluate(({ app }) => app.getPath('userData')), 'assets', sha256.slice(0, 2), sha256);
  const store = (): void => {
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, png);
  };
  const send = (intent: Parameters<VttApi['sendIntent']>[0]) => gm.page.evaluate(async (value) => {
    const result = await (window as unknown as { vtt: VttApi }).vtt.sendIntent(value);
    if (!result.ok || result.value.status !== 'applied') throw new Error('Ação recusada');
  }, intent);

  // O mapa aberto é outro: a imagem some do Host antes de alguém a pedir.
  await createMap(gm, 'Vila');
  store();
  await send({ kind: 'map.create', data: { name: 'Ruínas', width: 8, height: 8, background: sha256 } });
  rmSync(file);
  const ruins = Object.values((await stateOf(gm)).maps).find((map) => map.name === 'Ruínas');
  if (!ruins) throw new Error('Mapa não encontrado');
  await send({ kind: 'map.activate', data: { mapId: ruins.id } });

  const { page } = player;
  await expect(page.getByText('Carregando a imagem do mapa…')).toBeVisible();
  await player.app.evaluate(({ BrowserWindow }, sha) => {
    BrowserWindow.getAllWindows()[0]?.webContents.send('table:event', { kind: 'assetProgress', sha256: sha, received: 1, total: 4 });
  }, sha256);
  await expect(page.getByRole('progressbar', { name: 'Carregando a imagem do mapa…' })).toHaveAttribute('value', '25');
  await expect(page.locator('.map-loading')).toHaveCSS('opacity', '1');
  if (process.env['E2E_SCREENSHOTS'] === '1') await page.screenshot({ path: info.outputPath('loading.png') });
  // A mesa continua utilizável.
  await say(player, 'Ainda carregando');
  await expect(chat(gm).getByText('Ainda carregando')).toBeVisible();

  const failure = (person: Person) => person.page.getByRole('alert').filter({ hasText: 'Não foi possível carregar a imagem do mapa.' });
  await expect(failure(player)).toBeVisible({ timeout: 45_000 });
  if (process.env['E2E_SCREENSHOTS'] === '1') await page.screenshot({ path: info.outputPath('failed.png') });
  store();
  await failure(player).getByRole('button', { name: 'Tentar de novo' }).click();
  await expect(failure(player)).toBeHidden();
  await expect(page.getByText('Carregando a imagem do mapa…')).toBeHidden();

  // As falhas de propósito aparecem no console das duas telas.
  for (const person of [gm, player]) {
    const expected = person.errors.filter((error) => error.startsWith('Failed to load resource') && error.includes('404'));
    person.errors.splice(0, person.errors.length, ...person.errors.filter((error) => !expected.includes(error)));
  }
});
