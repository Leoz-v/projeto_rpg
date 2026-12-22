import { expect, openTool, test } from './support/app';

test('the GM opens the effect studio, plays a preset, changes it and goes back to it', async ({ hostedTable: { gm } }) => {
  const { page } = gm;
  await openTool(gm, 'Compêndio');
  await page.getByRole('button', { name: 'Homebrew', exact: true }).click();
  await page.getByRole('button', { name: 'Estúdio de efeitos', exact: true }).click();
  const studio = page.getByRole('dialog', { name: 'Estúdio de efeitos' });
  const stage = studio.getByRole('img', { name: /Prévia do efeito/ });
  await expect(stage.locator('canvas')).toBeVisible();
  const time = async () => Number(await stage.getAttribute('data-time'));

  await studio.getByLabel('Começar de').selectOption({ label: 'Explosão: Gelo' });
  await expect(stage).toHaveAccessibleName('Prévia do efeito: Explosão: Gelo');
  await studio.getByRole('button', { name: 'Tocar', exact: true }).click();
  await expect.poll(time).toBeGreaterThan(100);
  await studio.getByRole('button', { name: 'Pausar', exact: true }).click();

  // Any moment can be reached and stepped from, always stopped.
  await studio.getByLabel('Momento da animação').fill('700');
  await expect.poll(time).toBe(700);
  await studio.getByRole('button', { name: 'Próximo quadro' }).click();
  await expect.poll(time).toBe(717);
  await studio.getByRole('button', { name: 'Quadro anterior' }).click();
  await expect.poll(time).toBe(700);

  const reset = studio.getByRole('button', { name: 'Voltar ao modelo' });
  await expect(reset).toBeDisabled();
  await studio.getByLabel('Brilho').fill('0.4');
  await studio.getByLabel('Matéria').selectOption({ label: 'Luz' });
  await studio.getByLabel('Som: Som da explosão').selectOption({ label: 'Canhão 1' });
  // Changing a control keeps the moment on the screen.
  expect(await time()).toBe(700);
  await reset.click();
  await expect(studio.getByLabel('Matéria')).toHaveValue('frost');
  await expect(reset).toBeDisabled();

  await studio.getByRole('button', { name: 'Fechar' }).click();
  await expect(studio).toHaveCount(0);
});

test('players do not get the effect studio', async ({ table: { player } }) => {
  await openTool(player, 'Compêndio');
  await expect(player.page.getByRole('button', { name: 'Estúdio de efeitos' })).toHaveCount(0);
});
