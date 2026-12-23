import { randomUUID } from 'node:crypto';
import { type Creature, loadSrdCompendium } from 'rules-engine';
import { CharacterSchema, SpellSchema } from 'rules-engine/schemas';
import { describe, expect, it } from 'vitest';
import wizard from '../../../packages/rules-engine/tests/fixtures/elf-wizard-7.json';
import { type ChatEntry, type Intent, type SessionCharacter, SessionStateSchema } from '../../shared/protocol';
import { checkProgram } from '../../shared/fixtures/studio-counter';
import { characterSheet } from '../character-sheet';
import { compileStudioSpell } from '../compendium-studio/automation';
import { interruptProgram } from '../compendium-studio/fixtures/reactions';
import { redactEntry } from './visibility';
import { damageReactionOpen } from './damage-events';
import { HostSession, type IntentOutcome } from './executor';

/**
 * Counterspell, Hellfire Spellcasting e Reflective Carapace (nota 0138). A
 * Ana controla a Elara, o mago de referência (com Counterspell, Fireball e
 * Magic Missile); os monstros são do mestre. Uma célula = 5 ft.
 */

const compendium = loadSrdCompendium();
const GM = { playerId: randomUUID(), displayName: 'Mestre' };
const ANA = { playerId: randomUUID(), displayName: 'Ana' };

const applied = (o: IntentOutcome): boolean => o.result.status === 'applied';
const reason = (o: IntentOutcome): string | undefined => (o.result.status === 'rejected' ? o.result.message : undefined);

type Fixture = { character: { baseScores: SessionCharacter['baseScores']; steps: unknown } };
type CastData = Extract<Intent, { kind: 'spell.cast' }>['data'];

const cell = (x: number, y: number) => ({ x: x * 100, y: y * 100 });

