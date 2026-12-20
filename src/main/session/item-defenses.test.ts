import { randomUUID } from 'node:crypto';
import { inventoryEntryProblems, loadSrdCompendium } from 'rules-engine';
import { CharacterSchema } from 'rules-engine/schemas';
import { describe, expect, it } from 'vitest';
import fighter from '../../../packages/rules-engine/tests/fixtures/dwarf-fighter-5.json';
import wizard from '../../../packages/rules-engine/tests/fixtures/elf-wizard-7.json';
import { itemDrafts, DraftItemDefinitionSchema, type ChatEntry, type Intent, type SessionCharacter, SessionStateSchema } from '../../shared/protocol';
import { characterSheet } from '../character-sheet';
import { campaignCompendium } from '../campaign-compendium';
import { HostSession, type IntentOutcome } from './executor';

/**
 * Os itens na ficha e na defesa (nota 0116): Adamantine Armor, Arrow-Catching
 * Shield, Shield of Missile Attraction, Periapt of Wound Closure, Potion of
 * Vitality, Pearl of Power, Oil of Sharpness, Ammunition +1, Ring of Evasion e
 * Cloak of Invisibility, no guerreiro e na maga de referência.
 */

const compendium = loadSrdCompendium();
const GM = { playerId: randomUUID(), displayName: 'Mestre' };
const ANA = { playerId: randomUUID(), displayName: 'Ana' };

const applied = (o: IntentOutcome): boolean => o.result.status === 'applied';
const reason = (o: IntentOutcome): string | undefined => (o.result.status === 'rejected' ? o.result.message : undefined);

type Fixture = { character: { baseScores: SessionCharacter['baseScores']; steps: unknown } };

function table(fixture: Fixture = fighter as Fixture) {
  const queue: number[] = [];
  const session = new HostSession({ id: randomUUID(), name: 'Mesa' }, GM, {
    rng: { roll: (sides) => Math.min(sides, queue.shift() ?? 1) },
    now: () => 1763769600000,
    newId: randomUUID,
    monsterExists: (id) => compendium.creatures.some((c) => c.id === id),
    assetExists: () => false,
    pruneSteps: (s) => s,
    itemProblems: (entry, state) => state?.content ? inventoryEntryProblems(entry, campaignCompendium(compendium, state.content)) : [],
    characterSheet: (c, state) => characterSheet(c, campaignCompendium(compendium, state?.content)).sheet ?? undefined,
    monsterHpMax: (id) => compendium.creatures.find((c) => c.id === id)?.hp.average,
    creature: (id) => compendium.creatures.find((c) => c.id === id),
    item: (id, state) => campaignCompendium(compendium, state?.content).items.find((x) => x.id === id),
    spell: (id) => compendium.spells.find((s) => s.id === id),
  });
  session.connect(ANA);
  session.handle(GM.playerId, { kind: 'map.create', data: { name: 'Mesa', width: 20, height: 20 } });
  const mapId = Object.keys(session.state.maps)[0] ?? '';
  session.handle(ANA.playerId, { kind: 'character.create', data: { name: 'Herói' } });
  const id = Object.keys(session.state.characters)[0] ?? '';
  session.handle(ANA.playerId, { kind: 'character.update', data: { characterId: id, baseScores: fixture.character.baseScores ?? undefined, steps: CharacterSchema.shape.steps.parse(fixture.character.steps) } });
  session.handle(GM.playerId, { kind: 'token.create', data: { mapId, name: 'Herói', position: { x: 0, y: 0 }, size: 'medium', characterId: id, ownerIds: [ANA.playerId] } });
  session.handle(GM.playerId, { kind: 'token.create', data: { mapId, name: 'Goblin', position: { x: 100, y: 0 }, size: 'small', monsterId: 'goblin_warrior' } });
  const token = (name: string) => Object.values(session.state.tokens).find((t) => t.name === name)?.id ?? '';
  const character = (): SessionCharacter => session.state.characters[id] as SessionCharacter;
  const sheet = () => session.deps.characterSheet(character());
  /** Põe o item no inventário, equipado e sintonizado; devolve a entrada. */
  const give = (itemId: string, extra: { baseItemId?: string; variantId?: string } = {}): string => {
    session.handle(ANA.playerId, { kind: 'inventory.add', data: { characterId: id, itemId, ...extra } });
    const entry = character().inventory.items.findLast((e) => e.itemId === itemId);
    session.handle(ANA.playerId, { kind: 'inventory.update', data: { characterId: id, instanceId: entry?.instanceId ?? '', equipped: true, ...(compendium.items.find((i) => i.id === itemId && i.kind === 'magic_item' && i.attunement) ? { attuned: true } : {}) } });
    return entry?.instanceId ?? '';
  };
  const goblinAttack = (actionId: 'scimitar' | 'shortbow') =>
    session.handle(GM.playerId, { kind: 'attack.make', data: { attacker: { tokenId: token('Goblin'), actionId }, targetTokenId: token('Herói'), visibility: 'public' } });
  const useItem = (instanceId: string, extra: Partial<Extract<Intent, { kind: 'item.use' }>['data']> = {}) =>
    session.handle(ANA.playerId, { kind: 'item.use', data: { characterId: id, instanceId, self: true, targetTokenIds: [], ...extra } });
  const last = <K extends ChatEntry['kind']>(kind: K) => session.state.chat.findLast((e): e is Extract<ChatEntry, { kind: K }> => e.kind === kind);
  const valid = () => SessionStateSchema.safeParse(session.state).success;
  return { session, queue, id, token, character, sheet, give, goblinAttack, useItem, last, valid };
}

