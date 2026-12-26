import { readFileSync } from 'node:fs';
import type { VttApi } from '../src/shared/ipc';
import type { Intent } from '../src/shared/protocol';
import { chat, expect, hostCampaign, test, type Person } from './support/app';
import { canvas, createMap, stateOf } from './support/map';

async function send(person: Person, intent: Intent): Promise<void> {
  const refused = await person.page.evaluate(async (i) => {
    const result = await (window as unknown as { vtt: VttApi }).vtt.sendIntent(i);
    return result.ok ? (result.value.status === 'rejected' ? result.value.message : null) : result.error.message;
  }, intent);
  expect(refused).toBeNull();
}

type TokenData = Partial<Extract<Intent, { kind: 'token.create' }>['data']>;
async function addToken(gm: Person, name: string, x: number, y: number, extra: TokenData = { monsterId: 'goblin_warrior' }): Promise<string> {
  const mapId = (await stateOf(gm)).activeMapId ?? '';
  await send(gm, { kind: 'token.create', data: { mapId, name, position: { x, y }, size: 'medium', ...extra } });
  const id = Object.values((await stateOf(gm)).tokens).find((token) => token.name === name)?.id;
  if (!id) throw new Error('Missing token ' + name);
  return id;
}

/** The wizard fixture knows Magic Missile. */
async function addWizard(gm: Person): Promise<string> {
  await send(gm, { kind: 'character.create', data: { name: 'Elora' } });
  const id = Object.values((await stateOf(gm)).characters).find((c) => c.name === 'Elora')?.id ?? '';
  const { character } = JSON.parse(readFileSync('packages/rules-engine/tests/fixtures/elf-wizard-7.json', 'utf8')) as {
    character: Pick<Extract<Intent, { kind: 'character.update' }>['data'], 'baseScores' | 'steps'>;
  };
  await send(gm, { kind: 'character.update', data: { characterId: id, baseScores: character.baseScores, steps: character.steps } });
  await addToken(gm, 'Elora', 100, 100, { characterId: id });
  return id;
}

const played = async (person: Person): Promise<string[]> =>
  ((await person.page.locator('.map-canvas').getAttribute('data-combat-fx')) ?? '').split(' ').filter(Boolean);

test('attacks and missiles play on the map after the dice, for those who see them, and can be turned off', async ({ table: { gm, player } }) => {
  test.setTimeout(120_000);
  await createMap(gm, 'Arena');
  await expect(canvas(player)).toBeVisible();
  const attacker = await addToken(gm, 'Goblin', 300, 300);
  const target = await addToken(gm, 'Alvo', 700, 300);
  const wizard = await addWizard(gm);
  // The player's system asks for less motion: no dice, so nothing holds the effect.
  await player.page.emulateMedia({ reducedMotion: 'reduce' });
  await expect.poll(async () => Object.keys((await stateOf(player)).tokens).length).toBe(3);

  const strike = (actionId: string): Promise<void> =>
    send(gm, { kind: 'attack.make', data: { attacker: { tokenId: attacker, actionId }, targetTokenId: target, visibility: 'public' } });
  await strike('shortbow');
  await expect.poll(() => played(player)).toEqual(['arrow']);
  expect(await played(gm)).toEqual([]);
  await expect.poll(() => played(gm), { timeout: 15_000 }).toEqual(['arrow']);

  await send(gm, { kind: 'spell.cast', data: { characterId: wizard, spellId: 'magic_missile', using: { slot: { level: 1 } } } });
  const cast = (await stateOf(gm)).chat.findLast((entry) => entry.kind === 'spell_cast')?.id ?? '';
  await send(gm, { kind: 'spell.effect', data: { entryId: cast, part: 0, targetTokenIds: [target, target, attacker] } });
  await expect.poll(() => played(player)).toEqual(['arrow', 'dart', 'dart', 'dart']);

  // A secret attack and one against a hidden token stay with the GM.
  await send(gm, { kind: 'attack.make', data: { attacker: { tokenId: attacker, actionId: 'scimitar' }, targetTokenId: target, visibility: 'gm' } });
  await expect.poll(() => played(gm), { timeout: 30_000 }).toEqual(['arrow', 'dart', 'dart', 'dart', 'slash']);
  expect(await played(player)).toEqual(['arrow', 'dart', 'dart', 'dart']);

  const setEffects = async (label: string) => {
    await player.page.getByRole('button', { name: 'Efeitos no mapa', exact: true }).click();
    await player.page.getByLabel('Ataques e magias').selectOption({ label });
    await player.page.keyboard.press('Escape');
    await expect(player.page.getByLabel('Ataques e magias')).toHaveCount(0);
  };
  await setEffects('Desligados');
  const before = (await stateOf(player)).chat.length;
  await strike('scimitar');
  await expect.poll(async () => (await stateOf(player)).chat.length).toBeGreaterThan(before);
  await setEffects('Animações e números');
  await strike('shortbow');
  // Turning it back on does not replay what was missed.
  await expect.poll(() => played(player)).toEqual(['arrow', 'dart', 'dart', 'dart', 'arrow']);

  // Numbers only: the applied damage still shows, the blows do not.
  await setEffects('Só números e avisos');
  const [proposalId] = Object.keys((await stateOf(gm)).proposals);
  if (!proposalId) throw new Error('Missing proposal');
  await send(gm, { kind: 'damage.apply', data: { proposalId } });
  await expect.poll(async () => (await played(player)).at(-1)).toBe('hp');
});

