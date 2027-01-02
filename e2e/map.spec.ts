import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { makeGlb } from '../src/main/assets/test-glb';
import type { Locator, Page } from '@playwright/test';
import type { VttApi } from '../src/shared/ipc';
import { captureStep, chat, confirm, expect, openTool, type Person, test } from './support/app';
import { canvas, createMap, createSceneMap, dragFromCenter, openHud, placeMonster, stateOf, tokenOf } from './support/map';

async function expectInsideMap(card: Locator) {
  await expect(card).toBeVisible();
  await expect.poll(() => card.evaluate(node => {
    const map = node.closest('.map')?.getBoundingClientRect();
    const box = node.getBoundingClientRect();
    if (!map) return -1;
    return Math.min(box.left - map.left, map.right - box.right, box.top - map.top, map.bottom - box.bottom);
  })).toBeGreaterThanOrEqual(11);
}

test('token HUD follows its target, flips at the edge and keeps effect cards on the map', async ({ hostedTable: { gm } }) => {
  const { page } = gm;
  await page.setViewportSize({ width: 1600, height: 900 });
  await createMap(gm, 'Auras');
  await placeMonster(gm, 'Wolf', { name: 'Lobo' });
  const token = await tokenOf(gm, 'Lobo');
  if (!token) throw new Error('Missing HUD target');
  const move = async (x: number) => {
    const result = await page.evaluate(({ tokenId, x }) => (window as unknown as { vtt: VttApi }).vtt.sendIntent({
      kind: 'token.move', data: { tokenId, to: { x, y: 300 }, mode: 'drag' },
    }), { tokenId: token.id, x });
    expect(result).toMatchObject({ ok: true, value: { status: 'applied' } });
  };
  const hud = await openHud(gm, 'Lobo');
  await expectInsideMap(hud);
  const center = await canvas(gm).evaluate(node => {
    const rect = node.getBoundingClientRect();
    return rect.left + rect.width / 2;
  });
  const start = await hud.evaluate(node => node.getBoundingClientRect().left);
  expect(start).toBeGreaterThan(center + 12);
  const cell = (start - center - 12) * 2;
  await move(1000);
  // Five cells right of center, the panel must flip to the token's left.
  await expect.poll(() => hud.evaluate(node => node.getBoundingClientRect().right)).toBeCloseTo(center + 4.5 * cell - 12, 0);
  await expectInsideMap(hud);
  await page.setViewportSize({ width: 1050, height: 560 });
  await expectInsideMap(hud);
  await page.keyboard.press('Escape');
  await expect(hud).toHaveCount(0);
  await move(500);
  await page.setViewportSize({ width: 1600, height: 900 });
  const added = await page.evaluate(tokenId => (window as unknown as { vtt: VttApi }).vtt.sendIntent({
    kind: 'condition.add', data: { target: { tokenId }, condition: 'poisoned' },
  }), token.id);
  expect(added).toMatchObject({ ok: true, value: { status: 'applied' } });
  await canvas(gm).click();
  const icon = page.locator('.vae-panel').getByRole('button', { name: 'Envenenado' });
  await icon.hover();
  await expectInsideMap(page.getByRole('tooltip', { name: 'Envenenado' }));
  await icon.click();
  await page.mouse.move(1, 1);
  await expectInsideMap(page.getByRole('dialog', { name: 'Envenenado' }));
  await page.keyboard.press('Escape');
  await expect(icon).toHaveAttribute('aria-expanded', 'false');
  // Active effects and the viewer toggles must remain independently clickable.
  const viewer = page.getByRole('group', { name: 'Visualizador' }).getByRole('button', { name: '3D' });
  await expect.poll(async () => {
    const effect = await icon.boundingBox();
    const rail = await viewer.boundingBox();
    return effect && rail && (effect.x + effect.width <= rail.x || rail.x + rail.width <= effect.x);
  }).toBe(true);
  await viewer.click();
  await expect(page.getByText('Carregando mapa 3D…')).toBeHidden();
  await page.getByRole('button', { name: 'Topo', exact: true }).click();
  await expectInsideMap(await openHud(gm, 'Lobo'));
});

test('the token look is previewed, saved from the HUD and reaches the player', async ({ table: { gm, player } }) => {
  await createMap(gm, 'Molduras');
  await placeMonster(gm, 'Wolf', { name: 'Lobo' });
  const hud = await openHud(gm, 'Lobo');
  await hud.getByRole('button', { name: 'Aparência', exact: true }).click();
  await expect(hud.getByRole('img', { name: 'Prévia do token' })).toBeVisible();
  const save = hud.getByRole('button', { name: 'Salvar aparência' });
  await expect(save).toBeDisabled();
  await hud.getByLabel('Forma').selectOption({ label: 'Quadrada' });
  await hud.getByLabel('Moldura').selectOption({ label: 'Ornamentada' });
  await save.click();
  await expect.poll(async () => (await tokenOf(player, 'Lobo'))?.look).toMatchObject({ shape: 'square', frame: 'ornate' });
  await hud.getByRole('button', { name: 'Voltar ao padrão' }).click();
  await save.click();
  await expect.poll(async () => (await tokenOf(player, 'Lobo'))?.look ?? null).toBeNull();
});

