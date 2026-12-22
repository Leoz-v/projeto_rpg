import type { VttApi } from '../src/shared/ipc';
import { chat, confirm, expect, openTool, test } from './support/app';
import { createMap, stateOf } from './support/map';

test('the GM can stage a hidden encounter and reveal the whole roster to a 3D player', async ({ table: { gm, player } }) => {
  await createMap(gm, 'Emboscada');
  await openTool(gm, 'Encontros');
  const page = gm.page;
  await page.getByRole('button', { name: 'Ficha de encontro' }).click();
  await page.getByLabel('Novo encontro', { exact: true }).fill('Patrulha');
  await page.getByRole('button', { name: 'Criar', exact: true }).click();
  const saved = page.getByRole('combobox', { name: 'Encontro', exact: true });
  await saved.selectOption({ label: 'Patrulha' });
  await page.getByText('Modelos reutilizáveis de encontro', { exact: true }).click();
  await page.getByLabel('Configuração do modelo (JSON)').fill(JSON.stringify({
    variants: [{ name: 'Normal', loot: [], enemies: [{
      monsterId: 'goblin_warrior', min: 2, equipment: [], positions: [{ x: 0, y: 0 }, { x: 100, y: 0 }],
    }] }],
  }));
  await page.getByRole('button', { name: 'Salvar modelo' }).click();
  await page.getByRole('combobox', { name: 'Modelo', exact: true }).selectOption({ label: 'Patrulha' });
  await page.getByLabel('Criar tokens ocultos para os jogadores').check();
  await page.getByRole('button', { name: 'Instanciar no mapa' }).click();
  await expect.poll(async () => Object.keys((await stateOf(gm)).tokens)).toHaveLength(2);
  await page.evaluate(() => (window as unknown as { vtt: VttApi }).vtt.sendIntent({
    kind: 'chat.message', data: { text: 'Mapa pronto' },
  }));
  await expect(chat(player).getByText('Mapa pronto')).toBeVisible();
  expect((await stateOf(player)).tokens).toEqual({});
  const viewer = player.page.getByRole('group', { name: 'Visualizador' });
  await viewer.getByRole('button', { name: '3D', exact: true }).click();
  await expect(player.page.getByRole('region', { name: 'Mapa 3D: Emboscada' })).toBeVisible();
  expect((await stateOf(player)).tokens).toEqual({});
  await saved.selectOption({ label: 'Patrulha — Normal' });
  await page.getByRole('button', { name: 'Revelar tokens ocultos (2)' }).click();
  await confirm(gm, 'Revelar');
  await expect.poll(async () => Object.keys((await stateOf(player)).tokens)).toHaveLength(2);
  expect((await stateOf(player)).combat).toBeNull();
});
