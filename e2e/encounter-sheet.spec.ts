import { readFileSync } from 'node:fs';
import type { VttApi } from '../src/shared/ipc';
import type { Intent } from '../src/shared/protocol';
import { confirm, expect, openTool, test, type Person } from './support/app';
import { createMap, placeMonster, stateOf } from './support/map';

async function send(gm: Person, intent: Intent) {
  const result = await gm.page.evaluate(i => (window as unknown as { vtt: VttApi }).vtt.sendIntent(i), intent);
  expect(result).toMatchObject({ ok: true, value: { status: 'applied' } });
}

test('encounter sheet shows the party XP budget and native member traits without mixing a saved roster with the map', async ({ hostedTable: { gm } }) => {
  const { page } = gm;
  await page.setViewportSize({ width: 1600, height: 900 });
  await createMap(gm, 'Oficina');
  await send(gm, { kind: 'character.create', data: { name: 'Lia' } });
  const id = Object.values((await stateOf(gm)).characters)[0]?.id;
  if (!id) throw new Error('Personagem não criado');
  const { character } = JSON.parse(readFileSync('packages/rules-engine/tests/fixtures/dwarf-fighter-5.json', 'utf8')) as {
    character: Pick<Extract<Intent, { kind: 'character.update' }>['data'], 'baseScores' | 'steps'>;
  };
  await send(gm, { kind: 'character.update', data: { characterId: id, baseScores: character.baseScores, steps: character.steps } });
  await send(gm, { kind: 'group.create', data: { name: 'Batedores', description: '', memberIds: [id] } });
  await placeMonster(gm, 'Goblin Warrior', { name: 'Goblin A' });
  await placeMonster(gm, 'Wolf', { name: 'Lobo' });
  await openTool(gm, 'Encontros');
  await page.getByRole('button', { name: 'Ficha de encontro' }).click();
  const sheet = page.locator('.tidy5e-sheet.encounter');
  await sheet.getByLabel('Grupo de referência').selectOption({ label: 'Batedores' });
  await expect(sheet.getByRole('meter', { name: 'XP do encontro' })).toHaveAttribute('aria-valuenow', '100');
  await expect(sheet.locator('.difficulty-block')).toHaveText('Baixa');
  await expect(sheet.locator('.traits-speeds')).toContainText('Caminhada');
  await expect(sheet.locator('.encounter-member-table')).toContainText('Feérico');
  const first = sheet.locator('.encounter-member-table .secondary-member-name-cell').first();
  await expect(first).toContainText('Goblin A');
  const horizontal = await first.evaluate(el => {
    const portrait = el.querySelector('.secondary-actor-image')?.getBoundingClientRect();
    const name = el.querySelector('.item-name')?.getBoundingClientRect();
    return !!portrait && !!name && name.left >= portrait.right - 1;
  });
  expect(horizontal).toBe(true);
  const columns = await sheet.locator('.tidy-tab.members').evaluate(el => { const sidebar = el.querySelector('.sidebar')?.getBoundingClientRect(); const content = el.querySelector('.tab-right-column')?.getBoundingClientRect(); return !!sidebar && !!content && content.left >= sidebar.right - 1; });
  expect(columns).toBe(true);
  await sheet.getByLabel('Novo encontro', { exact: true }).fill('Vazio');
  await sheet.getByRole('button', { name: 'Criar', exact: true }).click();
  await sheet.getByRole('combobox', { name: 'Encontro', exact: true }).selectOption({ label: 'Vazio' });
  await sheet.getByRole('tab', { name: 'Combate' }).click();
  await expect(sheet.getByRole('button', { name: 'Iniciar combate', exact: true })).toHaveCount(0);
  await expect(sheet.getByText('Ponha tokens no mapa para iniciar um combate.')).toBeVisible();
  expect((await stateOf(gm)).combat).toBeNull();
});

test('mode lock retains an unsaved model and changing encounters requires discarding it', async ({ hostedTable: { gm } }) => {
  const { page } = gm;
  await createMap(gm, 'Oficina');
  await openTool(gm, 'Encontros');
  await page.getByRole('button', { name: 'Ficha de encontro' }).click();
  const sheet = page.locator('.tidy5e-sheet.encounter');
  await sheet.getByLabel('Novo encontro', { exact: true }).fill('Rascunho');
  await sheet.getByRole('button', { name: 'Criar', exact: true }).click();
  const selector = sheet.getByRole('combobox', { name: 'Encontro', exact: true });
  await selector.selectOption({ label: 'Rascunho' });
  await sheet.getByRole('button', { name: 'Editar composição', exact: true }).click();
  await sheet.getByLabel('Buscar criatura no compêndio').fill('Goblin Warrior');
  await sheet.getByRole('button', { name: /Goblin Warrior · ND/ }).click();
  const count = sheet.getByLabel('Quantidade máxima de Goblin Warrior');
  await count.fill('3');
  await sheet.getByRole('button', { name: 'Alternar para Modo Jogo' }).click();
  await expect(count).toBeHidden();
  await sheet.getByRole('button', { name: 'Alternar para Modo Edição' }).click();
  await expect(count).toHaveValue('3');
  await selector.selectOption({ label: 'Resumo ao vivo do mapa' });
  await confirm(gm, 'Descartar');
  await expect(sheet.locator('h1.actor-name')).toHaveText('Encontro · Oficina');
  expect(Object.values((await stateOf(gm)).encounters ?? {})[0]?.blueprint).toBeUndefined();
});
