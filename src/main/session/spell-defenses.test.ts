import { randomUUID } from 'node:crypto';
import { type Creature, loadSrdCompendium } from 'rules-engine';
import { CharacterSchema, SpellSchema, type Spell } from 'rules-engine/schemas';
import { describe, expect, it } from 'vitest';
import wizard from '../../../packages/rules-engine/tests/fixtures/elf-wizard-7.json';
import { type ChatEntry, type Intent, type SessionCharacter, SessionStateSchema } from '../../shared/protocol';
import { characterSheet } from '../character-sheet';
import { compileStudioSpell } from '../compendium-studio/automation';
import { rerollProgram } from '../../shared/fixtures/studio-reroll';
import { elementalProgram } from '../../shared/fixtures/studio-elements';
import { guardProgram } from '../compendium-studio/fixtures/reactions';
import { HostSession, type IntentOutcome } from './executor';

/**
 * Reações e defesas de magia (nota 0141): a Ana controla a Elara e a Bia o
 * Mago, os dois com a ficha do mago de referência (Shield, Mirror Image,
 * Magic Missile). O "Guardião" do mestre é o Priest do SRD com Sanctuary;
 * o Goblin ataca.
 */

const compendium = loadSrdCompendium();
const GM = { playerId: randomUUID(), displayName: 'Mestre' };
const ANA = { playerId: randomUUID(), displayName: 'Ana' };
const BIA = { playerId: randomUUID(), displayName: 'Bia' };

const applied = (o: IntentOutcome): boolean => o.result.status === 'applied';
const reason = (o: IntentOutcome): string | undefined => (o.result.status === 'rejected' ? o.result.message : undefined);

type Fixture = { character: { baseScores: SessionCharacter['baseScores']; steps: unknown } };
type CastData = Extract<Intent, { kind: 'spell.cast' }>['data'];
type Attack = Extract<ChatEntry, { kind: 'attack_roll' }>;

const priest = compendium.creatures.find((c) => c.id === 'priest') as Creature;
const guardian: Creature = {
  ...priest,
  id: 'guardian',
  name: 'Guardião',
  actions: priest.actions.map((a) => (a.kind === 'spellcasting' ? { ...a, spells: [...a.spells, { spellId: 'sanctuary', uses: 'at_will' as const }] } : a)),
};
const creature = (id: string) => (id === 'guardian' ? guardian : compendium.creatures.find((c) => c.id === id));

const cell = (x: number, y: number) => ({ x: x * 100, y: y * 100 });

function table(guardBonus?: number, extra: Spell[] = []) {
  const base = compendium.spells.find(s => s.id === 'shield');
  const guard = base && guardBonus ? compileStudioSpell({ ...base, name: 'Aegis', id: 'homebrew_cst_guard',
    castingTime: '1 reaction', duration: '1 round', resolution: [], range: 'Self' },
  'guard', guardProgram('guard', 'Aegis', ['magic_missile'], guardBonus), {}).spell : undefined;
  const content = { ...compendium, spells: [...compendium.spells, ...extra, ...(guard ? [guard] : [])] };
  const queue: number[] = [];
  const session = new HostSession({ id: randomUUID(), name: 'Mesa' }, GM, {
    rng: { roll: (sides) => Math.min(sides, queue.shift() ?? 1) },
    now: () => 1763769600000,
    newId: randomUUID,
    monsterExists: (id) => creature(id) !== undefined,
    assetExists: () => false,
    pruneSteps: (s) => s,
    itemProblems: () => [],
    characterSheet: (c) => characterSheet(c, content).sheet ?? undefined,
    monsterHpMax: (id) => creature(id)?.hp.average,
    creature,
    item: (id) => compendium.items.find((x) => x.id === id),
    spell: (id) => content.spells.find((s) => s.id === id),
  });
  session.connect(ANA);
  session.connect(BIA);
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
  if (guard) session.handle(GM.playerId, { kind: 'adjustment.add', data: {
    characterId: elara, name: guard.name, effects: [{ type: 'grant_spell', spellId: guard.id, ability: 'int', uses: 'slot' }],
  } });
  const mage = create(BIA, 'Mago', 8);
  const place = (name: string, monsterId: string, x: number) => session.handle(GM.playerId, { kind: 'token.create', data: { mapId, name, position: cell(x, 5), size: 'medium', monsterId } });
  place('Goblin', 'goblin_warrior', 6);
  place('Guardião', 'guardian', 4);
  const token = (name: string) => Object.values(session.state.tokens).find((t) => t.name === name)?.id ?? '';
  const character = (id: string): SessionCharacter => session.state.characters[id] as SessionCharacter;
  const last = <K extends ChatEntry['kind']>(kind: K) => session.state.chat.findLast((e): e is Extract<ChatEntry, { kind: K }> => e.kind === kind);
  const ac = (id: string) => characterSheet(character(id), content).sheet?.ac.total ?? 0;
  const goblinAttack = (target = token('Elara')): Attack | undefined => {
    session.handle(GM.playerId, { kind: 'attack.make', data: { attacker: { tokenId: token('Goblin'), actionId: 'scimitar' }, targetTokenId: target, visibility: 'public' } });
    return last('attack_roll');
  };
  const cast = (as: typeof ANA, characterId: string, spellId: string, using: CastData['using'], extra: Partial<CastData> = {}) => session.handle(as.playerId, { kind: 'spell.cast', data: { characterId, spellId, using, ...extra } });
  const effect = (as: typeof ANA, targets: string[]) => session.handle(as.playerId, { kind: 'spell.effect', data: { entryId: last('spell_cast')?.id ?? '', part: 0, targetTokenIds: targets } });
  const valid = () => SessionStateSchema.safeParse(session.state).success;
  return { session, queue, elara, mage, token, character, last, ac, goblinAttack, cast, effect, valid };
}