describe('HostSession: items in the defense (note 0116)', () => {
  it('Adamantine Armor: a natural 20 against the wearer is a normal hit', () => {
    const t = table();
    t.give('adamantine_armor', { baseItemId: 'chain_mail' });
    t.queue.push(20, 3);
    expect(applied(t.goblinAttack('scimitar'))).toBe(true);
    expect(t.last('attack_roll')).toMatchObject({ natural: 20, hit: true, critical: false, damage: { total: 5 } });
  });

  it('Arrow-Catching Shield: +2 AC against ranged attacks only; Shield of Missile Attraction: Resistance to ranged weapons', () => {
    const t = table();
    t.give('arrow_catching_shield', { baseItemId: 'shield' });
    const ac = t.sheet()?.ac.total ?? 0;
    // O Goblin Warrior tem +4: o d20 que empata com a CA acerta corpo a corpo e erra à distância.
    t.queue.push(ac - 4, 1);
    t.goblinAttack('scimitar');
    expect(t.last('attack_roll')?.hit).toBe(true);
    t.queue.push(ac - 4);
    t.goblinAttack('shortbow');
    expect(t.last('attack_roll')?.hit).toBe(false);
    expect(t.last('attack_roll')?.reminders.join(' ')).toContain('+2 na CA contra ataques à distância');

    const u = table();
    u.give('shield_of_missile_attraction', { baseItemId: 'shield' });
    u.queue.push(20, 4);
    u.goblinAttack('shortbow');
    // 2d6+2 no crítico (4, 1) = 7, pela metade.
    expect(u.last('attack_roll')?.damage).toMatchObject({ total: 3 });
  });

  it('Ring of Evasion: a failed DEX save waits, and the ring makes it a success with a charge', () => {
    const t = table();
    const ring = t.give('ring_of_evasion');
    t.queue.push(2);
    t.session.handle(GM.playerId, {
      kind: 'save.force',
      data: { source: { custom: { name: 'Fogo', ability: 'dex', dc: 15, damage: [{ dice: '10', type: 'fire' }], onSuccess: 'half' } }, targetTokenIds: [t.token('Herói')], visibility: 'public' },
    });
    const pending = Object.values(t.session.state.pendingInspirations)[0];
    expect(pending).toBeDefined();
    expect(applied(t.session.handle(ANA.playerId, { kind: 'inspiration.save', data: { pendingId: pending?.id ?? '', inspiration: { selfId: 'ring_of_evasion' } } }))).toBe(true);
    expect(t.last('inspiration_roll')).toMatchObject({ featureName: 'Ring of Evasion', success: true });
    expect(t.character().inventory.items.find((e) => e.instanceId === ring)?.chargesSpent).toBe(1);
    // Numa salvaguarda de outro atributo, o anel não faz esperar.
    t.queue.push(2);
    t.session.handle(GM.playerId, {
      kind: 'save.force',
      data: { source: { custom: { name: 'Veneno', ability: 'con', dc: 25, damage: [], onSuccess: 'none' } }, targetTokenIds: [t.token('Herói')], visibility: 'public' },
    });
    expect(Object.values(t.session.state.pendingInspirations)).toHaveLength(0);
    expect(t.valid()).toBe(true);
  });
});