test('the GM gives a token a 3D miniature and the player downloads the model', async ({ table: { gm, player } }) => {
  await createMap(gm, 'Miniaturas');
  await placeMonster(gm, 'Wolf', { name: 'Lobo' });
  const scratch = mkdtempSync(join(tmpdir(), 'vtt-mini-'));
  try {
    const path = join(scratch, 'lobo.glb');
    writeFileSync(path, makeGlb());
    await gm.app.evaluate(({ dialog }, file) => {
      dialog.showOpenDialog = () => Promise.resolve({ canceled: false, filePaths: [file] });
    }, path);
    const hud = await openHud(gm, 'Lobo');
    await hud.getByRole('button', { name: 'Aparência', exact: true }).click();
    const section = hud.getByRole('region', { name: 'Miniatura 3D' });
    await section.getByRole('button', { name: 'Escolher modelo' }).click();
    await expect.poll(async () => (await tokenOf(player, 'Lobo'))?.miniature?.scale).toBe(100);
    const model = (await tokenOf(player, 'Lobo'))?.miniature?.model ?? '';
    // O pedido da tela do jogador passa pelo download do Host e pela conferência do arquivo.
    expect(await player.page.evaluate(async (sha) => {
      const response = await fetch(`vtt-asset://${sha}`);
      return [response.status, response.headers.get('content-type')];
    }, model)).toEqual([200, 'model/gltf-binary']);
    await section.getByRole('button', { name: 'Remover miniatura' }).click();
    await expect.poll(async () => (await tokenOf(player, 'Lobo'))?.miniature ?? null).toBeNull();
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
});

test('the map and the token reach the player, without the monster HP', async ({ table: { gm, player } }) => {
  await createMap(gm, 'Caverna');
  await placeMonster(gm, 'Goblin Warrior', { name: 'Goblin' });
  await expect(player.page.getByRole('region', { name: 'Mapa 2D: Caverna' })).toBeVisible();
  await expect(canvas(player)).toBeVisible();
  await expect.poll(async () => (await tokenOf(player, 'Goblin'))?.position).toEqual({ x: 500, y: 300 });
  expect((await tokenOf(gm, 'Goblin'))?.hp?.max).toBeGreaterThan(0);
  expect((await tokenOf(player, 'Goblin'))?.hp).toBeNull();
});

test('dragging a token moves it for everyone, and the player moves only the own token', async ({ table: { gm, player } }) => {
  await createMap(gm, 'Caverna');
  await placeMonster(gm, 'Goblin Warrior', { name: 'Goblin' });
  await expect.poll(() => tokenOf(player, 'Goblin')).toBeDefined();

  // O jogador não arrasta o monstro do mestre.
  await dragFromCenter(player, 200);
  expect((await tokenOf(gm, 'Goblin'))?.position).toEqual({ x: 500, y: 300 });

  await dragFromCenter(gm, 200);
  await expect.poll(async () => (await tokenOf(gm, 'Goblin'))?.position.x).toBeGreaterThan(500);
  const moved = (await tokenOf(gm, 'Goblin'))?.position;
  expect(moved?.y).toBe(300);
  await expect.poll(async () => (await tokenOf(player, 'Goblin'))?.position).toEqual(moved);

  // Um token da Ana, no lugar que ficou livre.
  await placeMonster(gm, 'Wolf', { name: 'Lobo', owner: 'Ana' });
  await expect.poll(() => tokenOf(player, 'Lobo')).toBeDefined();
  await dragFromCenter(player, -200);
  await expect.poll(async () => (await tokenOf(gm, 'Lobo'))?.position.x).toBeLessThan(500);
});

test('a player previews, edits and confirms a 2D route around a wall', async ({ table: { gm, player } }) => {
  await createMap(gm, 'Desvio');
  await placeMonster(gm, 'Wolf', { name: 'Lobo', owner: 'Ana' });
  const mapId = (await stateOf(gm)).activeMapId;
  if (!mapId) throw new Error('expected active map');
  const added = await gm.page.evaluate(id => (window as unknown as { vtt: VttApi }).vtt.sendIntent({
    kind: 'wall.add', data: { mapId: id, walls: [{ x1: 4, y1: 3, x2: 4, y2: 4, kind: 'wall' }] },
  }), mapId);
  expect(added).toMatchObject({ ok: true, value: { status: 'applied' } });
  await expect.poll(async () => (await stateOf(player)).maps[mapId]?.walls).toHaveLength(1);

  const { page } = player;
  await page.getByRole('button', { name: 'Enquadrar mapa' }).click();
  const box = await canvas(player).boundingBox();
  if (!box) throw new Error('expected canvas');
  const cell = Math.min((box.width - 48) / 11, (box.height - 48) / 7);
  const click = (x: number, y: number) => page.mouse.click(box.x + box.width / 2 + cell * x, box.y + box.height / 2 + cell * y);
  const ruler = page.getByRole('button', { name: 'Régua' });
  const panel = page.getByRole('group', { name: 'Rota do token' });
  const confirm = panel.getByRole('button', { name: /Confirmar/ });
  const undo = panel.getByRole('button', { name: 'Desfazer' });
  const bend = async (x: number, y: number) => {
    await page.keyboard.down('Shift');
    await click(x, y);
    await page.keyboard.up('Shift');
  };
  await ruler.click();
  await click(-2, 2);
  await expect(panel).toBeHidden();
  await click(0, 0);
  await expect(confirm).toBeDisabled();
  await click(-1, 0);
  await bend(-2, 0);
  await expect(panel.getByRole('alert')).toContainText('Trecho 2 bloqueado');
  await expect(confirm).toBeDisabled();
  await page.keyboard.press('Space');
  await expect(panel).toBeVisible();
  await undo.click();
  await expect(confirm).toBeEnabled();
  await page.keyboard.press('Escape');
  await expect(panel).toBeHidden();
  expect((await tokenOf(gm, 'Lobo'))?.position).toEqual({ x: 500, y: 300 });

  await ruler.click();
  await click(0, 0);
  await click(0, 2);
  await bend(-2, 2);
  await bend(-2, 0);
  await expect(panel.getByRole('status')).toContainText('30 ft (6 q)');
  await page.keyboard.press('ArrowLeft');
  for (const person of [gm, player]) expect((await tokenOf(person, 'Lobo'))?.position).toEqual({ x: 500, y: 300 });
  await page.keyboard.press('Space');
  await expect(panel).toBeHidden();
  for (const person of [gm, player]) {
    await expect.poll(async () => (await tokenOf(person, 'Lobo'))?.position).toEqual({ x: 300, y: 300 });
  }
  await click(-2, 0);
  await page.keyboard.press('ArrowLeft');
  await expect.poll(async () => (await tokenOf(gm, 'Lobo'))?.position).toEqual({ x: 200, y: 300 });
});

test('a player uses the flight elevation controls and the GM sees the new height', async ({ table: { gm, player } }) => {
  await createMap(gm, 'Vale');
  await placeMonster(gm, 'Giant Eagle', { name: 'Águia', owner: 'Ana' });
  await expect.poll(() => tokenOf(player, 'Águia')).toBeDefined();
  const hud = await openHud(player, 'Águia');
  await hud.getByLabel('Movimento vertical').selectOption('fly');
  await hud.getByRole('button', { name: '+5', exact: true }).click();
  await expect.poll(async () => (await tokenOf(gm, 'Águia'))?.elevation).toBe(5);
  await expect(hud.getByText('5 ft', { exact: true })).toBeVisible();
  await hud.getByRole('button', { name: '−5', exact: true }).click();
  await expect.poll(async () => (await tokenOf(gm, 'Águia'))?.elevation).toBe(0);
});

test('the GM adds climbing height to an existing wall without redrawing it', async ({ table: { gm, player } }) => {
  await createMap(gm, 'Pedreira');
  const mapId = (await stateOf(gm)).activeMapId;
  if (!mapId) throw new Error('expected active map');
  const added = await gm.page.evaluate(async (id) => {
    return (window as unknown as { vtt: VttApi }).vtt.sendIntent({ kind: 'wall.add', data: {
      mapId: id, walls: [{ x1: 5.5, y1: 1, x2: 5.5, y2: 6, kind: 'wall' }],
    } });
  }, mapId);
  expect(added).toMatchObject({ ok: true, value: { status: 'applied' } });
  const [original] = (await stateOf(gm)).maps[mapId]?.walls ?? [];
  if (!original) throw new Error('expected wall');
  await gm.page.getByRole('button', { name: 'Paredes', exact: true }).click();
  const wallTools = gm.page.getByRole('group', { name: 'Controles de paredes e portas' });
  await wallTools.getByRole('button', { name: 'Editar altura' }).click();
  await wallTools.getByLabel('Altura da parede existente (ft)').fill('15');
  const box = await canvas(gm).boundingBox();
  if (!box) throw new Error('expected canvas');
  // The wall panel must not intercept editing at the center of the map.
  await expect.poll(() => canvas(gm).evaluate(node => {
    const rect = node.getBoundingClientRect();
    return document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2) === node;
  })).toBe(true);
  await gm.page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await expect.poll(async () => (await stateOf(gm)).maps[mapId]?.walls).toEqual([{ ...original, heightFeet: 15 }]);
  await gm.page.getByRole('button', { name: 'Paredes', exact: true }).click();

  await placeMonster(gm, 'Goblin Warrior', { name: 'Escalador', owner: 'Ana' });
  await expect.poll(() => tokenOf(player, 'Escalador')).toBeDefined();
  const hud = await openHud(player, 'Escalador');
  await hud.getByLabel('Movimento vertical').selectOption('climb');
  await hud.getByRole('button', { name: '+5', exact: true }).click();
  await expect.poll(async () => (await tokenOf(gm, 'Escalador'))?.elevation).toBe(5);
});

