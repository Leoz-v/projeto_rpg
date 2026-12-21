import { randomUUID } from 'node:crypto';
import { type Creature, loadSrdCompendium } from 'rules-engine';
import { CharacterSchema } from 'rules-engine/schemas';
import { describe, expect, it } from 'vitest';
import wizard from '../../../packages/rules-engine/tests/fixtures/elf-wizard-7.json';
import { type ChatEntry, type SessionCharacter, SessionStateSchema } from '../../shared/protocol';
import { characterSheet } from '../character-sheet';
import { HostSession, type IntentOutcome } from './executor';

/**
 * Modificadores de magia (nota 0142): a Ana controla a Elara, com a ficha do
 * mago de referência. O "Sacerdote" do mestre é o Priest do SRD com mais
 * magias; o "Diabo" é o mesmo bloco como Corruptor. O Goblin (Feérico) e o
 * Zumbi (Morto-vivo) atacam.
 */

const compendium = loadSrdCompendium();
const GM = { playerId: randomUUID(), displayName: 'Mestre' };
const ANA = { playerId: randomUUID(), displayName: 'Ana' };

const applied = (o: IntentOutcome): boolean => o.result.status === 'applied';

type Fixture = { character: { baseScores: SessionCharacter['baseScores']; steps: unknown } };

const priest = compendium.creatures.find((c) => c.id === 'priest') as Creature;
const EXTRA = ['faerie_fire', 'ray_of_enfeeblement', 'hold_person', 'fear', 'holy_aura', 'hunters_mark', 'freedom_of_movement', 'protection_from_evil_and_good'];
const withSpells = (id: string, name: string, type: Creature['type']): Creature => ({
  ...priest,
  id,
  name,
  type,
  actions: priest.actions.map((a) => (a.kind === 'spellcasting' ? { ...a, spells: [...a.spells, ...EXTRA.map((spellId) => ({ spellId, uses: 'at_will' as const }))] } : a)),
});
const custom: Record<string, Creature> = { cleric: withSpells('cleric', 'Sacerdote', 'humanoid'), devil: withSpells('devil', 'Diabo', 'fiend') };
const creature = (id: string) => custom[id] ?? compendium.creatures.find((c) => c.id === id);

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
  const create = (who: typeof ANA, name: string, x: number) => {
    session.handle(who.playerId, { kind: 'character.create', data: { name } });
    const id = Object.values(session.state.characters).find((c) => c.name === name)?.id ?? '';
    const fixture = wizard as Fixture;
    session.handle(who.playerId, { kind: 'character.update', data: { characterId: id, baseScores: fixture.character.baseScores ?? undefined, steps: CharacterSchema.shape.steps.parse(fixture.character.steps) } });
    session.handle(GM.playerId, { kind: 'token.create', data: { mapId, name, position: cell(x, 5), size: 'medium', characterId: id, ownerIds: [who.playerId] } });
    return id;
  };
  const elara = create(ANA, 'Elara', 5);
  const place = (name: string, monsterId: string, x: number, y = 5) => session.handle(GM.playerId, { kind: 'token.create', data: { mapId, name, position: cell(x, y), size: 'medium', monsterId } });
  place('Goblin', 'goblin_warrior', 6);
  place('Zumbi', 'zombie', 5, 6);
  place('Sacerdote', 'cleric', 4);
  place('Diabo', 'devil', 4, 4);
  const token = (name: string) => Object.values(session.state.tokens).find((t) => t.name === name)?.id ?? '';
  const character = (id: string): SessionCharacter => session.state.characters[id] as SessionCharacter;
  const last = <K extends ChatEntry['kind']>(kind: K) => session.state.chat.findLast((e): e is Extract<ChatEntry, { kind: K }> => e.kind === kind);
  const attack = (attacker: string, actionId: string, target = token('Elara')) => {
    session.handle(GM.playerId, { kind: 'attack.make', data: { attacker: { tokenId: token(attacker), actionId }, targetTokenId: target, visibility: 'public' } });
    return last('attack_roll');
  };
  const monsterCast = (name: string, spellId: string) => session.handle(GM.playerId, { kind: 'monster.cast', data: { tokenId: token(name), spellId } });
  const effect = (as: typeof ANA, targets: string[]) => session.handle(as.playerId, { kind: 'spell.effect', data: { entryId: last('spell_cast')?.id ?? '', part: 0, targetTokenIds: targets } });
  const conditions = (id: string) => character(id).conditions.active.map((c) => c.condition);
  const valid = () => SessionStateSchema.safeParse(session.state).success;
  return { session, queue, elara, token, character, last, attack, monsterCast, effect, conditions, valid };
}

