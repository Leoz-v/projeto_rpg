import type { Locator } from '@playwright/test';
import { captureStep, expect, type Person, test } from './support/app';

/** Um tom contínuo no lugar do microfone de quem roda o teste, sem tocar nada nas caixas de som. */
async function fakeMicrophone(person: Person): Promise<void> {
  await person.app.evaluate(({ BrowserWindow }) => { for (const win of BrowserWindow.getAllWindows()) win.webContents.setAudioMuted(true); });
  await person.page.evaluate(() => {
    navigator.mediaDevices.getUserMedia = async () => {
      const context = new AudioContext();
      await context.resume();
      const tone = context.createOscillator();
      const volume = context.createGain();
      volume.gain.value = 0.3;
      const destination = context.createMediaStreamDestination();
      tone.connect(volume).connect(destination);
      tone.start();
      return destination.stream;
    };
  });
}

/** Como por um túnel: nenhum endereço de um chega ao outro. */
async function blockDirectVoice({ page }: Person): Promise<void> {
  await page.evaluate(() => {
    const Direct = window.RTCPeerConnection;
    window.RTCPeerConnection = class extends Direct {
      constructor(config?: RTCConfiguration) { super({ ...config, iceTransportPolicy: 'relay' }); }
    };
  });
}

async function joinVoice(person: Person): Promise<Locator> {
  await person.page.getByRole('button', { name: /^Voz/ }).click();
  const panel = person.page.getByRole('group', { name: 'Voz da mesa' });
  await panel.getByRole('button', { name: 'Entrar na voz' }).click();
  await expect(panel.getByRole('button', { name: 'Sair da voz' })).toBeVisible();
  return panel;
}

test('the GM and a player hear each other, with mute, GM silence and private talk', async ({ table: { gm, player } }) => {
  for (const person of [gm, player]) await fakeMicrophone(person);
  const gmPanel = await joinVoice(gm);
  const playerPanel = await joinVoice(player);
  const onGm = gmPanel.getByRole('listitem').filter({ hasText: player.name });
  const onPlayer = playerPanel.getByRole('listitem').filter({ hasText: gm.name });

  // O som chega de verdade aos dois lados, pela conexão direta.
  await expect(onGm).toContainText('falando', { timeout: 20_000 });
  await expect(onPlayer).toContainText('falando', { timeout: 20_000 });
  await captureStep(gm.page, 'voz-mestre.png');
  // Os controles novos não empurram os botões do cabeçalho para fora da janela.
  expect(await gm.page.getByRole('button', { name: 'Encerrar mesa' }).evaluate((node) => node.getBoundingClientRect().right <= window.innerWidth)).toBe(true);

  await player.page.getByRole('button', { name: 'Silenciar microfone' }).click();
  await expect(onGm).toContainText('mudo');
  await expect(onGm).toHaveAttribute('data-speaking', 'false');
  await player.page.getByRole('button', { name: 'Ativar microfone' }).click();
  await expect(onGm).toContainText('falando');

  await onGm.getByRole('button', { name: `Silenciar ${player.name} para todos` }).click();
  await expect(playerPanel).toContainText('O mestre silenciou você');
  await expect(onGm).toHaveAttribute('data-speaking', 'false');
  await expect(playerPanel.getByRole('button', { name: /para todos/ })).toHaveCount(0);
  await onGm.getByRole('button', { name: `Silenciar ${player.name} para todos` }).click();
  await expect(onGm).toContainText('falando');

  await onGm.getByRole('button', { name: `Conversa reservada com ${player.name}` }).click();
  await expect(playerPanel).toContainText(`Conversa reservada: ${gm.name}`);
  await gmPanel.getByRole('button', { name: 'Encerrar' }).click();
  await expect(playerPanel).not.toContainText('Conversa reservada');

  // Voltar abre outra conexão, sem recarregar a mesa.
  await playerPanel.getByRole('button', { name: 'Sair da voz' }).click();
  await expect(onGm).toHaveCount(0);
  await playerPanel.getByRole('button', { name: 'Entrar na voz' }).click();
  await expect(onGm).toContainText('falando', { timeout: 20_000 });
});

test('without a direct path, the voice goes through the table', async ({ table: { gm, player } }) => {
  for (const person of [gm, player]) {
    await fakeMicrophone(person);
    await blockDirectVoice(person);
  }
  const gmPanel = await joinVoice(gm);
  const playerPanel = await joinVoice(player);
  const onGm = gmPanel.getByRole('listitem').filter({ hasText: player.name });
  const onPlayer = playerPanel.getByRole('listitem').filter({ hasText: gm.name });
  for (const row of [onGm, onPlayer]) {
    await expect(row).toContainText('pela mesa', { timeout: 20_000 });
    await expect(row).toContainText('falando', { timeout: 20_000 });
  }
  await captureStep(gm.page, 'voz-pela-mesa.png');

  await player.page.getByRole('button', { name: 'Silenciar microfone' }).click();
  await expect(onGm).toHaveAttribute('data-speaking', 'false');
  await player.page.getByRole('button', { name: 'Ativar microfone' }).click();
  await expect(onGm).toContainText('falando');
  await onGm.getByRole('slider', { name: `Volume de ${player.name}` }).fill('0');
  await expect(onGm).toHaveAttribute('data-speaking', 'false');
  await onGm.getByRole('slider', { name: `Volume de ${player.name}` }).fill('100');
  await onGm.getByRole('button', { name: `Silenciar ${player.name} para todos` }).click();
  await expect(onGm).toHaveAttribute('data-speaking', 'false');
  await onGm.getByRole('button', { name: `Silenciar ${player.name} para todos` }).click();
  await expect(onGm).toContainText('falando');
  // Voltar para a voz também funciona sem o caminho direto.
  await playerPanel.getByRole('button', { name: 'Sair da voz' }).click();
  await playerPanel.getByRole('button', { name: 'Entrar na voz' }).click();
  await expect(onGm).toContainText('falando', { timeout: 20_000 });
});

test('voice settings pick the talk key and test the microphone', async ({ hostedTable: { gm } }) => {
  await fakeMicrophone(gm);
  const panel = await joinVoice(gm);
  await panel.getByRole('button', { name: 'Ajustes de voz' }).click();
  const settings = gm.page.getByRole('dialog', { name: 'VTT' });
  await settings.getByLabel('Modo do microfone').selectOption({ label: 'Apertar para falar' });
  await settings.getByRole('button', { name: /^Tecla de falar/ }).click();
  await gm.page.keyboard.press('g');
  await expect(settings.getByRole('button', { name: 'Tecla de falar: G. Trocar' })).toBeVisible();
  await settings.getByRole('button', { name: 'Testar', exact: true }).click();
  await expect.poll(async () => Number(await settings.getByRole('meter').getAttribute('aria-valuenow'))).toBeGreaterThan(50);
  await captureStep(gm.page, 'voz-ajustes.png');
  await settings.getByRole('button', { name: 'Parar' }).click();
  await gm.page.keyboard.press('Escape');

  const mute = gm.page.locator('.voice-mute');
  await expect(mute).toHaveAttribute('data-speaking', 'false');
  await gm.page.keyboard.down('g');
  await expect(mute).toHaveAttribute('data-speaking', 'true');
  await gm.page.keyboard.up('g');
  await expect(mute).toHaveAttribute('data-speaking', 'false');
});
