import type { VttApi } from '../src/shared/ipc';
import { expect, say, chat, openTool, test, type Person } from './support/app';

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
    await expect(stage).toHaveAttribute('data-physics-worker', 'true');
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

test('a stalled worker releases chat and the next throw still plays', async ({ hostedTable: { gm } }) => {
  const stage = gm.page.getByTestId('dice-3d-stage');
  await expect(stage).toHaveAttribute('data-ready', 'true');
  await gm.page.evaluate(() => {
    const NativeWorker = window.Worker;
    // Stall only the next worker: no frame can arrive, so the wall timer must release chat.
    window.Worker = class extends NativeWorker {
      constructor(url: string | URL, options?: WorkerOptions) {
        super(url, options);
        window.Worker = NativeWorker;
      }
      override postMessage(): void { /* intentionally stalled */ }
    };
  });
  await say(gm, '/r 1d6 StalledWorker');
  await expect(stage).not.toHaveAttribute('data-active-roll', '', { timeout: 2_000 });
  await expect(chat(gm).getByText('StalledWorker:', { exact: true })).toBeVisible({ timeout: 10_000 });
  await expect(stage).toHaveAttribute('data-active-roll', '');
  await expect(stage).toHaveAttribute('data-completed-rolls', '0');
  await say(gm, '/r 1d6 RecoveredWorker');
  await expect(stage).toHaveAttribute('data-completed-rolls', '1', { timeout: 20_000 });
  await expect(stage).toHaveAttribute('data-physics-worker', 'true');
  await expect(chat(gm).getByText('RecoveredWorker:', { exact: true })).toBeVisible();
});

test('both clients display percentile pairs and d3 from the same Host faces', async ({ table: { gm, player } }, info) => {
  const stages = [gm, player].map(person => person.page.getByTestId('dice-3d-stage'));
  for (const stage of stages) await expect(stage).toHaveAttribute('data-ready', 'true');
  await say(player, '/r 1d100+1d3+1d10 PercentilePair');
  await expect.poll(async () => (await lastRoll(gm)).length).toBe(3);
  const faces = await lastRoll(gm);
  expect(await lastRoll(player)).toEqual(faces);
  const [percentile, third, tenth] = faces;
  if (percentile === undefined || third === undefined || tenth === undefined) throw new Error('Missing Host faces');
  const pair = percentile % 100;
  const visual = [pair - pair % 10, pair % 10, third, tenth].join(',');
  await Promise.all(stages.map(async stage => {
    await expect(stage).toHaveAttribute('data-completed-rolls', '1', { timeout: 20_000 });
    await expect(stage).toHaveAttribute('data-physics-worker', 'true');
    await expect(stage).toHaveAttribute('data-last-faces', visual);
  }));
  await stages[0]?.screenshot({ path: info.outputPath('percentile-pair.png') });
  await expect(chat(player).getByText('PercentilePair:', { exact: true })).toBeVisible();
});

test('campaign custom dice preview and public playback preserve signed labels and private roll isolation', async ({ table: { gm, player } }, info) => {
  await openTool(gm, 'Sessão');
  await gm.page.getByRole('button', { name: 'Dados 3D', exact: true }).click();
  const dialog = gm.page.getByRole('dialog', { name: 'Dados 3D' });
  await dialog.getByRole('button', { name: 'Dados da campanha', exact: true }).click();
  await dialog.getByRole('button', { name: 'Novo dado da campanha' }).click();
  await dialog.getByLabel('Letra').fill('w');
  await dialog.getByLabel('Nome', { exact: true }).fill('Runas');
  await dialog.getByLabel('Valores das faces').fill('0,-3,-3,7');
  await dialog.getByRole('button', { name: 'Salvar dado' }).click();
  await expect(dialog.getByText('Runas', { exact: true })).toBeVisible();
  await dialog.getByRole('button', { name: 'Aparência', exact: true }).click();
  await dialog.getByLabel('Tipo de dado').selectOption('custom:w');
  const canvas = dialog.getByTestId('native-dice-preview');
  await expect(canvas).toHaveAttribute('data-label', '0');
  await dialog.getByLabel('Face da prévia').selectOption('3');
  await expect(canvas).toHaveAttribute('data-label', '-3');
  await expect(canvas).toHaveAttribute('data-ready', 'true');
  await canvas.screenshot({ path: info.outputPath('custom-d4-preview.png') });
  await dialog.getByRole('button', { name: 'Fechar', exact: true }).click();
  const stages = [gm, player].map(person => person.page.getByTestId('dice-3d-stage'));
  for (const stage of stages) await expect(stage).toHaveAttribute('data-completed-rolls', '0');
  await say(player, '/r 2dw+1d6 CustomFaces');
  await expect.poll(async () => (await lastRoll(gm)).length).toBe(3);
  const faces = await lastRoll(gm);
  const labels = faces.map((value, index) => index < 2 ? [0, -3, -3, 7][value - 1] : value);
  expect(await lastRoll(player)).toEqual(faces);
  await Promise.all(stages.map(async stage => {
    await expect(stage).toHaveAttribute('data-completed-rolls', '1', { timeout: 20_000 });
    await expect(stage).toHaveAttribute('data-last-faces', faces.join(','));
    await expect(stage).toHaveAttribute('data-last-labels', labels.join(','));
  }));
  await stages[0]?.screenshot({ path: info.outputPath('custom-live.png') });
  await expect(chat(player).getByText('CustomFaces:', { exact: true })).toBeVisible();
  await say(gm, '/gr 1dw SecretCustom');
  await expect(gm.page.getByTestId('dice-3d-stage')).toHaveAttribute('data-completed-rolls', '2', { timeout: 20_000 });
  await expect(player.page.getByTestId('dice-3d-stage')).toHaveAttribute('data-completed-rolls', '1');
  await expect(chat(player).getByText('SecretCustom:', { exact: true })).toHaveCount(0);
  expect(await lastRoll(player)).toEqual(faces);
});