function table(importedCounter: boolean | 'check' = false, grantRebuke = false, reflector?: Creature) {
  const original = compendium.spells.find(s => s.id === 'counterspell');
  const content = importedCounter && original
    ? { ...compendium, spells: [...compendium.spells, compileStudioSpell(SpellSchema.parse({
      ...original, id: 'homebrew_cst_mute', name: 'Mute', range: '60 ft', castingTime: '1 reaction (when casting is observed)',
    }), 'mute', (importedCounter === 'check' ? checkProgram : interruptProgram)('mute', 'Mute'), {}).spell] }
    : compendium;
  const queue: number[] = [];
  const session = new HostSession({ id: randomUUID(), name: 'Mesa' }, GM, {
    // Sem nada na fila, o dado rola 1 (a salvaguarda falha).
    rng: { roll: (sides) => Math.min(sides, queue.shift() ?? 1) },
    now: () => 1763769600000,
    newId: randomUUID,
    monsterExists: (id) => id === reflector?.id || compendium.creatures.some((c) => c.id === id),
    assetExists: () => false,
    pruneSteps: (s) => s,
    itemProblems: () => [],
    characterSheet: (c) => characterSheet(c, content).sheet ?? undefined,
    monsterHpMax: (id) => id === reflector?.id ? reflector.hp.average : compendium.creatures.find((c) => c.id === id)?.hp.average,
    creature: (id) => id === reflector?.id ? reflector : compendium.creatures.find((c) => c.id === id),
    item: (id) => compendium.items.find((x) => x.id === id),
    spell: (id) => content.spells.find((s) => s.id === id),
  });
  session.connect(ANA);
  session.handle(GM.playerId, { kind: 'map.create', data: { name: 'Mesa', width: 40, height: 40 } });
  const mapId = Object.keys(session.state.maps)[0] ?? '';
  session.handle(ANA.playerId, { kind: 'character.create', data: { name: 'Elara' } });
  const id = Object.keys(session.state.characters)[0] ?? '';
  const fixture = (importedCounter ? JSON.parse(JSON.stringify(wizard).replaceAll('"counterspell"', '"homebrew_cst_mute"')) : wizard) as Fixture;
  session.handle(ANA.playerId, { kind: 'character.update', data: { characterId: id, baseScores: fixture.character.baseScores ?? undefined, steps: CharacterSchema.shape.steps.parse(fixture.character.steps) } });
  if (grantRebuke) session.handle(GM.playerId, { kind: 'adjustment.add', data: { characterId: id, name: 'Rebuke', effects: [{ type: 'grant_spell', spellId: 'hellish_rebuke', ability: 'int', uses: 'slot' }] } });
  session.handle(GM.playerId, { kind: 'token.create', data: { mapId, name: 'Elara', position: cell(5, 5), size: 'medium', characterId: id, ownerIds: [ANA.playerId] } });
  const token = (name: string) => Object.values(session.state.tokens).find((t) => t.name === name)?.id ?? '';
  const place = (name: string, monsterId: string, x: number, y: number) => {
    session.handle(GM.playerId, { kind: 'token.create', data: { mapId, name, position: cell(x, y), size: 'medium', monsterId } });
    return token(name);
  };
  const character = (): SessionCharacter => session.state.characters[id] as SessionCharacter;
  const last = <K extends ChatEntry['kind']>(kind: K) => session.state.chat.findLast((e): e is Extract<ChatEntry, { kind: K }> => e.kind === kind);
  const cast = (spellId: string, extra: Partial<CastData> = {}) => session.handle(ANA.playerId, { kind: 'spell.cast', data: { characterId: id, spellId, using: { slot: { level: 3 } }, ...extra } });
  const monsterCast = (tokenId: string, spellId: string, extra: Partial<Extract<Intent, { kind: 'monster.cast' }>['data']> = {}) => {
    const outcome = session.handle(GM.playerId, { kind: 'monster.cast', data: { tokenId, spellId, ...extra } });
    return { outcome, entryId: last('spell_cast')?.id ?? '' };
  };
  const effect = (entryId: string, targets: string[], as = GM.playerId) => session.handle(as, { kind: 'spell.effect', data: { entryId, part: 0, targetTokenIds: targets } });
  const react = (tokenId: string, entryId: string) => session.handle(GM.playerId, { kind: 'monster.react', data: { tokenId, actionId: 'protective_magic', entryId } });
  const spent3 = () => character().spellSlotsSpent.byLevel['3'] ?? 0;
  const valid = () => SessionStateSchema.safeParse(session.state).success;
  return { session, queue, id, token, place, character, last, cast, monsterCast, effect, react, spent3, valid };
}

function checkTable() {
  const t = table('check');
  const owner = randomUUID();
  t.session.connect({ playerId: owner, displayName: 'Bia' });
  t.session.handle(owner, { kind: 'character.create', data: { name: 'Bia' } });
  const other = Object.values(t.session.state.characters).find(c => c.name === 'Bia')?.id ?? '';
  const { character } = wizard as Fixture;
  t.session.handle(owner, { kind: 'character.update', data: { characterId: other, baseScores: character.baseScores ?? undefined, steps: CharacterSchema.shape.steps.parse(character.steps) } });
  t.session.handle(GM.playerId, { kind: 'token.create', data: { mapId: t.session.state.activeMapId ?? '', name: 'Bia',
    position: cell(9, 5), size: 'medium', characterId: other, ownerIds: [owner] } });
  const start = () => t.session.handle(GM.playerId, { kind: 'combat.start', data: { tokenIds: [t.token('Elara'), t.token('Bia')] } });
  const original = (spellId: string, level: number) => {
    const outcome = t.session.handle(owner, { kind: 'spell.cast', data: { characterId: other, spellId, using: { slot: { level } } } });
    expect(applied(outcome)).toBe(true);
    return t.last('spell_cast')?.id ?? '';
  };
  const interrupt = (entryId: string, level = 3) => t.cast('homebrew_cst_mute', { counter: { entryId }, using: { slot: { level } } });
  return { ...t, start, original, interrupt, owner, other: () => t.session.state.characters[other] };
}

