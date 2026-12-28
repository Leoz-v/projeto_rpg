import { writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import type { VttApi } from '../src/shared/ipc';
import { chat, expect, type Person, say, test } from './support/app';

/** Guarda o texto copiado no próprio app, para não mexer na área de transferência de quem roda os testes. */
async function stubClipboard({ app }: Person): Promise<() => Promise<string>> {
  await app.evaluate(({ clipboard }) => {
    clipboard.writeText = (text) => { (globalThis as { copied?: string }).copied = text; return Promise.resolve(); };
  });
  return () => app.evaluate(() => (globalThis as { copied?: string }).copied ?? '');
}

test('errors are logged locally, copied on request, and a broken screen recovers with the table open', async ({ hostedTable: { gm } }, info) => {
  const { page } = gm;
  const copied = await stubClipboard(gm);
  await say(gm, 'Mensagem secreta');

  await page.evaluate(() => {
    setTimeout(() => { throw new Error('erro de teste'); });
    void Promise.reject(new Error('promessa de teste'));
    console.error('Contexto:', new Error('erro no console'));
  });
  await expect.poll(() => gm.errors.length).toBeGreaterThanOrEqual(3);
  await page.getByRole('button', { name: 'Opções' }).click();
  await page.getByRole('button', { name: 'VTT', exact: true }).click();
  const about = page.getByRole('dialog', { name: 'VTT', exact: true });
  await about.getByRole('button', { name: 'Sobre', exact: true }).click();
  await about.getByRole('button', { name: 'Copiar diagnóstico' }).click();
  await expect(about.getByText('Diagnóstico copiado.')).toBeVisible();
  if (process.env['E2E_SCREENSHOTS'] === '1') await page.screenshot({ path: info.outputPath('about.png') });
  const report = await copied();
  expect(report).toContain('Mesa: Host, 1 participantes');
  expect(report).toMatch(/Erro não tratado: Error: erro de teste\n\s+at /);
  expect(report).toMatch(/Promessa rejeitada: Error: promessa de teste\n\s+at /);
  expect(report).toContain('erro no console');
  expect(report).not.toContain('Mensagem secreta');
  expect(report).not.toContain(homedir());
  await page.keyboard.press('Escape');

  // Um estado que o React não consegue desenhar; o do processo main continua bom.
  const broken = await page.evaluate(async () => {
    const result = await (window as unknown as { vtt: VttApi }).vtt.getTable();
    if (!result.ok || !result.value) throw new Error('Sem mesa');
    const { state, chatFrom, rev, sync } = result.value;
    return { kind: 'state', rev: rev + 1, sync: sync + 1, chatFrom, state: { ...state, players: { x: { displayName: {} } } } };
  });
  await gm.app.evaluate(({ BrowserWindow }, event) => { BrowserWindow.getAllWindows()[0]?.webContents.send('table:event', event); }, broken);
  const crash = page.getByRole('alert').filter({ hasText: 'A tela parou de funcionar' });
  await expect(crash).toBeVisible();
  await crash.getByRole('button', { name: 'Copiar diagnóstico' }).click();
  await expect(crash.getByText('Diagnóstico copiado.')).toBeVisible();
  const crashReport = await copied();
  expect(crashReport).toMatch(/Falha ao desenhar a tela[\s\S]+componentes:\n\s+at /);
  writeFileSync(info.outputPath('report.txt'), crashReport);
  if (process.env['E2E_SCREENSHOTS'] === '1') await page.screenshot({ path: info.outputPath('crash.png') });
  await crash.getByRole('button', { name: 'Recarregar a tela' }).click();
  await expect(chat(gm).getByText('Mensagem secreta')).toBeVisible();
  await say(gm, 'De volta');
  await expect(chat(gm).getByText('De volta')).toBeVisible();
  // Só a recarga passa: a tela não sai do app.
  // O Playwright espera a navegação bloqueada: daqui em diante, só o processo main responde.
  const address = () => gm.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.webContents.getURL());
  const home = await address();
  const blocked = gm.app.evaluate(({ BrowserWindow }) => new Promise<boolean>((resolve) => {
    BrowserWindow.getAllWindows()[0]?.webContents.once('will-navigate', (event) => { resolve(event.defaultPrevented); });
  }));
  await page.evaluate(() => { setTimeout(() => { window.location.href = 'https://example.invalid/'; }, 200); });
  expect(await blocked).toBe(true);
  expect(await address()).toBe(home);

  gm.errors.length = 0;
});
