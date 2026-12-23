import { randomUUID } from 'node:crypto';
import { encounterBudget, loadSrdCompendium, seededRng, SUGGESTED_ENVIRONMENTS } from 'rules-engine';
import { describe, expect, it } from 'vitest';
import { applyPatch, type EncounterRequest, type Intent, SessionStateSchema } from '../../shared/protocol';
import { characterSheet } from '../character-sheet';
import { HostSession } from './executor';

/** Sorteio de encontros e ambientes das criaturas (nota 0327): tudo só do mestre. */
const srd = loadSrdCompendium();
const GM = { playerId: randomUUID(), displayName: 'Mestre' };
const ANA = { playerId: randomUUID(), displayName: 'Ana' };
const party = { count: 4, level: 5 };

function setup() {
  const session = new HostSession({ id: randomUUID(), name: 'Mesa' }, GM, {
    rng: seededRng(7), now: () => 1763769600000, newId: randomUUID, monsterExists: (id) => srd.creatures.some((x) => x.id === id), assetExists: () => true, compendium: () => srd,
    pruneSteps: (s) => s, itemProblems: () => [], characterSheet: (c) => characterSheet(c, srd).sheet ?? undefined, monsterHpMax: () => 20,
    creature: (id) => srd.creatures.find((x) => x.id === id), item: (id) => srd.items.find((x) => x.id === id), spell: (id) => srd.spells.find((x) => x.id === id),
  });
  session.connect(ANA);
  const ok = (intent: Intent) => {
    const outcome = session.handle(GM.playerId, intent);
    expect(outcome.result, JSON.stringify(outcome.result)).toMatchObject({ status: 'applied' });
    return outcome;
  };
  const refused = (intent: Intent, message: RegExp, who = GM.playerId) => { expect(session.handle(who, intent).result).toMatchObject({ status: 'rejected', message: expect.stringMatching(message) as string }); };
  const generate = (request: EncounterRequest) => {
    const outcome = ok({ kind: 'encounter.generate', data: request });
    const entry = session.state.chat.at(-1);
    if (entry?.kind !== 'encounter_generated') throw new Error('sem encontro');
    return { entry, outcome };
  };
  return { session, ok, refused, generate };
}

describe('encounter.generate', () => {
  it('follows the environment, the type and the difficulty, and stays with the GM', () => {
    const { session, refused, generate } = setup();
    const request = { party, difficulty: 'moderate', environment: 'forest', creatureType: 'beast' } as const;
    refused({ kind: 'encounter.generate', data: request }, /mestre/i, ANA.playerId);
    for (let i = 0; i < 10; i += 1) {
      const { entry, outcome } = generate(request);
      expect(entry.onTarget).toBe(true);
      expect(entry.xp).toBeLessThanOrEqual(encounterBudget([5, 5, 5, 5]).moderate);
      for (const { monsterId, name } of entry.creatures) {
        expect(srd.creatures.find((each) => each.id === monsterId)).toMatchObject({ type: 'beast', name });
        expect(SUGGESTED_ENVIRONMENTS.get(monsterId)).toContain('forest');
        if (outcome.change) expect(JSON.stringify(session.patchFor(outcome.change, ANA.playerId))).not.toContain(name);
      }
    }
    expect(session.viewFor(ANA.playerId).chat.every((entry) => entry.kind === 'hidden_roll' && entry.silent)).toBe(true);
    expect(SessionStateSchema.safeParse(session.state).success).toBe(true);
  });

  it('says when the filter is too weak or empty, and when the party has no level', () => {
    const { session, ok, refused, generate } = setup();
    expect(generate({ party: { count: 4, level: 15 }, difficulty: 'high', maxCr: 0.25 }).entry.onTarget).toBe(false);
    refused({ kind: 'encounter.generate', data: { party: { count: 1, level: 1 }, difficulty: 'low', environment: 'planar', creatureType: 'dragon' } }, /ND 1/);
    refused({ kind: 'encounter.generate', data: { party, difficulty: 'low', environment: 'forest', creatureType: 'ooze', maxCr: 5 } }, /Nenhuma criatura/);
    ok({ kind: 'character.create', data: { name: 'Sem ficha' } });
    refused({ kind: 'encounter.generate', data: { party: { characterIds: Object.keys(session.state.characters) }, difficulty: 'low' } }, /nível/);
  });
});

describe('monster_environments.set', () => {
  it('changes where a creature shows up in this campaign, for the GM only', () => {
    const { session, ok, refused, generate } = setup();
    const set = (monsterId: string, environments: ('arctic' | 'forest')[] | null): Intent => ({ kind: 'monster_environments.set', data: { monsterId, environments } });
    refused(set('wolf', []), /mestre/i, ANA.playerId);
    refused(set('nao_existe', ['arctic']), /não encontrado/);
    const arcticOoze = { party, difficulty: 'low', environment: 'arctic', creatureType: 'ooze' } as const;
    refused({ kind: 'encounter.generate', data: arcticOoze }, /Nenhuma/);
    const before = session.viewFor(ANA.playerId);
    const { change } = ok(set('ochre_jelly', ['arctic']));
    expect(session.state.monsterEnvironments).toEqual({ ochre_jelly: ['arctic'] });
    expect(session.viewFor(ANA.playerId).monsterEnvironments).toBeUndefined();
    if (!change) throw new Error('sem mudança');
    expect(applyPatch(before, session.patchFor(change, ANA.playerId).ops).monsterEnvironments).toBeUndefined();
    expect(generate(arcticOoze).entry.creatures.map((each) => each.monsterId)).toEqual(['ochre_jelly']);
    ok(set('ochre_jelly', null));
    expect(session.state.monsterEnvironments).toEqual({});
    refused({ kind: 'encounter.generate', data: arcticOoze }, /Nenhuma/);
  });
});
