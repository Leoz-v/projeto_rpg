import type { VttApi } from '../src/shared/ipc';
import type { Intent } from '../src/shared/protocol';
import wizardFixture from '../packages/rules-engine/tests/fixtures/elf-wizard-7.json';
import { chat, expect, openTool, say, test, type Person } from './support/app';

async function entries(person: Person) {
  return person.page.evaluate(async () => {
    const result = await (window as unknown as { vtt: VttApi }).vtt.getTable();
    if (!result.ok || !result.value) throw new Error('Table not available');
    return result.value.state.chat;
  });
}

test('native host preserves roll grouping and GM privacy with native presentation', async ({ table: { gm, player } }) => {
  await say(player, '/r 2d6 Grouped');
  await say(player, '/r 1d6+1d6 Separate');
  await expect.poll(async () => (await entries(gm)).filter(e => e.kind === 'roll').length).toBe(2);
  await expect.poll(async () => (await entries(player)).filter(e => e.kind === 'roll').length).toBe(2);

  const hostRolls = (await entries(gm)).filter(e => e.kind === 'roll');
  const playerRolls = (await entries(player)).filter(e => e.kind === 'roll');
  expect(playerRolls).toEqual(hostRolls);
  expect(hostRolls.map(roll => roll.diceTerms?.map(term => term.count))).toEqual([[2], [1, 1]]);
  for (const roll of hostRolls) {
    expect(roll.diceTerms?.flatMap(term => term.results.map(result => result.face))).toEqual(roll.rolls.map(die => die.value));
    expect(roll.total).toBe(roll.rolls.reduce((sum, die) => sum + die.value, 0));
  }
  await expect(chat(player).getByText('Grouped:', { exact: true })).toBeVisible();
  await expect(chat(gm).getByText('Separate:', { exact: true })).toBeVisible();

  await say(gm, '/gr 2d6 PrivateGrouped');
  await expect.poll(async () => (await entries(gm)).filter(e => e.kind === 'roll').length).toBe(3);
  const secret = (await entries(gm)).find(e => e.kind === 'roll' && e.label === 'PrivateGrouped');
  if (!secret || secret.kind !== 'roll') throw new Error('Missing GM roll');
  await expect.poll(async () => (await entries(player)).find(e => e.id === secret.id)?.kind).toBe('hidden_roll');
  const hidden = (await entries(player)).find(e => e.id === secret.id);
  expect(hidden).not.toHaveProperty('diceTerms');
  expect(hidden).not.toHaveProperty('rolls');
  expect(hidden).not.toHaveProperty('formula');
  expect(hidden).not.toHaveProperty('total');
  await expect(chat(player).getByText('PrivateGrouped:', { exact: true })).toHaveCount(0);
  expect((await entries(gm)).filter(e => e.kind === 'roll').slice(0, 2)).toEqual(hostRolls);
});

test('native interactive card completes a roll once by keyboard with graphics disabled', async ({ table: { gm, player } }) => {
  await openTool(player, 'Opções');
  await player.page.getByRole('button', { name: 'VTT', exact: true }).click();
  const dialog = player.page.getByRole('dialog', { name: 'VTT', exact: true });
  await dialog.getByRole('button', { name: 'Desempenho', exact: true }).click();
  await dialog.getByLabel('Exibir dados 3D na mesa').uncheck();
  await dialog.getByRole('button', { name: 'Fechar', exact: true }).click();
  await expect(player.page.getByTestId('dice-3d-stage')).toHaveCount(0);
  await say(player, '/tray 2d6 Pending');
  const card = chat(player).getByLabel('Arremesso pendente');
  await expect(card).toBeVisible();
  await expect(card.getByRole('status')).toHaveText('0 de 2 dados arremessados.');
  await expect.poll(async () => (await entries(gm)).filter(e => e.kind === 'roll').length).toBe(0);
  await card.getByRole('button', { name: 'Arremessar d6 (1)' }).press('Enter');
  await expect(card.getByRole('status')).toHaveText('1 de 2 dados arremessados.');
  await expect.poll(async () => (await entries(gm)).filter(e => e.kind === 'roll').length).toBe(0);
  await card.getByRole('button', { name: 'Arremessar d6 (2)' }).press('Enter');
  await expect(card).toHaveCount(0);
  await expect.poll(async () => (await entries(gm)).filter(e => e.kind === 'roll').length).toBe(1);
  await expect.poll(async () => (await entries(player)).filter(e => e.kind === 'roll').length).toBe(1);
  const roll = (await entries(gm)).find(e => e.kind === 'roll');
  if (!roll) throw new Error('Missing completed roll');
  expect(roll.diceTerms?.map(term => term.count)).toEqual([2]);
  expect((await entries(player)).find(e => e.id === roll.id)).toEqual(roll);
  await expect(chat(player).getByText('Pending:', { exact: true })).toBeVisible();
});

