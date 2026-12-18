import { expect, test, type Person } from './support/app';
import { canvas, createMap, stateOf } from './support/map';

async function pingOffCenter(person: Person, recipient: Person) {
  const box = await canvas(person).boundingBox();
  if (!box) throw new Error('Mapa indisponível');
  const position = { x: Math.floor(box.width / 2) + 64, y: Math.floor(box.height / 2) - 34 };
  const name = `Sinal de ${person.name}`;
  const local = person.page.getByRole('img', { name });
  const remote = recipient.page.getByRole('img', { name });
  await canvas(person).click({ position, modifiers: ['Control'] });
  // Recentrar a câmera deslocaria o marcador para o meio da tela.
  await Promise.all([
    expect(remote).toBeVisible(),
    expect.poll(async () => {
      const point = await local.boundingBox();
      if (!point) return Infinity;
      const dx = point.x + point.width / 2 - box.x - position.x;
      const dy = point.y + point.height / 2 - box.y - position.y;
      return Math.hypot(dx, dy);
    }, { timeout: 1800 }).toBeLessThan(3),
  ]);
  await expect(local).toHaveCount(0, { timeout: 3500 });
  await expect(remote).toHaveCount(0, { timeout: 3500 });
}

test('out-of-combat pings cross 2D and 3D views in both directions and expire', async ({ table: { gm, player } }) => {
  await createMap(gm, 'Sinais');
  await expect(canvas(player)).toBeVisible();
  await gm.page.getByRole('group', { name: 'Visualizador' }).getByRole('button', { name: '3D' }).click();
  await gm.page.getByRole('button', { name: 'Topo', exact: true }).click();
  await expect(gm.page.getByText('Carregando mapa 3D…')).toBeHidden();
  const before = await stateOf(gm);
  await pingOffCenter(player, gm);
  await pingOffCenter(gm, player);
  for (const name of ['Perspectiva', 'Ortogonal']) {
    await gm.page.getByRole('group', { name: 'Câmera' }).getByRole('button', { name, exact: true }).click();
    await pingOffCenter(gm, player);
  }
  expect(await stateOf(gm)).toEqual(before);
});