function rerollTable() {
  const base = SpellSchema.parse({ id: 'homebrew_cst_shift', name: 'Signal Shift', level: 1, school: 'enchantment', range: '60 ft',
    castingTime: '1 reaction', duration: 'Instantaneous', components: { verbal: true, somatic: false }, description: 'Shift.' });
  const shift = compileStudioSpell(base, 'shift', rerollProgram('shift', base.name), {}).spell;
  const t = table(undefined, [shift]);
  for (const characterId of [t.elara, t.mage]) expect(applied(t.session.handle(GM.playerId, { kind: 'adjustment.add', data: {
    characterId, name: shift.name, effects: [{ type: 'grant_spell', spellId: shift.id, ability: 'int', uses: 'slot' }],
  } }))).toBe(true);
  const caster = t.token('Elara');
  const goblin = t.token('Goblin');
  const mage = t.token('Mago');
  expect(applied(t.session.handle(GM.playerId, { kind: 'combat.start', data: { tokenIds: [caster, goblin, mage] } }))).toBe(true);
  const react = (entryId: string, extra: Omit<NonNullable<CastData['interruptRoll']>, 'entryId'> = {}, who = ANA) =>
    t.cast(who, who === BIA ? t.mage : t.elara, shift.id, { slot: { level: 1 } }, { interruptRoll: { entryId, ...extra } });
  const check = () => {
    expect(applied(t.session.handle(ANA.playerId, { kind: 'roll.d20', data: {
      characterId: t.elara, target: { kind: 'skill', skill: 'arcana' }, visibility: 'public',
    } }))).toBe(true);
    return t.last('d20_roll');
  };
  const saved = () => {
    t.queue.push(6, 18, 19);
    expect(applied(t.session.handle(GM.playerId, { kind: 'save.force', data: {
      source: { custom: { name: 'Spark', ability: 'dex', dc: 12, damage: [{ dice: '1d6', type: 'fire' }], onSuccess: 'half' } },
      targetTokenIds: [goblin, mage], visibility: 'public',
    } }))).toBe(true);
    return t.last('save_roll');
  };
  return { ...t, caster, goblin, mageToken: mage, react, check, saved };
}

