import { readFileSync } from 'node:fs';
import type { Locator } from '@playwright/test';
import type { VttApi } from '../src/shared/ipc';
import type { ChatEntry, Intent } from '../src/shared/protocol';
import { chat, expect, openTool, type Person, test } from './support/app';
import { createMap, stateOf } from './support/map';

async function send(person: Person, intent: Intent): Promise<void> {
  const refused = await person.page.evaluate(async (i) => {
    const result = await (window as unknown as { vtt: VttApi }).vtt.sendIntent(i);
    return result.ok ? (result.value.status === 'rejected' ? result.value.message : null) : result.error.message;
  }, intent);
  expect(refused).toBeNull();
}

async function createCharacter(player: Person, fixture: string, name: string): Promise<string> {
  await send(player, { kind: 'character.create', data: { name } });
  const find = async () => Object.values((await stateOf(player)).characters).find((c) => c.name === name)?.id;
  await expect.poll(find).toBeDefined();
  const id = await find();
  if (!id) throw new Error('Created character missing: ' + name);
  const { character } = JSON.parse(readFileSync(`packages/rules-engine/tests/fixtures/${fixture}.json`, 'utf8')) as {
    character: Pick<Extract<Intent, { kind: 'character.update' }>['data'], 'baseScores' | 'steps'>;
  };
  await send(player, { kind: 'character.update', data: { characterId: id, baseScores: character.baseScores, steps: character.steps } });
  return id;
}

function tidyRow(scope: Locator, name: string): Locator {
  return scope.locator('.tidy-table-row-container[data-item-id]').filter({
    has: scope.page().locator('.cell-name').and(scope.page().getByText(name, { exact: true })),
  });
}

