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
  if (process.env['E2E_SCREENSHOTS'] === '1') await stages[0]?.screenshot({ path: info.outputPath('settled-public-dice.png') });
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

test('playback and contact audio stay local and respect privacy and immediate text mode', async ({ table: { gm, player } }, info) => {
  const stage = player.page.getByTestId('dice-3d-stage');
  const host = gm.page.getByTestId('dice-3d-stage');
  // Count non-silent buffers submitted to the real Web Audio API on each client.
  for (const person of [gm, player]) {
    await person.page.evaluate(() => {
      let hits = 0;
      Object.assign(window, { impactCount: () => hits });
      window.AudioContext = class extends AudioContext {
        override createBufferSource() {
          const source = super.createBufferSource();
          const start = source.start.bind(source);
          source.start = (...args) => {
            if (source.buffer?.getChannelData(0).some(sample => Math.abs(sample) > 0.01)) hits++;
            start(...args);
          };
          return source;
        }
      };
    });
  }
  const hits = (person: Person) => person.page.evaluate(() => (window as unknown as { impactCount(): number }).impactCount());
  const dialog = player.page.getByRole('dialog', { name: 'Dados 3D' });
  async function settings(person: Person = player) {
    await openTool(person, 'Opções');
    await person.page.getByRole('button', { name: 'Dados 3D', exact: true }).click();
    const panel = person.page.getByRole('dialog', { name: 'Dados 3D' });
    await panel.getByRole('button', { name: 'Movimento e som', exact: true }).click();
    return panel;
  }
  const close = (panel = dialog) => panel.getByRole('button', { name: 'Fechar', exact: true }).click();
  // Mute GM explicitly so player's audible playback proves volume stays local.
  const gmDialog = await settings(gm);
  await gmDialog.getByRole('slider', { name: 'Volume das colisões' }).fill('0');
  await close(gmDialog);
  await settings();
  const volume = dialog.getByRole('slider', { name: 'Volume das colisões' });
  await expect(volume).toHaveValue('75');
  await volume.fill('35');
  await dialog.getByLabel('Força do lançamento').selectOption('2');
  await dialog.getByLabel('Velocidade da animação').selectOption('2');
  if (process.env['E2E_SCREENSHOTS'] === '1') await dialog.screenshot({ path: info.outputPath('playback.png') });
  await close();
  await settings();
  await expect(volume).toHaveValue('35');
  await expect(dialog.getByLabel('Força do lançamento')).toHaveValue('2');
  await expect(dialog.getByLabel('Velocidade da animação')).toHaveValue('2');
  await close();
  await say(player, '/r 3d6 LocalPlayback');
  await expect(stage).toHaveAttribute('data-completed-rolls', '1');
  await expect(stage).toHaveAttribute('data-last-faces', (await lastRoll(gm)).join(','));
  const audible = await hits(player);
  expect(audible).toBeGreaterThan(0);
  expect(audible).toBeLessThanOrEqual(Number(await stage.getAttribute('data-collisions')));
  await expect(host).toHaveAttribute('data-completed-rolls', '1');
  expect(await hits(gm)).toBe(0);
  await say(gm, '/gr 1d6 ConcealedAudio');
  await expect(host).toHaveAttribute('data-completed-rolls', '2');
  expect(await hits(player)).toBe(audible);
  await openTool(player, 'Opções');
  await player.page.getByRole('button', { name: 'VTT', exact: true }).click();
  const performance = player.page.getByRole('dialog', { name: 'VTT', exact: true });
  await performance.getByRole('button', { name: 'Desempenho', exact: true }).click();
  const toggle = performance.getByLabel('Exibir dados 3D na mesa');
  await expect(toggle).toBeChecked();
  await toggle.uncheck();
  await close(performance);
  await expect(stage).toHaveCount(0);
  await expect(host).toHaveCount(1);
  await say(player, '/r 1d6 TextOnly');
  await expect(chat(player).getByText('TextOnly:', { exact: true })).toBeVisible({ timeout: 1500 });
  await expect(host).toHaveAttribute('data-completed-rolls', '3');
  await expect(stage).toHaveCount(0);
  expect(await hits(player)).toBe(audible);

  await settings();
  await expect(dialog.getByLabel('Animar rolagens em 3D')).not.toBeChecked();
  await dialog.getByLabel('Animar rolagens em 3D').check();
  await close();
  // The renderer is recreated only now; rolls received while disabled never replay.
  await expect(stage).toHaveAttribute('data-ready', 'true');
  await expect(stage).toHaveAttribute('data-completed-rolls', '0');
  await openTool(player, 'Opções');
  await player.page.getByRole('button', { name: 'VTT', exact: true }).click();
  await performance.getByRole('button', { name: 'Desempenho', exact: true }).click();
  await expect(toggle).toBeChecked();
  await close(performance);
  await player.page.emulateMedia({ reducedMotion: 'reduce' });
  await say(player, '/r 1d6 ReducedAudio');
  await expect(chat(player).getByText('ReducedAudio:', { exact: true })).toBeVisible({ timeout: 1500 });
  await expect(host).toHaveAttribute('data-completed-rolls', '4');
  await expect(stage).toHaveAttribute('data-completed-rolls', '0');
  expect(await hits(player)).toBe(audible);
  await player.page.emulateMedia({ reducedMotion: 'no-preference' });
  await settings();
  await dialog.getByRole('button', { name: 'Restaurar movimento e som' }).click();
  await expect(volume).toHaveValue('75');
  await expect(dialog.getByLabel('Força do lançamento')).toHaveValue('1');
  await expect(dialog.getByLabel('Velocidade da animação')).toHaveValue('1');
  await close();
  await say(player, '/r 1d6 RestoredPlayback');
  await expect(stage).toHaveAttribute('data-completed-rolls', '1');
  expect(await hits(player)).toBeGreaterThan(audible);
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
  if (process.env['E2E_SCREENSHOTS'] === '1') await stages[0]?.screenshot({ path: info.outputPath('percentile-pair.png') });
  await expect(chat(player).getByText('PercentilePair:', { exact: true })).toBeVisible();
});