describe('HostSession: Studio roll interruption', () => {
  it('keeps the lower natural d20, withdraws a critical hit and consumes advantage exactly once', () => {
    const t = rerollTable();
    t.queue.push(20, 3, 3);
    const hit = t.goblinAttack();
    expect(hit?.critical).toBe(true);
    const id = hit?.id ?? '';
    expect(applied(t.react(id, { beneficiaryId: t.goblin }))).toBe(false);
    expect(t.character(t.elara).spellSlotsSpent.byLevel['1']).toBeUndefined();
    t.queue.push(1);
    expect(applied(t.react(id, { beneficiaryId: t.caster }))).toBe(true);
    expect(t.last('roll_reaction')).toMatchObject({ value: -19, after: (hit?.modifier ?? 0) + 1, rolled: [1] });
    expect(t.session.state.proposals[hit?.damage?.proposalId ?? '']).toBeUndefined();
    expect(applied(t.react(id, {}, BIA))).toBe(false);
    expect(t.character(t.elara).spellSlotsSpent.byLevel['1']).toBe(1);
    expect(t.valid()).toBe(true);
    t.queue.push(4, 19);
    expect(t.check()).toMatchObject({ mode: 'advantage', natural: 19 });
    expect(t.check()?.mode).toBe('normal');
    expect(t.valid()).toBe(true);
  });

  it('keeps the original damage die and flat modifier when a critical becomes a normal hit', () => {
    const t = rerollTable();
    t.queue.push(20, 4, 2, 17);
    const hit = t.goblinAttack();
    expect(applied(t.react(hit?.id ?? ''))).toBe(true);
    expect(t.session.state.proposals[hit?.damage?.proposalId ?? '']?.amount).toBe((hit?.damage?.total ?? 0) - 2);
    expect(t.valid()).toBe(true);
  });

  it('rechecks one successful save, preserves another and refuses stacking', () => {
    const t = rerollTable();
    const id = t.saved()?.id ?? '';
    t.queue.push(1);
    expect(applied(t.react(id, { targetTokenId: t.goblin, beneficiaryId: t.caster }))).toBe(true);
    const damage = (target: string) => Object.values(t.session.state.proposals).find(p => p.targetTokenId === target)?.amount;
    expect(damage(t.goblin)).toBe(6);
    expect(damage(t.mageToken)).toBe(3);
    expect(t.last('roll_reaction')?.target).toMatchObject({ tokenId: t.goblin, before: true, after: false });
    expect(applied(t.react(id, { targetTokenId: t.mageToken, beneficiaryId: t.caster }, BIA))).toBe(false);
    t.queue.push(20);
    expect(applied(t.react(id, { targetTokenId: t.mageToken }, BIA))).toBe(true);
    expect(t.last('roll_reaction')?.value).toBe(0);
    expect(t.valid()).toBe(true);
  });

  it('only accepts a table-declared success from the GM and gives the NPC its next attack with advantage', () => {
    const t = rerollTable();
    t.queue.push(14);
    const check = t.check();
    const id = check?.id ?? '';
    expect(applied(t.react(id, { checkDc: 10 }))).toBe(false);
    expect(applied(t.react(id, { checkDc: 40 }, GM))).toBe(false);
    t.queue.push(6);
    expect(applied(t.react(id, { checkDc: 10, beneficiaryId: t.goblin }, GM))).toBe(true);
    expect(t.last('roll_reaction')).toMatchObject({ before: check?.total, value: -8 });
    t.queue.push(1, 17);
    expect(t.goblinAttack()?.mode).toBe('advantage');
    expect(t.goblinAttack()?.mode).toBe('normal');
    expect(t.valid()).toBe(true);
  });

  it('uses the advantage on a forced save and consumes it', () => {
    const t = rerollTable();
    t.queue.push(16, 1);
    const hit = t.goblinAttack();
    expect(applied(t.react(hit?.id ?? '', { beneficiaryId: t.mageToken }))).toBe(true);
    const save = t.saved();
    expect(save?.results.find(r => r.targetTokenId === t.mageToken)?.mode).toBe('advantage');
    expect(t.session.state.combat?.effects.some(e => e.kind === 'roll_advantage')).toBe(false);
    expect(t.valid()).toBe(true);
  });

  it('ends unused advantage after ten rounds', () => {
    const t = rerollTable();
    t.queue.push(18, 1);
    const hit = t.goblinAttack();
    expect(applied(t.react(hit?.id ?? '', { beneficiaryId: t.caster }))).toBe(true);
    for (let i = 0; i < 29; i++) t.session.handle(GM.playerId, { kind: 'combat.next', data: {} });
    expect(t.session.state.combat?.effects.some(e => e.kind === 'roll_advantage')).toBe(true);
    t.session.handle(GM.playerId, { kind: 'combat.next', data: {} });
    expect(t.session.state.combat?.effects.some(e => e.kind === 'roll_advantage')).toBe(false);
  });

  it('requires visibility and range for the source and the chosen beneficiary before spending', () => {
    const t = rerollTable();
    t.queue.push(18, 1);
    const id = t.goblinAttack()?.id ?? '';
    const hide = (tokenId: string, hidden: boolean) =>
      t.session.handle(GM.playerId, { kind: 'token.hidden', data: { tokenId, hidden } });
    expect(applied(hide(t.goblin, true))).toBe(true);
    expect(applied(t.react(id))).toBe(false);
    expect(applied(hide(t.goblin, false))).toBe(true);
    expect(applied(hide(t.mageToken, true))).toBe(true);
    expect(applied(t.react(id, { beneficiaryId: t.mageToken }))).toBe(false);
    expect(applied(hide(t.mageToken, false))).toBe(true);
    expect(applied(t.session.handle(GM.playerId, { kind: 'token.move', data: { tokenId: t.mageToken, to: cell(19, 5) } }))).toBe(true);
    expect(applied(t.react(id, { beneficiaryId: t.mageToken }))).toBe(false);
    expect(t.character(t.elara).spellSlotsSpent.byLevel['1']).toBeUndefined();
    expect(applied(t.react(id))).toBe(true);
  });

  it('rejects old, failed or already applied results without spending a spell slot', () => {
    const t = rerollTable();
    const miss = t.goblinAttack();
    expect(applied(t.react(miss?.id ?? ''))).toBe(false);
    t.queue.push(18, 1);
    const hit = t.goblinAttack();
    expect(applied(t.session.handle(GM.playerId, { kind: 'damage.apply', data: { proposalId: hit?.damage?.proposalId ?? '' } }))).toBe(true);
    expect(applied(t.react(hit?.id ?? ''))).toBe(false);
    const id = t.saved()?.id ?? '';
    t.session.handle(GM.playerId, { kind: 'combat.next', data: {} });
    expect(applied(t.react(id, { targetTokenId: t.goblin }))).toBe(false);
    expect(t.character(t.elara).spellSlotsSpent.byLevel['1']).toBeUndefined();
  });
});