test('the GM sees the effects with a token selected, when the map shows what that token sees', async ({ open }) => {
  const gm = await open('Mestre');
  // Observe the exact bundled file through the browser's real decoder, before
  // the map mounts and starts asynchronously loading its sound bank.
  const sword = [...readFileSync('src/renderer/public/fx-audio/sword-swing.ogg')];
  await gm.page.evaluate((bytes) => {
    const recordedBuffers = new WeakSet<AudioBuffer>();
    let ready = false;
    let recorded = 0;
    Object.assign(window, { fxSword: () => ({ ready, recorded }) });
    const decode = Object.getOwnPropertyDescriptor(BaseAudioContext.prototype, 'decodeAudioData')?.value as BaseAudioContext['decodeAudioData'] | undefined;
    if (!decode) throw new Error('Missing Web Audio decode method');
    BaseAudioContext.prototype.decodeAudioData = function (this: BaseAudioContext, data, success, failure) {
      // decodeAudioData takes ownership of the input, so identify it first.
      const input = new Uint8Array(data);
      const swordFile = input.length === bytes.length && input.every((byte, index) => byte === bytes[index]);
      return decode.call(this, data, success, failure).then(buffer => {
        if (swordFile && buffer.getChannelData(0).some(sample => Math.abs(sample) > 0.1)) {
          recordedBuffers.add(buffer);
          ready = true;
        }
        return buffer;
      });
    };
    const start = Object.getOwnPropertyDescriptor(AudioBufferSourceNode.prototype, 'start')?.value as AudioBufferSourceNode['start'] | undefined;
    if (!start) throw new Error('Missing Web Audio start method');
    AudioBufferSourceNode.prototype.start = function (this: AudioBufferSourceNode, ...args: Parameters<typeof start>) {
      const isSword = this.buffer !== null && recordedBuffers.has(this.buffer);
      start.apply(this, args);
      if (isSword) recorded++;
    };
  }, sword);
  await hostCampaign(gm, 'Mina Perdida');
  await createMap(gm, 'Arena');
  // The middle cell: the click selects this token, as opening its sheet does.
  const attacker = await addToken(gm, 'Goblin', 500, 300);
  const target = await addToken(gm, 'Alvo', 600, 300, { monsterId: 'commoner', hpMax: 500 });
  await canvas(gm).click();
  const swordState = () => gm.page.evaluate(() => (window as unknown as { fxSword: () => { ready: boolean; recorded: number } }).fxSword());
  // A cold sound bank intentionally uses synthesized fallback. Test the
  // recording itself once the actual (non-silent) asset is decoded; no sleep.
  await expect.poll(swordState).toEqual({ ready: true, recorded: 0 });
  for (let i = 1; i <= 2; i++) {
    await send(gm, { kind: 'attack.make', data: { attacker: { tokenId: attacker, actionId: 'scimitar' }, targetTokenId: target, visibility: 'public' } });
    await expect.poll(() => played(gm), { timeout: 15_000 }).toEqual(Array<string>(i).fill('slash'));
    // The visual event is queued before the renderer's animation tick starts its sound.
    // Require one real sword recording per attack before proceeding.
    await expect.poll(swordState).toEqual({ ready: true, recorded: i });
  }

  // The teleport mist follows the same vision.
  const wizard = await addWizard(gm);
  await send(gm, { kind: 'spell.cast', data: { characterId: wizard, spellId: 'misty_step', using: { slot: { level: 2 } } } });
  const cast = (await stateOf(gm)).chat.findLast((entry) => entry.kind === 'spell_cast')?.id ?? '';
  const caster = Object.values((await stateOf(gm)).tokens).find((token) => token.name === 'Elora')?.id ?? '';
  await send(gm, { kind: 'spell.effect', data: { entryId: cast, part: 0, targetTokenIds: [caster], destination: { x: 300, y: 100 } } });
  await expect.poll(async () => (await played(gm)).at(-1)).toBe('teleport');
});