describe('HostSession: Studio spellcasting ability interruption', () => {
  it('compares the actual levels of both casts, cancels on equality and leaves both slots spent', () => {
    const t = checkTable();
    expect(applied(t.start())).toBe(true);
    const entryId = t.original('haste', 4);
    expect(t.other()?.concentration?.spellId).toBe('haste');
    t.queue.push(12);
    expect(applied(t.interrupt(entryId, 4))).toBe(true);
    expect(t.queue).toEqual([12]);
    expect(t.last('spell_cast')?.counter).toEqual({ kind: 'automatic', targetLevel: 4, entryId });
    expect(t.last('spell_countered')).toMatchObject({ entryOf: entryId, counterCastId: t.last('spell_cast')?.id });
    expect(t.last('save_roll')).toBeUndefined();
    expect(t.other()?.concentration).toBeNull();
    expect(t.other()?.spellSlotsSpent.byLevel['4']).toBe(1);
    expect(t.character().spellSlotsSpent.byLevel['4']).toBe(1);
    expect(t.session.state.combat?.usedReactions).toHaveLength(1);
    expect(t.valid()).toBe(true);
  });

  it.each([1, 20])('uses the interrupter’s casting ability on a higher-level spell (d20 = %i)', die => {
    const t = checkTable();
    const entryId = t.original('magic_missile', 4);
    expect(t.last('spell_cast')).toMatchObject({ level: 1, castLevel: 4 });
    t.queue.push(die);
    expect(applied(t.interrupt(entryId))).toBe(true);
    const check = t.last('spell_cast')?.counter;
    expect(check).toMatchObject({ kind: 'ability_check', entryId, targetLevel: 4, ability: 'int', dc: 14, dice: [die], success: die === 20 });
    expect(t.last('save_roll')).toBeUndefined();
    expect(t.last('spell_countered') !== undefined).toBe(die === 20);
    expect(t.other()?.spellSlotsSpent.byLevel['4']).toBe(1);
    expect(applied(t.interrupt(entryId))).toBe(false);
    expect(t.spent3()).toBe(1);
    expect(applied(t.effect(entryId, [t.token('Elara')], t.owner))).toBe(die === 1);
    expect(t.valid()).toBe(true);
  });

  it('consumes transferred advantage only on a check and keeps the reaction marked', () => {
    const t = checkTable();
    expect(applied(t.start())).toBe(true);
    const combat = t.session.state.combat;
    if (!combat) throw new Error('Missing combat');
    const token = t.token('Elara');
    combat.effects.push({ kind: 'roll_advantage', id: randomUUID(), sourceTokenId: token, targetTokenId: token,
      until: { at: 'turn_start', tokenId: token, round: 10 } });
    const entryId = t.original('magic_missile', 4);
    t.queue.push(1, 19);
    expect(applied(t.interrupt(entryId))).toBe(true);
    expect(t.last('spell_cast')?.counter).toMatchObject({ kind: 'ability_check', mode: 'advantage', natural: 19, success: true });
    expect(t.session.state.combat?.effects).toEqual([]);
    expect(t.session.state.combat?.usedReactions).toHaveLength(1);
    expect(t.valid()).toBe(true);
  });

  it('requires a visible unresolved cast and rejects a counter against the resolved reaction', () => {
    const t = checkTable();
    const mage = t.place('Mago', 'mage', 10, 5);
    const entryId = t.monsterCast(mage, 'fireball').entryId;
    expect(applied(t.cast('homebrew_cst_mute'))).toBe(false);
    t.session.handle(GM.playerId, { kind: 'token.hidden', data: { tokenId: mage, hidden: true } });
    expect(applied(t.interrupt(entryId))).toBe(false);
    expect(t.spent3()).toBe(0);
    t.session.handle(GM.playerId, { kind: 'token.hidden', data: { tokenId: mage, hidden: false } });
    expect(applied(t.interrupt(entryId))).toBe(true);
    expect(t.last('spell_cast')?.counter).toMatchObject({ kind: 'ability_check', targetLevel: 4, dc: 14 });
    expect(applied(t.react(mage, t.last('spell_cast')?.id ?? ''))).toBe(false);
    expect(t.valid()).toBe(true);
  });
});