function elementalTable() {
  const base = { id: 'homebrew_cst_coil', name: 'Coil', level: 1, school: 'abjuration', range: 'Self',
    castingTime: '1 reaction', duration: '1 round', components: { verbal: true, somatic: false }, description: 'Coil.' };
  const coil = compileStudioSpell(SpellSchema.parse(base), 'coil', elementalProgram('coil', base.name), {}).spell;
  const action = { ...base, castingTime: '1 action', duration: 'Instantaneous', range: '60 ft' };
  const flash = SpellSchema.parse({ ...action, id: 'homebrew_cst_flash', name: 'Flash',
    resolution: [{ kind: 'damage', damage: [{ type: 'fire', dice: '1d6' }, { type: 'cold', dice: '1d4' }] }] });
  const pair = SpellSchema.parse({ ...action, id: 'homebrew_cst_pair', name: 'Pair',
    resolution: [{ kind: 'attack', attackKind: 'melee', count: { base: 2 }, damage: [{ type: 'force', dice: '1d4' }] }] });
  const t = table(undefined, [coil, flash, pair]);
  function grant(characterId: string, spell: Spell) {
    expect(applied(t.session.handle(GM.playerId, { kind: 'adjustment.add', data: {
      characterId, name: spell.name, effects: [{ type: 'grant_spell', spellId: spell.id, ability: 'int', uses: 'slot' }],
    } }))).toBe(true);
  }
  grant(t.elara, coil);
  grant(t.elara, pair);
  grant(t.mage, flash);
  const caster = t.token('Elara');
  const goblin = t.token('Goblin');
  t.queue.push(20, 1, 1);
  expect(applied(t.session.handle(GM.playerId, { kind: 'combat.start', data: { tokenIds: [caster, goblin, t.token('Mago')] } }))).toBe(true);
  const next = () => t.session.handle(GM.playerId, { kind: 'combat.next', data: {} });
  const strike = (roll: number) => {
    t.queue.push(roll);
    expect(applied(t.session.handle(ANA.playerId, { kind: 'attack.make', data: { attacker: { characterId: t.elara, instanceId: 'unarmed' },
      targetTokenId: goblin, visibility: 'public' } }))).toBe(true);
    return t.last('attack_roll')?.damage?.groups.find(g => g.type === 'fire');
  };
  const incoming = () => {
    expect(applied(t.cast(BIA, t.mage, flash.id, { slot: { level: 1 } }))).toBe(true);
    t.queue.push(5, 3);
    expect(applied(t.effect(BIA, [caster]))).toBe(true);
    return Object.values(t.session.state.proposals).at(-1)?.id ?? '';
  };
  const react = (proposalId: string, damageType: 'fire' | 'acid' = 'fire') =>
    t.cast(ANA, t.elara, coil.id, { slot: { level: 2 } }, { intercept: { proposalId, damageType } });
  return { ...t, incoming, react, next, strike, pair, goblin };
}