test('a placed Fireball breaks out on its template for everyone', async ({ table: { gm, player } }) => {
  await createMap(gm, 'Arena');
  await expect(canvas(player)).toBeVisible();
  const mapId = (await stateOf(gm)).activeMapId ?? '';
  await addToken(gm, 'Alvo', 700, 300, { monsterId: 'commoner', hpMax: 500 });
  const wizard = await addWizard(gm);
  await player.page.emulateMedia({ reducedMotion: 'reduce' });
  await expect.poll(async () => Object.keys((await stateOf(player)).tokens).length).toBe(2);

  await send(gm, { kind: 'spell.cast', data: { characterId: wizard, spellId: 'fireball', using: { slot: { level: 3 } } } });
  const cast = (await stateOf(gm)).chat.findLast((entry) => entry.kind === 'spell_cast')?.id ?? '';
  await send(gm, { kind: 'template.place', data: { mapId, at: { x: 7, y: 3 }, source: { entryId: cast, part: 0 } } });
  const template = Object.values((await stateOf(gm)).templates)[0];
  if (!template) throw new Error('Missing template');
  await send(gm, { kind: 'spell.effect', data: { entryId: cast, part: 0, targetTokenIds: template.targets, templateId: template.id } });
  await expect.poll(() => played(player)).toEqual(['area']);
  await expect.poll(() => played(gm), { timeout: 15_000 }).toEqual(['area']);
  expect(Object.keys((await stateOf(gm)).templates)).toEqual([]);
});

test('applied damage shows on the token for the GM and the player, only once applied', async ({ table: { gm, player } }) => {
  await createMap(gm, 'Arena');
  await expect(canvas(player)).toBeVisible();
  const goblin = await addToken(gm, 'Goblin', 300, 300);
  const target = await addToken(gm, 'Alvo', 400, 300, { monsterId: 'commoner', hpMax: 500 });
  await player.page.emulateMedia({ reducedMotion: 'reduce' });
  await gm.page.emulateMedia({ reducedMotion: 'reduce' });
  await expect.poll(async () => Object.keys((await stateOf(player)).tokens).length).toBe(2);

  // Attack until one lands: the damage waits for the GM, and so does the number.
  await expect(async () => {
    await send(gm, { kind: 'attack.make', data: { attacker: { tokenId: goblin, actionId: 'scimitar' }, targetTokenId: target, visibility: 'public' } });
    expect(Object.keys((await stateOf(gm)).proposals).length).toBeGreaterThan(0);
  }).toPass();
  expect((await played(player)).includes('hp')).toBe(false);
  const proposalId = Object.keys((await stateOf(gm)).proposals)[0] ?? '';
  await send(gm, { kind: 'damage.apply', data: { proposalId } });
  for (const person of [gm, player]) await expect.poll(async () => (await played(person)).filter((style) => style === 'hp').length).toBe(1);
});

test('attacks and areas play on the 3D map too, for those who see someone in them', async ({ table: { gm, player } }) => {
  await createMap(gm, 'Arena');
  await expect(canvas(player)).toBeVisible();
  const mapId = (await stateOf(gm)).activeMapId ?? '';
  const goblin = await addToken(gm, 'Goblin', 300, 300);
  const target = await addToken(gm, 'Alvo', 700, 300, { monsterId: 'commoner', hpMax: 500 });
  const wizard = await addWizard(gm);
  for (const person of [gm, player]) {
    await person.page.emulateMedia({ reducedMotion: 'reduce' });
    await person.page.getByRole('group', { name: 'Visualizador' }).getByRole('button', { name: '3D' }).click();
    await expect(person.page.getByText('Carregando mapa 3D…')).toBeHidden({ timeout: 30_000 });
    await expect(person.page.getByRole('button', { name: 'Efeitos no mapa', exact: true })).toBeVisible();
  }
  await expect.poll(async () => Object.keys((await stateOf(player)).tokens).length).toBe(3);

  await send(gm, { kind: 'attack.make', data: { attacker: { tokenId: goblin, actionId: 'shortbow' }, targetTokenId: target, visibility: 'public' } });
  for (const person of [gm, player]) await expect.poll(() => played(person)).toEqual(['arrow']);

  await send(gm, { kind: 'spell.cast', data: { characterId: wizard, spellId: 'fireball', using: { slot: { level: 3 } } } });
  const cast = (await stateOf(gm)).chat.findLast((entry) => entry.kind === 'spell_cast')?.id ?? '';
  await send(gm, { kind: 'template.place', data: { mapId, at: { x: 7, y: 3 }, source: { entryId: cast, part: 0 } } });
  const template = Object.values((await stateOf(gm)).templates)[0];
  if (!template) throw new Error('Missing template');
  await send(gm, { kind: 'spell.effect', data: { entryId: cast, part: 0, targetTokenIds: template.targets, templateId: template.id } });
  for (const person of [gm, player]) await expect.poll(() => played(person)).toEqual(['arrow', 'area']);
});