describe('HostSession: items on the sheet (note 0116)', () => {
  it('Periapt of Wound Closure: a death save of 9 or lower counts 10, and a Hit Die heals double', () => {
    const t = table();
    t.give('periapt_of_wound_closure');
    t.session.handle(GM.playerId, { kind: 'hp.change', data: { target: { characterId: t.id }, change: { kind: 'damage', amount: 100 } } });
    t.queue.push(3);
    t.session.handle(ANA.playerId, { kind: 'roll.d20', data: { characterId: t.id, target: { kind: 'death_save' }, visibility: 'public' } });
    expect(t.last('death_save')).toMatchObject({ outcome: 'success', total: 10 });
    t.session.handle(GM.playerId, { kind: 'hp.change', data: { target: { characterId: t.id }, change: { kind: 'healing', amount: 1 } } });
    t.session.handle(GM.playerId, { kind: 'rest.start', data: { kind: 'short', characterIds: [t.id] } });
    t.queue.push(4);
    t.session.handle(ANA.playerId, { kind: 'hit_dice.spend', data: { characterId: t.id, die: 10 } });
    // (4 + CON +3) × 2 = 14.
    expect(t.last('hit_die')).toMatchObject({ roll: 4, healed: 14 });
    expect(t.last('hit_die')).not.toHaveProperty('fixedMaximum');
  });

  it('Potion of Vitality: the Hit Dice heal the maximum afterwards', () => {
    const t = table();
    const potion = t.give('potion_of_vitality');
    expect(applied(t.useItem(potion))).toBe(true);
    t.session.handle(GM.playerId, { kind: 'hp.change', data: { target: { characterId: t.id }, change: { kind: 'damage', amount: 30 } } });
    t.session.handle(GM.playerId, { kind: 'rest.start', data: { kind: 'short', characterIds: [t.id] } });
    t.queue.push(2);
    t.session.handle(ANA.playerId, { kind: 'hit_dice.spend', data: { characterId: t.id, die: 10 } });
    expect(t.last('hit_die')).toMatchObject({ roll: 10, healed: 13, fixedMaximum: true });
    expect(t.queue).toEqual([2]);
  });

  it('Pearl of Power: the highest spent slot up to level 3, once per dawn', () => {
    const t = table(wizard as Fixture);
    const pearl = t.give('pearl_of_power');
    expect(reason(t.useItem(pearl))).toBe('Pearl of Power: nenhum espaço de magia de até 3º círculo gasto');
    t.session.handle(ANA.playerId, { kind: 'spell_slot.spend', data: { characterId: t.id, slot: { level: 1 } } });
    t.session.handle(ANA.playerId, { kind: 'spell_slot.spend', data: { characterId: t.id, slot: { level: 3 } } });
    t.session.handle(ANA.playerId, { kind: 'spell_slot.spend', data: { characterId: t.id, slot: { level: 4 } } });
    expect(applied(t.useItem(pearl))).toBe(true);
    expect(t.character().spellSlotsSpent.byLevel).toEqual({ '1': 1, '4': 1 });
    expect(applied(t.useItem(pearl))).toBe(false);
  });

  it('Oil of Sharpness makes a nonmagical slashing or piercing melee weapon +3; +1 ammunition helps the crossbow', () => {
    const t = table();
    const sword = t.give('longsword');
    const before = t.sheet()?.attacks.find((a) => a.instanceId === sword)?.attack.total ?? 0;
    const oil = t.give('oil_of_sharpness');
    expect(reason(t.useItem(oil))).toBe('Escolha uma arma corpo a corpo do alvo');
    expect(applied(t.useItem(oil, { weaponId: sword }))).toBe(true);
    expect(t.sheet()?.attacks.find((a) => a.instanceId === sword)?.attack.total).toBe(before + 3);

    const bow = t.give('heavy_crossbow');
    const plain = t.sheet()?.attacks.find((a) => a.instanceId === bow)?.attack.total ?? 0;
    t.give('ammunition_plus', { baseItemId: 'bolts', variantId: 'plus_1' });
    expect(t.sheet()?.attacks.find((a) => a.instanceId === bow)?.attack.total).toBe(plain + 1);
  });

  it('Cloak of Invisibility: a charge for the Invisible condition', () => {
    const t = table();
    const cloak = t.give('cloak_of_invisibility');
    expect(applied(t.useItem(cloak))).toBe(true);
    expect(t.character().conditions.active.map((c) => c.condition)).toContain('invisible');
    expect(t.character().inventory.items.find((e) => e.instanceId === cloak)?.chargesSpent).toBe(1);
    expect(t.valid()).toBe(true);
  });
});