describe('HostSession: Studio elemental interception', () => {
  it('rejects old damage after restarting combat without consuming a slot or reaction', () => {
    const t = elementalTable();
    const id = t.incoming();
    expect(applied(t.session.handle(GM.playerId, { kind: 'combat.end', data: {} }))).toBe(true);
    expect(applied(t.react(id))).toBe(false);
    expect(applied(t.session.handle(GM.playerId, { kind: 'combat.start', data: { tokenIds: [t.token('Elara')] } }))).toBe(true);
    expect(applied(t.react(id))).toBe(false);
    expect(t.character(t.elara).spellSlotsSpent.byLevel['2']).toBeUndefined();
    expect(t.session.state.combat?.usedReactions ?? []).toEqual([]);
  });

  it('checks before spending, protects through turn start and applies the charge once on a melee critical', () => {
    const t = elementalTable();
    const id = t.incoming();
    expect(t.session.state.proposals[id]?.amount).toBe(8);
    expect(applied(t.react(id, 'acid'))).toBe(false);
    expect(t.character(t.elara).spellSlotsSpent.byLevel['2']).toBeUndefined();
    expect(applied(t.react(id))).toBe(true);
    expect(t.session.state.proposals[id]?.amount).toBe(5);
    expect(t.last('damage_reaction')).toMatchObject({ before: 8, after: 5, damageType: 'fire' });
    expect(applied(t.react(id))).toBe(false);
    const second = t.incoming();
    expect(t.session.state.proposals[second]?.amount).toBe(5);
    expect(applied(t.react(second))).toBe(false);
    expect(t.character(t.elara).spellSlotsSpent.byLevel['2']).toBe(1);
    expect(t.valid()).toBe(true);
    expect(t.strike(20)).toBeUndefined();
    for (let i = 0; i < 3; i++) t.next();
    expect(t.session.state.combat?.effects.map(e => e.kind)).toEqual(['stored_element']);
    expect(applied(t.cast(ANA, t.elara, 'fire_bolt', 'free'))).toBe(true);
    t.queue.push(20, 20);
    expect(applied(t.effect(ANA, [t.token('Mago')]))).toBe(true);
    expect(t.last('attack_roll')?.hit).toBe(true);
    expect(t.last('attack_roll')?.damage?.groups).toHaveLength(1);
    expect(t.session.state.combat?.effects.map(e => e.kind)).toEqual(['stored_element']);
    expect(t.strike(1)).toBeUndefined();
    expect(t.strike(20)?.rolls).toHaveLength(4);
    expect(t.strike(20)).toBeUndefined();
    expect(t.valid()).toBe(true);
  });

  it('expires unused at the end of the next turn', () => {
    const t = elementalTable();
    expect(applied(t.react(t.incoming()))).toBe(true);
    for (let i = 0; i < 4; i++) t.next();
    expect(t.session.state.combat?.effects).toEqual([]);
  });

  it('shares one charge across repeated melee spell hits', () => {
    const t = elementalTable();
    expect(applied(t.react(t.incoming()))).toBe(true);
    for (let i = 0; i < 3; i++) t.next();
    expect(applied(t.cast(ANA, t.elara, t.pair.id, { slot: { level: 1 } }))).toBe(true);
    t.queue.push(18, 1, 1, 1, 18, 1);
    expect(applied(t.effect(ANA, [t.goblin, t.goblin]))).toBe(true);
    const hits = t.session.state.chat.filter(e => e.kind === 'attack_roll' && e.hit);
    expect(hits).toHaveLength(2);
    expect(hits.flatMap(e => e.kind === 'attack_roll' ? e.damage?.groups.filter(g => g.type === 'fire') ?? [] : [])).toHaveLength(1);
    expect(t.valid()).toBe(true);
  });
});

