import { randomUUID } from 'node:crypto';
import { type Creature, loadSrdCompendium } from 'rules-engine';
import { CharacterSchema } from 'rules-engine/schemas';
import { describe, expect, it } from 'vitest';
import cleric from '../../../packages/rules-engine/tests/fixtures/human-cleric-5.json';
import wizard from '../../../packages/rules-engine/tests/fixtures/elf-wizard-7.json';
import { type ChatEntry, type Intent, type SessionCharacter, SessionStateSchema } from '../../shared/protocol';
import { characterSheet } from '../character-sheet';
import { HostSession, type IntentOutcome } from './executor';
import { redactEntry } from './visibility';

/**
 * Cura e restauração (nota 0140): a Ana controla a clériga (Lesser
 * Restoration, Cure Wounds), a Bia o mago. O "Curandeiro" do mestre é o
 * Priest do SRD com as magias que a clériga não tem preparadas ou que nenhum
 * bloco conjura (Mass Heal, Vampiric Touch, Heroes' Feast, Greater
 * Restoration, Beacon of Hope, Remove Curse).
 */

const compendium = loadSrdCompendium();
const GM = { playerId: randomUUID(), displayName: 'Mestre' };
const ANA = { playerId: randomUUID(), displayName: 'Ana' };
const BIA = { playerId: randomUUID(), displayName: 'Bia' };

const applied = (o: IntentOutcome): boolean => o.result.status === 'applied';
const reason = (o: IntentOutcome): string | undefined => (o.result.status === 'rejected' ? o.result.message : undefined);

type Fixture = { character: { baseScores: SessionCharacter['baseScores']; steps: unknown } };
type CastData = Extract<Intent, { kind: 'spell.cast' }>['data'];
type EffectData = Extract<Intent, { kind: 'spell.effect' }>['data'];

const priest = compendium.creatures.find((c) => c.id === 'priest') as Creature;
const healer: Creature = {
  ...priest,
  id: 'healer',
  name: 'Curandeiro',
  actions: priest.actions.map((a) =>
    a.kind === 'spellcasting'
      ? { ...a, spells: [...a.spells, ...['mass_heal', 'mass_healing_word', 'vampiric_touch', 'heroes_feast', 'greater_restoration', 'beacon_of_hope', 'remove_curse'].map((spellId) => ({ spellId, uses: 'at_will' as const }))] }
      : a,
  ),
};
const creature = (id: string) => (id === 'healer' ? healer : compendium.creatures.find((c) => c.id === id));

const cell = (x: number, y: number) => ({ x: x * 100, y: y * 100 });