test('GM configures homebrew rules in Opções and verifies potions, crits, anti-yo-yo exhaustion, and flanking live', async ({ table: { gm, player } }) => {
  await createMap(gm, 'Arena');
  const mapId = (await stateOf(gm)).activeMapId;
  if (!mapId) throw new Error('Map not created');

  // 1. GM opens Opções -> Regras homebrew and configures all 5 rules
  await openTool(gm, 'Opções');
  await gm.page.getByRole('button', { name: /Regras homebrew/ }).click();
  const gmDialog = gm.page.getByRole('dialog', { name: 'Regras homebrew' });
  await expect(gmDialog).toBeVisible();

  // Crit rule: Crunchy (max + roll)
  await gmDialog.getByLabel('Regra de dano em acerto crítico').selectOption('max_plus_roll');
  await expect(gmDialog).toContainText('12 (máx.) + 2d6 + 3');

  // Flanking: +2
  await gmDialog.getByRole('button', { name: 'Flanqueamento', exact: true }).click();
  await gmDialog.getByLabel('Bônus ao flanquear').selectOption('bonus_2');

  // Zero HP exhaustion: always
  await gmDialog.getByRole('button', { name: 'Queda a 0 PV', exact: true }).click();
  await gmDialog.getByLabel('Exaustão ao cair a 0 PV').selectOption('always');

  // Spell materials: priced only
  await gmDialog.getByRole('button', { name: 'Componentes materiais', exact: true }).click();
  await gmDialog.getByLabel('Exigência de componentes materiais').selectOption('priced_only');

  // Healing potions: bonus action rolls, full action heals max
  await gmDialog.getByRole('button', { name: 'Poções de cura', exact: true }).click();
  await gmDialog.getByLabel('Regra de uso de poções de cura').selectOption('bonus_roll_action_max');

  await gmDialog.getByRole('button', { name: 'Fechar', exact: true }).click();
  await expect(gmDialog).toBeHidden();

  // Active count badge shows 5 in Opções
  await expect(gm.page.getByRole('button', { name: /Regras homebrew/ })).toContainText('5');

  // 2. Player sees synced rules in read-only mode
  await openTool(player, 'Opções');
  await expect(player.page.getByRole('button', { name: /Regras homebrew/ })).toContainText('5');
  await player.page.getByRole('button', { name: /Regras homebrew/ }).click();
  const playerDialog = player.page.getByRole('dialog', { name: 'Regras homebrew' });
  await expect(playerDialog).toBeVisible();
  await expect(playerDialog.getByLabel('Regra de dano em acerto crítico')).toHaveValue('max_plus_roll');
  await expect(playerDialog.getByLabel('Regra de dano em acerto crítico')).toBeDisabled();
  await expect(playerDialog.getByRole('button', { name: 'Restaurar padrões SRD' })).toHaveCount(0);
  await playerDialog.getByRole('button', { name: 'Fechar', exact: true }).click();

  // 3. Setup Thorin with 2 Potions of Healing (greater: 4d4+4, max 20) + Warhammer
  const thorinId = await createCharacter(player, 'dwarf-fighter-5', 'Thorin');
  const elariaId = await createCharacter(gm, 'elf-wizard-7', 'Elaria');
  const thorinOwnerId = (await stateOf(gm)).characters[thorinId]?.ownerId;
  if (!thorinOwnerId) throw new Error('Thorin owner missing');
  await send(gm, { kind: 'token.create', data: { mapId, name: 'Thorin', position: { x: 100, y: 200 }, size: 'medium', characterId: thorinId, ownerIds: [thorinOwnerId] } });
  await send(gm, { kind: 'token.create', data: { mapId, name: 'Elaria', position: { x: 300, y: 200 }, size: 'medium', characterId: elariaId } });
  await send(gm, { kind: 'token.create', data: { mapId, name: 'Goblin', position: { x: 200, y: 200 }, size: 'small', monsterId: 'goblin_warrior' } });
  await send(player, { kind: 'inventory.add', data: { characterId: thorinId, itemId: 'potion_of_healing', variantId: 'greater', quantity: 2 } });
  await send(player, { kind: 'inventory.add', data: { characterId: thorinId, itemId: 'warhammer', quantity: 1 } });
  const warhammerId = (await stateOf(gm)).characters[thorinId]?.inventory.items.find((i) => i.itemId === 'warhammer')?.instanceId;
  if (!warhammerId) throw new Error('Warhammer missing');
  await send(player, { kind: 'inventory.update', data: { characterId: thorinId, instanceId: warhammerId, equipped: true } });

  // Hurt Thorin by 35 HP
  await send(gm, { kind: 'hp.change', data: { target: { characterId: thorinId }, change: { kind: 'damage', amount: 35 } } });
  await expect.poll(async () => (await stateOf(player)).characters[thorinId]?.hp.damage).toBe(35);

  // 4. Player drinks Potion of Healing (greater) via sheet UI as Full Action -> heals exact max (20 PV)
  await openTool(player, 'Fichas');
  await player.page.getByRole('region', { name: 'Personagens' }).getByRole('button', { name: 'Thorin' }).click();
  await player.page.getByRole('tab', { name: 'Inventário' }).click();
  const inventory = player.page.locator('.tidy-tab[data-tab="inventory"]');
  const potionRow = tidyRow(inventory, 'Potion of Healing (greater)');
  await potionRow.locator('button.item-name').click();
  await potionRow.getByRole('button', { name: 'usar', exact: true }).click();

  const actionSelect = potionRow.getByLabel('Ação da poção');
  await expect(actionSelect).toBeVisible();
  await expect(actionSelect).toContainText('Ação bônus — rolar (4d4+4)');
  await expect(actionSelect).toContainText('Ação completa — cura máxima (20 PV)');
  await actionSelect.selectOption('action');
  await potionRow.getByRole('button', { name: 'Confirmar uso' }).click();

  // Exact max heal: 35 - 20 = 15 damage remaining
  await expect.poll(async () => (await stateOf(gm)).characters[thorinId]?.hp.damage).toBe(15);
  await expect(chat(gm)).toContainText('Thorin: Poção (ação completa): cura máxima · +20 PV');

  // Drink second potion as Bonus Action -> rolls 4d4+4 (8..20 PV)
  await potionRow.getByRole('button', { name: 'usar', exact: true }).click();
  await potionRow.getByLabel('Ação da poção').selectOption('bonus');
  await potionRow.getByRole('button', { name: 'Confirmar uso' }).click();
  await expect.poll(async () => (await stateOf(gm)).characters[thorinId]?.hp.damage).toBeLessThan(15);
  await expect(chat(gm)).toContainText('Poção (ação bônus): rolagem normal');

  // 5. Critical hit damage roll under max_plus_roll: Warhammer 1d8 -> 1d8 (fixed 8) + 1d8 (rolled 1..8) + bonus
  await send(player, {
    kind: 'roll.damage',
    data: { characterId: thorinId, instanceId: warhammerId, critical: true, visibility: 'public' },
  });
  await expect.poll(async () => {
    const entry = [...(await stateOf(gm)).chat].reverse().find((e): e is Extract<ChatEntry, { kind: 'damage_roll' }> => e.kind === 'damage_roll');
    return entry?.groups[0];
  }).toMatchObject({
    dice: '1d8+1d8',
  });
  const critEntry = [...(await stateOf(gm)).chat].reverse().find((e): e is Extract<ChatEntry, { kind: 'damage_roll' }> => e.kind === 'damage_roll');
  expect(critEntry?.groups[0]?.rolls[0]).toMatchObject({ sides: 8, value: 8, fixed: true });
  expect(critEntry?.groups[0]?.rolls[1]?.fixed).toBeUndefined();
  await expect(chat(gm)).toContainText('1d8+1d8');

  // 6. Flanking (+2) on live melee attack against Goblin (Thorin at 100,200; Goblin at 200,200; Elaria at 300,200)
  const goblinId = Object.values((await stateOf(gm)).tokens).find((t) => t.name === 'Goblin')?.id;
  if (!goblinId) throw new Error('Goblin missing');
  await send(player, {
    kind: 'attack.make',
    data: { attacker: { characterId: thorinId, instanceId: warhammerId }, targetTokenId: goblinId, visibility: 'public' },
  });
  await expect.poll(async () => {
    const entry = [...(await stateOf(gm)).chat].reverse().find((e): e is Extract<ChatEntry, { kind: 'attack_roll' }> => e.kind === 'attack_roll');
    return entry?.modifier;
  }).toBe(9); // Thorin STR (+4) + Prof (+3) + Flanking (+2) = +9

  // 7. Anti-yo-yo exhaustion when dropping to 0 HP (non-massive damage so Thorin falls unconscious, not instant death)
  await send(gm, { kind: 'hp.change', data: { target: { characterId: thorinId }, change: { kind: 'damage', amount: 60 } } });
  await expect.poll(async () => (await stateOf(gm)).characters[thorinId]?.conditions.exhaustion).toBe(1);
  await expect(chat(gm)).toContainText('Regra da mesa: caiu a 0 PV (+1 Exaustão)');
});