describe('HostSession: Shield as a reaction (note 0141)', () => {
  it.each([2, 5])('rechecks a Studio defense (+%i), protects later casts and expires on the next turn', bonus => {
    const t = table(bonus);
    const caster = t.token('Elara');
    const goblin = t.token('Goblin');
    const slot = { slot: { level: 1 } };
    expect(applied(t.cast(ANA, t.elara, 'homebrew_cst_guard', slot))).toBe(false);
    expect(t.character(t.elara).spellSlotsSpent.byLevel['1']).toBeUndefined();
    t.session.handle(GM.playerId, { kind: 'combat.start', data: { tokenIds: [caster, goblin] } });
    const ac = t.ac(t.elara);
    t.queue.push(ac - 4);
    const entryId = t.goblinAttack()?.id ?? '';
    expect(applied(t.cast(ANA, t.elara, 'homebrew_cst_guard', slot, { trigger: { entryId } }))).toBe(true);
    expect(t.ac(t.elara)).toBe(ac + bonus);
    expect(t.last('spell_reaction')?.hit).toEqual({ before: true, after: false });
    expect(applied(t.effect(ANA, [goblin]))).toBe(false);
    expect(applied(t.cast(ANA, t.elara, 'homebrew_cst_guard', slot, { trigger: { entryId } }))).toBe(false);
    const darts = () => {
      expect(applied(t.cast(BIA, t.mage, 'magic_missile', slot))).toBe(true);
      expect(applied(t.effect(BIA, [caster, goblin]))).toBe(true);
      return t.last('spell_damage')?.results;
    };
    const protectedHits = darts();
    expect(protectedHits?.[0]?.total).toBe(0);
    expect(protectedHits?.[0]?.proposalId).toBeUndefined();
    expect(protectedHits?.[1]?.proposalId).toBeTruthy();
    expect(t.character(t.elara).spellSlotsSpent.byLevel['1']).toBe(1);
    for (let i = 0; i < 2; i++) t.session.handle(GM.playerId, { kind: 'combat.next', data: {} });
    expect(t.ac(t.elara)).toBe(ac);
    expect(darts()?.[0]?.proposalId).toBeTruthy();
    expect(t.valid()).toBe(true);
  });

  it('+5 AC against the triggering attack: the hit becomes a miss and the proposal goes away', () => {
    const t = table();
    // Goblin: +4 no ataque; o d20 que acerta a CA, mas não a CA + 5.
    t.queue.push(t.ac(t.elara) - 4);
    const hit = t.goblinAttack();
    expect(hit?.hit).toBe(true);
    expect(Object.values(t.session.state.proposals)).toHaveLength(1);
    expect(applied(t.cast(ANA, t.elara, 'shield', { slot: { level: 1 } }, { trigger: { entryId: hit?.id ?? '' } }))).toBe(true);
    expect(t.last('spell_reaction')).toMatchObject({ entryOf: hit?.id, characterName: 'Elara', spellName: 'Shield', hit: { before: true, after: false } });
    expect(Object.values(t.session.state.proposals)).toEqual([]);
    expect(t.character(t.elara).adjustments.map((a) => a.name)).toEqual(['Shield (Elara)']);
    expect(t.character(t.elara).spellSlotsSpent.byLevel['1']).toBe(1);
    // A mesma rolagem não muda duas vezes; um ataque em outra criatura não serve.
    expect(reason(t.cast(ANA, t.elara, 'shield', { slot: { level: 1 } }, { trigger: { entryId: hit?.id ?? '' } }))).toBe('Esta rolagem já foi mudada');
    t.queue.push(20);
    const other = t.goblinAttack(t.token('Mago'));
    expect(reason(t.cast(ANA, t.elara, 'shield', { slot: { level: 1 } }, { trigger: { entryId: other?.id ?? '' } }))).toBe('Shield: só quando Elara é atingido');
    expect(t.valid()).toBe(true);
  });

  it('rejects concealed spell targets atomically, even in a mixed target list', () => {
    const t = table();
    expect(applied(t.cast(BIA, t.mage, 'magic_missile', { slot: { level: 1 } }))).toBe(true);
    t.session.handle(GM.playerId, { kind: 'token.hidden', data: { tokenId: t.token('Goblin'), hidden: true } });
    t.queue.push(4);
    const before = t.session.state;
    expect(t.effect(BIA, [t.token('Elara'), t.token('Elara'), t.token('Goblin')]).result).toMatchObject({ status: 'rejected', code: 'not_allowed' });
    expect(t.session.state).toEqual(before);
    expect(t.queue).toEqual([4]);
    expect(applied(t.effect(GM, [t.token('Elara'), t.token('Elara'), t.token('Goblin')]))).toBe(true);
  });

  it('negates the Magic Missile damage on the caster', () => {
    const t = table();
    t.cast(BIA, t.mage, 'magic_missile', { slot: { level: 1 } });
    t.effect(BIA, [t.token('Elara'), t.token('Elara'), t.token('Goblin')]);
    const darts = t.last('spell_damage');
    expect(Object.values(t.session.state.proposals)).toHaveLength(3);
    expect(applied(t.cast(ANA, t.elara, 'shield', { slot: { level: 1 } }, { trigger: { entryId: darts?.id ?? '' } }))).toBe(true);
    expect(Object.values(t.session.state.proposals).map((p) => p.targetName)).toEqual(['Goblin']);
    expect(t.last('spell_reaction')?.notes).toEqual(['Magic Missile: sem dano em Elara']);
  });

  it('allows both victims of a single cast to protect their own pending damage', () => {
    const t = table(3);
    t.cast(BIA, t.mage, 'magic_missile', { slot: { level: 1 } });
    t.effect(BIA, [t.token('Elara'), t.token('Mago'), t.token('Goblin')]);
    const trigger = { entryId: t.last('spell_damage')?.id ?? '' };
    expect(applied(t.cast(ANA, t.elara, 'homebrew_cst_guard', { slot: { level: 1 } }, { trigger }))).toBe(true);
    expect(applied(t.cast(BIA, t.mage, 'shield', { slot: { level: 1 } }, { trigger }))).toBe(true);
    expect(Object.values(t.session.state.proposals).map(p => p.targetName)).toEqual(['Goblin']);
    expect(applied(t.cast(ANA, t.elara, 'homebrew_cst_guard', { slot: { level: 1 } }, { trigger }))).toBe(false);
    expect(t.valid()).toBe(true);
  });
});