async function stateOf(person: Person) {
  return person.page.evaluate(async () => {
    const result = await (window as unknown as { vtt: VttApi }).vtt.getTable();
    if (!result.ok || !result.value) throw new Error('Table not available');
    return result.value.state;
  });
}

async function settings(person: Person) {
  await openTool(person, 'Opções');
  await person.page.getByRole('button', { name: 'Dados 3D', exact: true }).click();
  return person.page.getByRole('dialog', { name: 'Dados 3D' });
}

test('recovered native settings publish campaign dice, player finishes and authorized tray controls', async ({ table: { gm, player } }) => {
  const host = await settings(gm);
  await host.getByRole('button', { name: 'Dados da campanha', exact: true }).click();
  await host.getByRole('button', { name: 'Novo dado da campanha' }).click();
  await host.getByLabel('Letra').fill('w');
  await host.getByLabel('Nome', { exact: true }).fill('Runas');
  await host.getByLabel('Valores das faces').fill('-3,-3,-3,-3');
  await host.getByRole('button', { name: 'Salvar dado' }).click();
  await expect(host.getByText('Runas', { exact: true })).toBeVisible();

  await host.getByRole('button', { name: 'Cores por rolagem', exact: true }).click();
  await host.getByRole('combobox', { name: 'Teste', exact: true }).selectOption('ember');
  await expect.poll(async () => (await stateOf(player)).diceRollFinishes?.check).toBe('ember');
  await host.getByRole('button', { name: 'Fechar', exact: true }).click();

  const local = await settings(player);
  await local.getByRole('button', { name: 'Dados da campanha', exact: true }).click();
  await expect(local.getByText('Runas', { exact: true })).toBeVisible();
  await expect(local.getByRole('button', { name: 'Editar dw' })).toHaveCount(0);
  await local.getByRole('button', { name: 'Cores por rolagem', exact: true }).click();
  await expect(local.getByRole('combobox', { name: 'Teste', exact: true })).toBeDisabled();
  await local.getByRole('button', { name: 'Meu acabamento', exact: true }).click();
  await local.getByRole('combobox', { name: 'Acabamento compartilhado', exact: true }).selectOption('amethyst');
  await expect.poll(async () => Object.values((await stateOf(gm)).players).some(p => p.sharedRollFinish === 'amethyst')).toBe(true);

  await local.getByRole('button', { name: 'Dados na mesa', exact: true }).click();
  await local.getByRole('button', { name: 'Colocar d6', exact: true }).click();
  await expect.poll(async () => (await stateOf(gm)).sharedDice?.length).toBe(1);
  await local.getByRole('button', { name: 'Rolar d6', exact: true }).click();
  await expect.poll(async () => (await entries(gm)).some(entry => entry.kind === 'roll' && entry.label === 'Dado da mesa')).toBe(true);
  const rolled = (await entries(gm)).find(entry => entry.kind === 'roll' && entry.label === 'Dado da mesa');
  if (!rolled || rolled.kind !== 'roll') throw new Error('Missing shared die roll');
  await expect.poll(async () => (await stateOf(player)).sharedDice?.[0]?.face).toBe(rolled.rolls[0]?.value);
  await local.getByRole('button', { name: 'Remover d6', exact: true }).click();
  await expect.poll(async () => (await stateOf(gm)).sharedDice?.length).toBe(0);
  await local.getByRole('button', { name: 'Fechar', exact: true }).click();
  await say(player, '/r 1dw+2 Runa');
  await expect.poll(async () => (await entries(gm)).find(entry => entry.kind === 'roll' && entry.label === 'Runa')).toMatchObject({ total: -1 });
});

