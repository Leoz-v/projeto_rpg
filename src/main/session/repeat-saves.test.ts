import { randomUUID } from 'node:crypto';
import { type Creature, loadSrdCompendium } from 'rules-engine';
import { CharacterSchema } from 'rules-engine/schemas';
import { describe, expect, it } from 'vitest';
import wizard from '../../../packages/rules-engine/tests/fixtures/elf-wizard-7.json';
import { type ChatEntry, type SessionCharacter, SessionStateSchema } from '../../shared/protocol';
import { characterSheet } from '../character-sheet';
import { HostSession, type IntentOutcome } from './executor';

/**
 * Salvaguardas repetidas (nota 0144): a Ana controla a Elara, com a ficha do
 * mago de referência. O "Sacerdote" do mestre é o Priest do SRD com as magias
 * que se repetem; o Goblin e o Doppelganger são do SRD.
 */

const compendium = loadSrdCompendium();
const GM = { playerId: randomUUID(), displayName: 'Mestre' };
const ANA = { playerId: randomUUID(), displayName: 'Ana' };

const applied = (o: IntentOutcome): boolean => o.result.status === 'applied';

type Fixture = { character: { baseScores: SessionCharacter['baseScores']; steps: unknown } };

const priest = compendium.creatures.find((c) => c.id === 'priest') as Creature;
const EXTRA = ['hold_person', 'hideous_laughter', 'dominate_person', 'phantasmal_killer', 'irresistible_dance', 'flesh_to_stone', 'sleep', 'contagion'];
const cleric: Creature = {
  ...priest,
  id: 'cleric',
  name: 'Sacerdote',
  actions: priest.actions.map((a) => (a.kind === 'spellcasting' ? { ...a, spells: [...a.spells, ...EXTRA.map((spellId) => ({ spellId, uses: 'at_will' as const }))] } : a)),
};
const creature = (id: string) => (id === 'cleric' ? cleric : compendium.creatures.find((c) => c.id === id));

const cell = (x: number, y: number) => ({ x: x * 100, y: y * 100 });

function table() {
  const queue: number[] = [];
  const session = new HostSession({ id: randomUUID(), name: 'Mesa' }, GM, {
    rng: { roll: (sides) => Math.min(sides, queue.shift() ?? 1) },
    now: () => 1763769600000,
    newId: randomUUID,
    monsterExists: (id) => creature(id) !== undefined,
    assetExists: () => false,
    pruneSteps: (s) => s,
    itemProblems: () => [],
    characterSheet: (c) => characterSheet(c, compendium).sheet ?? undefined,
    monsterHpMax: (id) => creature(id)?.hp.average,
    creature,
    item: (id) => compendium.items.find((x) => x.id === id),
    spell: (id) => compendium.spells.find((s) => s.id === id),
  });
  session.connect(ANA);
  session.handle(GM.playerId, { kind: 'map.create', data: { name: 'Mesa', width: 20, height: 20 } });
  const mapId = Object.keys(session.state.maps)[0] ?? '';
  session.handle(ANA.playerId, { kind: 'character.create', data: { name: 'Elara' } });
  const elara = Object.values(session.state.characters).find((c) => c.name === 'Elara')?.id ?? '';
  const fixture = wizard as Fixture;
  session.handle(ANA.playerId, { kind: 'character.update', data: { characterId: elara, baseScores: fixture.character.baseScores ?? undefined, steps: CharacterSchema.shape.steps.parse(fixture.character.steps) } });
  session.handle(GM.playerId, { kind: 'token.create', data: { mapId, name: 'Elara', position: cell(5, 5), size: 'medium', characterId: elara, ownerIds: [ANA.playerId] } });
  const place = (name: string, monsterId: string, x: number, y = 5) => session.handle(GM.playerId, { kind: 'token.create', data: { mapId, name, position: cell(x, y), size: 'medium', monsterId } });
  place('Goblin', 'goblin_warrior', 6);
  place('Sacerdote', 'cleric', 4);
  place('Doppelganger', 'doppelganger', 5, 6);
  place('Basilisco', 'basilisk', 9, 9);
  place('Dragão', 'young_silver_dragon', 12, 12);
  place('Zumbi', 'zombie', 7, 5);
  const token = (name: string) => Object.values(session.state.tokens).find((t) => t.name === name)?.id ?? '';
  const character = (): SessionCharacter => session.state.characters[elara] as SessionCharacter;
  const last = <K extends ChatEntry['kind']>(kind: K) => session.state.chat.findLast((e): e is Extract<ChatEntry, { kind: K }> => e.kind === kind);
  /** O Sacerdote conjura e usa a parte 0 nos alvos; a falha com 1 no d20. */
  const cast = (spellId: string, target: string, option?: number) => {
    session.handle(GM.playerId, { kind: 'monster.cast', data: { tokenId: token('Sacerdote'), spellId } });
    queue.push(1);
    return session.handle(GM.playerId, { kind: 'spell.effect', data: { entryId: last('spell_cast')?.id ?? '', part: 0, targetTokenIds: [token(target)], ...(option !== undefined ? { option } : {}) } });
  };
  /** Combate só com o token: cada `combat.next` é o fim do turno dele. */
  const fight = (name: string) => {
    queue.push(10);
    session.handle(GM.playerId, { kind: 'combat.start', data: { tokenIds: [token(name)] } });
  };
  const next = (...rolls: number[]) => {
    queue.push(...rolls);
    return session.handle(GM.playerId, { kind: 'combat.next', data: {} });
  };
  const elaraConditions = () => character().conditions.active.map((c) => c.condition);
  const monster = (name: string) => session.state.tokens[token(name)];
  const valid = () => SessionStateSchema.safeParse(session.state).success;
  return { session, queue, elara, token, character, last, cast, fight, next, elaraConditions, monster, valid };
}