describe('Published homebrew spell-slot recovery', () => {
  it('restores only the highest eligible spent slot on self and consumes exactly one unit', () => {
    const t = table(wizard as Fixture);
    const definition = DraftItemDefinitionSchema.parse({ id: 'homebrew_recover_slot', name: 'Recovery', kind: 'magic_item',
      category: 'potion', rarity: 'rare', activation: 'carried', consumable: true,
      use: { targets: 'one', parts: [{ kind: 'recover_slot', maxLevel: 3 }] } });
    expect(applied(t.session.handle(GM.playerId, { kind: 'item_definition.create', data: { definition } }))).toBe(true);
    const draft = Object.values(itemDrafts(t.session.state))[0];
    if (!draft) throw new Error('missing recovery draft');
    expect(applied(t.session.handle(GM.playerId, { kind: 'item_definition.publish', data: { draftId: draft.id, expectedRevision: draft.revision } }))).toBe(true);
    expect(applied(t.session.handle(ANA.playerId, { kind: 'inventory.add', data: { characterId: t.id, itemId: definition.id, quantity: 2 } }))).toBe(true);
    const instanceId = t.character().inventory.items.find(entry => entry.itemId === definition.id)?.instanceId ?? '';
    const quantity = () => t.character().inventory.items.find(entry => entry.instanceId === instanceId)?.quantity;
    expect(applied(t.useItem(instanceId))).toBe(false);
    expect(quantity()).toBe(2);
    for (const level of [1, 3, 4]) expect(applied(t.session.handle(ANA.playerId, { kind: 'spell_slot.spend', data: { characterId: t.id, slot: { level } } }))).toBe(true);
    expect(applied(t.useItem(instanceId, { self: false, targetTokenIds: [t.token('Goblin')] }))).toBe(false);
    expect(quantity()).toBe(2);
    expect(t.character().spellSlotsSpent.byLevel).toEqual({ '1': 1, '3': 1, '4': 1 });
    expect(applied(t.useItem(instanceId))).toBe(true);
    expect(t.character().spellSlotsSpent.byLevel).toEqual({ '1': 1, '4': 1 });
    expect(quantity()).toBe(1);
    expect(applied(t.useItem(instanceId))).toBe(true);
    expect(t.character().spellSlotsSpent.byLevel).toEqual({ '4': 1 });
    expect(quantity()).toBeUndefined();
    expect(t.valid()).toBe(true);
  });
});

