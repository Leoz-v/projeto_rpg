import { readFileSync } from 'node:fs';
import type { VttApi } from '../src/shared/ipc';
import type { Intent, IntentData } from '../src/shared/protocol';
import { expect, test } from './support/app';
import { stateOf } from './support/map';

test('the character action controls scroll with the list and inventory quantities stay readable', async ({ table: { player } }) => {
  const send = async (intent: Intent) => {
    const result = await player.page.evaluate(async (request) => (window as unknown as { vtt: VttApi }).vtt.sendIntent(request), intent);
    expect(result).toMatchObject({ ok: true, value: { status: 'applied' } });
  };
  await send({ kind: 'character.create', data: { name: 'Thorin' } });
  const character = Object.values((await stateOf(player)).characters).find(entry => entry.name === 'Thorin');
  if (!character) throw new Error('Personagem não encontrado');
  const { character: build } = JSON.parse(readFileSync('packages/rules-engine/tests/fixtures/dwarf-fighter-5.json', 'utf8')) as {
    character: Pick<IntentData<'character.update'>, 'baseScores' | 'steps'>;
  };
  await send({ kind: 'character.update', data: { characterId: character.id, baseScores: build.baseScores, steps: build.steps } });
  await send({ kind: 'inventory.add', data: { characterId: character.id, itemId: 'potion_of_healing', variantId: 'greater', quantity: 12 } });

  await player.page.getByRole('region', { name: 'Personagens' }).getByRole('button', { name: 'Thorin', exact: true }).click();
  const sheet = player.page.getByRole('dialog', { name: 'Thorin', exact: true });
  const actions = sheet.locator('.tidy-tab[data-tab="actions"]');
  const rollOptions = actions.locator(':scope > .tab-content').getByRole('group', { name: 'Opções da próxima rolagem' });
  await expect(rollOptions.getByLabel('Alvo dos ataques')).toBeVisible();
  await expect(rollOptions.getByRole('button', { name: 'Vantagem', exact: true })).toBeVisible();
  const attackName = actions.locator('button.item-name').filter({ has: player.page.getByText('Unarmed Strike', { exact: true }) });
  await expect(attackName).toHaveCSS('justify-content', 'flex-start');
  await attackName.click();
  await expect(attackName).toHaveAttribute('aria-expanded', 'true');

  await sheet.getByRole('tab', { name: 'Inventário' }).click();
  const potion = sheet.locator('.tidy-tab[data-tab="inventory"] .tidy-table-row-v2').filter({
    has: player.page.getByText('Potion of Healing (greater)', { exact: true }),
  });
  await expect(potion).toHaveAttribute('data-tidy-item-type','consumable');
  await expect(potion.locator('.cell-context')).toContainText('Poção');
  await expect(potion.locator('.cell-context')).toContainText('Incomum');
  const quantity = potion.locator('[data-tidy-column-key="quantity"] .character-item-quantity');
  await expect(quantity).toHaveCSS('white-space', 'nowrap');
  await expect(quantity).toContainText('× 12');
  await quantity.getByRole('button', { name: 'Aumentar quantidade' }).click();
  await expect(quantity).toContainText('× 13');
  await expect.poll(async () => (await stateOf(player)).characters[character.id]?.inventory.items[0]?.quantity).toBe(13);

  await sheet.getByRole('button', { name: 'Fechar ficha', exact: true }).click();
  await player.page.setViewportSize({ width: 790, height: 620 });
  await player.page.getByRole('region', { name: 'Personagens' }).getByRole('button', { name: 'Thorin', exact: true }).click();
  const actionBar = actions.getByRole('group', { name: 'Filtrar ações', exact: true });
  await expect(sheet.getByRole('button', { name: 'Recolher barra lateral' })).toHaveAttribute('aria-expanded', 'true');
  const features = actionBar.getByRole('button', { name: 'Características', exact: true });
  await expect.poll(() => features.evaluate(button => getComputedStyle(button, '::before').content)).toBe('"Caract."');
  const search = actions.getByRole('textbox', { name: 'Filtrar ataques e ações…' });
  await expect.poll(async () => (await search.boundingBox())?.width ?? 0).toBeGreaterThanOrEqual(140);
  await search.fill('Unarmed');
  const attacks = actionBar.getByRole('button', { name: 'Ataques', exact: true });
  await attacks.press('Enter');
  await expect(attacks).toHaveAttribute('aria-pressed', 'true');
  await expect(attackName).toBeVisible();
});
