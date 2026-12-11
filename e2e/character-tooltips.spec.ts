import { readFileSync } from 'node:fs';
import { CharacterSchema } from 'rules-engine/schemas';
import type { Locator } from '@playwright/test';
import type { VttApi } from '../src/shared/ipc';
import type { Intent } from '../src/shared/protocol';
import { expect, freePort, hostCampaign, test } from './support/app';
import { stateOf } from './support/map';

test('the character tooltip fits its content on hover and focus, including rich inventory help', async ({ open }) => {
  const gm = await open('Mestre');
  const { page } = gm;
  await page.setViewportSize({ width: 1160, height: 780 });
  await hostCampaign(gm, 'Dicas da ficha', await freePort());

  const send = async (intent: Intent) => {
    const result = await page.evaluate(request => (window as unknown as { vtt: VttApi }).vtt.sendIntent(request), intent);
    expect(result).toMatchObject({ ok: true, value: { status: 'applied' } });
  };
  await send({ kind: 'character.create', data: { name: 'Thorin' } });
  const character = Object.values((await stateOf(gm)).characters).find(entry => entry.name === 'Thorin');
  if (!character) throw new Error('Personagem não encontrado');
  const fixture = JSON.parse(readFileSync('packages/rules-engine/tests/fixtures/dwarf-fighter-5.json', 'utf8')) as { character: unknown };
  const { baseScores, steps } = CharacterSchema.parse(fixture.character);
  await send({ kind: 'character.update', data: { characterId: character.id, baseScores, steps } });
  await send({ kind: 'inventory.add', data: { characterId: character.id, itemId: 'rope' } });
  await page.getByRole('region', { name: 'Personagens' }).getByRole('button', { name: 'Thorin', exact: true }).click();

  const sheet = page.getByRole('dialog', { name: 'Thorin', exact: true });
  const tip = page.locator('.tidy-tooltip[role="tooltip"]');
  const metrics = (element: Locator) => element.evaluate(node => {
    const rect = node.getBoundingClientRect();
    const { innerWidth, innerHeight } = window;
    return { width: rect.width, height: rect.height, left: rect.left, top: rect.top,
      right: rect.right, bottom: rect.bottom, innerWidth, innerHeight };
  });
  const expectCompact = async (maxHeight: number) => {
    await expect(tip).toHaveCount(1);
    await expect(tip).toBeVisible();
    await expect.poll(async () => {
      const box = await metrics(tip);
      return box.height > 0 && box.height < maxHeight && box.width > 0 &&
        box.left >= 0 && box.top >= 0 && box.right <= box.innerWidth && box.bottom <= box.innerHeight;
    }).toBe(true);
  };

  const editMode = sheet.getByRole('button', { name: 'Alternar para Modo Edição', exact: true });
  await editMode.hover();
  await expect(tip).toHaveText('Modo Jogo — desbloquear edição');
  await expectCompact(64);
  await page.mouse.move(1, 1);
  await expect(tip).toHaveCount(0);

  const theme = sheet.getByRole('button', { name: 'Mudar para tema claro', exact: true });
  await theme.focus();
  await expect(tip).toHaveText('Mudar para tema claro');
  await expectCompact(64);
  await page.keyboard.press('Escape');
  await expect(tip).toHaveCount(0);
  await expect(sheet).toBeVisible();

  await sheet.getByRole('tab', { name: 'Inventário', exact: true }).click();
  const capacity = sheet.getByRole('meter', { name: 'Carga transportada', exact: true });
  await capacity.hover();
  await expect(tip.getByRole('heading', { name: /^Distribuição de Peso/ })).toBeVisible();
  await expect(tip).toContainText('Itens');
  await expectCompact(200);
  await sheet.getByRole('tab', { name: 'Efeitos', exact: true }).click();
  await expect(tip.getByRole('heading', { name: /^Distribuição de Peso/ })).toHaveCount(0);
});