describe('Published homebrew temporary weapon oil', () => {
  it('requires combat and an eligible owned weapon, limits bonuses to that instance, and expires', () => {
    const t = table();
    const sword = t.give('longsword');
    const other = t.give('dagger');
    const attack = (instanceId: string) => t.sheet()?.attacks.find(a => a.instanceId === instanceId)?.attack.total ?? 0;
    const initial = attack(sword);
    const otherInitial = attack(other);
    const publish = (id: string) => {
      const definition = DraftItemDefinitionSchema.parse({ id, name: 'Oil', kind: 'magic_item', category: 'potion',
        rarity: 'rare', activation: 'carried', consumable: true, use: {
          targets: 'one', duration: 'Até o início do próximo turno', parts: [{ kind: 'buff',
            effects: [{ type: 'flat_bonus', target: 'attack.weapon', value: 2 }, { type: 'flat_bonus', target: 'damage.weapon', value: 2 }],
            weapon: { nonmagical: true, damageTypes: ['slashing', 'piercing'] },
          }],
        } });
      expect(applied(t.session.handle(GM.playerId, { kind: 'item_definition.create', data: { definition } }))).toBe(true);
      const draft = Object.values(itemDrafts(t.session.state))[0];
      if (!draft) throw new Error('missing oil draft');
      expect(applied(t.session.handle(GM.playerId, { kind: 'item_definition.publish', data: { draftId: draft.id, expectedRevision: draft.revision } }))).toBe(true);
      expect(applied(t.session.handle(ANA.playerId, { kind: 'inventory.add', data: { characterId: t.id, itemId: id, quantity: 2 } }))).toBe(true);
      return t.character().inventory.items.find(entry => entry.itemId === id)?.instanceId ?? '';
    };
    const oil = publish('homebrew_oil_one');
    const second = publish('homebrew_oil_two');
    const quantity = (instanceId: string) => t.character().inventory.items.find(entry => entry.instanceId === instanceId)?.quantity;
    expect(applied(t.useItem(oil, { weaponId: sword }))).toBe(false);
    expect(quantity(oil)).toBe(2);
    expect(applied(t.session.handle(GM.playerId, { kind: 'combat.start', data: { tokenIds: [t.token('Herói'), t.token('Goblin')] } }))).toBe(true);
    if (t.session.state.combat?.combatants[t.session.state.combat.turn]?.tokenId !== t.token('Herói')) {
      expect(applied(t.session.handle(GM.playerId, { kind: 'combat.next', data: {} }))).toBe(true);
    }
    expect(applied(t.useItem(oil))).toBe(false);
    expect(applied(t.useItem(oil, { weaponId: 'missing' }))).toBe(false);
    expect(quantity(oil)).toBe(2);
    expect(applied(t.useItem(oil, { weaponId: sword }))).toBe(true);
    expect(attack(sword)).toBe(initial + 2);
    expect(attack(other)).toBe(otherInitial);
    expect(quantity(oil)).toBe(1);
    expect(applied(t.useItem(second, { weaponId: sword }))).toBe(false);
    expect(quantity(second)).toBe(2);
    expect(applied(t.useItem(oil, { weaponId: sword }))).toBe(true);
    expect(attack(sword)).toBe(initial + 2);
    expect(t.character().adjustments).toHaveLength(1);
    expect(applied(t.session.handle(GM.playerId, { kind: 'combat.next', data: {} }))).toBe(true);
    expect(applied(t.session.handle(GM.playerId, { kind: 'combat.next', data: {} }))).toBe(true);
    expect(attack(sword)).toBe(initial);
    expect(t.character().adjustments).toEqual([]);
    expect(t.valid()).toBe(true);
  });
});
