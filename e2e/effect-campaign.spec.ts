import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import type { VttApi } from '../src/shared/ipc';
import type { Intent } from '../src/shared/protocol';
import { expect, openTool, test, type Person } from './support/app';
import { canvas, createMap, stateOf } from './support/map';

async function send(person: Person, intent: Intent): Promise<void> {
  const refused = await person.page.evaluate(async (i) => {
    const result = await (window as unknown as { vtt: VttApi }).vtt.sendIntent(i);
    return result.ok ? (result.value.status === 'rejected' ? result.value.message : null) : result.error.message;
  }, intent);
  expect(refused).toBeNull();
}

/** A silent-ish WAV of the given length. */
function wav(seconds: number): Buffer {
  const rate = 8000;
  const size = rate * seconds * 2;
  const head = Buffer.alloc(44);
  head.write('RIFF', 0); head.writeUInt32LE(36 + size, 4); head.write('WAVEfmt ', 8); head.writeUInt32LE(16, 16); head.writeUInt16LE(1, 20); head.writeUInt16LE(1, 22);
  head.writeUInt32LE(rate, 24); head.writeUInt32LE(rate * 2, 28); head.writeUInt16LE(2, 32); head.writeUInt16LE(16, 34); head.write('data', 36); head.writeUInt32LE(size, 40);
  const body = Buffer.alloc(size);
  for (let i = 0; i < size / 2; i++) body.writeInt16LE(Math.round(Math.sin(i / 5) * 6000), i * 2);
  return Buffer.concat([head, body]);
}

test('the GM imports a sound, saves an effect, links a spell, and the players see and hear it', async ({ table: { gm, player } }, info) => {
  test.setTimeout(120_000);
  await createMap(gm, 'Arena');
  await expect(canvas(player)).toBeVisible();
  await player.page.emulateMedia({ reducedMotion: 'reduce' });
  const pick = async (name: string, bytes: Buffer) => {
    const path = info.outputPath(name);
    writeFileSync(path, bytes);
    await gm.app.evaluate(({ dialog }, file) => { dialog.showOpenDialog = () => Promise.resolve({ canceled: false, filePaths: [file] }); }, path);
  };

  await openTool(gm, 'Compêndio');
  await gm.page.getByRole('button', { name: 'Homebrew', exact: true }).click();
  const homebrew = gm.page.getByRole('dialog', { name: 'Homebrew', exact: true });
  await homebrew.getByRole('button', { name: 'Efeitos', exact: true }).click();
  await homebrew.getByRole('button', { name: 'Estúdio de efeitos', exact: true }).click();
  const studio = gm.page.getByRole('dialog', { name: 'Estúdio de efeitos' });
  const importSound = studio.getByRole('button', { name: 'Importar som' });

  await pick('longo.wav', wav(25));
  await importSound.click();
  await expect(studio.getByRole('alert')).toContainText('o máximo é 20');
  await pick('falso.mp3', Buffer.from('not audio'));
  await importSound.click();
  await expect(studio.getByRole('alert')).toContainText('Formato não suportado');
  const bell = wav(1);
  const sha = createHash('sha256').update(bell).digest('hex');
  await pick('Sino da torre.wav', bell);
  await importSound.click();
  await expect(studio.getByRole('button', { name: 'Ouvir Sino da torre' })).toBeVisible();
  await expect(studio.getByRole('alert')).toHaveCount(0);

  await studio.getByLabel('Começar de').selectOption({ label: 'Projétil: Gelo' });
  await studio.getByLabel('Como chega').selectOption({ label: 'Só o impacto' });
  await studio.getByLabel('Som: Som do impacto').selectOption({ label: 'Sino da torre' });
  await studio.getByLabel('Nome do efeito').fill('Geada secreta');
  await studio.getByRole('button', { name: 'Salvar na campanha' }).click();
  const save = studio.getByRole('button', { name: 'Salvar', exact: true });
  await expect(save).toBeDisabled();
  await studio.getByLabel('Brilho').fill('0.5');
  await save.click();
  await expect(save).toBeDisabled();

  await studio.getByLabel('Magia', { exact: true }).fill('Magic Missile');
  await studio.getByRole('button', { name: 'Ligar magia' }).click();
  await expect(studio.getByRole('button', { name: 'Desligar Magic Missile' })).toBeVisible();
  const shot = process.env['STUDIO_SHOT'];
  if (shot) await gm.page.screenshot({ path: shot });

  // Unsaved changes ask before they are lost.
  await studio.getByLabel('Brilho').fill('1.5');
  await studio.getByRole('button', { name: 'Fechar' }).click();
  await gm.page.getByRole('alertdialog').getByRole('button', { name: 'Cancelar' }).click();
  await expect(studio).toBeVisible();
  await studio.getByRole('button', { name: 'Fechar' }).click();
  await gm.page.getByRole('alertdialog').getByRole('button', { name: 'Descartar' }).click();
  await expect(studio).toHaveCount(0);

  await expect.poll(async () => Object.keys((await stateOf(player)).mapEffects?.effects ?? {}).length).toBe(1);
  expect(JSON.stringify((await stateOf(player)).mapEffects)).not.toMatch(/secreta|torre|magic_missile/);
  const heard = await player.page.evaluate(async (hash) => {
    const response = await fetch('vtt-asset://' + hash);
    return { type: response.headers.get('content-type'), size: (await response.arrayBuffer()).byteLength };
  }, sha);
  expect(heard).toEqual({ type: 'audio/wav', size: bell.length });

  // Magic Missile would send darts; the effect lands on the target instead.
  await send(gm, { kind: 'character.create', data: { name: 'Elora' } });
  const wizard = Object.keys((await stateOf(gm)).characters)[0] ?? '';
  const { character } = JSON.parse(readFileSync('packages/rules-engine/tests/fixtures/elf-wizard-7.json', 'utf8')) as {
    character: Pick<Extract<Intent, { kind: 'character.update' }>['data'], 'baseScores' | 'steps'>;
  };
  await send(gm, { kind: 'character.update', data: { characterId: wizard, baseScores: character.baseScores, steps: character.steps } });
  const mapId = (await stateOf(gm)).activeMapId ?? '';
  await send(gm, { kind: 'token.create', data: { mapId, name: 'Elora', position: { x: 100, y: 100 }, size: 'medium', characterId: wizard } });
  await send(gm, { kind: 'token.create', data: { mapId, name: 'Alvo', position: { x: 700, y: 300 }, size: 'medium', monsterId: 'goblin_warrior' } });
  const target = Object.values((await stateOf(gm)).tokens).find((token) => token.name === 'Alvo')?.id ?? '';
  await expect.poll(async () => Object.keys((await stateOf(player)).tokens).length).toBe(2);
  await send(gm, { kind: 'spell.cast', data: { characterId: wizard, spellId: 'magic_missile', using: { slot: { level: 1 } } } });
  const cast = (await stateOf(gm)).chat.findLast((entry) => entry.kind === 'spell_cast')?.id ?? '';
  await send(gm, { kind: 'spell.effect', data: { entryId: cast, part: 0, targetTokenIds: [target, target, target] } });
  await expect.poll(() => player.page.locator('.map-canvas').getAttribute('data-combat-fx')).toMatch(/^burst/);
});