describe('HostSession: Counterspell by a character (note 0138)', () => {
  it('refuses a hidden caster before spending a slot or reaction on a Studio interrupt', () => {
    const t = table(true);
    const mage = t.place('Mago', 'mage', 10, 5);
    const entryId = t.monsterCast(mage, 'fireball').entryId;
    t.session.handle(GM.playerId, { kind: 'token.hidden', data: { tokenId: mage, hidden: true } });
    const before = t.session.state;
    expect(applied(t.cast('homebrew_cst_mute', { counter: { entryId } }))).toBe(false);
    expect(t.session.state).toEqual(before);
    expect(t.spent3()).toBe(0);
    t.session.handle(GM.playerId, { kind: 'token.hidden', data: { tokenId: mage, hidden: false } });
    expect(applied(t.cast('homebrew_cst_mute', { counter: { entryId } }))).toBe(true);
    expect(applied(t.cast('homebrew_cst_mute', { counter: { entryId } }))).toBe(false);
    expect(t.spent3()).toBe(1);
  });

  it('dispatches an imported 2024 Counterspell by capability and requires a trigger', () => {
    const t = table(true);
    const mage = t.place('Mago', 'mage', 15, 5);
    expect(reason(t.cast('homebrew_cst_mute'))).toBe('Escolha a magia a interromper');
    expect(t.spent3()).toBe(0);
    const fireball = t.monsterCast(mage, 'fireball').entryId;
    expect(applied(t.cast('homebrew_cst_mute', { counter: { entryId: fireball } }))).toBe(true);
    expect(t.last('spell_countered')).toMatchObject({ entryOf: fireball });
    expect(t.spent3()).toBe(1);
    expect(t.valid()).toBe(true);
  });

  it("the wizard counters the mage's Fireball: the CON save fails and the spell has no effect", () => {
    const t = table();
    const mage = t.place('Mago', 'mage', 15, 5);
    const goblin = t.place('Goblin', 'goblin_warrior', 6, 5);
    const fireball = t.monsterCast(mage, 'fireball').entryId;
    expect(applied(t.cast('counterspell', { counter: { entryId: fireball } }))).toBe(true);
    // O Counterspell gasta o espaço e anota contra o quê.
    expect(t.spent3()).toBe(1);
    expect(t.last('spell_cast')).toMatchObject({ spellName: 'Counterspell', notes: expect.arrayContaining(['Contra Fireball (Mago)']) as unknown });
    expect(t.last('save_roll')).toMatchObject({ label: 'Counterspell: Fireball', ability: 'con', failure: { counter: { entryId: fireball, by: 'Elara' } } });
    expect(t.last('spell_countered')).toMatchObject({ entryOf: fireball, casterName: 'Mago', spellName: 'Fireball', by: 'Elara' });
    expect(reason(t.effect(fireball, [goblin]))).toBe('A magia foi anulada pelo Counterspell');
    // Os usos do monstro não são espaços: o uso do Fireball fica gasto.
    expect(t.session.state.tokens[mage]?.uses.spent).toMatchObject({ spell_fireball: 1 });
    expect(t.valid()).toBe(true);
  });

  it('on a successful save the spell goes on; the Counterspell slot stays spent', () => {
    const t = table();
    const mage = t.place('Mago', 'mage', 15, 5);
    const goblin = t.place('Goblin', 'goblin_warrior', 6, 5);
    const fireball = t.monsterCast(mage, 'fireball').entryId;
    t.queue.push(20);
    expect(applied(t.cast('counterspell', { counter: { entryId: fireball } }))).toBe(true);
    expect(t.last('spell_countered')).toBeUndefined();
    expect(t.spent3()).toBe(1);
    expect(applied(t.effect(fireball, [goblin]))).toBe(true);
  });

  it('refuses out of range, own spells, spells that already had an effect, and a second Reaction in combat', () => {
    const t = table();
    const far = t.place('Longe', 'mage', 25, 5);
    const goblin = t.place('Goblin', 'goblin_warrior', 6, 5);
    // 20 células = 100 ft.
    const fromFar = t.monsterCast(far, 'fireball').entryId;
    expect(reason(t.cast('counterspell', { counter: { entryId: fromFar } }))).toBe('Longe está a mais de 60 ft');
    expect(t.spent3()).toBe(0);
    t.cast('fireball');
    const own = t.last('spell_cast')?.id ?? '';
    expect(reason(t.cast('counterspell', { counter: { entryId: own } }))).toBe('Não dá para anular a própria magia');
    expect(reason(t.cast('fireball', { counter: { entryId: own } }))).toBe('Só o Counterspell anula uma magia');

    const near = t.place('Perto', 'mage', 10, 5);
    const used = t.monsterCast(near, 'fireball').entryId;
    t.effect(used, [goblin]);
    expect(reason(t.cast('counterspell', { counter: { entryId: used } }))).toBe('Fireball já teve efeito: tarde para o Counterspell');

    t.session.handle(GM.playerId, { kind: 'combat.start', data: { tokenIds: [t.token('Elara'), near] } });
    const first = t.monsterCast(near, 'fireball').entryId;
    t.queue.push(20);
    expect(applied(t.cast('counterspell', { counter: { entryId: first }, using: { slot: { level: 4 } } }))).toBe(true);
    const second = t.monsterCast(near, 'cone_of_cold').entryId;
    expect(reason(t.cast('counterspell', { counter: { entryId: second }, using: { slot: { level: 4 } } }))).toBe('Elara já usou a Reação: ela volta no início do próximo turno');
    expect(t.valid()).toBe(true);
  });
});