function table() {
  const queue: number[] = [];
  const session = new HostSession({ id: randomUUID(), name: 'Mesa' }, GM, {
    // Sem nada na fila, o dado rola 1.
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
  session.handle(GM.playerId, { kind: 'token.create', data: { mapId, name: 'Curandeiro', position: cell(7, 5), size: 'medium', monsterId: 'healer' } });
  const token = (name: string) => Object.values(session.state.tokens).find((t) => t.name === name)?.id ?? '';
  const character = (id: string): SessionCharacter => session.state.characters[id] as SessionCharacter;
  const last = <K extends ChatEntry['kind']>(kind: K) => session.state.chat.findLast((e): e is Extract<ChatEntry, { kind: K }> => e.kind === kind);
  const max = (id: string) => characterSheet(character(id), compendium).sheet?.hpMax.total ?? 0;
  const hp = (id: string) => max(id) - character(id).hp.damage;
  const damage = (characterId: string, amount: number) => session.handle(GM.playerId, { kind: 'hp.change', data: { target: { characterId }, change: { kind: 'damage', amount } } });
  /** A clériga conjura e usa a parte. */
  const cast = (spellId: string, using: CastData['using'], extra: Partial<EffectData> = {}, targets = [token('Elara')]) => {
    session.handle(ANA.playerId, { kind: 'spell.cast', data: { characterId: clericId, spellId, using } });
    return session.handle(ANA.playerId, { kind: 'spell.effect', data: { entryId: last('spell_cast')?.id ?? '', part: 0, targetTokenIds: targets, ...extra } });
  };
  /** O Curandeiro do mestre conjura e usa a parte. */
  const heal = (spellId: string, extra: Partial<EffectData> = {}, targets = [token('Elara')]) => {
    session.handle(GM.playerId, { kind: 'monster.cast', data: { tokenId: token('Curandeiro'), spellId } });
    return session.handle(GM.playerId, { kind: 'spell.effect', data: { entryId: last('spell_cast')?.id ?? '', part: 0, targetTokenIds: targets, ...extra } });
  };
  const conditions = (id: string) => character(id).conditions.active.map((c) => c.condition);
  const valid = () => SessionStateSchema.safeParse(session.state).success;
  return { session, queue, clericId, wizardId, token, character, last, max, hp, damage, cast, heal, conditions, valid };
}

describe('HostSession: restoration (note 0140)', () => {
  it('Lesser Restoration ends the chosen condition', () => {
    const t = table();
    t.session.handle(GM.playerId, { kind: 'condition.add', data: { target: { characterId: t.wizardId }, condition: 'poisoned' } });
    t.session.handle(GM.playerId, { kind: 'condition.add', data: { target: { characterId: t.wizardId }, condition: 'blinded' } });
    expect(reason(t.cast('lesser_restoration', { slot: { level: 2 } }))).toBe('Escolha o que a magia acaba');
    expect(applied(t.cast('lesser_restoration', { slot: { level: 2 } }, { option: 3 }))).toBe(true);
    expect(t.conditions(t.wizardId)).toEqual(['blinded']);
    expect(t.last('spell_applied')).toMatchObject({ label: 'Lesser Restoration: Envenenado' });
    expect(t.valid()).toBe(true);
  });

  it('Greater Restoration: one Exhaustion level, a curse or the reduced HP maximum', () => {
    const t = table();
    t.session.handle(GM.playerId, { kind: 'exhaustion.set', data: { target: { characterId: t.wizardId }, level: 2 } });
    t.session.handle(GM.playerId, { kind: 'adjustment.add', data: { characterId: t.wizardId, name: 'Maldição: PV máximos', effects: [{ type: 'flat_bonus', target: 'hp_max', value: -9 }] } });
    t.session.handle(GM.playerId, { kind: 'affliction.apply', data: { afflictionId: 'rakshasa_curse', targetTokenIds: [t.token('Elara')], noSave: true } });
    t.session.handle(GM.playerId, { kind: 'affliction.apply', data: { afflictionId: 'incubus_curse', targetTokenIds: [t.token('Elara')], noSave: true } });
    const exhaustion = t.character(t.wizardId).conditions.exhaustion;
    expect(applied(t.heal('greater_restoration', { option: 0 }))).toBe(true);
    expect(exhaustion).toBe(2);
    expect(t.character(t.wizardId).conditions.exhaustion).toBe(1);
    const before = t.max(t.wizardId);
    expect(applied(t.heal('greater_restoration', { option: 4 }))).toBe(true);
    expect(t.max(t.wizardId)).toBe(before + 9);
    expect(applied(t.heal('greater_restoration', { option: 3 }))).toBe(true);
    expect(t.character(t.wizardId).conditions.afflictions?.map((a) => a.id)).toEqual(['incubus_curse']);
    expect(t.last('spell_applied')?.results[0]?.notes).toContain('Ainda 1 maldição(ões): outra conjuração acaba com a próxima');
    expect(t.valid()).toBe(true);
  });

  it('Remove Curse ends every curse on the target', () => {
    const t = table();
    t.session.handle(GM.playerId, { kind: 'affliction.apply', data: { afflictionId: 'rakshasa_curse', targetTokenIds: [t.token('Elara')], noSave: true } });
    t.session.handle(GM.playerId, { kind: 'affliction.apply', data: { afflictionId: 'incubus_curse', targetTokenIds: [t.token('Elara')], noSave: true } });
    expect(applied(t.heal('remove_curse'))).toBe(true);
    expect(t.character(t.wizardId).conditions.afflictions ?? []).toEqual([]);
  });
});

describe('HostSession: healing (note 0140)', () => {
  it('Beacon of Hope: healing on the target rolls its maximum', () => {
    const t = table();
    t.damage(t.wizardId, 30);
    expect(applied(t.heal('beacon_of_hope'))).toBe(true);
    const before = t.hp(t.wizardId);
    // Cure Wounds: 2d8 + SAB; com o dado em 1, o Beacon põe os d8 no máximo.
    expect(applied(t.cast('cure_wounds', { slot: { level: 1 } }))).toBe(true);
    const wis = characterSheet(t.character(t.clericId), compendium).sheet?.abilities.wis.modifier ?? 0;
    // Disciple of Life: +2 + o círculo (3), já na expressão da cura.
    expect(t.hp(t.wizardId)).toBe(Math.min(t.max(t.wizardId), before + 16 + wis + 3));
    expect(t.last('spell_applied')?.results[0]?.notes).toContain('Cura máxima');
    expect(t.last('spell_applied')?.healing).toMatchObject({ rollUnused: true, rolls: [{ sides: 8, value: 1 }, { sides: 8, value: 1 }] });
    expect(t.last('spell_applied')?.healing?.diceTerms).toBeUndefined();
    expect(t.valid()).toBe(true);
  });

  it('keeps one shared healing roll when only one target has guaranteed maximum healing', () => {
    const t = table();
    expect(applied(t.heal('beacon_of_hope'))).toBe(true);
    t.damage(t.wizardId, 30);
    t.damage(t.clericId, 25);
    const before = { wizard: t.hp(t.wizardId), cleric: t.hp(t.clericId) };
    expect(applied(t.heal('mass_healing_word', {}, [t.token('Elara'), t.token('Clara')]))).toBe(true);
    const result = t.last('spell_applied');
    if (!result) throw new Error('cura ausente');
    expect(result.healing).not.toHaveProperty('rollUnused');
    expect(result.healing?.diceTerms).toMatchObject([{ sides: 4, count: 2, total: 2 }]);
    const viewer = { role: 'player' as const, playerId: randomUUID() };
    const hidden = { ...result, concealed: [{ tokenId: t.token('Clara'), name: 'Clara' }] };
    expect(redactEntry(hidden, viewer, t.session.state.tokens, () => true)).not.toHaveProperty('healing.diceTerms');
    expect(redactEntry(result, viewer, t.session.state.tokens, () => true)).toHaveProperty('healing.diceTerms', result.healing?.diceTerms);
    expect(result.results[0]?.notes).toContain('Cura máxima');
    expect(result.results[1]?.notes).not.toContain('Cura máxima');
    expect(t.hp(t.clericId) - before.cleric).toBe(result.healing?.total);
    expect(t.hp(t.wizardId) - before.wizard).toBeGreaterThan(t.hp(t.clericId) - before.cleric);
    expect(t.valid()).toBe(true);
  });

  it("Heroes' Feast raises the HP maximum by a roll per target, with the same HP", () => {
    const t = table();
    const before = { max: t.max(t.wizardId), hp: t.hp(t.wizardId) };
    t.queue.push(3, 4);
    expect(applied(t.heal('heroes_feast'))).toBe(true);
    expect(t.max(t.wizardId)).toBe(before.max + 7);
    expect(t.hp(t.wizardId)).toBe(before.hp + 7);
    const logged = t.last('spell_applied');
    expect(logged?.results[0]?.notes).toContain('+7 PV máximos e PV (2d10)');
    expect(logged?.results[0]?.hpMaxRoll).toEqual({ rolls: [{ sides: 10, value: 3 }, { sides: 10, value: 4 }], total: 7 });
    const mapId = t.session.state.activeMapId ?? '';
    expect(applied(t.session.handle(GM.playerId, {
      kind: 'fog.manual.paint', data: { mapId, mode: 'cover', cells: [{ x: 6, y: 5 }] },
    }))).toBe(true);
    const forAna = t.session.viewFor(ANA.playerId).chat.findLast(e => e.kind === 'spell_applied');
    expect(forAna?.results[0]?.notes).toEqual(logged?.results[0]?.notes);
    expect(forAna?.results[0]).not.toHaveProperty('hpMaxRoll');
    expect(t.session.viewFor(BIA.playerId).chat.findLast(e => e.kind === 'spell_applied')?.results[0])
      .toHaveProperty('hpMaxRoll');
  });

  it('Mass Heal divides up to 700 HP among the targets and ends Blinded, Deafened and Poisoned', () => {
    const t = table();
    t.damage(t.wizardId, 30);
    t.damage(t.clericId, 20);
    t.session.handle(GM.playerId, { kind: 'condition.add', data: { target: { characterId: t.wizardId }, condition: 'poisoned' } });
    const both = [t.token('Elara'), t.token('Clara')];
    expect(reason(t.heal('mass_heal', {}, both))).toBe('Diga quantos PV vão para cada alvo');
    expect(reason(t.heal('mass_heal', { amounts: [400, 400] }, both))).toBe('No máximo 700 PV no total (pedidos 800)');
    const before = { wizard: t.hp(t.wizardId), cleric: t.hp(t.clericId) };
    expect(applied(t.heal('mass_heal', { amounts: [10, 5] }, both))).toBe(true);
    expect(t.hp(t.wizardId)).toBe(before.wizard + 10);
    expect(t.hp(t.clericId)).toBe(before.cleric + 5);
    expect(t.conditions(t.wizardId)).not.toContain('poisoned');
    expect(t.valid()).toBe(true);
  });

  it('Vampiric Touch: the caster regains half the damage the GM applies', () => {
    const t = table();
    const healerId = t.token('Curandeiro');
    t.session.handle(GM.playerId, { kind: 'hp.change', data: { target: { tokenId: healerId }, change: { kind: 'damage', amount: 20 } } });
    // O d20 do ataque (20: crítico) e os dados de dano (em 1).
    t.queue.push(20);
    expect(applied(t.heal('vampiric_touch'))).toBe(true);
    const proposal = Object.values(t.session.state.proposals)[0];
    expect(proposal).toBeDefined();
    t.session.handle(GM.playerId, { kind: 'damage.apply', data: { proposalId: proposal?.id ?? '', amount: 9 } });
    expect(t.session.state.tokens[healerId]?.hp?.damage).toBe(16);
    const attack = t.last('attack_roll');
    const damage = t.last('damage_applied');
    const healing = t.last('spell_applied');
    if (!attack || !damage || !healing) throw new Error('Expected attack, damage and healing');
    expect(damage).toMatchObject({ revealWith: attack.id });
    expect(healing).toMatchObject({ revealWith: attack.id });
    const viewer = { playerId: ANA.playerId, role: 'player' } as const;
    const project = (entry: ChatEntry, source: ChatEntry | undefined) =>
      redactEntry(entry, viewer, t.session.state.tokens, () => true, undefined, id => id === source?.id ? source : undefined);
    for (const row of [damage, healing]) {
      expect(project(row, attack)).toMatchObject({ revealWith: attack.id });
      expect(project(row, undefined)).not.toHaveProperty('revealWith');
      expect(project(row, { ...attack, visibility: 'gm' })).not.toHaveProperty('revealWith');
      expect(project(row, { ...attack, concealed: [{ tokenId: attack.targetTokenId, name: attack.targetName }] })).not.toHaveProperty('revealWith');
    }
    expect(project(damage, attack)).not.toHaveProperty('damageSource');
    const notice: Extract<ChatEntry, { kind: 'death_state' }> = { kind: 'death_state', id: randomUUID(), at: damage.at, authorId: damage.authorId,
      characterId: t.wizardId, characterName: 'Elara', cause: 'damage', revealWith: damage.id,
      deathSaves: { successes: 0, failures: 3, stable: false, dead: true }, notes: [],
    };
    const projectNotice = (source: typeof attack) => redactEntry(notice, viewer, t.session.state.tokens, () => true, undefined,
      id => id === damage.id ? damage : id === source.id ? source : undefined);
    expect(projectNotice(attack)).toMatchObject({ revealWith: damage.id });
    expect(projectNotice({ ...attack, visibility: 'gm' })).not.toHaveProperty('revealWith');
    expect(t.valid()).toBe(true);
    expect(t.last('spell_applied')).toMatchObject({ label: 'Vampiric Touch: metade do dano', results: [{ targetName: 'Curandeiro', notes: ['+4 PV'] }] });
  });
});
