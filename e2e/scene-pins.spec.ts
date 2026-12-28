import { writeFileSync } from 'node:fs';
import { confirm, expect, freePort, joinTable, lobbyForm, type Person, test } from './support/app';
import { canvas, createMap, stateOf } from './support/map';

const dialog = (person: Person) => person.page.getByRole('dialog', { name: 'Marcador da cena' });
const marker = (person: Person, n: number) => person.page.getByRole('button', { name: new RegExp('^Marcador ' + String(n) + '( · Só o mestre)?$') });

async function place(gm: Person, dx: number) {
  const tool = gm.page.getByRole('button', { name: 'Marcadores da cena', exact: true });
  if (await tool.getAttribute('aria-pressed') !== 'true') await tool.click();
  await gm.page.getByRole('button', { name: 'Novo marcador' }).click();
  const box = await canvas(gm).boundingBox();
  if (!box) throw new Error('Mapa ausente');
  await gm.page.mouse.click(box.x + box.width / 2 + dx, box.y + box.height / 2);
  await expect(dialog(gm)).toBeVisible();
}

test('a GM saves private scene pins, reopens the campaign and reveals each separately to a joined player', async ({ table: { gm, player }, open }, info) => {
  await createMap(gm, 'Torre');
  await place(gm, -65);
  await dialog(gm).getByLabel('Texto do marcador').fill('A chave está no poço.');
  await dialog(gm).getByRole('button', { name: 'Salvar oculto' }).click();
  await expect(marker(gm, 1)).toBeVisible();

  const file = info.outputPath('pista.png');
  const png = await gm.app.evaluate(({ nativeImage }) => nativeImage
    .createFromBitmap(Buffer.from([255, 0, 0, 255, 0, 255, 0, 255]), { width: 2, height: 1 }).toPNG().toString('base64'));
  writeFileSync(file, Buffer.from(png, 'base64'));
  await gm.app.evaluate(({ dialog }, path) => {
    dialog.showOpenDialog = () => Promise.resolve({ canceled: false, filePaths: [path] });
  }, file);
  await place(gm, 55);
  await dialog(gm).getByRole('button', { name: 'Usar imagem…' }).click();
  await expect(dialog(gm).getByRole('img')).toBeVisible();
  await dialog(gm).getByRole('button', { name: 'Salvar oculto' }).click();
  await expect(marker(gm, 2)).toBeVisible();
  const { activeMapId, maps } = await stateOf(gm);
  if (!activeMapId) throw new Error('Mapa ausente');
  await expect.poll(async () => (await stateOf(player)).maps[activeMapId]?.pins).toEqual([]);
  await expect(marker(player, 1)).toHaveCount(0);
  await gm.page.getByRole('button', { name: 'Marcadores da cena', exact: true }).click();
  await marker(gm, 1).click();
  await dialog(gm).getByRole('button', { name: 'Revelar aos jogadores' }).click();
  await marker(player, 1).click();
  await expect(dialog(player)).toContainText('A chave está no poço.');
  await expect(dialog(player).getByRole('button')).toHaveCount(1);
  await player.app.close();
  await gm.app.close();

  const back = await open('Mestre');
  const form = lobbyForm(back, 'Hospedar mesa');
  const port = await freePort();
  await form.getByLabel('Porta').fill(String(port));
  await form.getByRole('button', { name: 'Hospedar' }).click();
  await expect(marker(back, 2)).toBeVisible();
  expect((await stateOf(back)).maps[activeMapId]?.pins).toEqual([
    { ...maps[activeMapId]?.pins[0], revealed: true }, maps[activeMapId]?.pins[1],
  ]);
  const late = await open('Bia');
  await joinTable(late, port);
  expect((await stateOf(late)).maps[activeMapId]?.pins).toHaveLength(1);
  await late.page.getByRole('group', { name: 'Visualizador' }).getByRole('button', { name: '3D' }).click();
  await expect(marker(late, 1)).toBeVisible();
  await expect(marker(late, 2)).toHaveCount(0);
  await marker(back, 2).click();
  await dialog(back).getByRole('button', { name: 'Revelar aos jogadores' }).click();
  await marker(late, 2).click();
  await expect.poll(() => dialog(late).getByRole('img').evaluate(img => (img as HTMLImageElement).naturalWidth)).toBe(2);
  await expect(dialog(late).getByRole('button')).toHaveCount(1);
  // A confirmação fica acima do `<dialog>` do marcador, e Esc fecha só a pergunta.
  await marker(back, 2).click();
  await dialog(back).getByRole('button', { name: 'Remover' }).click();
  await expect(back.page.getByRole('alertdialog')).toBeVisible();
  if (process.env['E2E_SCREENSHOTS'] === '1') await back.page.screenshot({ path: test.info().outputPath('confirm.png') });
  await back.page.keyboard.press('Escape');
  await expect(back.page.getByRole('alertdialog')).toBeHidden();
  await expect(dialog(back)).toBeVisible();
  await dialog(back).getByRole('button', { name: 'Remover' }).click();
  await confirm(back, 'Remover');
  await expect(marker(late, 2)).toHaveCount(0);
});
