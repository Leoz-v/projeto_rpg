import { randomUUID } from 'node:crypto';
import { loadSrdCompendium } from 'rules-engine';
import { CharacterSchema } from 'rules-engine/schemas';
import { describe, expect, it } from 'vitest';
import cleric from '../../../packages/rules-engine/tests/fixtures/human-cleric-5.json';
import wizard from '../../../packages/rules-engine/tests/fixtures/elf-wizard-7.json';
import { type ChatEntry, type Intent, type SessionCharacter, SessionStateSchema } from '../../shared/protocol';
import { characterSheet } from '../character-sheet';
import { HostSession, type IntentOutcome } from './executor';

/**
 * De volta da morte (nota 0139): a Ana controla a clériga (Spare the Dying e
 * Revivify), a Bia o mago, que cai e volta. O Deva e o Solar do mestre
 * conjuram o Raise Dead e a Resurrection.
 */

const compendium = loadSrdCompendium();
const GM = { playerId: randomUUID(), displayName: 'Mestre' };
const ANA = { playerId: randomUUID(), displayName: 'Ana' };
const BIA = { playerId: randomUUID(), displayName: 'Bia' };

const applied = (o: IntentOutcome): boolean => o.result.status === 'applied';
const reason = (o: IntentOutcome): string | undefined => (o.result.status === 'rejected' ? o.result.message : undefined);

type Fixture = { character: { baseScores: SessionCharacter['baseScores']; steps: unknown } };
type CastData = Extract<Intent, { kind: 'spell.cast' }>['data'];

const cell = (x: number, y: number) => ({ x: x * 100, y: y * 100 });

function table() {
  const queue: number[] = [];
  const session = new HostSession({ id: randomUUID(), name: 'Mesa' }, GM, {
    rng: { roll: (sides) => Math.min(sides, queue.shift() ?? 10) },
    now: () => 1763769600000,
    newId: randomUUID,
    monsterExists: (id) => compendium.creatures.some((c) => c.id === id),
    assetExists: () => false,
    pruneSteps: (s) => s,
    itemProblems: () => [],
    characterSheet: (c) => characterSheet(c, compendium).sheet ?? undefined,
    monsterHpMax: (id) => compendium.creatures.find((c) => c.id === id)?.hp.average,
    creature: (id) => compendium.creatures.find((c) => c.id === id),
    item: (id) => compendium.items.find((x) => x.id === id),
    spell: (id) => compendium.spells.find((s) => s.id === id),
  });
  session.connect(ANA);
  session.connect(BIA);
  session.handle(GM.playerId, { kind: 'map.create', data: { name: 'Mesa', width: 20, height: 20 } });
  const mapId = Object.keys(session.state.maps)[0] ?? '';
  const create = (who: typeof ANA, name: string, fixture: Fixture, x: number) => {
    session.handle(who.playerId, { kind: 'character.create', data: { name } });
    const id = Object.values(session.state.characters).find((c) => c.name === name)?.id ?? '';
    session.handle(who.playerId, { kind: 'character.update', data: { characterId: id, baseScores: fixture.character.baseScores ?? undefined, steps: CharacterSchema.shape.steps.parse(fixture.character.steps) } });
    session.handle(GM.playerId, { kind: 'token.create', data: { mapId, name, position: cell(x, 5), size: 'medium', characterId: id, ownerIds: [who.playerId] } });
    return id;
  };
  const clericId = create(ANA, 'Clara', cleric as Fixture, 5);
  const wizardId = create(BIA, 'Elara', wizard as Fixture, 6);
  const token = (name: string) => Object.values(session.state.tokens).find((t) => t.name === name)?.id ?? '';
  const character = (id: string): SessionCharacter => session.state.characters[id] as SessionCharacter;
  const last = <K extends ChatEntry['kind']>(kind: K) => session.state.chat.findLast((e): e is Extract<ChatEntry, { kind: K }> => e.kind === kind);
  const damage = (characterId: string, amount: number) => session.handle(GM.playerId, { kind: 'hp.change', data: { target: { characterId }, change: { kind: 'damage', amount } } });
  /** A clériga conjura e usa a parte no mago. */
  const cast = (spellId: string, using: CastData['using'], targets = [token('Elara')]) => {
    const castOutcome = session.handle(ANA.playerId, { kind: 'spell.cast', data: { characterId: clericId, spellId, using } });
    const entryId = last('spell_cast')?.id ?? '';
    return { castOutcome, outcome: session.handle(ANA.playerId, { kind: 'spell.effect', data: { entryId, part: 0, targetTokenIds: targets } }) };
  };
  /** Um monstro do mestre conjura e usa a parte no mago. */
  const monsterCast = (monsterId: string, spellId: string) => {
    session.handle(GM.playerId, { kind: 'token.create', data: { mapId, name: monsterId, position: cell(8, 5), size: 'large', monsterId } });
    session.handle(GM.playerId, { kind: 'monster.cast', data: { tokenId: token(monsterId), spellId } });
    return session.handle(GM.playerId, { kind: 'spell.effect', data: { entryId: last('spell_cast')?.id ?? '', part: 0, targetTokenIds: [token('Elara')] } });
  };
  const valid = () => SessionStateSchema.safeParse(session.state).success;
  const max = (id: string) => characterSheet(character(id), compendium).sheet?.hpMax.total ?? 0;
  /** Os PV atuais do personagem. */
  const hp = (id: string) => max(id) - character(id).hp.damage;
  /** Leva a 0 PV sem morrer. */
  const drop = (id: string) => damage(id, hp(id));
  return { session, queue, clericId, wizardId, token, character, last, damage, cast, monsterCast, valid, max, hp, drop };
}