describe('HostSession: Faerie Fire (note 0142)', () => {
  it('an outlined creature gets no benefit from Invisible', () => {
    const t = table();
    t.session.handle(GM.playerId, { kind: 'condition.add', data: { target: { tokenId: t.token('Goblin') }, condition: 'invisible' } });
    // Invisível: Vantagem no ataque (dois d20).
    t.queue.push(10, 10, 1);
    expect(t.attack('Goblin', 'scimitar')?.mode).toBe('advantage');
    t.monsterCast('Sacerdote', 'faerie_fire');
    expect(applied(t.effect(GM, [t.token('Goblin')]))).toBe(true);
    t.queue.push(10, 1);
    expect(t.attack('Goblin', 'scimitar')).toMatchObject({ mode: 'normal', advantage: [] });
    expect(t.valid()).toBe(true);
  });
});

describe('HostSession: condition wards (note 0142)', () => {
  it('Freedom of Movement: no Paralyzed from a spell', () => {
    const t = table();
    t.monsterCast('Sacerdote', 'freedom_of_movement');
    t.effect(GM, [t.token('Elara')]);
    t.monsterCast('Sacerdote', 'hold_person');
    t.effect(GM, [t.token('Elara')]);
    expect(t.last('spell_applied')?.results).toMatchObject([{ targetName: 'Elara', notes: ['Freedom of Movement (Sacerdote): sem Paralisado'] }]);
    expect(t.conditions(t.elara)).toEqual([]);
  });

  it('Protection from Evil and Good: no Frightened from a Fiend, but from a Humanoid', () => {
    const t = table();
    t.monsterCast('Sacerdote', 'protection_from_evil_and_good');
    t.effect(GM, [t.token('Elara')]);
    t.monsterCast('Diabo', 'fear');
    t.effect(GM, [t.token('Elara')]);
    expect(t.conditions(t.elara)).toEqual([]);
    t.monsterCast('Sacerdote', 'fear');
    t.effect(GM, [t.token('Elara')]);
    expect(t.conditions(t.elara)).toEqual(['frightened']);
    // O Goblin é Feérico: Desvantagem contra Elara (dois d20).
    t.queue.push(10, 10, 1);
    expect(t.attack('Goblin', 'scimitar')?.mode).toBe('disadvantage');
    expect(t.valid()).toBe(true);
  });
});

describe('HostSession: Holy Aura (note 0142)', () => {
  it('a Fiend or Undead that hits in melee saves or is Blinded; others do not', () => {
    const t = table();
    t.monsterCast('Sacerdote', 'holy_aura');
    t.effect(GM, [t.token('Elara')]);
    const dc = (t.character(t.elara).adjustments[0]?.effects.find((e) => e.type === 'hit_retaliation') as { dc?: number } | undefined)?.dc;
    expect(dc).toBeGreaterThan(8);
    // Zumbi: Desvantagem contra Elara (dois d20 altos), o dano e a salvaguarda em 1.
    t.queue.push(18, 18, 1, 1);
    expect(t.attack('Zumbi', 'slam')?.hit).toBe(true);
    expect(t.last('save_roll')).toMatchObject({ label: 'Holy Aura (Sacerdote)', ability: 'con', dc });
    expect(t.session.state.tokens[t.token('Zumbi')]?.conditions.active.map((c) => c.condition)).toEqual(['blinded']);
    // O Goblin é Feérico: sem salvaguarda.
    const saves = t.session.state.chat.filter((e) => e.kind === 'save_roll').length;
    t.queue.push(18, 18, 1);
    expect(t.attack('Goblin', 'scimitar')?.hit).toBe(true);
    expect(t.session.state.chat.filter((e) => e.kind === 'save_roll')).toHaveLength(saves);
    expect(t.valid()).toBe(true);
  });
});