test('independent spell area buttons place and resolve simultaneous templates', async ({ table: { gm, player } }) => {
  await createMap(gm, 'Áreas');
  await expect(canvas(player)).toBeVisible();
  await player.page.emulateMedia({ reducedMotion: 'reduce' });
  const wizard = await addWizard(gm);
  const near = await addToken(gm, 'Centro', 500, 300, { monsterId: 'commoner', hpMax: 500 });
  const far = await addToken(gm, 'Lateral', 900, 300, { monsterId: 'commoner', hpMax: 500 });
  const spellId = 'homebrew_multiple_areas';
  await send(gm, { kind: 'content.create', data: { content: { kind: 'spell', definition: {
    id: spellId, name: 'Áreas de teste', level: 1, school: 'evocation', castingTime: 'Action', range: '60 feet',
    components: { verbal: true, somatic: true }, duration: 'Instantaneous', description: 'Multiple areas.', concentration: false, ritual: false, classes: [],
    area: { shape: 'sphere', radius: 5, count: 2 },
    resolution: [{ kind: 'save', ability: 'dex', onSuccess: 'half', damage: [{ dice: '1d6', type: 'fire' }], onFailConditions: [], onFailEffects: [], options: [] }],
  } } } });
  const draft = Object.values((await stateOf(gm)).content ?? {}).find(row => row.definition.id === spellId);
  if (!draft) throw new Error('Missing spell draft');
  await send(gm, { kind: 'content.publish', data: { id: draft.id, expectedRevision: draft.revision } });
  await send(gm, { kind: 'adjustment.add', data: { characterId: wizard, name: 'Áreas de teste', effects: [{ type: 'grant_spell', spellId, ability: 'int', uses: 'at_will' }] } });
  await send(gm, { kind: 'spell.cast', data: { characterId: wizard, spellId, using: 'free' } });
  const entryId = (await stateOf(gm)).chat.findLast(e => e.kind === 'spell_cast')?.id ?? '';
  const cast = chat(gm).locator('.spell-cast').filter({ hasText: 'Áreas de teste' });
  await cast.getByRole('button', { name: 'usar…' }).click();
  await cast.getByRole('button', { name: 'Posicionar área 1', exact: true }).click();
  await expect(gm.page.locator('.map-areas')).toContainText('Posicionando');
  await canvas(gm).click();
  await expect.poll(async () => Object.values((await stateOf(gm)).templates).map(t => t.areaIndex)).toEqual([0]);
  await expect(cast.getByRole('button', { name: 'Reposicionar área 1' })).toBeVisible();
  const mapId = (await stateOf(gm)).activeMapId ?? '';
  const source = { entryId, part: 0 };
  // Use known grid points to assert the exact union independently of viewport scaling.
  await send(gm, { kind: 'template.place', data: { mapId, at: { x: 5.5, y: 3.5 }, source, areaIndex: 0 } });
  await send(gm, { kind: 'template.place', data: { mapId, at: { x: 9.5, y: 3.5 }, source, areaIndex: 1 } });
  await expect(cast.getByText('2/2 áreas posicionadas.', { exact: false })).toBeVisible();
  await expect(cast.getByRole('group', { name: 'Alvos', exact: true }).getByRole('checkbox', { name: 'Centro', exact: true })).toBeChecked();
  await expect(cast.getByRole('group', { name: 'Alvos', exact: true }).getByRole('checkbox', { name: 'Lateral', exact: true })).toBeChecked();
  await expect(cast.getByRole('group', { name: 'Alvos', exact: true }).getByRole('checkbox', { name: 'Elora', exact: true })).not.toBeChecked();
  await expect.poll(async () => Object.values((await stateOf(player)).templates).length).toBe(2);
  await cast.getByRole('button', { name: 'Forçar salvaguarda' }).click();
  await expect.poll(async () => Object.keys((await stateOf(gm)).templates)).toEqual([]);
  const save = (await stateOf(gm)).chat.findLast(e => e.kind === 'save_roll');
  expect(save?.kind === 'save_roll' ? save.results.map(r => r.targetTokenId).sort() : []).toEqual([near, far].sort());
  await expect.poll(() => played(player)).toEqual(['area', 'area']);
});