describe('HostSession: repeated saves at the end of the turn (note 0144)', () => {
  it('Hold Person: the failure keeps the target Paralyzed, the success ends the spell on it', () => {
    const t = table();
    expect(applied(t.cast('hold_person', 'Elara'))).toBe(true);
    expect(t.elaraConditions()).toEqual(['paralyzed']);
    expect(t.character().conditions.repeats).toMatchObject([{ ability: 'wis', at: 'turn_end', spell: { tokenId: t.token('Sacerdote'), spellId: 'hold_person' } }]);
    expect(t.valid()).toBe(true);
    t.fight('Elara');
    t.next(1);
    expect(t.last('save_roll')?.label).toContain('fim do turno');
    expect(t.last('save_roll')?.results[0]?.success).toBe(false);
    expect(t.elaraConditions()).toEqual(['paralyzed']);
    t.next(20);
    expect(t.last('save_roll')?.results[0]?.success).toBe(true);
    expect(t.elaraConditions()).toEqual([]);
    expect(t.character().conditions.repeats).toEqual([]);
    expect(t.last('condition_changed')).toMatchObject({ change: { kind: 'removed', condition: 'paralyzed' } });
    expect(t.last('condition_changed')?.notes[0]).toContain('salvou');
  });

  it('the repeated save goes away when the Concentration ends', () => {
    const t = table();
    t.cast('hold_person', 'Elara');
    t.session.handle(GM.playerId, { kind: 'concentration.end', data: { tokenId: t.token('Sacerdote') } });
    expect(t.elaraConditions()).toEqual([]);
    expect(t.character().conditions.repeats).toEqual([]);
  });

  it('a monster action: the Doppelganger Frightened ends on a success', () => {
    const t = table();
    t.queue.push(1);
    t.session.handle(GM.playerId, { kind: 'save.force', data: { source: { tokenId: t.token('Doppelganger'), actionId: 'unsettling_visage' }, targetTokenIds: [t.token('Elara')], visibility: 'public' } });
    expect(t.elaraConditions()).toEqual(['frightened']);
    expect(t.character().conditions.repeats).toMatchObject([{ ability: 'wis', dc: 12, at: 'turn_end' }]);
    t.fight('Elara');
    t.next(20);
    expect(t.elaraConditions()).toEqual([]);
  });

  it('Phantasmal Killer: the damage again on a failure, and the success ends the Disadvantage', () => {
    const t = table();
    t.cast('phantasmal_killer', 'Goblin');
    expect(t.monster('Goblin')?.spellEffects).toHaveLength(1);
    t.fight('Goblin');
    t.next(1);
    expect(t.last('save_roll')).toMatchObject({ damage: { total: 4 }, results: [{ success: false }] });
    expect(Object.values(t.session.state.proposals).some((p) => p.targetTokenId === t.token('Goblin'))).toBe(true);
    // O dano (4d10) é rolado antes do d20.
    t.next(1, 1, 1, 1, 20);
    expect(t.monster('Goblin')?.spellEffects).toEqual([]);
    expect(t.last('spell_effect_ended')).toMatchObject({ reason: 'saved' });
    expect(t.valid()).toBe(true);
  });
});