test('a hidden token leaves the player view and the combat order, and comes back revealed', async ({ table: { gm, player } }) => {
  await createMap(gm, 'Caverna');
  await placeMonster(gm, 'Wolf', { name: 'Lobo', owner: 'Ana' });
  await dragFromCenter(gm, -200);
  await expect.poll(async () => (await tokenOf(gm, 'Lobo'))?.position.x).toBeLessThan(500);
  await placeMonster(gm, 'Goblin Warrior', { name: 'Goblin' });
  await expect.poll(() => tokenOf(player, 'Goblin')).toBeDefined();

  const hud = await openHud(gm, 'Goblin');
  await hud.getByRole('button', { name: 'Mestre', exact: true }).click();
  await hud.getByLabel('Oculto dos jogadores').click();
  await expect.poll(() => tokenOf(player, 'Goblin')).toBeUndefined();

  await openTool(gm, 'Encontros');
  const combat = { gm: gm.page.getByRole('region', { name: 'Combate' }), player: player.page.getByRole('region', { name: 'Combate' }) };
  await combat.gm.getByRole('button', { name: 'Iniciar combate' }).click();
  await expect(combat.gm.locator('.turn-order li')).toHaveCount(2);
  await expect(combat.player.locator('.turn-order li')).toHaveCount(1);
  await expect(combat.player.locator('.turn-order')).toContainText('Lobo');

  // Duas passagens de turno: uma delas é a vez do oculto.
  const seen: boolean[] = [];
  for (const turn of [0, 1]) {
    const hidden = (await combat.gm.locator('.turn-order li.current').innerText()).includes('Goblin');
    await expect(combat.player.getByText('Vez do mestre')).toHaveCount(hidden ? 1 : 0);
    seen.push(hidden);
    if (turn === 0) {
      await combat.gm.getByRole('button', { name: 'Próximo turno' }).click();
      await expect.poll(async () => (await combat.gm.locator('.turn-order li.current').innerText()).includes('Goblin')).toBe(!hidden);
    }
  }
  expect(seen).toContain(true);
  await expect(player.page.locator('body')).not.toContainText('Goblin');

  await hud.getByLabel('Oculto dos jogadores').click();
  await expect(combat.player.locator('.turn-order li')).toHaveCount(2);
  await expect.poll(() => tokenOf(player, 'Goblin')).toBeDefined();
  // O que aconteceu enquanto estava oculto continua fora do chat.
  await expect(chat(player)).not.toContainText('Goblin');
});

test('the player ends only the own turn, and a new round starts', async ({ table: { gm, player } }) => {
  await createMap(gm, 'Caverna');
  await placeMonster(gm, 'Wolf', { name: 'Lobo', owner: 'Ana' });
  await placeMonster(gm, 'Goblin Warrior', { name: 'Goblin' });
  await openTool(gm, 'Encontros');
  const combat = { gm: gm.page.getByRole('region', { name: 'Combate' }), player: player.page.getByRole('region', { name: 'Combate' }) };
  await combat.gm.getByRole('button', { name: 'Iniciar combate' }).click();
  await expect(combat.player.locator('.turn-order li')).toHaveCount(2);

  // Initiative playback can temporarily display the previous order on either client.
  await expect(combat.gm.locator('.turn-order .initiative > b')).toHaveCount(2);
  const order = await combat.gm.locator('.turn-order li .link').first().innerText();
  const end = combat.player.getByRole('button', { name: 'Encerrar meu turno' });
  for (const name of order === 'Lobo' ? ['Lobo', 'Goblin'] : ['Goblin', 'Lobo']) {
    await expect(combat.player.locator('.turn-order li.current')).toContainText(name);
    if (name === 'Lobo') {
      await end.click();
    } else {
      await expect(end).toHaveCount(0);
      await combat.gm.getByRole('button', { name: 'Próximo turno' }).click();
    }
  }
  await expect(combat.player.getByText('rodada 2')).toBeVisible();
});

test('damage to 0 HP marks the monster dead for everyone, and healing clears it', async ({ table: { gm, player } }) => {
  await createMap(gm, 'Caverna');
  await placeMonster(gm, 'Goblin Warrior', { name: 'Goblin' });
  const hud = await openHud(gm, 'Goblin');
  const dead = async (): Promise<boolean[]> => [(await tokenOf(gm, 'Goblin'))?.dead ?? false, (await tokenOf(player, 'Goblin'))?.dead ?? false];

  await hud.getByLabel('Valor de PV').fill('500');
  await hud.getByRole('button', { name: 'Dano' }).click();
  await expect.poll(dead).toEqual([true, true]);
  await expect(hud.getByLabel('Morto')).toBeChecked();
  expect((await tokenOf(player, 'Goblin'))?.hp).toBeNull();

  await hud.getByLabel('Valor de PV').fill('3');
  await hud.getByRole('button', { name: 'Cura' }).click();
  await expect.poll(dead).toEqual([false, false]);
  await expect(hud.locator('.hp-summary strong')).toHaveText('3');
});

