import { readFileSync } from 'node:fs';
import { CharacterSchema } from 'rules-engine/schemas';
import type { VttApi } from '../src/shared/ipc';
import type { Intent, IntentData } from '../src/shared/protocol';
import { expect, freePort, hostCampaign, test } from './support/app';
import { stateOf, tokenOf } from './support/map';

test('the Effects tab reflects concentration, turn expiry, and rest without clearing unrelated effects', async ({ open }) => {
  const gm = await open('Mestre');
  const { page } = gm;
  await page.setViewportSize({ width: 1400, height: 1000 });
  await hostCampaign(gm, 'Ciclo dos efeitos', await freePort());
  const state = () => stateOf(gm);
  const send = async (intent: Intent) => {
    const result = await page.evaluate(request => (window as unknown as { vtt: VttApi }).vtt.sendIntent(request), intent);
    expect(result, intent.kind).toMatchObject({ ok: true, value: { status: 'applied' } });
  };

  await send({ kind: 'character.create', data: { name: 'Elara' } });
  const actor = Object.values((await state()).characters).find(entry => entry.name === 'Elara');
  if (!actor) throw new Error('Elara não encontrada');
  const characterId = actor.id;
  const fixture = JSON.parse(readFileSync('packages/rules-engine/tests/fixtures/elf-wizard-7.json', 'utf8')) as { character: unknown };
  const { baseScores, steps } = CharacterSchema.parse(fixture.character);
  await send({ kind: 'character.update', data: { characterId, baseScores, steps } });
  const getSheet = async () => {
    const result = await page.evaluate(id => (window as unknown as { vtt: VttApi }).vtt.characterSheet(id), characterId);
    if (!result.ok || !result.value.sheet) throw new Error('Ficha de Elara indisponível');
    return result.value.sheet;
  };
  const startingSheet = await getSheet();
  const wizard = startingSheet.spellcasting.classes.find(entry => entry.classId === 'wizard');
  if (!wizard) throw new Error('Elara não tem preparação de mago');
  const spellIds = ['invisibility', ...wizard.spells.filter(id => id !== 'invisibility')].slice(0, wizard.preparedSpells);
  await send({ kind: 'spell.prepare_wizard', data: { characterId, expectedRevision: 0, spellIds } });

  await send({ kind: 'map.create', data: { name: 'Caverna', width: 10, height: 10 } });
  const map = Object.values((await state()).maps).find(entry => entry.name === 'Caverna');
  if (!map) throw new Error('Mapa não encontrado');
  await send({ kind: 'token.create', data: { mapId: map.id, name: 'Elara', position: { x: 100, y: 100 }, size: 'medium', characterId } });
  await send({ kind: 'token.create', data: { mapId: map.id, name: 'Goblin', position: { x: 150, y: 100 }, size: 'small', monsterId: 'goblin_warrior' } });
  const elara = await tokenOf(gm, 'Elara');
  const goblin = await tokenOf(gm, 'Goblin');
  if (!elara || !goblin) throw new Error('Tokens não encontrados');

  const target = { characterId };
  const permanent = 'Bênção permanente de teste';
  await send({ kind: 'adjustment.add', data: { characterId, name: permanent, effects: [{ type: 'flat_bonus', target: 'ac', value: 1 }] } });
  await send({ kind: 'condition.add', data: { target, condition: 'poisoned' } });
  await send({ kind: 'exhaustion.set', data: { target, level: 1 } });
  await send({ kind: 'combat.start', data: { tokenIds: [elara.id, goblin.id] } });
  const currentTurn = async () => {
    const { combat } = await state();
    return combat?.combatants[combat.turn]?.tokenId;
  };
  if ((await currentTurn()) !== elara.id) await send({ kind: 'combat.next', data: {} });
  await expect.poll(currentTurn).toBe(elara.id);

  const invokeSpell = async (spellId: string, using: IntentData<'spell.cast'>['using']) => {
    await send({ kind: 'spell.cast', data: { characterId, spellId, using } });
    const entry = (await state()).chat.findLast(row => row.kind === 'spell_cast' && row.spellId === spellId);
    if (!entry) throw new Error(`Magia sem entrada de conjuração: ${spellId}`);
    await send({ kind: 'spell.effect', data: { entryId: entry.id, part: 0, targetTokenIds: [elara.id] } });
  };
  // Cast Shield first: casting it while Invisible would end the condition.
  await invokeSpell('shield', 'free');
  await invokeSpell('invisibility', { slot: { level: 2 } });

  await page.getByRole('region', { name: 'Personagens' }).getByRole('button', { name: 'Elara', exact: true }).click();
  const sheet = page.getByRole('dialog', { name: 'Elara', exact: true });
  await sheet.getByRole('tab', { name: 'Efeitos', exact: true }).click();
  const tab = sheet.locator('.tidy-tab[data-tab="effects"]');
  const temporary = tab.locator('[data-tidy-section-key="effects-temporary"]');
  const manual = tab.locator('[data-tidy-section-key="effects-passive"]').getByText(permanent, { exact: true });
  const invisible = temporary.locator('[data-effect-id="condition:invisible"]');
  const shield = temporary.getByText('Shield (Elara)', { exact: true });
  const poisonSwitch = tab.locator('[data-condition-id="poisoned"] input');
  const invisibleSwitch = tab.locator('[data-condition-id="invisible"] input');
  const exhaustion = tab.locator('[data-condition-id="exhaustion"] input');

  await expect(invisible).toBeVisible();
  await expect(invisibleSwitch).toBeChecked();
  await expect(shield).toBeVisible();
  await expect(manual).toBeVisible();
  await sheet.getByRole('button', { name: 'Encerrar concentração: Invisibility', exact: true }).click();
  await expect(invisible).toHaveCount(0);
  await expect(temporary.getByText('Invisibility', { exact: true })).toHaveCount(0);
  await expect(invisibleSwitch).not.toBeChecked();
  await expect(poisonSwitch).toBeChecked();
  await expect(shield).toBeVisible();
  await expect.poll(async () => (await getSheet()).ac.total).toBe(startingSheet.ac.total + 6);

  const next = page.getByRole('region', { name: 'Combate', exact: true }).getByRole('button', { name: 'Próximo turno', exact: true });
  await expect(next).toBeEnabled();
  await next.press('Enter');
  await expect.poll(currentTurn).toBe(goblin.id);
  await expect(shield).toBeVisible();
  await expect(next).toBeEnabled();
  await next.press('Enter');
  await expect.poll(currentTurn).toBe(elara.id);
  await expect(shield).toHaveCount(0);
  await expect.poll(async () => (await getSheet()).ac.total).toBe(startingSheet.ac.total + 1);
  await expect(manual).toBeVisible();

  await send({ kind: 'combat.end', data: {} });
  await page.getByRole('navigation', { name: 'Ferramentas da mesa' }).getByRole('button', { name: 'Jornada' }).press('Enter');
  for (const kind of ['short', 'long'] as const) {
    await send({ kind: 'rest.start', data: { kind, characterIds: [characterId] } });
    await page.getByRole('region', { name: 'Descanso', exact: true }).getByRole('button', { name: 'Terminar descanso', exact: true }).press('Enter');
    await expect.poll(async () => (await state()).rest).toBeNull();
    await expect(exhaustion).toHaveValue(kind === 'short' ? '1' : '0');
    await expect(poisonSwitch).toBeChecked();
    await expect(manual).toBeVisible();
  }
});