describe('HostSession: Counterspell by a monster (Protective Magic, note 0138)', () => {
  it("the mage counters Elara's Fireball with the block's DC: the slot is not spent", () => {
    const t = table();
    const mage = t.place('Mago', 'mage', 15, 5);
    expect(applied(t.cast('fireball'))).toBe(true);
    const fireball = t.last('spell_cast')?.id ?? '';
    expect(t.spent3()).toBe(1);
    expect(applied(t.react(mage, fireball))).toBe(true);
    expect(t.last('monster_reaction')).toMatchObject({ actionName: 'Protective Magic', notes: ['Counterspell contra Fireball (Elara)', 'Fora do combate: confiram se a Reação já foi usada nesta rodada'] });
    expect(t.last('save_roll')).toMatchObject({ dc: 14, ability: 'con' });
    expect(t.last('spell_countered')).toMatchObject({ entryOf: fireball, by: 'Mago', notes: ['O espaço de 3º círculo não é gasto'] });
    expect(t.spent3()).toBe(0);
    // A Protective Magic do mago é 3/dia.
    expect(t.session.state.tokens[mage]?.uses.spent).toMatchObject({ protective_magic: 1 });
    expect(t.valid()).toBe(true);
  });

  it('a countered spell with Concentration ends it', () => {
    const t = table();
    const mage = t.place('Mago', 'mage', 15, 5);
    t.cast('haste');
    const haste = t.last('spell_cast')?.id ?? '';
    expect(t.character().concentration?.spellId).toBe('haste');
    t.react(mage, haste);
    expect(t.character().concentration).toBeNull();
    expect(t.last('concentration')).toMatchObject({ event: 'ended', reason: 'countered' });
  });

  it("with Legendary Resistance the failure waits for the GM; the spell can't be used meanwhile", () => {
    const t = table();
    const lich = t.place('Lich', 'lich', 15, 5);
    const archmage = t.place('Arquimago', 'archmage', 12, 5);
    const goblin = t.place('Goblin', 'goblin_warrior', 6, 5);
    const fireball = t.monsterCast(lich, 'fireball').entryId;
    expect(applied(t.react(archmage, fireball))).toBe(true);
    const pending = Object.values(t.session.state.pendingSaves)[0];
    expect(pending).toMatchObject({ counter: { entryId: fireball, by: 'Arquimago' } });
    expect(reason(t.effect(fireball, [goblin]))).toBe('Aguardando a salvaguarda do Counterspell');
    t.session.handle(GM.playerId, { kind: 'save.resolve', data: { pendingId: pending?.id ?? '', useResistance: false } });
    expect(t.last('spell_countered')).toMatchObject({ entryOf: fireball, by: 'Arquimago' });
    expect(reason(t.react(archmage, fireball))).toBe('A magia foi anulada pelo Counterspell');
  });
});