function mapToolPanelControls(page: Page) {
  const toolbar = page.locator('.map').getByRole('toolbar');
  const tool = (name: string) => toolbar.getByRole('button', { name, exact: true });
  const panels = page.locator('.map-tool-panel');
  const checkPanel = async (name: string) => {
    await expect(panels).toHaveCount(1);
    await expect(tool(name)).toHaveAttribute('aria-pressed', 'true');
    await expect.poll(() => tool(name).evaluate(trigger => {
      const parent = trigger.closest('[role="toolbar"]');
      const map = parent?.closest('.map')?.getBoundingClientRect();
      const panel = document.getElementById(trigger.getAttribute('aria-controls') ?? '');
      if (!map || !parent || !panel || getComputedStyle(panel).opacity !== '1') return false;
      const box = panel.getBoundingClientRect();
      const rail = parent.getBoundingClientRect();
      const top = Math.max(map.top + 12, Math.min(trigger.getBoundingClientRect().top, map.bottom - 12 - box.height));
      return box.width > 0 && box.height > 0 && Math.abs(box.right - (rail.left - 8)) < 1 &&
        Math.abs(box.top - top) < 1 && box.left >= map.left + 11 &&
        box.bottom <= map.bottom - 11;
    })).toBe(true);
  };
  return { toolbar, tool, panels, checkPanel };
}

async function checkMapToolPanels(page: Page, mode: '2D' | '3D') {
  const { toolbar, tool, panels, checkPanel } = mapToolPanelControls(page);
  await expect(page.getByRole('region', { name: `Mapa ${mode}: Oficina` })).toBeVisible();
  await expect(toolbar).toHaveAttribute('aria-orientation', 'vertical');
  await expect(tool('Alvos')).toHaveText('');
  await expect(tool('Alvos').locator('svg')).toBeVisible();
  await expect(tool('Régua').locator('svg')).toBeVisible();
  const targetsBox = await tool('Alvos').boundingBox();
  const rulerBox = await tool('Régua').boundingBox();
  expect(targetsBox && rulerBox && Math.abs(targetsBox.x - rulerBox.x) < 1 && targetsBox.y < rulerBox.y).toBe(true);
  if (mode === '3D') {
    for (const name of ['Perspectiva', 'Ortogonal', 'Topo', 'Grade', 'Centralizar']) {
      await expect(tool(name)).toHaveText('');
      await expect(tool(name).locator('svg')).toBeVisible();
    }
  }
  await tool('Alvos').click();
  await checkPanel('Alvos');
  await page.keyboard.press('r');
  await checkPanel('Régua');
  await expect(tool('Alvos')).toHaveAttribute('aria-pressed', 'false');
  await page.keyboard.press('Escape');
  await expect(panels).toHaveCount(0);
  if (mode === '2D') {
    await tool('Paredes').click();
    await checkPanel('Paredes');
  }
  await tool('Névoa').click();
  await checkPanel('Névoa');
  await tool('Luz').click();
  await checkPanel('Luz');
  await tool('Luz').click();
  await expect(panels).toHaveCount(0);
}

async function checkMapToolPanelResize(page: Page, mode: '2D' | '3D') {
  const { toolbar, tool, panels, checkPanel } = mapToolPanelControls(page);
  await tool('Luz').click();
  await checkPanel('Luz');
  await page.setViewportSize({ width: 1100, height: 620 });
  await checkPanel('Luz');
  if (mode === '3D') {
    // Shorten just the rail so the ruler can move independently of the canvas.
    await toolbar.evaluate(node => { node.style.maxHeight = '240px'; });
    await tool('Régua').click();
    await checkPanel('Régua');
    const before = await tool('Régua').evaluate(node => node.getBoundingClientRect().top);
    await toolbar.evaluate(node => { node.scrollTop += 16; });
    await expect.poll(() => tool('Régua').evaluate(node => node.getBoundingClientRect().top)).toBeLessThan(before);
    await checkPanel('Régua');
    await toolbar.evaluate(node => { node.style.removeProperty('max-height'); });
    await tool('Luz').click();
  }
  await page.setViewportSize({ width: 1600, height: 900 });
  await checkPanel('Luz');
  await tool('Luz').click();
  await expect(panels).toHaveCount(0);
}

test('2D map tools follow their toolbar buttons and stay within the map', async ({ table: { gm, player } }) => {
  const { page } = gm;
  await page.setViewportSize({ width: 1600, height: 900 });
  await createMap(gm, 'Oficina');
  const playerTools = player.page.locator('.map').getByRole('toolbar');
  await expect(playerTools).toBeVisible();
  await expect(playerTools.getByRole('button', { name: /Paredes|Névoa/ })).toHaveCount(0);
  await checkMapToolPanels(page, '2D');
  await checkMapToolPanelResize(page, '2D');
});

test('3D map tools follow their toolbar buttons and stay within the map', async ({ hostedTable: { gm } }) => {
  const { page } = gm;
  await page.setViewportSize({ width: 1600, height: 900 });
  // A geometria dos painéis é local; não abrir outro renderizador 3D no jogador.
  await createSceneMap(gm, 'Oficina', '3D');
  await checkMapToolPanels(page, '3D');
});

// Redimensionamento e scroll sao um cenario separado: na CI, o WebGL por
// software pode consumir quase todo o limite de tempo durante as interacoes.
test('3D map tool panels follow viewport resizing and toolbar scrolling', async ({ hostedTable: { gm } }) => {
  const { page } = gm;
  await page.setViewportSize({ width: 1600, height: 900 });
  await createSceneMap(gm, 'Oficina', '3D');
  await checkMapToolPanelResize(page, '3D');
});

