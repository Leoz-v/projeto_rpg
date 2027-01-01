import { expect, openTool, test } from './support/app';
import { stateOf } from './support/map';

test('the GM opens the effect studio, plays a preset, changes it and goes back to it', async ({ hostedTable: { gm } }) => {
  const { page } = gm;
  await openTool(gm, 'Compêndio');
  await page.getByRole('button', { name: 'Homebrew', exact: true }).click();
  const homebrew = page.getByRole('dialog', { name: 'Homebrew', exact: true });
  await homebrew.getByRole('button', { name: 'Efeitos', exact: true }).click();
  await homebrew.getByRole('button', { name: 'Estúdio de efeitos', exact: true }).click();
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

test('the GM builds an effect in layers and keeps them in the campaign', async ({ hostedTable: { gm } }) => {
  const { page } = gm;
  await openTool(gm, 'Compêndio');
  await page.getByRole('button', { name: 'Homebrew', exact: true }).click();
  const homebrew = page.getByRole('dialog', { name: 'Homebrew', exact: true });
  await homebrew.getByRole('button', { name: 'Efeitos', exact: true }).click();
  await homebrew.getByRole('button', { name: 'Estúdio de efeitos', exact: true }).click();
  const studio = page.getByRole('dialog', { name: 'Estúdio de efeitos' });
  await expect(studio.locator('canvas')).toBeVisible();
  await studio.getByLabel('Modo').selectOption({ label: 'Avançado, com camadas' });
  const kind = studio.getByLabel('Tipo de camada');
  const add = studio.getByRole('button', { name: 'Adicionar camada' });
  await kind.selectOption({ label: 'Círculo mágico' });
  await add.click();
  await kind.selectOption({ label: 'Partículas' });
  await add.click();
  await studio.getByLabel('Nome da camada').fill('Fagulhas');
  const tracks = studio.getByRole('group', { name: 'Linha do tempo das camadas' });
  const bar = tracks.getByRole('button', { name: 'Fagulhas' });
  await expect(bar).toHaveAttribute('aria-pressed', 'true');

  // Dragging the bar delays the layer.
  const box = await bar.boundingBox();
  if (!box) throw new Error('Missing bar');
  await page.mouse.move(box.x + 8, box.y + 8);
  await page.mouse.down();
  await page.mouse.move(box.x + 68, box.y + 8, { steps: 4 });
  await page.mouse.up();
  expect(Number(await studio.getByLabel('Espera').inputValue())).toBeGreaterThan(50);

  await tracks.getByRole('button', { name: 'Círculo mágico' }).click();
  await studio.getByLabel('Pontas').fill('9');
  await studio.getByRole('button', { name: 'Duplicar' }).click();
  await expect(tracks.getByRole('button')).toHaveCount(3);
  await studio.getByRole('button', { name: 'Remover camada' }).click();
  await studio.getByLabel('Mostrar o efeito principal').uncheck();
  await studio.getByLabel('Nome do efeito').fill('Selo');
  await studio.getByRole('button', { name: 'Salvar na campanha' }).click();
  await expect(studio.getByRole('button', { name: 'Salvar', exact: true })).toBeDisabled();
  const { mapEffects } = await stateOf(gm);
  expect(Object.values(mapEffects?.effects ?? {})[0]?.effect.advanced).toMatchObject({ main: false, layers: [{ kind: 'sigil', count: 9 }, { kind: 'particles', name: 'Fagulhas' }] });

  // Going back to simple asks before the layers are lost.
  await studio.getByLabel('Modo').selectOption({ label: 'Simples' });
  await page.getByRole('alertdialog').getByRole('button', { name: 'Remover camadas' }).click();
  await expect(tracks).toHaveCount(0);
  await studio.getByRole('button', { name: 'Desfazer mudanças' }).click();
  await expect(tracks.getByRole('button')).toHaveCount(2);
});

test('the GM previews effects in 3D view with depth obstacle and keeps playback time across 2D/3D switches', async ({ hostedTable: { gm } }) => {
  const { page } = gm;
  await openTool(gm, 'Compêndio');
  await page.getByRole('button', { name: 'Homebrew', exact: true }).click();
  const homebrew = page.getByRole('dialog', { name: 'Homebrew', exact: true });
  await homebrew.getByRole('button', { name: 'Efeitos', exact: true }).click();
  await homebrew.getByRole('button', { name: 'Estúdio de efeitos', exact: true }).click();
  const studio = page.getByRole('dialog', { name: 'Estúdio de efeitos' });
  const stage = studio.getByRole('img', { name: /Prévia do efeito/ });
  await expect(stage.locator('canvas')).toBeVisible();
  await expect(stage).toHaveAttribute('data-view', '2d');
  const time = async () => Number(await stage.getAttribute('data-time'));

  await studio.getByLabel('Começar de').selectOption({ label: 'Ritual arcano' });
  await studio.getByLabel('Momento da animação').fill('500');
  await expect.poll(time).toBe(500);

  await studio.getByLabel('Visão 3D').check();
  await expect(stage).toHaveAttribute('data-view', '3d');
  await expect(stage.locator('canvas')).toBeVisible();
  await expect.poll(time).toBe(500);
  await expect(studio.getByRole('alert')).toHaveCount(0);

  const wall = studio.getByLabel('Parede');
  await expect(wall).toBeVisible();
  await wall.check();
  await studio.getByRole('button', { name: 'Tocar', exact: true }).click();
  await expect.poll(time).toBeGreaterThan(550);
  await studio.getByRole('button', { name: 'Pausar', exact: true }).click();

  await studio.getByLabel('Visão 3D').uncheck();
  await expect(stage).toHaveAttribute('data-view', '2d');
  await expect(wall).toHaveCount(0);
});

test('players do not get the effect studio', async ({ table: { player } }) => {
  await expect(player.page.locator('#tool-catalog, .compendium-panel')).toHaveCount(0);
  await expect(player.page.getByRole('button', { name: 'Estúdio de efeitos' })).toHaveCount(0);
});
