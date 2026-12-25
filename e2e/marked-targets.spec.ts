import { readFileSync } from 'node:fs';
import { CharacterSchema } from 'rules-engine/schemas';
import type { VttApi } from '../src/shared/ipc';
import type { Intent } from '../src/shared/protocol';
import { expect, openTool, type Person, test } from './support/app';
import { canvas, createMap, stateOf, tokenOf } from './support/map';

/** O alvo marcado no mapa vale nos ataques e magias da ficha e do monstro (nota 0310). */

async function send(person: Person, intent: Intent): Promise<void> {
  const result = await person.page.evaluate((i) => (window as unknown as { vtt: VttApi }).vtt.sendIntent(i), intent);
  expect(result, intent.kind).toMatchObject({ ok: true, value: { status: 'applied' } });
}

const lastAttack = async (person: Person) => {
  const entry = (await stateOf(person)).chat.findLast((e) => e.kind === 'attack_roll');
  return entry?.kind === 'attack_roll' ? `${entry.attackerName} > ${entry.targetName}` : null;
};

async function arena(gm: Person): Promise<{ mapId: string; mark: (person: Person, ...names: string[]) => Promise<void> }> {
  await createMap(gm, 'Arena');
  const mapId = (await stateOf(gm)).activeMapId ?? '';
  for (const [index, name] of ['Primeiro', 'Segundo', 'Terceiro'].entries()) {
    await send(gm, { kind: 'token.create', data: { mapId, name, position: { x: 300 + index * 100, y: 300 }, size: 'medium', monsterId: 'goblin_warrior', hpMax: 500 } });
  }
  return {
    mapId,
    mark: async (person, ...names) => {
      const tokenIds = await Promise.all(names.map(async (name) => (await tokenOf(person, name))?.id ?? ''));
      await send(person, { kind: 'token.target', data: { tokenIds } });
    },
  };
}

test('attacks and spells from an open sheet follow the token marked on the map', async ({ table: { gm, player } }) => {
  const { mapId, mark } = await arena(gm);
  await send(player, { kind: 'character.create', data: { name: 'Elara' } });
  const characterId = Object.keys((await stateOf(player)).characters)[0] ?? '';
  const fixture = JSON.parse(readFileSync('packages/rules-engine/tests/fixtures/elf-wizard-7.json', 'utf8')) as { character: unknown };
  const { baseScores, steps } = CharacterSchema.parse(fixture.character);
  await send(player, { kind: 'character.update', data: { characterId, baseScores, steps } });
  await send(gm, { kind: 'token.create', data: { mapId, name: 'Elara', position: { x: 400, y: 400 }, size: 'medium', characterId } });
  await expect.poll(() => tokenOf(player, 'Segundo')).toBeDefined();

  await mark(player, 'Segundo');
  await player.page.getByRole('region', { name: 'Personagens' }).getByRole('button', { name: 'Elara', exact: true }).click();
  const sheet = player.page.getByRole('dialog', { name: 'Elara', exact: true });
  const actions = sheet.locator('.tidy-tab[data-tab="actions"]');
  const target = actions.getByRole('group', { name: 'Opções da próxima rolagem' }).getByLabel('Alvo dos ataques');
  const attack = actions.locator('[data-tidy-section-key="attacks"]').locator('.tidy-table-row-use-button').and(player.page.getByRole('button', { name: 'Rolar ataque: Unarmed Strike', exact: true }));
  await expect(target.locator('option:checked')).toHaveText('Segundo');
  await attack.click();
  await expect.poll(() => lastAttack(gm)).toBe('Elara > Segundo');

  // Marcar outro com a ficha aberta troca o alvo, mesmo depois de uma escolha à mão.
  await target.selectOption({ label: 'Primeiro' });
  await mark(player, 'Terceiro');
  await expect(target.locator('option:checked')).toHaveText('Terceiro');
  await attack.click();
  await expect.poll(() => lastAttack(gm)).toBe('Elara > Terceiro');

  // A magia aberta também acompanha.
  await sheet.locator('button[data-tab="spellbook"]').click();
  await sheet.locator('.tidy-tab[data-tab="spellbook"]').getByRole('button',{name:'Menu da magia: Fire Bolt',exact:true}).click();
  await player.page.getByRole('menuitem',{name:'Ver detalhes',exact:true}).click();
  const reference=player.page.getByRole('dialog',{name:'Fire Bolt',exact:true});
  await reference.getByRole('tab',{name:/^Atividades/}).click();
  await reference.getByRole('button',{name:'Usar Ataque',exact:true}).click();
  const cast = player.page.locator('.spell-casting-dialog');
  await expect(cast.getByLabel('Alvo 1', { exact: true }).locator('option:checked')).toHaveText('Terceiro');
  await mark(player, 'Primeiro');
  await expect(cast.getByLabel('Alvo 1', { exact: true }).locator('option:checked')).toHaveText('Primeiro');
  await cast.getByRole('button', { name: 'Conjurar e resolver', exact: true }).click();
  await expect.poll(() => lastAttack(gm)).toBe('Elara > Primeiro');

  // Sem marca, a ficha volta a só rolar.
  await reference.getByRole('button',{name:'Fechar ficha'}).click();
  await sheet.locator('button[data-tab="actions"]').click();
  await mark(player);
  await expect(target).toHaveValue('');
});

test('monster attacks use the token the GM marked, not the first of the list', async ({ table: { gm } }) => {
  const { mark } = await arena(gm);
  await mark(gm, 'Segundo');
  await openTool(gm, 'Tokens');
  // O Terceiro está na célula do centro da tela.
  await canvas(gm).click();
  const attacks = gm.page.locator('.monster-attacks');
  await expect(attacks.getByRole('combobox', { name: 'Alvo', exact: true }).locator('option:checked')).toHaveText('Segundo');
  await attacks.getByRole('button', { name: 'Scimitar', exact: true }).click();
  await expect.poll(() => lastAttack(gm)).toBe('Terceiro > Segundo');
});