describe('HostSession: Hellfire Spellcasting (note 0138)', () => {
  it('casts two spells with one recharge, at most one of them swapped', () => {
    const t = table();
    const fiend = t.place('Pit Fiend', 'pit_fiend', 15, 5);
    const action = { actionId: 'hellfire_spellcasting' };
    expect(reason(t.monsterCast(fiend, 'hold_monster', { ...action, extraSpellIds: ['wall_of_fire'] }).outcome)).toBe('Só uma das magias pode ser trocada');
    expect(reason(t.monsterCast(fiend, 'fireball', { ...action, extraSpellIds: ['fireball', 'fireball'] }).outcome)).toBe('Esta ação conjura até 2 magias');
    expect(reason(t.monsterCast(fiend, 'fireball', { extraSpellIds: ['fireball'] }).outcome)).toBe('Só uma ação conjura mais de uma magia');
    expect(applied(t.monsterCast(fiend, 'fireball', { ...action, extraSpellIds: ['hold_monster'] }).outcome)).toBe(true);
    const casts = t.session.state.chat.filter((e) => e.kind === 'spell_cast');
    expect(casts).toMatchObject([
      { spellName: 'Fireball', effect: { saveDc: 21 }, notes: ['Por Hellfire Spellcasting (1ª de 2)', 'Conjurada em círculo maior (5º)'] },
      { spellName: 'Hold Monster', effect: { saveDc: 21 }, notes: ['Por Hellfire Spellcasting (2ª de 2)', 'Conjurada em círculo maior (7º)'] },
    ]);
    expect(t.session.state.tokens[fiend]?.concentration?.spellId).toBe('hold_monster');
    // A recarga foi gasta uma vez só.
    expect(reason(t.monsterCast(fiend, 'fireball', action).outcome)).toBeDefined();
    expect(t.valid()).toBe(true);
  });
});

describe('HostSession: Reflective Carapace on Magic Missile (note 0138)', () => {
  it('uses the configured reflection die once even with a different creature and trait name', () => {
    const original = compendium.creatures.find(c => c.id === 'tarrasque');
    if (!original) throw new Error('Criatura ausente');
    const reflector: Creature = { ...original, id: 'glass_guardian', name: 'Glass Guardian',
      traits: original.traits.map(trait => ({
        ...trait,
        name: 'Glass Ward',
        effects: trait.effects.map(effect => effect.type === 'spell_reflection' ? { ...effect, die: 8, reflectOn: 8 } : effect),
      })),
    };
    const t = table(false, false, reflector);
    const guardian = t.place('Guardian', reflector.id, 8, 5);
    expect(applied(t.cast('magic_missile', { using: { slot: { level: 1 } } }))).toBe(true);
    t.queue.push(8, 1, 2, 3);
    expect(applied(t.effect(t.last('spell_cast')?.id ?? '', [guardian, guardian, guardian], ANA.playerId))).toBe(true);
    const results = t.last('spell_damage')?.results ?? [];
    expect(results.flatMap(r => r.reflectionDie ?? [])).toEqual([{ sides: 8, value: 8 }]);
    expect(results.filter(r => r.duplicateDamage)).toHaveLength(3);
    expect(results.filter(r => r.targetName === 'Elara').map(r => r.total)).toEqual([2, 3, 4]);
  });

  it('the darts do nothing to the tarrasque; on a 6 they hit the caster', () => {
    const t = table();
    const tarrasque = t.place('Tarrasque', 'tarrasque', 15, 5);
    t.cast('magic_missile', { using: { slot: { level: 1 } } });
    const first = t.last('spell_cast')?.id ?? '';
    // O d6 do traço (3), e os três projéteis (1d4+1 cada).
    t.queue.push(3);
    expect(applied(t.effect(first, [tarrasque, tarrasque, tarrasque], ANA.playerId))).toBe(true);
    const missed = t.last('spell_damage');
    expect(missed?.results.map((r) => [r.targetName, r.total])).toEqual([['Tarrasque', 0], ['Tarrasque', 0], ['Tarrasque', 0]]);
    expect(missed?.results[0]?.defenses).toEqual(['Reflective Carapace: d6 = 3, sem efeito']);
    expect(missed?.results.flatMap(r => r.reflectionDie ?? [])).toEqual([{ sides: 6, value: 3 }]);
    expect(Object.values(t.session.state.proposals)).toEqual([]);

    t.cast('magic_missile', { using: { slot: { level: 1 } } });
    const second = t.last('spell_cast')?.id ?? '';
    t.queue.push(6);
    t.effect(second, [tarrasque], ANA.playerId);
    const back = t.last('spell_damage');
    expect(back?.results.map((r) => r.targetName)).toEqual(['Tarrasque', 'Elara']);
    expect(back?.results[0]).toMatchObject({ reflectionDie: { sides: 6, value: 6 }, duplicateDamage: true });
    expect(back?.results[1]).toMatchObject({ defenses: ['Refletido por Tarrasque'], total: 2 });
    expect(back?.results[1]).not.toHaveProperty('reflectionDie');
    expect(Object.values(t.session.state.proposals)).toHaveLength(1);
    expect(t.valid()).toBe(true);
  });
});