describe('HostSession: Mirror Image (note 0141)', () => {
  it('a duplicate takes the hit on a 3+ and vanishes; a blinded attacker is not fooled', () => {
    const t = table();
    t.cast(ANA, t.elara, 'mirror_image', { slot: { level: 2 } });
    expect(applied(t.effect(ANA, [t.token('Elara')]))).toBe(true);
    // Acerto (d20 15, +4), o dado do dano e os três d6 em 1: acerta Elara.
    t.queue.push(15, 1, 1, 1, 1);
    expect(t.goblinAttack()).toMatchObject({ hit: true, notes: expect.arrayContaining(['Mirror Image: d6 = 1, 1, 1, acerta o alvo']) as unknown });
    // Acerto; um d6 em 3: uma duplicata leva o golpe.
    t.queue.push(15, 1, 1, 3, 1);
    const diverted = t.goblinAttack();
    expect(diverted).toMatchObject({ hit: false, notes: expect.arrayContaining(['Mirror Image: d6 = 1, 3, 1, uma duplicata leva o golpe (restam 2)']) as unknown });
    expect(diverted?.damage).toBeUndefined();
    expect(diverted?.mirrorDice).toEqual([1, 3, 1]);
    expect(t.character(t.elara).adjustments[0]?.effects).toEqual([{ type: 'mirror_image', images: 2, hitOn: 3 }]);
    // Cego, o goblin não é enganado.
    t.session.handle(GM.playerId, { kind: 'condition.add', data: { target: { tokenId: t.token('Goblin') }, condition: 'blinded' } });
    // Cego: Desvantagem, dois d20.
    t.queue.push(15, 15, 1);
    const bypass = t.goblinAttack();
    expect(bypass).toMatchObject({ hit: true, notes: expect.arrayContaining(['Mirror Image (Elara): Goblin não é enganado (Cego, Blindsight ou Truesight)']) as unknown });
    expect(bypass).not.toHaveProperty('mirrorDice');
    expect(t.valid()).toBe(true);
  });

  it('the last duplicate ends the spell', () => {
    const t = table();
    t.cast(ANA, t.elara, 'mirror_image', { slot: { level: 2 } });
    t.effect(ANA, [t.token('Elara')]);
    t.queue.push(15, 1, 6, 1, 1, 15, 1, 6, 1, 15, 1, 6);
    t.goblinAttack();
    t.goblinAttack();
    t.goblinAttack();
    expect(t.character(t.elara).adjustments).toEqual([]);
    expect(t.last('spell_effect_ended')).toMatchObject({ effectName: 'Mirror Image (Elara)', reason: 'triggered' });
  });
});