describe('HostSession: repeated saves on damage and by the button (note 0144)', () => {
  it('Hideous Laughter: the damage triggers the save with Advantage', () => {
    const t = table();
    t.cast('hideous_laughter', 'Goblin');
    expect(t.monster('Goblin')?.conditions.active.map((c) => c.condition).sort()).toEqual(['incapacitated', 'prone']);
    // O Sacerdote acerta o Goblin (Caído: Vantagem, dois d20); o dano aplicado dispara a salvaguarda com Vantagem.
    t.queue.push(19, 19, 3);
    t.session.handle(GM.playerId, { kind: 'attack.make', data: { attacker: { tokenId: t.token('Sacerdote'), actionId: 'mace' }, targetTokenId: t.token('Goblin'), visibility: 'public' } });
    const proposal = Object.values(t.session.state.proposals).find((p) => p.targetTokenId === t.token('Goblin'));
    expect(proposal).toBeDefined();
    t.queue.push(1, 20);
    t.session.handle(GM.playerId, { kind: 'damage.apply', data: { proposalId: proposal?.id ?? '' } });
    expect(t.last('save_roll')?.label).toContain('sofreu dano');
    expect(t.last('save_roll')?.results[0]).toMatchObject({ mode: 'advantage', success: true });
    expect(t.monster('Goblin')?.conditions.active).toEqual([]);
  });

  it('the button rolls it now, out of combat; Irresistible Dance repeats only with an action', () => {
    const t = table();
    t.cast('irresistible_dance', 'Elara');
    const [repeat] = t.character().conditions.repeats ?? [];
    expect(repeat).toMatchObject({ at: 'action' });
    t.fight('Elara');
    t.next(20);
    // Não rola sozinho no fim do turno.
    expect(t.elaraConditions()).toEqual(['charmed']);
    t.queue.push(20);
    expect(applied(t.session.handle(ANA.playerId, { kind: 'save.repeat', data: { target: { characterId: t.elara }, repeatId: repeat?.id ?? '' } }))).toBe(true);
    expect(t.elaraConditions()).toEqual([]);
  });
});