describe('P7.7b: confirmed damage retaliation', () => {
  it('binds Hellish Rebuke to the responsible creature and spends its slot once', () => {
    const t = table(false, true);
    const mage = t.place('Mago', 'mage', 10, 5);
    const fireball = t.monsterCast(mage, 'fireball').entryId;
    expect(applied(t.effect(fireball, [t.token('Elara')]))).toBe(true);
    const proposal = Object.values(t.session.state.proposals)[0];
    if (!proposal) throw new Error('Expected damage proposal');
    expect(applied(t.session.handle(GM.playerId, { kind: 'damage.apply', data: { proposalId: proposal.id, amount: 1 } }))).toBe(true);
    const event = t.last('damage_applied');
    if (!event) throw new Error('Expected confirmed damage event');
    expect(event.damageSource).toMatchObject({ tokenId: mage });
    expect(redactEntry(event, { role: 'player', playerId: ANA.playerId }, t.session.state.tokens)).not.toHaveProperty('damageSource');
    expect(damageReactionOpen(t.session.state, event)).toBe(true);
    expect(applied(t.cast('hellish_rebuke', { using: { slot: { level: 1 } }, trigger: { entryId: event.id } }))).toBe(true);
    expect(t.last('save_roll')).toMatchObject({ ability: 'dex', results: [expect.objectContaining({ targetTokenId: mage })] });
    expect(t.character().spellSlotsSpent.byLevel['1']).toBe(1);
    expect(damageReactionOpen(t.session.state, event)).toBe(false);
    expect(applied(t.cast('hellish_rebuke', { using: { slot: { level: 1 } }, trigger: { entryId: event.id } }))).toBe(false);
    expect(t.character().spellSlotsSpent.byLevel['1']).toBe(1);
    expect(t.valid()).toBe(true);
  });
  it('rejects unconfirmed or missing damage without spending a slot', () => {
    const t = table(false, true);
    const mage = t.place('Mago', 'mage', 10, 5);
    const fireball = t.monsterCast(mage, 'fireball').entryId;
    expect(applied(t.cast('hellish_rebuke', { using: { slot: { level: 1 } }, trigger: { entryId: fireball } }))).toBe(false);
    expect(applied(t.cast('hellish_rebuke', { using: { slot: { level: 1 } } }))).toBe(false);
    expect(t.character().spellSlotsSpent.byLevel['1'] ?? 0).toBe(0);
  });
});