test('native local presentation preference drives future public chat throws', async ({ table: { gm, player } }) => {
  const dialog = await settings(player);
  await dialog.getByRole('button', { name: 'Dados na mesa', exact: true }).click();
  await dialog.getByLabel('Meus arremessos interativos').selectOption('always');
  await expect(dialog.getByLabel('Meus arremessos interativos')).toHaveValue('always');
  await dialog.getByRole('button', { name: 'Fechar', exact: true }).click();
  await say(player, '/r 1d6 Local');
  const card = chat(player).getByLabel('Arremesso pendente');
  await expect(card).toBeVisible();
  await card.getByRole('button', { name: 'Arremessar d6 (1)' }).press('Enter');
  await expect(card).toHaveCount(0);
  await expect.poll(async () => (await entries(gm)).filter(entry => entry.kind === 'roll').length).toBe(1);
  await say(player, '/gr 1d6 Private');
  await expect.poll(async () => (await entries(gm)).filter(entry => entry.kind === 'roll').length).toBe(2);
  await expect(card).toHaveCount(0);
});

async function send(person: Person, intent: Intent): Promise<void> {
  const refused = await person.page.evaluate(async value => {
    const result = await (window as unknown as { vtt: VttApi }).vtt.sendIntent(value);
    return result.ok ? (result.value.status === 'rejected' ? result.value.message : null) : result.error.message;
  }, intent);
  expect(refused).toBeNull();
}

test('recovered Quadrone manual roll cancels without rolling and resolves once by keyboard', async ({ table: { gm, player } }) => {
  await send(player, { kind: 'character.create', data: { name: 'Elara' } });
  const characterId = Object.keys((await stateOf(player)).characters)[0];
  if (!characterId) throw new Error('Missing test character');
  const { baseScores, steps } = (wizardFixture as unknown as {
    character: Pick<Extract<Intent, { kind: 'character.update' }>['data'], 'baseScores' | 'steps'>;
  }).character;
  await send(player, { kind: 'character.update', data: { characterId, baseScores, steps } });
  await openTool(player, 'Fichas');
  await player.page.getByRole('region', { name: 'Personagens' }).getByRole('button', { name: 'Elara', exact: true }).click();
  const sheet = player.page.getByRole('dialog', { name: 'Elara', exact: true });
  const tray = player.page.getByRole('dialog', { name: 'Arremessar dado da ficha' });
  const menu = player.page.getByRole('menuitem', { name: 'Arremessar na bandeja 3D', exact: true });
  const ability = sheet.locator('[data-tidy-sheet-part="ability-roller"]').first();
  await ability.click({ button: 'right' });
  await menu.click();
  const release = tray.getByRole('button', { name: 'Arremessar sem gesto' });
  await expect(release).toBeEnabled();
  expect((await entries(gm)).filter(entry => entry.kind === 'd20_roll')).toHaveLength(0);
  await tray.getByRole('button', { name: 'Cancelar' }).click();
  await expect(tray).toHaveCount(0);
  expect((await entries(gm)).filter(entry => entry.kind === 'd20_roll')).toHaveLength(0);
  await ability.click({ button: 'right' });
  await menu.click();
  await expect(release).toBeEnabled();
  await release.focus();
  await player.page.keyboard.down('Enter');
  await expect(tray).toBeVisible();
  expect((await entries(gm)).filter(entry => entry.kind === 'd20_roll')).toHaveLength(0);
  await player.page.keyboard.up('Enter');
  await expect(tray).toHaveCount(0);
  await expect.poll(async () => (await entries(gm)).filter(entry => entry.kind === 'd20_roll').length).toBe(1);
  await expect.poll(async () => (await entries(player)).filter(entry => entry.kind === 'd20_roll').length).toBe(1);
  expect((await entries(gm)).filter(entry => entry.kind === 'd20_roll')).toEqual((await entries(player)).filter(entry => entry.kind === 'd20_roll'));
});
