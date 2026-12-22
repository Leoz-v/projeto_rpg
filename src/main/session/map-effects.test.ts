import { randomUUID } from 'node:crypto';
import { loadSrdCompendium } from 'rules-engine';
import { CharacterSchema } from 'rules-engine/schemas';
import { describe, expect, it } from 'vitest';
import wizard from '../../../packages/rules-engine/tests/fixtures/elf-wizard-7.json';
import type { MapEffect } from '../../shared/map-effect';
import { applyPatch, type Intent, type SessionCharacter, type SessionState } from '../../shared/protocol';
import { sessionAssets } from '../assets/session-assets';
import { sniffAudioMime, sniffImageMime } from '../assets/store';
import { characterSheet } from '../character-sheet';
import { HostSession } from './executor';

/** Efeitos da campanha (nota 0290): salvar, ligar, importar sons e o que chega aos jogadores. */
const srd = loadSrdCompendium();
const GM = { playerId: randomUUID(), displayName: 'Mestre' };
const ANA = { playerId: randomUUID(), displayName: 'Ana' };
const WAV = Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WAVEfmt ')]);
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const SOUND = 'a'.repeat(64);
const IMAGE = 'b'.repeat(64);

const effectWith = (source: string | null): MapEffect => ({
  motion: 'impact_only', matter: 'frost', colors: { main: '#00ff80', core: '#ffffff', spark: '#ffffff', smoke: null },
  size: 1, speed: 1, glow: 1, particles: 1, smoke: 1, trail: 1, weight: 1,
  sounds: { leave: null, land: source === null ? null : { source, volume: 1, pitch: 1, bass: 1, echo: 1 } },
});

function table() {
  const session = new HostSession({ id: randomUUID(), name: 'Mesa' }, GM, {
    rng: { roll: () => 1 }, now: () => 1763769600000, newId: randomUUID, monsterExists: () => true,
    assetExists: () => true, readAsset: (sha) => (sha === SOUND ? WAV : sha === IMAGE ? PNG : undefined),
    pruneSteps: (s) => s, itemProblems: () => [], characterSheet: (c) => characterSheet(c, srd).sheet ?? undefined, monsterHpMax: () => 20,
    creature: (id) => srd.creatures.find((x) => x.id === id), item: (id) => srd.items.find((x) => x.id === id), spell: (id) => srd.spells.find((x) => x.id === id),
  });
  session.connect(ANA);
  const send = (intent: Intent, who = GM.playerId) => session.handle(who, intent);
  const ok = (intent: Intent) => {
    const outcome = send(intent);
    expect(outcome.result, JSON.stringify(outcome.result)).toMatchObject({ status: 'applied' });
    return outcome;
  };
  const refused = (intent: Intent, message: RegExp | string) => {
    const { result } = send(intent);
    expect(result).toMatchObject({ status: 'rejected', message: typeof message === 'string' ? message : expect.stringMatching(message) as string });
  };
  const create = (name: string, source: string | null = null): string => {
    ok({ kind: 'map_effect.create', data: { name, scene: 'token', effect: effectWith(source) } });
    return Object.values(session.state.mapEffects?.effects ?? {}).find((each) => each.name === name)?.id ?? '';
  };
  return { session, send, ok, refused, create, player: () => session.viewFor(ANA.playerId) };
}

const lastOf = <K extends SessionState['chat'][number]['kind']>(state: SessionState, kind: K) =>
  state.chat.findLast((entry): entry is Extract<SessionState['chat'][number], { kind: K }> => entry.kind === kind);

