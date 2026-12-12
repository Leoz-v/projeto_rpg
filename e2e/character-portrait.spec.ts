import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { VttApi } from '../src/shared/ipc';
import type { Intent, IntentData } from '../src/shared/protocol';
import { expect, freePort, hostCampaign, openTool, test } from './support/app';
import { createMap, stateOf } from './support/map';

test('portrait defaults to unmasked actor artwork, preserves overrides and shows Token artwork', async ({ open }) => {
  const gm = await open('Mestre');
  await hostCampaign(gm, 'Retratos Quadrone', await freePort());
  const send = async (intent: Intent) => {
    const result = await gm.page.evaluate(async (request) => (window as unknown as { vtt: VttApi }).vtt.sendIntent(request), intent);
    expect(result).toMatchObject({ ok: true, value: { status: 'applied' } });
  };
  await send({ kind: 'character.create', data: { name: 'Thorin' } });
  const pc = Object.values((await stateOf(gm)).characters).find(entry => entry.name === 'Thorin');
  if (!pc) throw new Error('Personagem não encontrado');
  const { character } = JSON.parse(readFileSync('packages/rules-engine/tests/fixtures/dwarf-fighter-5.json', 'utf8')) as {
    character: Pick<IntentData<'character.update'>, 'baseScores' | 'steps'>;
  };
  await send({ kind: 'character.update', data: { characterId: pc.id, baseScores: character.baseScores, steps: character.steps } });

  const openSheet = () => gm.page.getByRole('region', { name: 'Personagens' }).getByRole('button', { name: 'Thorin', exact: true }).click();
  const sheet = gm.page.getByRole('dialog', { name: 'Thorin', exact: true });
  const portrait = sheet.locator('.actor-vitals-container .actor-image');
  await openSheet();
  await expect(portrait).toHaveClass(/\btransparent\b/);
  await expect(portrait.locator('.portrait-placeholder')).toBeVisible();
  await sheet.getByRole('button', { name: 'Fechar ficha', exact: true }).click();

  const scratch = mkdtempSync(join(tmpdir(), 'tidy-art-'));
  try {
    const pngs = await gm.app.evaluate(({ nativeImage }) => [
      Buffer.from([255, 0, 0, 255, 120, 120, 120, 255]),
      Buffer.from([0, 0, 255, 255, 120, 120, 120, 255]),
    ].map(bytes => nativeImage.createFromBitmap(bytes, { width: 2, height: 1 }).toPNG().toString('base64')));
    async function importArt(index: number): Promise<string> {
      const path = join(scratch, `asset-${index}.png`);
      writeFileSync(path, Buffer.from(pngs[index] ?? '', 'base64'));
      await gm.app.evaluate(({ dialog }, file) => {
        dialog.showOpenDialog = () => Promise.resolve({ canceled: false, filePaths: [file] });
      }, path);
      const result = await gm.page.evaluate(async () => (window as unknown as { vtt: VttApi }).vtt.importAsset());
      if (!result.ok || !result.value) throw new Error('Imagem de teste não importada');
      return result.value.sha256;
    }
    const actorArt = await importArt(0);
    const tokenArt = await importArt(1);
    expect(tokenArt).not.toBe(actorArt);
    await send({ kind: 'character.update', data: { characterId: pc.id, portrait: actorArt } });
    await createMap(gm, 'Retratos');
    await openTool(gm, 'Fichas');
    const mapId = (await stateOf(gm)).activeMapId;
    if (!mapId) throw new Error('Mapa não encontrado');
    await send({ kind: 'token.create', data: { mapId, name: 'Thorin', characterId: pc.id, image: tokenArt, size: 'medium', position: { x: 1, y: 1 } } });

    await openSheet();
    const artwork = portrait.locator('img');
    await expect(portrait).toHaveClass(/\btransparent\b/);
    await expect(artwork).toHaveAttribute('src', `vtt-asset://${actorArt}`);
    await expect.poll(() => artwork.evaluate(image => (image as HTMLImageElement).naturalWidth)).toBe(2);
    await sheet.getByRole('button', { name: 'Alternar para Modo Edição' }).click();
    await sheet.getByRole('button', { name: /Formato do retrato:/ }).focus();
    await sheet.getByRole('button', { name: 'Redondo', exact: true }).click();
    await expect(portrait).toHaveClass(/\bround\b/);
    await sheet.getByRole('button', { name: 'Fechar ficha', exact: true }).click();
    await openSheet();
    await expect(portrait).toHaveClass(/\bround\b/);

    await sheet.getByRole('button', { name: 'Alternar para Modo Edição' }).click();
    await sheet.getByRole('button', { name: /Formato do retrato:/ }).focus();
    await sheet.getByRole('button', { name: 'Token', exact: true }).click();
    await expect(portrait).toHaveClass(/\btoken\b/);
    await expect(artwork).toHaveAttribute('src', `vtt-asset://${tokenArt}`);
    expect((await stateOf(gm)).characters[pc.id]?.portrait).toBe(actorArt);
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
});

test('a player imports a portrait and the Host can display it', async ({ table: { gm, player } }) => {
  const scratch = mkdtempSync(join(tmpdir(), 'tidy-player-art-'));
  try {
    const path = join(scratch, 'retrato.png');
    const png = await player.app.evaluate(({ nativeImage }) => nativeImage
      .createFromBitmap(Buffer.from([255, 0, 0, 255, 120, 120, 120, 255]), { width: 2, height: 1 })
      .toPNG().toString('base64'));
    writeFileSync(path, Buffer.from(png, 'base64'));
    // Simula só a escolha do arquivo no diálogo nativo. Envio, gravação e leitura são reais.
    await player.app.evaluate(({ dialog }, file) => {
      dialog.showOpenDialog = () => Promise.resolve({ canceled: false, filePaths: [file] });
    }, path);
    const imported = await player.page.evaluate(() => (window as unknown as { vtt: VttApi }).vtt.importAsset());
    if (!imported.ok || !imported.value) throw new Error('Imagem de teste não importada');
    const sha = imported.value.sha256;
    const send = async (request: Intent) => {
      const result = await player.page.evaluate(intent => (window as unknown as { vtt: VttApi }).vtt.sendIntent(intent), request);
      expect(result).toMatchObject({ ok: true, value: { status: 'applied' } });
    };
    await send({ kind: 'character.create', data: { name: 'Lia' } });
    const pc = Object.values((await stateOf(player)).characters).find(entry => entry.name === 'Lia');
    if (!pc) throw new Error('Personagem não encontrado');
    await send({ kind: 'character.update', data: { characterId: pc.id, portrait: sha } });
    await expect.poll(async () => (await stateOf(gm)).characters[pc.id]?.portrait).toBe(sha);
    const artwork = gm.page.getByRole('region', { name: 'Personagens' }).locator(`img[src="vtt-asset://${sha}"]`);
    await expect.poll(() => artwork.evaluate(image => (image as HTMLImageElement).naturalWidth)).toBe(2);
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
});

test('the player downloads and displays a portrait imported only on the Host', async ({ table: { gm, player } }) => {
  const scratch = mkdtempSync(join(tmpdir(), 'tidy-host-download-'));
  try {
    const path = join(scratch, 'origem.png');
    const png = await gm.app.evaluate(({ nativeImage }) => nativeImage
      .createFromBitmap(Buffer.from([12, 80, 220, 255, 240, 175, 30, 255]), { width: 2, height: 1 })
      .toPNG().toString('base64'));
    writeFileSync(path, Buffer.from(png, 'base64'));
    await gm.app.evaluate(({ dialog }, file) => {
      dialog.showOpenDialog = () => Promise.resolve({ canceled: false, filePaths: [file] });
    }, path);
    const imported = await gm.page.evaluate(() => (window as unknown as { vtt: VttApi }).vtt.importAsset());
    if (!imported.ok || !imported.value) throw new Error('Imagem de teste não importada');
    const sha = imported.value.sha256;
    const ownerId = Object.entries((await stateOf(gm)).players).find(([, p]) => p.displayName === 'Ana')?.[0];
    if (!ownerId) throw new Error('Jogadora não encontrada');
    const send = async (request: Intent): Promise<void> => {
      const result = await gm.page.evaluate((intent) => (window as unknown as { vtt: VttApi }).vtt.sendIntent(intent), request);
      expect(result).toMatchObject({ ok: true, value: { status: 'applied' } });
    };
    await send({ kind: 'character.create', data: { name: 'Nina', ownerId } });
    const pc = Object.values((await stateOf(gm)).characters).find((entry) => entry.name === 'Nina');
    if (!pc) throw new Error('Personagem não encontrado');
    await send({ kind: 'character.update', data: { characterId: pc.id, portrait: sha } });
    await openTool(player, 'Fichas');
    const artwork = player.page.getByRole('region', { name: 'Personagens' }).locator(`img[src="vtt-asset://${sha}"]`);
    await expect.poll(() => artwork.evaluate((image) => (image as HTMLImageElement).naturalWidth)).toBe(2);
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
});