test('campaign custom dice preview and public playback preserve signed labels and private roll isolation', async ({ table: { gm, player } }, info) => {
  await openTool(gm, 'Opções');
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
  if (process.env['E2E_SCREENSHOTS'] === '1') await canvas.screenshot({ path: info.outputPath('custom-d4-preview.png') });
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
  if (process.env['E2E_SCREENSHOTS'] === '1') await stages[0]?.screenshot({ path: info.outputPath('custom-live.png') });
  await expect(chat(player).getByText('CustomFaces:', { exact: true })).toBeVisible();
  await say(gm, '/gr 1dw SecretCustom');
  await expect(gm.page.getByTestId('dice-3d-stage')).toHaveAttribute('data-completed-rolls', '2', { timeout: 20_000 });
  await expect(player.page.getByTestId('dice-3d-stage')).toHaveAttribute('data-completed-rolls', '1');
  await expect(chat(player).getByText('SecretCustom:', { exact: true })).toHaveCount(0);
  expect(await lastRoll(player)).toEqual(faces);
});

test('personal materials stay local while published visual materials match on both clients', async ({ table: { gm, player } }, info) => {
  await openTool(player, 'Opções');
  await player.page.getByRole('button', { name: 'Dados 3D', exact: true }).click();
  const local = player.page.getByRole('dialog', { name: 'Dados 3D' });
  await local.getByRole('button', { name: 'Dados personalizados', exact: true }).click();
  await local.getByLabel('Nome do design').fill('Solar');
  await local.getByLabel('Formato').selectOption('d6');
  await local.getByLabel('Cor do dado', { exact: true }).fill('#d29836');
  await local.getByRole('combobox', { name: 'Material', exact: true }).selectOption('metal');
  await local.getByRole('combobox', { name: 'Textura', exact: true }).selectOption('marble');
  const preview = local.getByTestId('native-dice-preview');
  await expect(preview).toHaveAttribute('data-material', 'metal');
  await expect(preview).toHaveAttribute('data-texture', 'marble');
  await expect(preview).toHaveAttribute('data-ready', 'true');
  if (process.env['E2E_SCREENSHOTS'] === '1') await preview.screenshot({ path: info.outputPath('metal-marble-preview.png') });
  await local.getByRole('button', { name: 'Salvar design' }).click();
  await local.getByRole('button', { name: 'Equipar Solar' }).click();
  await expect(local.getByRole('button', { name: 'Desequipar Solar' })).toBeVisible();
  await local.getByRole('button', { name: 'Fechar', exact: true }).click();
  await openTool(player, 'Opções');
  await player.page.getByRole('button', { name: 'Dados 3D', exact: true }).click();
  await expect(local.getByRole('button', { name: 'Desequipar Solar' })).toBeVisible();
  await local.getByRole('button', { name: 'Fechar', exact: true }).click();

  const gmStage = gm.page.getByTestId('dice-3d-stage');
  const playerStage = player.page.getByTestId('dice-3d-stage');
  await say(player, '/r 1d6 PersonalMaterial');
  await Promise.all([gmStage, playerStage].map(stage => expect(stage).toHaveAttribute('data-completed-rolls', '1', { timeout: 20_000 })));
  await expect(playerStage).toHaveAttribute('data-last-materials', 'metal');
  await expect(playerStage).toHaveAttribute('data-last-textures', 'marble');
  await expect(gmStage).toHaveAttribute('data-last-materials', 'plastic');
  await expect(gmStage).toHaveAttribute('data-last-textures', 'none');
  expect(await lastRoll(player)).toEqual(await lastRoll(gm));
  if (process.env['E2E_SCREENSHOTS'] === '1') await playerStage.screenshot({ path: info.outputPath('local-metal.png') });

  await openTool(gm, 'Opções');
  await gm.page.getByRole('button', { name: 'Dados 3D', exact: true }).click();
  const host = gm.page.getByRole('dialog', { name: 'Dados 3D' });
  await host.getByRole('button', { name: 'Biblioteca da mesa', exact: true }).click();
  await host.getByLabel('Nome', { exact: true }).fill('Nebula');
  await host.getByLabel('Código', { exact: true }).fill('nebula');
  await host.getByRole('combobox', { name: 'Dado', exact: true }).selectOption('6');
  await host.getByRole('combobox', { name: 'Material', exact: true }).selectOption('glass');
  await host.getByRole('combobox', { name: 'Textura', exact: true }).selectOption('cloudy');
  await host.getByRole('button', { name: 'Publicar visual' }).click();
  await expect(host.getByText('Nebula', { exact: true })).toBeVisible();
  await host.getByRole('button', { name: 'Fechar', exact: true }).click();
  await say(player, '/r 1d6[die:world:nebula] SharedMaterial');
  await Promise.all([gmStage, playerStage].map(async stage => {
    await expect(stage).toHaveAttribute('data-completed-rolls', '2', { timeout: 20_000 });
    await expect(stage).toHaveAttribute('data-last-materials', 'glass');
    await expect(stage).toHaveAttribute('data-last-textures', 'cloudy');
  }));
  expect(await lastRoll(player)).toEqual(await lastRoll(gm));
  if (process.env['E2E_SCREENSHOTS'] === '1') await gmStage.screenshot({ path: info.outputPath('shared-glass.png') });

  // Link a campaign's six-face term locally; the score labels remain those of the Host.
  await openTool(gm, 'Opções');
  await gm.page.getByRole('button', { name: 'Dados 3D', exact: true }).click();
  await host.getByRole('button', { name: 'Dados da campanha', exact: true }).click();
  await host.getByRole('button', { name: 'Novo dado da campanha' }).click();
  await host.getByLabel('Letra').fill('w');
  await host.getByLabel('Nome', { exact: true }).fill('Solar Rules');
  await host.getByLabel('Valores das faces').fill('-2,-2,-2,-2,-2,-2');
  await host.getByRole('button', { name: 'Salvar dado' }).click();
  await expect(host.getByText('Solar Rules', { exact: true })).toBeVisible();
  await host.getByRole('button', { name: 'Fechar', exact: true }).click();

  await openTool(player, 'Opções');
  await player.page.getByRole('button', { name: 'Dados 3D', exact: true }).click();
  await local.getByRole('button', { name: 'Dados da campanha', exact: true }).click();
  const link = local.getByRole('combobox', { name: 'Visual local de dw', exact: true });
  await link.selectOption({ label: 'Solar' });
  await expect(local.getByText('Visual local vinculado.', { exact: true })).toBeVisible();
  await local.getByRole('button', { name: 'Fechar', exact: true }).click();
  await say(gm, '/r 1dw LinkedMaterial');
  await Promise.all([gmStage, playerStage].map(async stage => {
    await expect(stage).toHaveAttribute('data-completed-rolls', '3', { timeout: 20_000 });
    await expect(stage).toHaveAttribute('data-last-labels', '-2');
  }));
  await expect(playerStage).toHaveAttribute('data-last-materials', 'metal');
  await expect(gmStage).toHaveAttribute('data-last-materials', 'plastic');

});