describe('HostSession: saves in stages (note 0145)', () => {
  const goblinConditions = (t: ReturnType<typeof table>) => t.monster('Goblin')?.conditions.active.map((c) => c.condition) ?? [];

  it('Flesh to Stone: three failures turn the Restrained into Petrified, for the duration', () => {
    const t = table();
    t.cast('flesh_to_stone', 'Goblin');
    expect(goblinConditions(t)).toEqual(['restrained']);
    expect(t.monster('Goblin')?.conditions.repeats).toMatchObject([{ ability: 'con', stage: { need: 3, successes: 0, failures: 0, becomes: ['petrified'] } }]);
    t.fight('Goblin');
    t.next(1);
    t.next(20);
    expect(t.last('save_roll')?.label).toContain('1 falha');
    expect(t.monster('Goblin')?.conditions.repeats).toMatchObject([{ stage: { successes: 1, failures: 1 } }]);
    t.next(1);
    expect(goblinConditions(t)).toEqual(['restrained']);
    t.next(1);
    expect(goblinConditions(t)).toEqual(['petrified']);
    expect(t.monster('Goblin')?.conditions.repeats).toEqual([]);
    expect(t.valid()).toBe(true);
    // Petrificado pela magia: cai com a Concentração.
    t.session.handle(GM.playerId, { kind: 'concentration.end', data: { tokenId: t.token('Sacerdote') } });
    expect(goblinConditions(t)).toEqual([]);
  });

  it('Flesh to Stone: three successes end the spell on the target', () => {
    const t = table();
    t.cast('flesh_to_stone', 'Goblin');
    t.fight('Goblin');
    t.next(20);
    t.next(20);
    expect(goblinConditions(t)).toEqual(['restrained']);
    t.next(20);
    expect(goblinConditions(t)).toEqual([]);
    expect(t.monster('Goblin')?.conditions.repeats).toEqual([]);
  });

  it('Sleep: the second failure is Unconscious, which ends on damage; immune to Exhaustion passes', () => {
    const t = table();
    t.cast('sleep', 'Goblin');
    expect(goblinConditions(t)).toEqual(['incapacitated']);
    t.fight('Goblin');
    t.next(1);
    expect(goblinConditions(t)).toEqual(['unconscious']);
    t.queue.push(19, 19, 3);
    t.session.handle(GM.playerId, { kind: 'attack.make', data: { attacker: { tokenId: t.token('Sacerdote'), actionId: 'mace' }, targetTokenId: t.token('Goblin'), visibility: 'public' } });
    const proposal = Object.values(t.session.state.proposals).find((p) => p.targetTokenId === t.token('Goblin'));
    t.session.handle(GM.playerId, { kind: 'damage.apply', data: { proposalId: proposal?.id ?? '' } });
    expect(goblinConditions(t)).toEqual([]);
    // O Zumbi é imune à Exaustão: passa sozinho.
    t.cast('sleep', 'Zumbi');
    expect(t.last('save_roll')?.results[0]).toMatchObject({ success: true });
    expect(t.last('save_roll')?.results[0]?.notes[0]).toContain('Exaustão');
    expect(t.monster('Zumbi')?.conditions.active).toEqual([]);
  });

  it('Contagion: the chosen ability and three successes; three failures keep the Poisoned', () => {
    const t = table();
    expect(applied(t.cast('contagion', 'Goblin', 4))).toBe(true);
    expect(goblinConditions(t)).toEqual(['poisoned']);
    expect(t.monster('Goblin')?.spellEffects[0]?.effects).toEqual([{ type: 'disadvantage', target: 'save.wis' }]);
    t.fight('Goblin');
    t.next(20);
    t.next(20);
    t.next(20);
    expect(goblinConditions(t)).toEqual([]);
    expect(t.monster('Goblin')?.spellEffects).toEqual([]);
    const u = table();
    u.cast('contagion', 'Goblin', 0);
    u.fight('Goblin');
    u.next(1);
    u.next(1);
    u.next(1);
    expect(u.monster('Goblin')?.conditions.active.map((c) => c.condition)).toEqual(['poisoned']);
    expect(u.monster('Goblin')?.conditions.repeats).toEqual([]);
  });

  it('the Basilisk gaze: the second failure is Petrified; a success ends the Restrained', () => {
    const t = table();
    const gaze = () => {
      t.queue.push(1);
      t.session.handle(GM.playerId, { kind: 'save.force', data: { source: { tokenId: t.token('Basilisco'), actionId: 'petrifying_gaze' }, targetTokenIds: [t.token('Elara')], visibility: 'public' } });
    };
    gaze();
    expect(t.elaraConditions()).toEqual(['restrained']);
    t.fight('Elara');
    t.next(1);
    expect(t.elaraConditions()).toEqual(['petrified']);
    expect(t.character().conditions.repeats).toEqual([]);
    expect(t.valid()).toBe(true);
  });

  it('the silver dragon breath: Paralyzed on the second failure, then the plain repeated save', () => {
    const t = table();
    t.queue.push(1);
    t.session.handle(GM.playerId, { kind: 'save.force', data: { source: { tokenId: t.token('Dragão'), actionId: 'paralyzing_breath' }, targetTokenIds: [t.token('Goblin')], visibility: 'public' } });
    expect(goblinConditions(t)).toEqual(['incapacitated']);
    t.fight('Goblin');
    t.next(1);
    expect(goblinConditions(t)).toEqual(['paralyzed']);
    expect(t.monster('Goblin')?.conditions.repeats).toHaveLength(1);
    expect(t.monster('Goblin')?.conditions.repeats?.[0]?.stage).toBeUndefined();
    t.next(1);
    expect(goblinConditions(t)).toEqual(['paralyzed']);
    t.next(20);
    expect(goblinConditions(t)).toEqual([]);
  });
});