test('the map retains its token and targets when switching between 2D and 3D', async ({ hostedTable: { gm } }) => {
  await createMap(gm, 'Arena');
  await placeMonster(gm, 'Goblin Warrior', { name: 'Goblin' });
  const token = await tokenOf(gm, 'Goblin');
  if (!token) throw new Error('Token não encontrado');
  await canvas(gm).click();
  await canvas(gm).click({ modifiers: ['Alt'] });
  const targets = gm.page.getByRole('button', { name: 'Alvos (1)', exact: true });
  await expect(targets).toBeVisible();

  const viewer = gm.page.getByRole('group', { name: 'Visualizador' });
  await viewer.getByRole('button', { name: '3D', exact: true }).click();
  await expect(viewer.getByRole('button', { name: '3D', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(gm.page.locator('.map canvas').first()).toBeVisible();
  const flatToolbar = gm.page.getByRole('toolbar', { name: 'Controles da câmera 3D' });
  const ruler = flatToolbar.getByRole('button', { name: 'Régua', exact: true });
  await expect(ruler).toBeVisible();
  await targets.click();
  await expect(targets).toHaveAttribute('aria-expanded', 'true');
  await gm.page.keyboard.press('r');
  await expect(targets).toHaveAttribute('aria-expanded', 'false');
  await expect(ruler).toHaveAttribute('aria-expanded', 'true');
  await expect(gm.page.getByRole('group', { name: 'Opções da régua' })).toBeVisible();
  await gm.page.keyboard.press('Escape');
  await expect(ruler).toHaveAttribute('aria-expanded', 'false');
  await gm.page.getByRole('button', { name: 'Topo', exact: true }).click();
  await expect(targets).toBeVisible();
  await gm.page.getByRole('group', { name: 'Câmera' }).getByRole('button', { name: 'Perspectiva', exact: true }).click();
  await expect(targets).toBeVisible();

  await gm.page.getByTitle('Limpar todos os alvos (Alt+C)').click();
  await expect(gm.page.getByRole('button', { name: 'Alvos', exact: true })).toBeVisible();
  await viewer.getByRole('button', { name: '2D', exact: true }).click();
  await expect(gm.page.getByRole('region', { name: 'Mapa 2D: Arena' })).toBeVisible();
  await expect(targets).toHaveCount(0);
  expect(Object.keys((await stateOf(gm)).tokens)).toHaveLength(1);
  expect(await tokenOf(gm, 'Goblin')).toMatchObject({ id: token.id, position: token.position });
});

// A fonte é criada somente após a escolha de uma posição e mantém seu id ao mover.
test('the GM places, cancels and moves a point light on the 2D map', async ({ hostedTable: { gm } }) => {
  await createMap(gm, 'Iluminação');
  const lights = async () => {
    const state = await stateOf(gm);
    return state.activeMapId ? state.maps[state.activeMapId]?.lights ?? [] : [];
  };
  await gm.page.getByRole('button', { name: 'Luz', exact: true }).click();
  const panel = gm.page.getByRole('group', { name: 'Controles de iluminação e fontes de luz' });
  const add = panel.getByRole('button', { name: '+ Adicionar', exact: true });
  const placement = gm.page.getByRole('group', { name: 'Posicionamento de luz' });
  await add.click();
  await expect(placement).toBeVisible();
  expect(await lights()).toHaveLength(0);
  await gm.page.keyboard.press('Escape');
  await expect(panel).toBeVisible();
  expect(await lights()).toHaveLength(0);

  await add.click();
  await expect(placement).toBeVisible();
  const box = await canvas(gm).boundingBox();
  if (!box) throw new Error('O mapa não está na tela');
  const center = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  await gm.page.mouse.click(center.x - 40, center.y + 25);
  await expect.poll(async () => (await lights()).length).toBe(1);
  const before = (await lights())[0];
  if (!before || before.attach.kind !== 'point') throw new Error('Luz pontual não encontrada');
  expect(before.attach.x).toBeLessThan(5.5);
  expect(before.attach.y).toBeGreaterThan(3.5);

  await panel.getByRole('button', { name: 'Mover Luz', exact: true }).click();
  await expect(placement).toBeVisible();
  await gm.page.mouse.click(center.x + 40, center.y + 25);
  await expect.poll(async () => {
    const light = (await lights())[0];
    return light?.attach.kind === 'point' ? light.attach.x : 0;
  }).toBeGreaterThan(5.5);
  const after = await lights();
  expect(after).toHaveLength(1);
  expect(after[0]?.id).toBe(before.id);
});

test('GM hides light markers and nudges the emitter independently in 2D and 3D', async ({ table: { gm, player } }) => {
  await createMap(gm, 'Ajustes de luz');
  const mapId = (await stateOf(gm)).activeMapId ?? '';
  const result = await gm.page.evaluate(id => (window as unknown as { vtt: VttApi }).vtt.sendIntent({
    kind: 'light.add', data: { mapId: id, light: { name: 'Centro', kind: 'light', attach: { kind: 'point', x: 5.5, y: 3.5 } } },
  }), mapId);
  expect(result).toMatchObject({ ok: true, value: { status: 'applied' } });
  const toggle = gm.page.getByRole('button', { name: 'Ícones das fontes de luz', exact: true });
  const gizmo = gm.page.getByRole('group', { name: 'Ajustar centro da luz' });
  const current = async () => (await stateOf(gm)).maps[mapId]?.lights[0];
  await expect(toggle).toHaveAttribute('aria-pressed', 'true');
  await expect(player.page.getByRole('button', { name: 'Ícones das fontes de luz' })).toHaveCount(0);
  await canvas(gm).click();
  const xPlus = gizmo.getByRole('button', { name: 'X positivo' });
  await expect(xPlus).toBeVisible();
  await xPlus.click();
  await expect.poll(async () => (await current())?.offset?.x).toBe(0.05);
  expect((await current())?.attach).toEqual({ kind: 'point', x: 5.5, y: 3.5 });
  await expect.poll(async () => (await stateOf(player)).maps[mapId]?.lights[0]?.offset?.x).toBe(0.05);
  const handle = await xPlus.boundingBox();
  if (!handle) throw new Error('Missing light gizmo handle');
  await gm.page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2);
  await gm.page.mouse.down();
  await gm.page.mouse.move(handle.x + handle.width / 2 + 6, handle.y + handle.height / 2, { steps: 4 });
  await gm.page.mouse.up();
  await expect.poll(async () => (await current())?.offset?.x).toBeGreaterThan(0.05);
  expect((await current())?.attach).toEqual({ kind: 'point', x: 5.5, y: 3.5 });
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-pressed', 'false');
  await expect(gizmo).toHaveCount(0);
  await canvas(gm).click();
  await expect(gizmo).toHaveCount(0);
  expect((await current())?.enabled).toBe(true);
  await gm.page.getByRole('group', { name: 'Visualizador' }).getByRole('button', { name: '3D' }).click();
  await expect(gm.page.getByText('Carregando mapa 3D.')).toBeHidden();
  await gm.page.getByRole('button', { name: 'Topo', exact: true }).click();
  await expect(toggle).toHaveAttribute('aria-pressed', 'false');
  await toggle.click();
  await canvas(gm).click();
  await expect(gizmo).toHaveClass(/native-3d/);
  const up = gizmo.getByRole('button', { name: 'Elevar luz' });
  await expect(up).toBeHidden();
  await gm.page.getByRole('button', { name: 'Perspectiva', exact: true }).click();
  await expect(up).toBeVisible();
  await up.click();
  await expect.poll(async () => (await current())?.offset?.elevationFeet).toBe(0.25);
  const vertical = await up.boundingBox();
  if (!vertical) throw new Error('Missing native elevation handle');
  await gm.page.mouse.move(vertical.x + vertical.width / 2, vertical.y + vertical.height / 2);
  await gm.page.mouse.down();
  await gm.page.mouse.move(vertical.x + vertical.width / 2, vertical.y + vertical.height / 2 + 12, { steps: 4 });
  await gm.page.mouse.up();
  await expect.poll(async () => (await current())?.offset?.elevationFeet).toBeLessThan(0.25);
  expect((await current())?.attach).toEqual({ kind: 'point', x: 5.5, y: 3.5 });
  await toggle.click();
  await expect(gizmo).toHaveCount(0);
});

test('the GM controls a map light from its right-click HUD', async ({ table: { gm, player } }) => {
  await createMap(gm, 'Luzes');
  const region = gm.page.getByRole('region', { name: 'Mapa 2D: Luzes' });
  const lighting = region.getByRole('button', { name: 'Luz', exact: true });
  await lighting.click();
  const panel = gm.page.getByRole('group', { name: 'Controles de iluminação e fontes de luz' });
  await panel.getByLabel('Nome da nova luz').fill('Luz de teste');
  await panel.getByRole('button', { name: '+ Adicionar', exact: true }).click();
  const currentLight = async () => {
    const state = await stateOf(gm);
    return Object.values(state.maps).find((map) => map.name === 'Luzes')?.lights.find((light) => light.name === 'Luz de teste');
  };
  const placement = gm.page.getByRole('group', { name: 'Posicionamento de luz' });
  await expect(placement).toBeVisible();
  expect(await currentLight()).toBeUndefined();
  const box = await canvas(gm).boundingBox();
  if (!box) throw new Error('O mapa não está na tela');
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  await gm.page.mouse.click(x, y);
  await expect.poll(currentLight).toBeDefined();
  await expect(panel).toBeVisible();
  await lighting.click();
  await gm.page.mouse.click(x, y, { button: 'right' });
  const hud = gm.page.getByRole('dialog', { name: 'Controles de luz: Luz de teste' });
  await expectInsideMap(hud);
  await hud.getByRole('button', { name: 'Apagar', exact: true }).click();
  await expect.poll(async () => (await currentLight())?.enabled).toBe(false);
  await hud.getByRole('button', { name: 'Acender', exact: true }).click();
  await expect.poll(async () => (await currentLight())?.enabled).toBe(true);
  const bright = hud.getByRole('slider', { name: 'Luz clara (ft)' });
  const dim = hud.getByRole('slider', { name: 'Penumbra (ft)' });
  const link = hud.getByRole('button', { name: 'Vincular alcances' });
  await expect(link).toHaveAttribute('aria-pressed', 'true');
  await bright.fill('35');
  await expect.poll(async () => {
    const light = await currentLight();
    return [light?.brightFeet, light?.dimFeet];
  }).toEqual([35, 35]);
  await expect(dim).toHaveValue('35');
  await link.click();
  await expect(link).toHaveAttribute('aria-pressed', 'false');
  await dim.fill('45');
  await expect.poll(async () => {
    const light = await currentLight();
    return [light?.brightFeet, light?.dimFeet];
  }).toEqual([35, 45]);
  await bright.press('ArrowRight');
  await bright.press('ArrowRight');
  await expect.poll(async () => (await currentLight())?.brightFeet).toBe(37);
  await expect(hud.getByRole('status')).toHaveText('Alcances salvos');
  await hud.getByRole('button', { name: 'Luz constante' }).click();
  await expect.poll(async () => (await currentLight())?.flicker).toBe(true);
  await expect(hud.getByRole('button', { name: 'Chama oscilante' })).toHaveAttribute('aria-pressed', 'true');
  const color = hud.getByLabel('Cor de Luz de teste');
  await expect(color).toHaveValue('#ff9442');
  await hud.getByRole('button', { name: 'Arcana', exact: true }).click();
  await expect.poll(async () => (await currentLight())?.color).toBe('#b76eff');
  await expect(color).toHaveValue('#b76eff');
  await expect(hud.getByRole('button', { name: 'Arcana', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await color.fill('#123456');
  await expect.poll(async () => (await currentLight())?.color).toBe('#123456');
  await expect(hud.getByRole('button', { name: 'Arcana', exact: true })).toHaveAttribute('aria-pressed', 'false');
  await expectInsideMap(hud);
  await hud.getByRole('button', { name: 'Fechar HUD' }).click();
  await lighting.click();
  await expect(panel.getByLabel('Cor de Luz de teste')).toHaveValue('#123456');
  await lighting.click();
  await gm.page.mouse.click(x, y, { button: 'right' });
  await expect(hud).toBeVisible();
  await expect(bright).toHaveValue('37');
  await expect(dim).toHaveValue('45');
  await expect(link).toHaveAttribute('aria-pressed', 'true');
  await expect(player.page.getByRole('dialog', { name: 'Controles de luz: Luz de teste' })).toHaveCount(0);
  await gm.page.keyboard.press('Escape');
  await expect(hud).toHaveCount(0);
  await gm.page.getByRole('group', { name: 'Visualizador' }).getByRole('button', { name: '3D' }).click();
  await expect(gm.page.getByText('Carregando mapa 3D…')).toBeHidden();
  await gm.page.getByRole('button', { name: 'Topo', exact: true }).click();
  await canvas(gm).click({ button: 'right' });
  await expectInsideMap(hud);
  await hud.getByRole('button', { name: 'Remover fonte de luz' }).click();
  await expect.poll(currentLight).toBeUndefined();
  await expect(hud).toHaveCount(0);
});

test('2D walking uses arrows and WASD, and only the GM can drag through a wall', async ({ table: { gm, player } }) => {
  await createMap(gm, 'Caminhada');
  await placeMonster(gm, 'Wolf', { name: 'Lobo', owner: 'Ana' });
  await expect.poll(() => tokenOf(player, 'Lobo')).toBeDefined();
  const state = await stateOf(gm);
  const mapId = state.activeMapId;
  if (mapId === null) throw new Error('Mapa não encontrado');
  const result = await gm.page.evaluate(({ mapId }) => {
    return (window as unknown as { vtt: VttApi }).vtt.sendIntent({ kind: 'wall.add', data: {
      mapId, walls: [{ x1: 6, y1: 0, x2: 6, y2: 7, kind: 'wall' }],
    } });
  }, { mapId });
  expect(result).toMatchObject({ ok: true });
  await expect.poll(async () => (await stateOf(player)).maps[mapId]?.walls.length).toBe(1);

  // Mesmo com controle do token, o jogador não atravessa uma parede arrastando.
  await dragFromCenter(player, 150);
  const playerMap = canvas(player);
  await playerMap.click();
  await playerMap.press('KeyD');
  await playerMap.press('ArrowLeft');
  await expect.poll(async () => (await tokenOf(gm, 'Lobo'))?.position).toEqual({ x: 400, y: 300 });
  await playerMap.press('KeyD');
  await expect.poll(async () => (await tokenOf(gm, 'Lobo'))?.position).toEqual({ x: 500, y: 300 });

  const gmMap = canvas(gm);
  await gmMap.click();
  await gmMap.press('ArrowRight');
  await gmMap.press('KeyW');
  await expect.poll(async () => (await tokenOf(gm, 'Lobo'))?.position).toEqual({ x: 500, y: 200 });
  await gmMap.press('ArrowDown');
  await expect.poll(async () => (await tokenOf(gm, 'Lobo'))?.position).toEqual({ x: 500, y: 300 });
  await dragFromCenter(gm, 150);
  await expect.poll(async () => (await tokenOf(player, 'Lobo'))?.position.x).toBeGreaterThan(500);
});

test('combat carousel stays clear of map tools at desktop sizes', async ({ table: { gm, player } }) => {
  const { page } = gm;
  await createMap(gm, 'Passagem');
  await placeMonster(gm, 'Wolf', { name: 'Lobo', owner: player.name });
  await placeMonster(gm, 'Goblin Warrior', { name: 'Goblin' });
  await placeMonster(gm, 'Wolf', { name: 'Lobo 2' });
  await openTool(gm, 'Encontros');
  await page.getByRole('button', { name: 'Iniciar combate' }).click();
  const dock = page.locator('.battle-dock');
  await expect(dock.locator('.portrait')).toHaveCount(3);
  for (const [width, height] of [[1600, 900], [1920, 1080], [2560, 1440]] as const) {
    await page.setViewportSize({ width, height });
    await dock.locator('.current .link').hover();
    await expect.poll(async () => {
      const box = await dock.boundingBox();
      const toolbar = await page.getByRole('toolbar', { name: 'Ferramentas do mapa' }).boundingBox();
      const map = await page.locator('.map').boundingBox();
      return box && toolbar && map && Math.abs(toolbar.y - map.y - 12) < 2 && (box.y + box.height <= toolbar.y || toolbar.y + toolbar.height <= box.y || box.x + box.width <= toolbar.x || toolbar.x + toolbar.width <= box.x) && box.x >= 0 && box.x + box.width <= width;
    }).toBe(true);
    await captureStep(page, 'dock-' + String(width) + '.png');
  }
});

async function openCarouselSettings(gm: Person) {
  await openTool(gm, 'Opções');
  await gm.page.getByRole('button', { name: 'Carrossel de combate', exact: true }).click();
  return gm.page.getByRole('dialog', { name: 'Carrossel de combate' });
}

test('combat carousel keeps its size and proportions across viewer replacements', async ({ hostedTable: { gm } }) => {
  const { page } = gm;
  await page.setViewportSize({ width: 1600, height: 900 });
  await createMap(gm, 'Arena');
  await placeMonster(gm, 'Wolf', { name: 'Lobo' });
  await placeMonster(gm, 'Goblin Warrior', { name: 'Goblin' });
  await placeMonster(gm, 'Wolf', { name: 'Lobo 2' });
  await openTool(gm, 'Encontros');
  await page.getByRole('button', { name: 'Iniciar combate' }).click();
  const dock = page.locator('.battle-dock');
  await expect(dock.locator('.portrait')).toHaveCount(3);
  const portrait = dock.locator('.turn-order li:not(.current)').first();
  const viewer = page.getByRole('group', { name: 'Visualizador' });
  const appearance = await openCarouselSettings(gm);
  await appearance.getByRole('combobox', { name: 'Tamanho', exact: true }).selectOption('140');
  await expect(appearance.getByLabel('Ajustar ao espaço')).toBeChecked();
  await page.keyboard.press('Escape');
  await expect(portrait).toHaveCSS('width', '140px');
  await expect(portrait).toHaveCSS('height', '210px');

  // A resize must reach the newly mounted viewer, not the detached 2D element.
  await viewer.getByRole('button', { name: '3D', exact: true }).click();
  await expect(page.getByRole('region', { name: 'Mapa 3D: Arena' })).toBeVisible();
  await page.setViewportSize({ width: 640, height: 900 });
  await expect.poll(() => portrait.evaluate(node => node.getBoundingClientRect().width)).toBeLessThan(140);
  await expect.poll(() => portrait.evaluate(node => node.getBoundingClientRect().width)).toBeGreaterThan(44);
  await viewer.getByRole('button', { name: '2D', exact: true }).click();
  await expect(page.getByRole('region', { name: 'Mapa 2D: Arena' })).toBeVisible();
  await page.setViewportSize({ width: 1600, height: 900 });
  await expect(portrait).toHaveCSS('width', '140px');

  await openCarouselSettings(gm);
  const aspect = appearance.getByRole('slider', { name: /Proporção/ });
  await aspect.press('End');
  await expect(portrait).toHaveCSS('height', '280px');
  await page.keyboard.press('Escape');
  await viewer.getByRole('button', { name: '3D', exact: true }).click();
  await expect(page.getByRole('region', { name: 'Mapa 3D: Arena' })).toBeVisible();
  await expect(portrait).toHaveCSS('width', '140px');
  await expect(portrait).toHaveCSS('height', '280px');
});

test('combat carousel reorders turns, synchronizes events and rolls initiatives', async ({ table: { gm, player } }) => {
  const { page } = gm;
  // Exercise combat controls without waiting on WebGL dice playback in both Electron windows.
  await Promise.all([page, player.page].map(client => client.emulateMedia({ reducedMotion: 'reduce' })));
  await page.setViewportSize({ width: 1600, height: 900 });
  await createMap(gm, 'Passagem');
  await placeMonster(gm, 'Wolf', { name: 'Lobo', owner: player.name });
  await placeMonster(gm, 'Goblin Warrior', { name: 'Goblin' });
  await placeMonster(gm, 'Wolf', { name: 'Lobo 2' });
  await openTool(gm, 'Encontros');
  await page.getByRole('button', { name: 'Iniciar combate' }).click();
  const dock = page.locator('.battle-dock');
  await expect(dock.locator('.portrait')).toHaveCount(3);
  const order = dock.locator('.turn-order li');
  await expect(dock.locator('.turn-order .initiative > b')).toHaveCount(3);
  await expect(order.first()).toHaveAttribute('draggable', 'true');
  const first = await order.first().getAttribute('data-id');
  await order.first().dragTo(order.last());
  await expect(order.last()).toHaveAttribute('data-id', first ?? '');
  await dock.getByRole('button', { name: 'Adicionar evento' }).click();
  const eventForm = dock.locator('.dock-event');
  await eventForm.getByLabel('Evento', { exact: true }).fill('Tempestade');
  await eventForm.getByRole('button', { name: 'Adicionar', exact: true }).click();
  await expect(dock.locator('.turn-order .event-portrait')).toContainText('Tempestade');
  await expect.poll(async () => (await stateOf(player)).combat?.combatants.some(c => c.event?.name === 'Tempestade')).toBe(true);
  await expect(player.page.locator('.turn-order .event-portrait')).toContainText('Tempestade');
  await page.keyboard.press('Escape');
  await dock.locator('.event-portrait').filter({ hasText: 'Tempestade' }).hover();
  await dock.getByRole('button', { name: 'Remover evento Tempestade' }).click();
  await expect(player.page.locator('.turn-order .event-portrait')).toHaveCount(0);
  await dock.getByRole('button', { name: 'Zerar iniciativas' }).click();
  await confirm(gm, 'Zerar');
  const roll = player.page.getByRole('button', { name: 'Rolar iniciativa de Lobo', exact: true });
  await roll.click();
  await expect(roll).toHaveCount(0);
  await expect(dock.locator('.initiative > b')).toHaveCount(1);
  await dock.getByRole('button', { name: 'Rolar todas as iniciativas' }).click();
  await expect(dock.locator('.initiative > b')).toHaveCount(3);
  const appearance = await openCarouselSettings(gm);
  const size = appearance.getByRole('combobox', { name: 'Tamanho', exact: true });
  await expect(size).toBeVisible();
  await expect(size).toHaveValue('70');
  await appearance.getByLabel('Ajustar ao espaço').uncheck();
  const portrait = dock.locator('.turn-order li:not(.current)').first();
  await expect(portrait).toHaveCSS('width', '70px');
  await size.selectOption({ label: 'Médio (150%)' });
  await expect(size).toHaveValue('105');
  await expect(portrait).toHaveCSS('width', '105px');
  await size.selectOption({ label: 'Grande (200%)' });
  await expect(size).toHaveValue('140');
  await expect(portrait).toHaveCSS('width', '140px');
  await expect.poll(() => page.evaluate(() => localStorage.getItem('vtt.combat-dock.v1'))).toContain('"size":140');
  await size.selectOption({ label: 'Pequeno (100%)' });
  await expect(size).toHaveValue('70');
  await appearance.getByLabel('Ajustar ao espaço').check();
  await appearance.getByRole('combobox', { name: 'Posição', exact: true }).selectOption('left');
  await expect(dock).toHaveClass(/dock-left/);
  await page.keyboard.press('Escape');
  await expect(dock.locator('.current')).toBeInViewport();
});

test('combat carousel separates initiative preparation and tracker flags from map state', async ({ table: { gm, player } }) => {
  await gm.page.setViewportSize({ width: 1600, height: 900 });
  await createMap(gm, 'Sala');
  await placeMonster(gm, 'Wolf', { name: 'Lobo', owner: player.name });
  await placeMonster(gm, 'Goblin Warrior', { name: 'Goblin' });
  await openTool(gm, 'Encontros');
  await gm.page.getByRole('button', { name: 'Preparar iniciativa' }).click();
  const dock = gm.page.locator('.battle-dock');
  await expect(dock.locator('.current')).toHaveCount(0);
  await player.page.getByRole('button', { name: 'Rolar iniciativa de Lobo' }).click();
  await dock.getByRole('button', { name: 'Rolar iniciativas de NPCs' }).click();
  await expect(dock.locator('.initiative')).toHaveCount(2);
  await dock.getByRole('button', { name: 'Começar rodada' }).click();
  await expect(dock.locator('.current')).toHaveCount(1);
  await player.page.getByRole('button', { name: 'Ação de Lobo', exact: true }).click();
  await expect(dock.getByRole('button', { name: 'Ação de Lobo', exact: true })).toHaveAttribute('aria-pressed', 'true');
  const goblin = dock.locator('.portrait').filter({ hasText: 'Goblin' });
  await goblin.hover();
  await goblin.getByTitle('Ocultar no carrossel').click();
  await expect(player.page.locator('.turn-order')).not.toContainText('Goblin');
  expect(await tokenOf(player, 'Goblin')).toBeDefined();
  await goblin.getByTitle('Marcar como derrotado').click();
  await expect(goblin).toHaveClass(/defeated/);
  expect((await tokenOf(gm, 'Goblin'))?.dead).toBe(false);
  await goblin.getByTitle('Revelar no carrossel').click();
  await expect(player.page.locator('.turn-order')).toContainText('Goblin');
  const appearance = await openCarouselSettings(gm);
  await appearance.getByRole('combobox', { name: 'Posição', exact: true }).selectOption('float');
  await gm.page.keyboard.press('Escape');
  const handle = dock.getByRole('button', { name: 'Mover carrossel' });
  const before = await handle.boundingBox();
  if (!before) throw new Error('Sem alça');
  await handle.hover();
  await gm.page.mouse.down();
  await gm.page.mouse.move(before.x + 120, before.y + 100, { steps: 5 });
  await gm.page.mouse.up();
  await expect.poll(async () => (await handle.boundingBox())?.x).toBeGreaterThan(before.x + 50);
});