test('a throw from the tray continues its local flight instead of starting over', async ({ table: { gm, player } }) => {
  test.setTimeout(180_000);
  for (const person of [gm, player]) {
    const { page } = person;
    const stage = page.getByTestId('dice-3d-stage');
    await expect(stage).toHaveAttribute('data-ready', 'true');
    const completed = async () => Number(await stage.getAttribute('data-completed-rolls'));
    for (const gesture of ['drag', 'click'] as const) {
      const before = await completed();
      await say(person, '/tray 2d6 Continuous');
      const die = page.locator('.vtt-pending-die').first();
      // The tray returns only after the previous roll leaves the table.
      await expect(die).toBeVisible({ timeout: 20_000 });
      if (gesture === 'click') await die.click();
      else {
        const box = await die.boundingBox();
        if (!box) throw new Error('Missing pending die');
        const x = box.x + box.width / 2;
        const y = box.y + box.height / 2;
        await page.mouse.move(x, y);
        await page.mouse.down();
        await page.mouse.move(x + 150, y + 90, { steps: 12 });
        await page.mouse.up();
      }
      await expect.poll(completed, { timeout: 20_000 }).toBe(before + 1);
      if (gesture === 'drag') await expect(stage).toHaveAttribute('data-continued-throw', 'true');
      else {
        // One click throws one die; finish the other before the next person rolls.
        await expect(die).toBeVisible({ timeout: 20_000 });
        await die.click();
        await expect.poll(completed, { timeout: 20_000 }).toBe(before + 2);
        await expect(stage).toHaveAttribute('data-continued-throw', 'true');
      }
    }
  }
});