describe('campaign map effects', () => {
  it('are saved, edited by revision and removed with their links, by the GM only', () => {
    const { session, send, ok, refused, create } = table();
    const id = create('Geada');
    refused({ kind: 'map_effect.create', data: { name: 'Geada', scene: 'token', effect: effectWith(null) } }, /Já existe/);
    ok({ kind: 'map_effect.update', data: { id, expectedRevision: 1, name: 'Geada forte', scene: 'cone', effect: effectWith(null) } });
    refused({ kind: 'map_effect.update', data: { id, expectedRevision: 1, name: 'Velha', scene: 'cone', effect: effectWith(null) } }, /revise/);
    expect(session.state.mapEffects?.effects[id]).toMatchObject({ name: 'Geada forte', scene: 'cone', revision: 2 });

    ok({ kind: 'map_effect.use', data: { kind: 'spell', contentId: 'fireball', effectId: id } });
    ok({ kind: 'map_effect.use', data: { kind: 'weapon', contentId: 'longsword', effectId: id } });
    refused({ kind: 'map_effect.use', data: { kind: 'spell', contentId: 'nothing_here', effectId: id } }, 'Magia não encontrada');
    refused({ kind: 'map_effect.use', data: { kind: 'weapon', contentId: 'rope', effectId: id } }, 'Arma não encontrada');
    ok({ kind: 'map_effect.use', data: { kind: 'weapon', contentId: 'longsword', effectId: null } });
    expect(session.state.mapEffects?.uses).toEqual([{ kind: 'spell', contentId: 'fireball', effectId: id }]);
    ok({ kind: 'map_effect.remove', data: { id, expectedRevision: 2 } });
    expect(session.state.mapEffects).toEqual({ effects: {}, uses: [], sounds: {} });

    for (const intent of [
      { kind: 'map_effect.create', data: { name: 'Meu', scene: 'token', effect: effectWith(null) } }, { kind: 'effect_sound.add', data: { sha256: SOUND, name: 'Som' } },
    ] satisfies Intent[]) expect(send(intent, ANA.playerId).result).toMatchObject({ status: 'rejected', code: 'not_allowed' });
  });

  it('only take real audio, and keep a sound while an effect plays it', () => {
    const { ok, refused, create, session } = table();
    refused({ kind: 'effect_sound.add', data: { sha256: IMAGE, name: 'Imagem' } }, /Som inválido/);
    refused({ kind: 'effect_sound.add', data: { sha256: 'c'.repeat(64), name: 'Nada' } }, /Som inválido/);
    refused({ kind: 'map_effect.create', data: { name: 'Sino', scene: 'token', effect: effectWith(`asset:${SOUND}`) } }, /Importe o som/);
    ok({ kind: 'effect_sound.add', data: { sha256: SOUND, name: 'Sino' } });
    const id = create('Sino', `asset:${SOUND}`);
    refused({ kind: 'effect_sound.remove', data: { sha256: SOUND } }, 'O efeito Sino usa este som');
    ok({ kind: 'map_effect.remove', data: { id, expectedRevision: 1 } });
    ok({ kind: 'effect_sound.remove', data: { sha256: SOUND } });
    expect(session.state.mapEffects?.sounds).toEqual({});
  });

  it('count the sounds of the layers too, for the players and for removal', () => {
    const { session, ok, refused, player } = table();
    const layer = {
      kind: 'ring', name: 'Onda', place: 'target', moment: 'land', delay: 0, duration: 500, matter: 'frost', color: '#ffffff', blend: 'light', opacity: 1, fade: 'quick',
      from: 0, to: 1, grain: 1, count: 1, spin: 0, rise: 0, sound: { source: `asset:${SOUND}`, volume: 1, pitch: 1, bass: 1, echo: 1 },
    } as const;
    const create: Intent = { kind: 'map_effect.create', data: { name: 'Camadas', scene: 'token', effect: { ...effectWith(null), advanced: { main: false, layers: [layer] } } } };
    refused(create, /Importe o som/);
    ok({ kind: 'effect_sound.add', data: { sha256: SOUND, name: 'Sino' } });
    ok(create);
    refused({ kind: 'effect_sound.remove', data: { sha256: SOUND } }, 'O efeito Camadas usa este som');
    const effectId = Object.keys(session.state.mapEffects?.effects ?? {})[0] ?? '';
    ok({ kind: 'map_effect.use', data: { kind: 'spell', contentId: 'fireball', effectId } });
    expect(sessionAssets(player()).has(SOUND)).toBe(true);
    expect(player().mapEffects?.effects[effectId]?.effect.advanced?.layers).toEqual([layer]);
  });

  it('reach the players only once in use, without names or links', () => {
    const { session, ok, create, player } = table();
    ok({ kind: 'effect_sound.add', data: { sha256: SOUND, name: 'Morte do rei' } });
    const id = create('Espada do traidor', `asset:${SOUND}`);
    create('Rascunho secreto');
    expect(player().mapEffects).toEqual({ effects: {}, uses: [], sounds: {} });
    expect(sessionAssets(player()).has(SOUND)).toBe(false);

    const before = player();
    const { change } = ok({ kind: 'map_effect.use', data: { kind: 'weapon', contentId: 'longsword', effectId: id } });
    expect(sessionAssets(player()).has(SOUND)).toBe(true);
    const text = JSON.stringify(player().mapEffects);
    for (const secret of ['traidor', 'Rascunho', 'rei', 'longsword']) expect(text).not.toContain(secret);
    expect(player().mapEffects?.effects[id]?.effect).toEqual(effectWith(`asset:${SOUND}`));

    // O patch leva ao mesmo estado que o snapshot, também sem os segredos.
    if (!change) throw new Error('Missing change');
    const { ops } = session.patchFor(change, ANA.playerId);
    expect(JSON.stringify(ops)).not.toMatch(/traidor|Rascunho|rei|longsword/);
    expect(applyPatch(before, ops).mapEffects).toEqual(player().mapEffects);
  });

  it('follow a cast and a weapon attack, never saying who an unseen attacker is', () => {
    const { session, ok, create, player } = table();
    const id = create('Geada');
    ok({ kind: 'map_effect.use', data: { kind: 'spell', contentId: 'magic_missile', effectId: id } });
    ok({ kind: 'map_effect.use', data: { kind: 'weapon', contentId: 'quarterstaff', effectId: id } });
    ok({ kind: 'character.create', data: { name: 'Elara' } });
    const characterId = Object.keys(session.state.characters)[0] ?? '';
    const { character } = wizard as unknown as { character: Pick<SessionCharacter, 'baseScores'> & { steps: unknown } };
    ok({ kind: 'character.update', data: { characterId, baseScores: character.baseScores ?? undefined, steps: CharacterSchema.shape.steps.parse(character.steps) } });
    ok({ kind: 'spell.cast', data: { characterId, spellId: 'magic_missile', using: { slot: { level: 1 } } } });
    expect(lastOf(session.state, 'spell_cast')?.effect?.mapEffect).toBe(id);
    expect(lastOf(player(), 'spell_cast')?.effect?.mapEffect).toBe(id);

    ok({ kind: 'inventory.add', data: { characterId, itemId: 'quarterstaff', quantity: 1 } });
    const instanceId = session.state.characters[characterId]?.inventory.items.find((item) => item.itemId === 'quarterstaff')?.instanceId ?? '';
    ok({ kind: 'inventory.update', data: { characterId, instanceId, equipped: true } });
    ok({ kind: 'map.create', data: { name: 'Arena', width: 20, height: 20 } });
    const mapId = Object.keys(session.state.maps)[0] ?? '';
    const token = (name: string, extra: object): string => {
      ok({ kind: 'token.create', data: { mapId, name, position: { x: 100, y: 100 }, size: 'medium', ...extra } });
      return Object.values(session.state.tokens).find((each) => each.name === name)?.id ?? '';
    };
    token('Elara', { characterId });
    const target = token('Goblin', { monsterId: 'goblin_warrior' });
    const strike = () => ok({ kind: 'attack.make', data: { attacker: { characterId, instanceId }, targetTokenId: target, visibility: 'public' } });
    strike();
    expect(lastOf(player(), 'attack_roll')?.mapEffect).toBe(id);
    // Um token oculto de mesmo nome: na dúvida, o Host esconde quem agiu (nota 0071).
    ok({ kind: 'token.create', data: { mapId, name: 'Elara', position: { x: 500, y: 500 }, size: 'medium', monsterId: 'goblin_warrior' } });
    const twin = Object.values(session.state.tokens).find((each) => each.name === 'Elara' && each.characterId === null)?.id ?? '';
    ok({ kind: 'token.hidden', data: { tokenId: twin, hidden: true } });
    strike();
    expect(lastOf(session.state, 'attack_roll')?.mapEffect).toBe(id);
    expect(lastOf(player(), 'attack_roll')).toMatchObject({ attackerName: 'Desconhecido' });
    expect(lastOf(player(), 'attack_roll')?.mapEffect).toBeUndefined();
  });

  it('recognizes audio by its content, apart from images', () => {
    const cases: [number[] | Buffer, string | undefined][] = [
      [WAV, 'audio/wav'], [Buffer.from('OggS'), 'audio/ogg'], [Buffer.from('fLaC'), 'audio/flac'], [Buffer.from('ID3'), 'audio/mpeg'], [[0xff, 0xfb, 0x90], 'audio/mpeg'],
      [PNG, undefined], [[0xff, 0xd8, 0xff], undefined], [[0xff, 0xf1, 0x50], undefined], [Buffer.from('RIFF0000WEBP'), undefined],
    ];
    for (const [bytes, mime] of cases) expect(sniffAudioMime(Uint8Array.from(bytes))).toBe(mime);
    expect(sniffImageMime(WAV)).toBeUndefined();
  });
});
