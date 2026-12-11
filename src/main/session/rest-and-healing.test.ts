import { randomUUID } from 'node:crypto';
import { loadSrdCompendium } from 'rules-engine';
import { CharacterSchema, type EffectInput } from 'rules-engine/schemas';
import { describe, expect, it } from 'vitest';
import cleric from '../../../packages/rules-engine/tests/fixtures/human-cleric-5.json';
import fighter from '../../../packages/rules-engine/tests/fixtures/dwarf-fighter-5.json';
import warlock from '../../../packages/rules-engine/tests/fixtures/goliath-warlock-5.json';
import sorcerer from '../../../packages/rules-engine/tests/fixtures/human-sorcerer-3.json';
import wizard from '../../../packages/rules-engine/tests/fixtures/elf-wizard-7.json';
import druid from '../../../packages/rules-engine/tests/fixtures/wood-elf-druid-3.json';
import ranger from '../../../packages/rules-engine/tests/fixtures/gnome-ranger-6.json';
import { type ChatEntry, type Intent, type SessionCharacter, SessionStateSchema } from '../../shared/protocol';
import { characterSheet } from '../character-sheet';
import { HostSession, type IntentOutcome } from './executor';

/**
 * Descanso, Inspiração Heroica e cura (nota 0112): Tireless, Resourceful e a
 * Inspiração Heroica, Preserve Life, Gift of the Protectors e Overwhelming
 * Strike, nos personagens de referência; o que eles não têm pelo nível entra
 * por um ajuste do mestre com os efeitos do compêndio.
 */

const compendium = loadSrdCompendium();
const GM = { playerId: randomUUID(), displayName: 'Mestre' };
const ANA = { playerId: randomUUID(), displayName: 'Ana' };

const applied = (o: IntentOutcome): boolean => o.result.status === 'applied';
const reason = (o: IntentOutcome): string | undefined => (o.result.status === 'rejected' ? o.result.message : undefined);

/** Os efeitos de uma característica do compêndio (a primeira cópia), por id. */
function featureEffects(id: string): EffectInput[] {
  let found: EffectInput[] | undefined;
  const walk = (o: unknown): void => {
    if (found) return;
    if (Array.isArray(o)) o.forEach(walk);
    else if (o !== null && typeof o === 'object') {
      const record = o as Record<string, unknown>;
      if (record.id === id && typeof record.description === 'string' && Array.isArray(record.effects)) found = record.effects as EffectInput[];
      else Object.values(record).forEach(walk);
    }
  };
  walk([...compendium.classes, ...compendium.subclasses, ...compendium.feats, ...compendium.species]);
  if (!found) throw new Error(id);
  return found;
}

type Fixture = { character: { baseScores: SessionCharacter['baseScores']; steps: unknown } };