describe('HostSession: back from death (note 0139)', () => {
  it('Spare the Dying stabilizes a dying character, and only a dying one', () => {
    const t = table();
    expect(reason(t.cast('spare_the_dying', 'free').outcome)).toBe('Elara não está com 0 PV');
    t.drop(t.wizardId);
    t.damage(t.wizardId, 1);
    expect(t.character(t.wizardId).deathSaves).toMatchObject({ failures: 1, stable: false });
    expect(applied(t.cast('spare_the_dying', 'free').outcome)).toBe(true);
    expect(t.character(t.wizardId).deathSaves).toEqual({ successes: 0, failures: 0, stable: true, dead: false });
    expect(t.last('spell_applied')).toMatchObject({ label: 'Spare the Dying', results: [{ targetName: 'Elara', notes: ['Estável'] }] });
    // Estável continua Inconsciente, com 0 PV.
    expect(t.character(t.wizardId).conditions.active.map((c) => c.condition)).toContain('unconscious');
    expect(t.valid()).toBe(true);
  });

  it('Revivify brings the dead back with 1 HP, awake and without failures', () => {
    const t = table();
    expect(reason(t.cast('revivify', { slot: { level: 3 } }).outcome)).toBe('Elara não está morto');
    // Dano massivo: morto na hora.
    t.damage(t.wizardId, 200);
    expect(t.character(t.wizardId).deathSaves.dead).toBe(true);
    expect(applied(t.cast('revivify', { slot: { level: 3 } }).outcome)).toBe(true);
    expect(t.hp(t.wizardId)).toBe(1);
    expect(t.character(t.wizardId).deathSaves).toEqual({ successes: 0, failures: 0, stable: false, dead: false });
    expect(t.character(t.wizardId).conditions.active.map((c) => c.condition)).not.toContain('unconscious');
    expect(t.last('spell_applied')?.results[0]?.notes).toEqual(['Confiram: morreu há no máximo 1 minuto', 'Volta com 1 PV']);
    expect(t.valid()).toBe(true);
  });

  it('Raise Dead leaves a -4 on D20 Tests that drops by 1 each Long Rest; Resurrection brings all HP', () => {
    const t = table();
    t.damage(t.wizardId, 200);
    expect(applied(t.monsterCast('deva', 'raise_dead'))).toBe(true);
    const back = t.character(t.wizardId).adjustments.find((a) => a.name === 'Raise Dead: de volta dos mortos');
    expect(back?.effects).toEqual([{ type: 'd20_penalty', value: 4, wanes: 'long_rest' }]);
    const before = characterSheet({ ...t.character(t.wizardId), adjustments: [] }, compendium).sheet;
    expect(characterSheet(t.character(t.wizardId), compendium).sheet?.saves.wis.total).toBe((before?.saves.wis.total ?? 0) - 4);
    const rest = () => {
      t.session.handle(GM.playerId, { kind: 'rest.start', data: { kind: 'long', characterIds: [t.wizardId] } });
      t.session.handle(GM.playerId, { kind: 'rest.finish', data: {} });
    };
    rest();
    expect(t.character(t.wizardId).adjustments.find((a) => a.name.includes('de volta'))?.effects).toEqual([{ type: 'd20_penalty', value: 3, wanes: 'long_rest' }]);
    rest();
    rest();
    rest();
    expect(t.character(t.wizardId).adjustments.some((a) => a.name.includes('de volta'))).toBe(false);

    t.damage(t.wizardId, 200);
    expect(applied(t.monsterCast('solar', 'resurrection'))).toBe(true);
    expect(t.hp(t.wizardId)).toBe(t.max(t.wizardId));
    expect(t.valid()).toBe(true);
  });

  it('Death Ward: the first drop to 0 HP leaves 1 HP, even with massive damage, and the ward ends', () => {
    const t = table();
    t.session.handle(GM.playerId, { kind: 'adjustment.add', data: { characterId: t.wizardId, name: 'Death Ward (Clara)', effects: [{ type: 'death_ward', hp: 1 }] } });
    t.damage(t.wizardId, 200);
    expect(t.hp(t.wizardId)).toBe(1);
    expect(t.character(t.wizardId).deathSaves.dead).toBe(false);
    expect(t.character(t.wizardId).adjustments).toEqual([]);
    expect(t.last('spell_effect_ended')).toMatchObject({ characterName: 'Elara', effectName: 'Death Ward (Clara)', reason: 'triggered' });
    t.damage(t.wizardId, 1);
    expect(t.character(t.wizardId).conditions.active.map((c) => c.condition)).toContain('unconscious');
  });

  it("Aura of Life: a dying ally regains 1 HP at the start of its turn instead of the death save", () => {
    const t = table();
    t.session.handle(GM.playerId, {
      kind: 'adjustment.add',
      data: { characterId: t.wizardId, name: 'Aura of Life (Clara)', effects: [{ type: 'turn_start_heal', value: 1, bloodiedOnly: false, atZero: true }] },
    });
    t.session.handle(GM.playerId, { kind: 'combat.start', data: { tokenIds: [t.token('Clara'), t.token('Elara')] } });
    t.drop(t.wizardId);
    // Até chegar o turno do mago.
    for (let i = 0; i < 2 && t.session.state.combat?.combatants[t.session.state.combat.turn]?.tokenId !== t.token('Elara'); i++) {
      t.session.handle(GM.playerId, { kind: 'combat.next', data: {} });
    }
    expect(t.hp(t.wizardId)).toBe(1);
    expect(t.session.state.chat.some((e) => e.kind === 'death_save')).toBe(false);
    expect(t.last('turn_trigger')).toMatchObject({ name: 'Elara', items: [{ source: 'Aura of Life (Clara)', healed: 1 }] });
    // Com PV, a aura não cura.
    t.session.handle(GM.playerId, { kind: 'combat.next', data: {} });
    t.session.handle(GM.playerId, { kind: 'combat.next', data: {} });
    expect(t.hp(t.wizardId)).toBe(1);
  });
});
