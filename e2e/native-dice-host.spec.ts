import type { VttApi } from '../src/shared/ipc';
import { chat, expect, say, test, type Person } from './support/app';

async function entries(person: Person) {
  return person.page.evaluate(async () => {
    const result = await (window as unknown as { vtt: VttApi }).vtt.getTable();
    if (!result.ok || !result.value) throw new Error('Table not available');
    return result.value.state.chat;
  });
}

test('native host preserves roll grouping and GM privacy before any graphical renderer exists', async ({ table: { gm, player } }) => {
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

test('native text fallback completes an interactive roll once, without the 3D tray', async ({ table: { gm, player } }) => {
  await say(player, '/tray 2d6 Pending');
  const card = chat(player).getByLabel('Arremesso pendente');
  await expect(card).toBeVisible();
  await expect(card.getByRole('status')).toHaveText('0 de 2 dados arremessados.');
  await expect(card.getByRole('button', { name: /Colocar dados que faltam/ })).toHaveCount(0);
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