function table(fixture: Fixture, effects: EffectInput[] = []) {
  const queue: number[] = [];
  const session = new HostSession({ id: randomUUID(), name: 'Mesa' }, GM, {
    rng: { roll: (sides) => Math.min(sides, queue.shift() ?? 1) },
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
  session.handle(GM.playerId, { kind: 'map.create', data: { name: 'Mesa', width: 20, height: 20 } });
  const mapId = Object.keys(session.state.maps)[0] ?? '';
  session.handle(ANA.playerId, { kind: 'character.create', data: { name: 'Herói' } });
  const id = Object.keys(session.state.characters)[0] ?? '';
  session.handle(ANA.playerId, { kind: 'character.update', data: { characterId: id, baseScores: fixture.character.baseScores ?? undefined, steps: CharacterSchema.shape.steps.parse(fixture.character.steps) } });
  if (effects.length > 0) session.handle(GM.playerId, { kind: 'adjustment.add', data: { characterId: id, name: 'Teste', effects: effects as never } });
  session.handle(GM.playerId, { kind: 'token.create', data: { mapId, name: 'Herói', position: { x: 0, y: 0 }, size: 'medium', characterId: id, ownerIds: [ANA.playerId] } });
  session.handle(GM.playerId, { kind: 'token.create', data: { mapId, name: 'Ogre', position: { x: 100, y: 0 }, size: 'large', monsterId: 'ogre' } });
  session.handle(GM.playerId, { kind: 'token.create', data: { mapId, name: 'Goblin', position: { x: 300, y: 0 }, size: 'small', monsterId: 'goblin_warrior' } });
  const token = (name: string) => Object.values(session.state.tokens).find((t) => t.name === name)?.id ?? '';
  const character = (): SessionCharacter => session.state.characters[id] as SessionCharacter;
  const use = (featureId: string, extra: Partial<Extract<Intent, { kind: 'feature.use' }>['data']> = {}) => session.handle(ANA.playerId, { kind: 'feature.use', data: { characterId: id, featureId, ...extra } });
  const damage = (name: string, amount: number) => session.handle(GM.playerId, { kind: 'hp.change', data: { target: { tokenId: token(name) }, change: { kind: 'damage', amount } } });
  /** Dano por uma proposta aplicada pelo mestre (o caminho dos traços de monstro). */
  const hurt = (name: string, amount: number) => {
    session.handle(GM.playerId, {
      kind: 'save.force',
      data: { source: { custom: { name: 'Explosão', ability: 'dex', dc: 40, damage: [{ dice: String(amount), type: 'fire' }], onSuccess: 'none' } }, targetTokenIds: [token(name)], visibility: 'public' },
    });
    const proposal = Object.values(session.state.proposals).find((p) => p.targetTokenId === token(name));
    return session.handle(GM.playerId, { kind: 'damage.apply', data: { proposalId: proposal?.id ?? '' } });
  };
  const rest = (kind: 'short' | 'long') => {
    session.handle(GM.playerId, { kind: 'rest.start', data: { kind, characterIds: [id] } });
    session.handle(GM.playerId, { kind: 'rest.finish', data: {} });
  };
  const last = <K extends ChatEntry['kind']>(kind: K) => session.state.chat.findLast((e): e is Extract<ChatEntry, { kind: K }> => e.kind === kind);
  const valid = () => SessionStateSchema.safeParse(session.state).success;
  return { session, queue, id, token, character, use, damage, hurt, rest, last, valid };
}

describe('HostSession: what a rest gives back (note 0112)', () => {
  it('Tireless: a Short Rest takes one level of Exhaustion away', () => {
    const t = table(ranger as Fixture, featureEffects('tireless'));
    t.session.handle(GM.playerId, { kind: 'exhaustion.set', data: { target: { characterId: t.id }, level: 2 } });
    t.rest('short');
    expect(t.character().conditions.exhaustion).toBe(1);
    expect(t.last('rest')?.notes.join(' ')).toContain('Exaustão −1');
  });

  it('Resourceful and Heroic Inspiration: given on a Long Rest or by the GM, it rerolls a d20 that failed', () => {
    const t = table(sorcerer as Fixture);
    expect(t.character().heroicInspiration).toBe(false);
    t.rest('long');
    expect(t.character().heroicInspiration).toBe(true);
    expect(t.last('rest')?.notes.join(' ')).toContain('Inspiração Heroica (Resourceful (Human))');
    // Só o mestre dá ou tira.
    expect(applied(t.session.handle(ANA.playerId, { kind: 'heroic.set', data: { characterId: t.id, value: false } }))).toBe(false);
    // Na rolagem da ficha: rola o d20 de novo e a Inspiração sai.
    t.queue.push(3);
    t.session.handle(ANA.playerId, { kind: 'roll.d20', data: { characterId: t.id, target: { kind: 'skill', skill: 'arcana' }, visibility: 'public' } });
    const roll = t.last('d20_roll');
    t.queue.push(17);
    expect(applied(t.session.handle(ANA.playerId, { kind: 'inspiration.use', data: { characterId: t.id, entryId: roll?.id ?? '', selfId: 'heroic_inspiration' } }))).toBe(true);
    expect(t.last('inspiration_roll')).toMatchObject({ featureName: 'Inspiração Heroica', effect: 'reroll' });
    expect(t.character().heroicInspiration).toBe(false);
    expect(reason(t.session.handle(ANA.playerId, { kind: 'inspiration.use', data: { characterId: t.id, entryId: roll?.id ?? '', selfId: 'heroic_inspiration' } }))).toBeDefined();
    expect(applied(t.session.handle(GM.playerId, { kind: 'heroic.set', data: { characterId: t.id, value: true } }))).toBe(true);
    expect(t.character().heroicInspiration).toBe(true);
    expect(t.valid()).toBe(true);
  });
});

describe('HostSession: Preserve Life (note 0112)', () => {
  it('splits the healing among Bloodied creatures, none above half their Hit Points', () => {
    const t = table(cleric as Fixture);
    // Ogre: 68 PV; com 40 de dano, 28 (Sangrando, metade 34).
    t.damage('Ogre', 40);
    const ogre = t.token('Ogre');
    const goblin = t.token('Goblin');
    expect(reason(t.use('preserve_life', { targetTokenIds: [ogre], amounts: [7] }))).toBe('Preserve Life: Ogre passaria da metade dos PV (até 6)');
    expect(reason(t.use('preserve_life', { targetTokenIds: [goblin], amounts: [1] }))).toBe('Preserve Life: Goblin não está Sangrando');
    expect(reason(t.use('preserve_life', { targetTokenIds: [ogre], amounts: [26] }))).toBe('Preserve Life: no máximo 25 PV no total (escolhidos 26)');
    expect(reason(t.use('preserve_life', { targetTokenIds: [ogre] }))).toBe('Preserve Life: diga quanto cada alvo recebe');
    expect(applied(t.use('preserve_life', { targetTokenIds: [ogre], amounts: [6] }))).toBe(true);
    expect(t.session.state.tokens[ogre]?.hp?.damage).toBe(34);
    expect(t.character().resourcesSpent.channel_divinity).toBe(1);
  });
});

describe('HostSession: Gift of the Protectors (note 0112)', () => {
  it('a marked creature drops to 1 Hit Point instead of 0, once per Long Rest', () => {
    const t = table(warlock as Fixture, featureEffects('gift_of_the_protectors'));
    const goblin = t.token('Goblin');
    const hero = t.token('Herói');
    expect(applied(t.use('gift_of_the_protectors', { targetTokenIds: [goblin, hero] }))).toBe(true);
    expect(Object.keys(t.character().marks).sort()).toEqual(['gift_of_the_protectors_1', 'gift_of_the_protectors_2']);
    expect(applied(t.hurt('Goblin', 50))).toBe(true);
    expect(t.session.state.tokens[goblin]?.hp?.damage).toBe(9);
    expect(t.session.state.tokens[goblin]?.dead).not.toBe(true);
    expect(t.last('feature_used')?.notes[0]).toBe('Goblin cai a 1 PV em vez de 0');
    expect(t.character().resourcesSpent.gift_of_the_protectors).toBe(1);
    // Já usado: o próximo cai a 0.
    t.hurt('Goblin', 50);
    expect(t.session.state.tokens[goblin]?.dead).toBe(true);
    // Escrever de novo troca a lista.
    expect(applied(t.use('gift_of_the_protectors', { targetTokenIds: [hero] }))).toBe(true);
    expect(Object.keys(t.character().marks)).toEqual(['gift_of_the_protectors_1']);
    expect(t.valid()).toBe(true);
  });

  it('protects the warlock too, before the death saves start', () => {
    const t = table(warlock as Fixture, featureEffects('gift_of_the_protectors'));
    t.use('gift_of_the_protectors', { targetTokenIds: [t.token('Herói')] });
    const sheet = characterSheet(t.character(), compendium).sheet;
    t.session.handle(GM.playerId, { kind: 'hp.change', data: { target: { characterId: t.id }, change: { kind: 'damage', amount: (sheet?.hpMax.total ?? 0) + 5 } } });
    expect(t.character().hp.damage).toBe((sheet?.hpMax.total ?? 0) - 1);
    expect(t.character().conditions.active.some((c) => c.condition === 'unconscious')).toBe(false);
  });
});

describe('HostSession: Overwhelming Strike (note 0112)', () => {
  it('a natural 20 that hits adds the ability score as damage of the attack type', () => {
    const t = table(fighter as Fixture, [{ type: 'natural_20_damage', ability: 'str' }]);
    t.session.handle(ANA.playerId, { kind: 'inventory.add', data: { characterId: t.id, itemId: 'longsword' } });
    const sword = t.character().inventory.items.find((e) => e.itemId === 'longsword')?.instanceId ?? '';
    t.session.handle(ANA.playerId, { kind: 'inventory.update', data: { characterId: t.id, instanceId: sword, equipped: true } });
    const attack = () => t.session.handle(ANA.playerId, { kind: 'attack.make', data: { attacker: { characterId: t.id, instanceId: sword }, targetTokenId: t.token('Ogre'), visibility: 'public' } });
    t.queue.push(20, 1, 1);
    expect(applied(attack())).toBe(true);
    const groups = t.last('attack_roll')?.damage?.groups ?? [];
    expect(groups.at(-1)).toMatchObject({ dice: '18', type: 'slashing', total: 18, source: 'Teste' });
    // Sem 20 natural, nada a mais.
    t.queue.push(19, 1, 1);
    attack();
    expect(t.last('attack_roll')?.damage?.groups.some((g) => g.source === 'Teste')).toBe(false);
  });
});


describe('HostSession: Wizard spell preparation', () => {
  it('validates the prepared list, gates changes and reopens them after a long rest', () => {
    const t = table(wizard as Fixture);
    const cls = characterSheet(t.character(), compendium).sheet?.spellcasting.classes.find(c => c.classId === 'wizard');
    if (!cls) throw new Error('Wizard fixture missing spellcasting');
    // Detect Magic is independently granted by this High Elf's lineage.
    // Find Familiar is a ritual known only through the Wizard's spellbook.
    const spellIds = cls.spells.filter(id => !['magic_missile', 'detect_magic', 'find_familiar'].includes(id)).slice(0, cls.preparedSpells);
    const prepare = (expectedRevision: number, ids: string[]) => t.session.handle(ANA.playerId, { kind: 'spell.prepare_wizard', data: { characterId: t.id, expectedRevision, spellIds: ids } });
    expect(applied(prepare(0, ['unknown_spell']))).toBe(false);
    expect(applied(prepare(0, spellIds))).toBe(true);
    expect(t.character().wizardPreparation).toEqual({ spellIds, revision: 1, canChange: false });
    expect(applied(prepare(0, spellIds))).toBe(false);
    expect(applied(prepare(1, spellIds))).toBe(false);
    const cast = (spellId: string, using: Extract<Intent, { kind: 'spell.cast' }>['data']['using']) => t.session.handle(ANA.playerId, { kind: 'spell.cast', data: { characterId: t.id, spellId, using } });
    const spent = t.character().spellSlotsSpent;
    expect(applied(cast('magic_missile', { slot: { level: 1 } }))).toBe(false);
    expect(applied(cast('find_familiar', { slot: { level: 1 } }))).toBe(false);
    expect(t.character().spellSlotsSpent).toEqual(spent);
    expect(applied(cast('find_familiar', 'ritual'))).toBe(true);
    expect(t.character().spellSlotsSpent).toEqual(spent);
    expect(t.last('spell_cast')?.spellId).toBe('find_familiar');

    // The independent High Elf grant remains usable without Wizard preparation.
    expect(t.character().wizardPreparation?.spellIds).not.toContain('detect_magic');
    expect(applied(cast('detect_magic', 'free'))).toBe(true);
    expect(t.character().spellSlotsSpent).toEqual(spent);
    expect(t.character().resourcesSpent.spell_detect_magic).toBe(1);
    expect(applied(cast('detect_magic', { slot: { level: 1 } }))).toBe(true);
    expect(t.character().spellSlotsSpent.byLevel['1']).toBe((spent.byLevel['1'] ?? 0) + 1);
    expect(t.last('spell_cast')?.spellId).toBe('detect_magic');
    t.rest('short');
    expect(t.character().wizardPreparation?.canChange).toBe(false);
    t.rest('long');
    expect(t.character().wizardPreparation).toEqual({ spellIds, revision: 2, canChange: true });
    expect(applied(prepare(2, spellIds))).toBe(true);
    expect(t.valid()).toBe(true);
  });
});

describe('HostSession: preparação do Druida', () => {
  it('usa a lista do círculo de Druida, mantém concessões fora do limite e reabre no descanso longo', () => {
    const t = table(druid as Fixture);
    const sheet = () => characterSheet(t.character(), compendium).sheet;
    const cls = () => sheet()?.spellcasting.classes.find(c => c.classId === 'druid');
    const initial = cls();
    if (!initial) throw new Error('Fixture sem Druida');
    expect(initial.preparedSpellIds).toEqual([]);
    expect(initial.preparedSpells).toBe(6);
    expect(initial.spells).toContain('healing_word');
    expect(initial.spells).not.toContain('speak_with_animals');
    expect(initial.spells).not.toContain('magic_missile');
    expect(initial.spells).not.toContain('call_lightning');
    expect(sheet()?.spellcasting.granted.find(g => g.spellId === 'speak_with_animals')).toMatchObject({ alwaysPrepared: true });
    const prepare = (expectedRevision: number, spellIds: string[]) => t.session.handle(ANA.playerId, {
      kind: 'spell.prepare_druid', data: { characterId: t.id, expectedRevision, spellIds },
    });
    const ids = ['healing_word', ...initial.spells.filter(id => !['healing_word', 'detect_magic'].includes(id))].slice(0, initial.preparedSpells);
    expect(applied(prepare(0, ids.map((id, i) => i === 0 ? 'speak_with_animals' : id)))).toBe(false);
    expect(applied(prepare(0, ids.map((id, i) => i === 0 ? 'magic_missile' : id)))).toBe(false);
    expect(applied(prepare(0, ids))).toBe(true);
    expect(t.character().druidPreparation).toEqual({ spellIds: ids, revision: 1, canChange: false });
    expect(cls()?.preparedSpellIds).toEqual(ids);
    expect(applied(prepare(0, ids))).toBe(false);
    expect(applied(prepare(1, ids))).toBe(false);
    const cast = (spellId: string, using: Extract<Intent, { kind: 'spell.cast' }>['data']['using']) =>
      t.session.handle(ANA.playerId, { kind: 'spell.cast', data: { characterId: t.id, spellId, using } });
    expect(applied(cast('detect_magic', 'ritual'))).toBe(false);
    expect(applied(cast('speak_with_animals', 'ritual'))).toBe(true);
    expect(applied(cast('healing_word', { slot: { level: 1 } }))).toBe(true);
    t.rest('short');
    expect(applied(prepare(1, ids))).toBe(false);
    t.rest('long');
    expect(t.character().druidPreparation).toEqual({ spellIds: ids, revision: 2, canChange: true });
    expect(applied(prepare(2, [...ids.slice(0, -1), 'detect_magic']))).toBe(true);
    expect(applied(cast('detect_magic', 'ritual'))).toBe(true);
    expect(t.valid()).toBe(true);
  });
});
