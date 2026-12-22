import { randomUUID } from 'node:crypto';
import { loadSrdCompendium } from 'rules-engine';
import { CharacterSchema, type SpellAnimation } from 'rules-engine/schemas';
import { describe, expect, it } from 'vitest';
import wizard from '../../../packages/rules-engine/tests/fixtures/elf-wizard-7.json';
import type { SessionCharacter, SessionState } from '../../shared/protocol';
import { characterSheet } from '../character-sheet';
import { HostSession } from './executor';

/** A aparência escolhida para a magia (nota 0278) segue com a conjuração até a tela de cada um. */
const srd = loadSrdCompendium();
const GM = { playerId: randomUUID(), displayName: 'Mestre' };
const ANA = { playerId: randomUUID(), displayName: 'Ana' };

function castMissile(animation: SpellAnimation | undefined) {
  const content = { ...srd, spells: srd.spells.map((s) => (s.id === 'magic_missile' && animation ? { ...s, animation } : s)) };
  const session = new HostSession({ id: randomUUID(), name: 'Mesa' }, GM, {
    rng: { roll: () => 1 },
    now: () => 1763769600000,
    newId: randomUUID,
    monsterExists: () => false,
    assetExists: () => false,
    pruneSteps: (s) => s,
    itemProblems: () => [],
    characterSheet: (c) => characterSheet(c, content).sheet ?? undefined,
    monsterHpMax: () => undefined,
    creature: () => undefined,
    item: (id) => content.items.find((x) => x.id === id),
    spell: (id) => content.spells.find((s) => s.id === id),
  });
  session.connect(ANA);
  session.handle(GM.playerId, { kind: 'character.create', data: { name: 'Elara' } });
  const id = Object.keys(session.state.characters)[0] ?? '';
  const { character } = wizard as unknown as { character: Pick<SessionCharacter, 'baseScores'> & { steps: unknown } };
  session.handle(GM.playerId, { kind: 'character.update', data: { characterId: id, baseScores: character.baseScores ?? undefined, steps: CharacterSchema.shape.steps.parse(character.steps) } });
  const outcome = session.handle(GM.playerId, { kind: 'spell.cast', data: { characterId: id, spellId: 'magic_missile', using: { slot: { level: 1 } } } });
  expect(outcome.result).toMatchObject({ status: 'applied' });
  const effectOf = (state: SessionState) => {
    const entry = state.chat.findLast((e) => e.kind === 'spell_cast');
    return entry?.kind === 'spell_cast' ? entry.effect : undefined;
  };
  return { host: effectOf(session.state), player: effectOf(session.viewFor(ANA.playerId)) };
}

describe('spell animation', () => {
  it('travels with the cast to the players, without changing the spell', () => {
    const animation: SpellAnimation = { motion: 'arrow_shot', look: 'cold', color: '#00ff80' };
    const { host, player } = castMissile(animation);
    expect(host?.animation).toEqual(animation);
    expect(player?.animation).toEqual(animation);
    expect(host?.parts).toEqual(castMissile(undefined).host?.parts);
  });

  it('is absent when the spell declares none', () => {
    expect(castMissile(undefined).host).not.toHaveProperty('animation');
  });
});
