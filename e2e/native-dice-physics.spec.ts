import type { VttApi } from '../src/shared/ipc';
import { expect, say, chat, test, type Person } from './support/app';

async function lastRoll(person: Person) {
  return person.page.evaluate(async () => {
    const result = await (window as unknown as { vtt: VttApi }).vtt.getTable();
    if (!result.ok || !result.value) throw new Error('Missing table');
    const roll = result.value.state.chat.findLast(entry => entry.kind === 'roll');
    return roll?.rolls.map(die => die.value) ?? [];
  });
}

test('live native physics settles matching public faces for both clients and never leaks GM-only dice', async ({ table: { gm, player } }, info) => {
  const stages = [gm, player].map(person => person.page.getByTestId('dice-3d-stage'));
  for (const stage of stages) await expect(stage).toHaveAttribute('data-ready', 'true');
  await say(player, '/r 2d6+1d20 TrayLive');
  await expect.poll(async () => (await lastRoll(gm)).length).toBe(3);
  const faces = await lastRoll(gm);
  expect(await lastRoll(player)).toEqual(faces);
  await Promise.all(stages.map(async stage => {
    await expect(stage).toHaveAttribute('data-completed-rolls', '1', { timeout: 20_000 });
    await expect(stage).toHaveAttribute('data-last-faces', faces.join(','));
    expect(Number(await stage.getAttribute('data-collisions'))).toBeGreaterThan(0);
  }));
  await stages[0]?.screenshot({ path: info.outputPath('settled-public-dice.png') });
  await expect(chat(player).getByText('TrayLive:', { exact: true })).toBeVisible();
  await say(gm, '/gr 2d6 PrivateTrayLive');
  const gmStage = gm.page.getByTestId('dice-3d-stage');
  const playerStage = player.page.getByTestId('dice-3d-stage');
  await expect(gmStage).toHaveAttribute('data-completed-rolls', '2', { timeout: 20_000 });
  await expect(playerStage).toHaveAttribute('data-completed-rolls', '1');
  await expect(chat(player).getByText('PrivateTrayLive:', { exact: true })).toHaveCount(0);
  expect(await lastRoll(player)).toEqual(faces);
  await player.page.emulateMedia({ reducedMotion: 'reduce' });
  await say(player, '/r 1d6 ReducedMotion');
  await expect(chat(player).getByText('ReducedMotion:', { exact: true })).toBeVisible();
  await expect(playerStage).toHaveAttribute('data-completed-rolls', '1');
  await expect(gmStage).toHaveAttribute('data-completed-rolls', '3', { timeout: 20_000 });
});
