import type { VttApi } from '../src/shared/ipc';
import type { GameMap, NewWallSegment } from '../src/shared/protocol';
import { chat, expect, freePort, hostCampaign, joinTable, say, test } from './support/app';
import { stateOf } from './support/map';

test('a player joins a large campaign and still receives live updates', async ({ open }) => {
  const port = await freePort();
  const gm = await open('Mestre');
  await hostCampaign(gm, 'Atlas da campanha', port);
  await gm.page.evaluate(async () => {
    const vtt = (window as unknown as { vtt: VttApi }).vtt;
    const walls: NewWallSegment[] = Array.from({ length: 1_200 }, (_, index) => {
      const x = index % 60;
      const y = Math.floor(index / 60);
      return { kind: 'wall', x1: x, y1: y, x2: x + 1, y2: y };
    });
    const mapId = async (name: string): Promise<string> => {
      const result = await vtt.getTable();
      const map = result.ok && result.value ? Object.values(result.value.state.maps).find((entry: GameMap) => entry.name === name) : undefined;
      if (!map) throw new Error('Mapa não encontrado');
      return map.id;
    };
    for (let index = 0; index < 7; index++) {
      const name = `Área ${index} 🏰`;
      const create = await vtt.sendIntent({ kind: 'map.create', data: { name, width: 100, height: 100 } });
      if (!create.ok || create.value.status !== 'applied') throw new Error('Falha ao criar mapa');
      const placed = await vtt.sendIntent({ kind: 'wall.replace', data: { mapId: await mapId(name), scope: 'manual', walls } });
      if (!placed.ok || placed.value.status !== 'applied') throw new Error('Falha ao preparar paredes');
    }
  });
  const initial = await stateOf(gm);
  expect(Buffer.byteLength(JSON.stringify(initial.maps))).toBeGreaterThan(1024 * 1024);

  const player = await open('Ana');
  await joinTable(player, port);
  const received = await stateOf(player);
  expect(Object.values(received.maps).map((map) => [map.name, map.walls.length])).toEqual(
    Array.from({ length: 7 }, (_, index) => [`Área ${index} 🏰`, 1_200]),
  );
  await say(gm, 'A mesa está pronta.');
  await expect(chat(player).getByText('A mesa está pronta.')).toBeVisible();
});