describe('HostSession: Sanctuary (note 0141)', () => {
  const ward = (t: ReturnType<typeof table>) => {
    t.session.handle(GM.playerId, { kind: 'monster.cast', data: { tokenId: t.token('Guardião'), spellId: 'sanctuary' } });
    t.effect(GM, [t.token('Elara')]);
  };

  it("the attacker saves against the caster's DC; on a failure the attack is lost", () => {
    const t = table();
    ward(t);
    const dc = (t.character(t.elara).adjustments[0]?.effects[0] as { dc?: number } | undefined)?.dc;
    expect(dc).toBeGreaterThan(8);
    t.queue.push(1);
    t.goblinAttack();
    expect(t.last('save_roll')).toMatchObject({ label: 'Sanctuary: atacar Elara', ability: 'wis', dc });
    expect(t.last('attack_roll')).toBeUndefined();
    // No sucesso, o ataque segue.
    t.queue.push(20, 10);
    expect(t.goblinAttack()).toMatchObject({ targetName: 'Elara' });
    expect(t.valid()).toBe(true);
  });

  it('spends the instantaneous part when Sanctuary removes every target and rejects retries before rolling', () => {
    const t = table();
    ward(t);
    expect(applied(t.cast(BIA, t.mage, 'magic_missile', { slot: { level: 1 } }))).toBe(true);
    const entryId = t.last('spell_cast')?.id;
    const targets = [t.token('Elara'), t.token('Elara')];
    t.queue.push(1, 20);
    expect(applied(t.effect(BIA, targets))).toBe(true);
    expect(t.last('save_roll')).toMatchObject({ spellOf: { entryId, part: 0 } });
    expect(t.session.viewFor(BIA.playerId).chat.at(-1)).toMatchObject({ kind: 'save_roll', spellOf: { entryId, part: 0 } });
    expect(t.last('spell_damage')).toBeUndefined();
    expect(reason(t.effect(BIA, targets))).toMatch(/já foi usada/);
    expect(t.queue).toEqual([20]);
    expect(t.valid()).toBe(true);
  });

  it('links the damage instead of the Sanctuary save when the caster succeeds', () => {
    const t = table();
    ward(t);
    expect(applied(t.cast(BIA, t.mage, 'magic_missile', { slot: { level: 1 } }))).toBe(true);
    const entryId = t.last('spell_cast')?.id;
    t.queue.push(20);
    expect(applied(t.effect(BIA, [t.token('Elara')]))).toBe(true);
    expect(t.last('save_roll')).not.toHaveProperty('spellOf');
    expect(t.last('spell_damage')).toMatchObject({ spellOf: { entryId, part: 0 } });
  });

  it('checks the original projectile count before rolling Sanctuary and allows a corrected request', () => {
    const t = table();
    ward(t);
    expect(applied(t.cast(BIA, t.mage, 'magic_missile', { slot: { level: 1 } }))).toBe(true);
    const goblin = t.token('Goblin');
    const targets = [t.token('Elara'), goblin, goblin, goblin];
    t.queue.push(1);
    expect(reason(t.effect(BIA, targets))).toMatch(/3 projétil/);
    expect(t.queue).toEqual([1]);
    expect(t.last('save_roll')).toBeUndefined();
    expect(applied(t.effect(BIA, targets.slice(0, 3)))).toBe(true);
    expect(t.last('save_roll')).not.toHaveProperty('spellOf');
    expect(t.last('spell_damage')?.results.map(r => r.targetName)).toEqual(['Goblin', 'Goblin']);
  });

  it('a damaging spell without an area loses the warded target; the warded creature that casts loses the ward', () => {
    const t = table();
    ward(t);
    t.cast(BIA, t.mage, 'magic_missile', { slot: { level: 1 } });
    t.queue.push(1);
    t.effect(BIA, [t.token('Elara'), t.token('Goblin')]);
    expect(t.last('spell_damage')?.results.map((r) => r.targetName)).toEqual(['Goblin']);
    t.cast(ANA, t.elara, 'magic_missile', { slot: { level: 1 } });
    expect(t.character(t.elara).adjustments).toEqual([]);
    expect(t.last('spell_effect_ended')).toMatchObject({ effectName: 'Sanctuary (Guardião)', reason: 'removed' });
  });
});
