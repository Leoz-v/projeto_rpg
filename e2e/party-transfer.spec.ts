import { expect, freePort, lobbyForm, openTool, test } from './support/app';
import { createMap, placeMonster, stateOf, tokenOf } from './support/map';

test('the GM previews and confirms a party transfer while a player is connected', async ({ table: { gm, player }, open }) => {
  await createMap(gm, 'Origem');
  await placeMonster(gm, 'Wolf', { name: 'Viajante', owner: player.name });
  await placeMonster(gm, 'Goblin Warrior', { name: 'Fica na origem' });
  const source = await stateOf(gm);
  const initial = await tokenOf(gm, 'Viajante');
  if (!initial) throw new Error('Missing traveler');
  await openTool(gm, 'Mapas');
  const maps = gm.page.getByRole('region', { name: 'Mapas' });
  await maps.getByRole('button', { name: 'Novo mapa 2D' }).click();
  await maps.getByLabel('Nome do mapa').fill('Destino');
  await maps.getByLabel('Largura (células)').fill('11');
  await maps.getByLabel('Altura (células)').fill('7');
  await maps.getByRole('button', { name: 'Criar mapa' }).click();

  const transfer = maps.getByRole('button', { name: 'Transferir grupo' });
  const dialog = gm.page.getByRole('dialog', { name: 'Transferir grupo' });
  await transfer.click();
  await expect(dialog.getByLabel('Viajante')).toBeChecked();
  await expect(dialog.getByLabel('Fica na origem')).toHaveCount(0);
  await dialog.getByLabel('Coluna').fill('3');
  await dialog.getByLabel('Linha').fill('4');
  await expect(dialog.getByRole('list', { name: 'Posições de chegada' })).toContainText('Viajante: coluna 3, linha 4');
  expect((await stateOf(gm)).activeMapId).toBe(source.activeMapId);
  await dialog.getByRole('button', { name: 'Cancelar' }).click();
  expect(await tokenOf(gm, 'Viajante')).toEqual(initial);

  await transfer.click();
  const mapPreview = dialog.getByRole('img', { name: 'Prévia do mapa de chegada' });
  const box = await mapPreview.boundingBox();
  if (!box) throw new Error('Missing destination preview');
  await gm.page.mouse.click(box.x + box.width * 2.5 / 11, box.y + box.height * 3.5 / 7);
  await expect(dialog.getByRole('list', { name: 'Posições de chegada' })).toContainText('Viajante: coluna 3, linha 4');
  await dialog.getByRole('button', { name: 'Confirmar transferência' }).click();
  await expect(dialog).not.toBeVisible();
  await expect(player.page.getByRole('region', { name: 'Mapa 2D: Destino' })).toBeVisible();
  const target = (await stateOf(gm)).activeMapId;
  expect(target).not.toBe(source.activeMapId);
  expect(await tokenOf(gm, 'Fica na origem')).toMatchObject({ mapId: source.activeMapId });
  await expect.poll(() => tokenOf(player, 'Viajante')).toMatchObject({
    id: initial.id, mapId: target, position: { x: 200, y: 300 },
  });

  await player.app.close();
  await gm.app.close();
  const reopened = await open('Mestre');
  const form = lobbyForm(reopened, 'Hospedar mesa');
  await form.getByLabel('Porta').fill(String(await freePort()));
  await form.getByRole('button', { name: 'Hospedar' }).click();
  await expect(reopened.page.getByRole('region', { name: 'Mapa 2D: Destino' })).toBeVisible();
  expect(await tokenOf(reopened, 'Viajante')).toMatchObject({
    id: initial.id, mapId: target, position: { x: 200, y: 300 },
  });
});