describe('HostSession: Ray of Enfeeblement (note 0142)', () => {
  it('on a failure: −1d8 on its attack damage and a reminder for Strength attacks', () => {
    const t = table();
    t.monsterCast('Sacerdote', 'ray_of_enfeeblement');
    t.effect(GM, [t.token('Goblin')]);
    expect(t.session.state.tokens[t.token('Goblin')]?.spellEffects.map((a) => a.name)).toEqual(['Ray of Enfeeblement (Sacerdote)']);
    // Acerto (15), o dado da cimitarra em 6 e o d8 em 3.
    t.queue.push(15, 6, 3);
    const hit = t.attack('Goblin', 'scimitar');
    expect(hit?.notes).toContain('Ray of Enfeeblement (Sacerdote): −3 no dano (1d8)');
    expect(hit?.reminders).toContain('Desvantagem possível: Ray of Enfeeblement (Sacerdote) (ataque com Força)');
    expect(hit?.damage).toMatchObject({
      bonus: -3, total: (hit?.damage?.groups[0]?.total ?? 0) - 3,
      penaltyRolls: [{ rolls: [{ sides: 8, value: 3 }], total: 3 }],
    });
  });

  it('on a success: Disadvantage on its next attack until the start of the caster\'s next turn', () => {
    const t = table();
    t.session.handle(GM.playerId, { kind: 'combat.start', data: { tokenIds: [t.token('Sacerdote'), t.token('Goblin'), t.token('Elara')] } });
    t.monsterCast('Sacerdote', 'ray_of_enfeeblement');
    t.queue.push(20);
    t.effect(GM, [t.token('Goblin')]);
    expect(t.session.state.tokens[t.token('Goblin')]?.spellEffects).toEqual([]);
    expect(t.session.state.combat?.effects).toMatchObject([{ kind: 'enfeebled', targetTokenId: t.token('Goblin') }]);
    t.queue.push(18, 18, 1);
    expect(t.attack('Goblin', 'scimitar')).toMatchObject({ mode: 'disadvantage', disadvantage: ['Ray of Enfeeblement (Sacerdote)'] });
    expect(t.session.state.combat?.effects).toEqual([]);
    expect(t.valid()).toBe(true);
  });
});

describe("HostSession: Hunter's Mark (note 0142)", () => {
  it('the caster gets the reminder to find the marked target', () => {
    const t = table();
    t.monsterCast('Sacerdote', 'hunters_mark');
    expect(applied(t.effect(GM, [t.token('Goblin')]))).toBe(true);
    expect(t.session.state.tokens[t.token('Goblin')]?.spellEffects[0]?.effects).toEqual([{ type: 'target_damage', dice: '1d6', damageType: 'force' }]);
    expect(t.session.state.tokens[t.token('Sacerdote')]?.spellEffects[0]?.effects.map((e) => e.type === 'advantage' && e.target)).toEqual(['skill.perception', 'skill.survival']);
    // A marca passa para outro alvo: o lembrete continua em quem conjurou.
    t.monsterCast('Sacerdote', 'hunters_mark');
    t.effect(GM, [t.token('Zumbi')]);
    expect(t.session.state.tokens[t.token('Goblin')]?.spellEffects).toEqual([]);
    expect(t.session.state.tokens[t.token('Sacerdote')]?.spellEffects).toHaveLength(1);
    expect(t.valid()).toBe(true);
  });
});

describe('HostSession: class spell source preferences',()=>{
  it('validates owner, class eligibility and stale requests; logs the class used',()=>{
    const t=table();
    const {session,elara}=t;
    const set=(who:string,classId:string|null,expectedClassId:string|null,spellId='fire_bolt')=>session.handle(who,{kind:'spell.class_source',data:{characterId:elara,spellId,classId,expectedClassId}});
    const stranger={playerId:randomUUID(),displayName:'Outro'};
    session.connect(stranger);
    expect(applied(set(stranger.playerId,'wizard',null))).toBe(false);
    expect(applied(set(ANA.playerId,'cleric',null))).toBe(false);
    expect(applied(set(ANA.playerId,'wizard',null,'shield'))).toBe(false);
    expect(applied(set(ANA.playerId,'wizard',null))).toBe(true);
    expect(t.character(elara).spellClassSources).toEqual({fire_bolt:'wizard'});
    expect(applied(set(ANA.playerId,null,null))).toBe(false);
    expect(applied(session.handle(ANA.playerId,{kind:'spell.cast',data:{characterId:elara,spellId:'fire_bolt',using:'free',classId:'cleric'}}))).toBe(false);
    expect(applied(session.handle(ANA.playerId,{kind:'spell.cast',data:{characterId:elara,spellId:'fire_bolt',using:'free',classId:'wizard',ability:'wis'}}))).toBe(false);
    expect(applied(session.handle(ANA.playerId,{kind:'spell.cast',data:{characterId:elara,spellId:'fire_bolt',using:'free'}}))).toBe(true);
    expect(t.last('spell_cast')).toMatchObject({spellId:'fire_bolt',classId:'wizard',effect:{ability:'int'}});
    expect(applied(set(ANA.playerId,null,'wizard'))).toBe(true);
    expect(t.character(elara).spellClassSources).toEqual({});
    expect(t.valid()).toBe(true);
  });
});
