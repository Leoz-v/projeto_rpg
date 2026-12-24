import { randomUUID } from 'node:crypto';
import { inventoryEntryProblems, loadSrdCompendium } from 'rules-engine';
import { ItemSchema, type Item } from 'rules-engine/schemas';
import { campaignCompendium } from '../campaign-compendium';
import { CharacterSchema } from 'rules-engine/schemas';
import { describe, expect, it } from 'vitest';
import dwarfFighter from '../../../packages/rules-engine/tests/fixtures/dwarf-fighter-5.json';
import elfWizard from '../../../packages/rules-engine/tests/fixtures/elf-wizard-7.json';
import { contentReferenceProblem } from './content';
import { itemDrafts, type ItemDefinitionPatch, type SessionCharacter, SessionStateSchema } from '../../shared/protocol';
import { characterSheet } from '../character-sheet';
import { HostSession, type IntentOutcome } from './executor';

const compendium = loadSrdCompendium();
const GM = { playerId: randomUUID(), displayName: 'Mestre' };
const ANA = { playerId: randomUUID(), displayName: 'Ana' };
const BRUNO = { playerId: randomUUID(), displayName: 'Bruno' };

const applied = (o: IntentOutcome): boolean => o.result.status === 'applied';
const rejection = (o: IntentOutcome): string | undefined => (o.result.status === 'rejected' ? o.result.code : undefined);

/** Thorin (guerreiro anão 5, da Ana) com o item, um goblin e, se pedido, o token dele. */
function table(rolls: number[], item: { itemId: string; variantId?: string; quantity?: number }, options: { token?: boolean; monster?: string; homebrew?: Item; homebrewPatch?: ItemDefinitionPatch } = {}) {
  let i = 0;
  const session = new HostSession({ id: randomUUID(), name: 'Mina' }, GM, {
    rng: { roll: () => rolls[i++ % rolls.length] ?? 1 },
    now: () => 1763769600000,
    newId: randomUUID,
    monsterExists: (id) => compendium.creatures.some((c) => c.id === id),
    assetExists: () => false,
    pruneSteps: (s) => s,
    itemProblems: (entry, state) => options.homebrew ? inventoryEntryProblems(entry, campaignCompendium(compendium, state?.content)) : [],
    characterSheet: (c, state) => characterSheet(c, campaignCompendium(compendium, state?.content)).sheet ?? undefined,
    monsterHpMax: (id) => compendium.creatures.find((c) => c.id === id)?.hp.average,
    creature: (id) => compendium.creatures.find((c) => c.id === id),
    item: (id, state) => campaignCompendium(compendium, state?.content).items.find((x) => x.id === id),
    spell: (id) => compendium.spells.find((s) => s.id === id),
  });
  session.connect(ANA);
  session.connect(BRUNO);
  session.handle(GM.playerId, { kind: 'map.create', data: { name: 'Caverna', width: 20, height: 20 } });
  const mapId = Object.keys(session.state.maps)[0] ?? '';
  session.handle(ANA.playerId, { kind: 'character.create', data: { name: 'Thorin' } });
  const id = Object.keys(session.state.characters)[0] ?? '';
  const fixture = dwarfFighter as unknown as { character: { baseScores: SessionCharacter['baseScores']; steps: unknown } };
  session.handle(ANA.playerId, { kind: 'character.update', data: { characterId: id, baseScores: fixture.character.baseScores ?? undefined, steps: CharacterSchema.shape.steps.parse(fixture.character.steps) } });
  if (options.token !== false) {
    session.handle(GM.playerId, { kind: 'token.create', data: { mapId, name: 'Thorin', position: { x: 0, y: 0 }, size: 'medium', characterId: id, ownerIds: [ANA.playerId] } });
  }
  session.handle(GM.playerId, { kind: 'token.create', data: { mapId, name: 'Alvo', position: { x: 500, y: 0 }, size: 'small', monsterId: options.monster ?? 'goblin_warrior' } });
  if (options.homebrew) {
    expect(applied(session.handle(GM.playerId, { kind: 'item_definition.create', data: { definition: options.homebrew } }))).toBe(true);
    const draft = Object.values(itemDrafts(session.state))[0];
    if (!draft) throw new Error('missing homebrew draft');
    if (options.homebrewPatch) {
      expect(applied(session.handle(GM.playerId, { kind: 'item_definition.patch', data: { draftId: draft.id, expectedRevision: draft.revision, patch: options.homebrewPatch } }))).toBe(true);
    }
    expect(applied(session.handle(GM.playerId, { kind: 'item_definition.publish', data: { draftId: draft.id, expectedRevision: draft.revision + (options.homebrewPatch ? 1 : 0) } }))).toBe(true);
  }
  session.handle(ANA.playerId, { kind: 'inventory.add', data: { characterId: id, ...item } });
  const character = (): SessionCharacter => session.state.characters[id] as SessionCharacter;
  const instanceId = character().inventory.items[0]?.instanceId ?? '';
  const token = (name: string) => Object.values(session.state.tokens).find((t) => t.name === name)?.id ?? '';
  const use = (data: { self?: boolean; targetTokenIds?: string[]; option?: number } = {}, playerId = ANA.playerId) =>
    session.handle(playerId, {
      kind: 'item.use',
      data: { characterId: id, instanceId, self: data.self ?? true, targetTokenIds: data.targetTokenIds ?? [], ...(data.option !== undefined ? { option: data.option } : {}) },
    });
  const sheet = () => characterSheet(character(), compendium).sheet;
  const hurt = (amount: number) => session.handle(GM.playerId, { kind: 'hp.change', data: { target: { characterId: id }, change: { kind: 'damage', amount } } });
  const valid = () => SessionStateSchema.safeParse(session.state).success;
  return { session, id, character, use, sheet, hurt, valid, target: token('Alvo'), thorin: token('Thorin') };
}

describe('HostSession: using items (note 0074)', () => {
  it('selects a named activity, checks activation and exact resource cost before applying effects', () => {
    const homebrew = ItemSchema.parse({ id: 'homebrew_field_kit', name: 'Kit', kind: 'gear', activation: 'carried', activities: [
      { id: 'bandage', name: 'Curativo', activation: 'equipped', time: 'action', quantity: 2, use: { parts: [{ kind: 'heal', dice: '1d4' }] } },
      { id: 'check', name: 'Revisar', activation: 'carried', quantity: 0, use: { parts: [{ kind: 'heal', dice: '1d4' }] } },
    ] });
    const t = table([3], { itemId: homebrew.id, quantity: 3 }, { homebrew });
    const instanceId = t.character().inventory.items[0]?.instanceId ?? '';
    const run = (activityId: string) => t.session.handle(ANA.playerId, { kind: 'item.use', data: { characterId: t.id, instanceId, activityId, self: true, targetTokenIds: [] } });
    t.hurt(20);
    const before = t.character();
    expect(rejection(run('missing'))).toBe('rule_violation');
    expect(rejection(run('bandage'))).toBe('rule_violation');
    expect(t.character()).toEqual(before);
    expect(applied(t.session.handle(ANA.playerId, { kind: 'inventory.update', data: { characterId: t.id, instanceId, equipped: true } }))).toBe(true);
    expect(applied(run('bandage'))).toBe(true);
    expect(t.character().inventory.items[0]?.quantity).toBe(1);
    expect(t.character().hp.damage).toBe(17);
    expect(rejection(run('bandage'))).toBe('rule_violation');
    expect(applied(run('check'))).toBe(true);
    expect(t.character().inventory.items[0]?.quantity).toBe(1);
    expect(t.character().hp.damage).toBe(14);
    expect(t.valid()).toBe(true);
  });
  it('tracks independent uses by copy and recovers only on declared events', () => {
    const homebrew = ItemSchema.parse({ id: 'homebrew_pool_kit', name: 'Kit', kind: 'gear', activation: 'carried', activities: [
      { id: 'short', name: 'Curar', uses: { max: 2, recovery: 'short_rest', amount: 1 }, use: { parts: [{ kind: 'heal', dice: '1d4' }] } },
      { id: 'long', name: 'Restaurar', uses: { max: 1, recovery: 'long_rest' }, use: { parts: [{ kind: 'heal', dice: '1d4' }] } },
      { id: 'dawn', name: 'Amanhecer', uses: { max: 1, recovery: 'dawn' }, use: { parts: [{ kind: 'heal', dice: '1d4' }] } },
    ] });
    const t = table([1], { itemId: homebrew.id }, { homebrew });
    const instanceId = t.character().inventory.items[0]?.instanceId ?? '';
    const run = (activityId: string) => t.session.handle(ANA.playerId, { kind: 'item.use', data: { characterId: t.id, instanceId, activityId, self: true, targetTokenIds: [] } });
    const spent = () => t.character().inventory.items[0]?.activityUsesSpent;
    const rest = (kind: 'short' | 'long') => {
      expect(applied(t.session.handle(GM.playerId, { kind: 'rest.start', data: { kind, characterIds: [t.id] } }))).toBe(true);
      expect(applied(t.session.handle(GM.playerId, { kind: 'rest.finish', data: {} }))).toBe(true);
    };
    t.hurt(10);
    expect(applied(run('short'))).toBe(true);
    expect(applied(run('short'))).toBe(true);
    const previous = t.character();
    expect(rejection(run('short'))).toBe('rule_violation');
    expect(t.character()).toEqual(previous);
    expect(applied(run('long'))).toBe(true);
    expect(applied(run('dawn'))).toBe(true);
    expect(spent()).toEqual({ short: 2, long: 1, dawn: 1 });
    expect(applied(t.session.handle(ANA.playerId, { kind: 'inventory.add', data: { characterId: t.id, itemId: homebrew.id, quantity: 2 } }))).toBe(true);
    expect(t.character().inventory.items).toHaveLength(3);
    expect(t.character().inventory.items.every(item => item.quantity === 1)).toBe(true);
    expect(t.character().inventory.items[1]?.activityUsesSpent).toBeUndefined();
    rest('short');
    expect(spent()).toEqual({ short: 1, long: 1, dawn: 1 });
    rest('long');
    expect(spent()).toEqual({ dawn: 1 });
    expect(applied(t.session.handle(GM.playerId, { kind: 'items.dawn', data: {} }))).toBe(true);
    expect(spent()).toEqual({});
    const change = { kind: 'item.activityUses' as const, data: { characterId: t.id, instanceId, activityId: 'short', expectedAvailable: 2, available: 0 } };
    expect(rejection(t.session.handle(ANA.playerId, change))).toBe('not_allowed');
    expect(applied(t.session.handle(GM.playerId, change))).toBe(true);
    expect(rejection(t.session.handle(GM.playerId, change))).toBe('rule_violation');
    expect(spent()).toEqual({ short: 2 });
    expect(t.valid()).toBe(true);
  });
  it('plans mixed material and character-resource consumption before applying any effect', () => {
    const homebrew = ItemSchema.parse({ id: 'homebrew_mixed_kit', name: 'Kit', kind: 'gear', activation: 'carried', activities: [
      { id: 'perform', name: 'Curativo', quantity: 1, costs: [{ kind: 'material', itemId: 'rope', quantity: 2 },
        { kind: 'resource', resourceId: 'second_wind', amount: 1 }], use: { parts: [{ kind: 'heal', dice: '1d4' }] } },
    ] });
    const t = table([3], { itemId: homebrew.id }, { homebrew });
    const instanceId = t.character().inventory.items[0]?.instanceId ?? '';
    const run = () => t.session.handle(ANA.playerId, { kind: 'item.use', data: { characterId: t.id, instanceId, activityId: 'perform', self: true, targetTokenIds: [] } });
    t.hurt(20);
    expect(applied(t.session.handle(ANA.playerId, { kind: 'inventory.add', data: { characterId: t.id, itemId: 'rope', quantity: 1 } }))).toBe(true);
    const before = t.character();
    const chat = t.session.state.chat.length;
    expect(rejection(run())).toBe('rule_violation');
    expect(t.character()).toEqual(before);
    expect(t.session.state.chat.length).toBe(chat);
    expect(applied(t.session.handle(ANA.playerId, { kind: 'inventory.add', data: { characterId: t.id, itemId: 'rope', quantity: 2 } }))).toBe(true);
    expect(applied(run())).toBe(true);
    expect(t.character().inventory.items).toMatchObject([{ itemId: 'rope', quantity: 1 }]);
    expect(t.character().resourcesSpent.second_wind).toBe(1);
    expect(t.character().hp.damage).toBe(17);
    expect(t.session.state.chat.findLast(e => e.kind === 'item_used')).toMatchObject({ costs: [
      { label: 'Rope', amount: 2, left: 1 }, { label: 'Second Wind', amount: 1 },
    ] });
    expect(t.valid()).toBe(true);
  });
  it('spends the declared spell circle, refuses missing reserves, and validates material references', () => {
    const homebrew = ItemSchema.parse({ id: 'homebrew_slot_kit', name: 'Kit de magia', kind: 'gear', activation: 'carried', activities: [
      { id: 'cast', name: 'Curar', costs: [{ kind: 'spell_slot', level: 1, quantity: 2 }], use: { parts: [{ kind: 'heal', dice: '1d4' }] } },
    ] });
    const t = table([3], { itemId: homebrew.id }, { homebrew });
    const instanceId = t.character().inventory.items[0]?.instanceId ?? '';
    const run = () => t.session.handle(ANA.playerId, { kind: 'item.use', data: { characterId: t.id, instanceId, activityId: 'cast', self: true, targetTokenIds: [] } });
    expect(rejection(run())).toBe('rule_violation');
    const wizard = CharacterSchema.parse(elfWizard.character);
    expect(applied(t.session.handle(ANA.playerId, { kind: 'character.update', data: { characterId: t.id, baseScores: wizard.baseScores, steps: wizard.steps } }))).toBe(true);
    t.hurt(20);
    expect(applied(run())).toBe(true);
    expect(t.character().spellSlotsSpent).toMatchObject({ byLevel: { '1': 2 }, pact: 0 });
    expect(applied(run())).toBe(true);
    expect(t.character().spellSlotsSpent.byLevel['1']).toBe(4);
    const before = t.character();
    expect(rejection(run())).toBe('rule_violation');
    expect(t.character()).toEqual(before);
    expect(contentReferenceProblem(compendium, { kind: 'item', definition: ItemSchema.parse({ id: 'homebrew_bad_cost', name: 'Kit', kind: 'gear', activation: 'carried', activities: [
      { id: 'bad', name: 'Bad', costs: [{ kind: 'material', itemId: 'nonexistent_material', quantity: 1 }], use: { parts: [{ kind: 'heal', dice: '1d4' }] } },
    ] }) })).toContain('Material inexistente');
  });
  it('shares the real charge pool between named activities and rejects cost substitution', () => {
    const homebrew = ItemSchema.parse({ id: 'homebrew_charge_kit', name: 'Kit', kind: 'magic_item', category: 'wand', rarity: 'uncommon', activation: 'carried', charges: { max: 3 }, activities: [
      { id: 'heal', name: 'Cura', quantity: 0, use: { charges: 1, maxCharges: 2, parts: [{ kind: 'heal', dice: '1d4' }] } },
      { id: 'restore', name: 'Restauração', quantity: 0, use: { charges: 2, parts: [{ kind: 'heal', dice: '1d4' }] } },
    ] });
    const t = table([3], { itemId: homebrew.id }, { homebrew });
    const instanceId = t.character().inventory.items[0]?.instanceId ?? '';
    const run = (activityId: string, charges?: number) => t.session.handle(ANA.playerId, { kind: 'item.use', data: { characterId: t.id, instanceId, activityId, self: true, targetTokenIds: [], ...(charges === undefined ? {} : { charges }) } });
    t.hurt(20);
    expect(rejection(run('heal', 3))).toBe('rule_violation');
    expect(applied(run('heal', 2))).toBe(true);
    expect(t.character().inventory.items[0]?.chargesSpent).toBe(2);
    expect(rejection(run('restore'))).toBe('rule_violation');
    expect(t.character().hp.damage).toBe(17);
    expect(applied(run('heal'))).toBe(true);
    expect(t.character().inventory.items[0]?.chargesSpent).toBe(3);
    expect(rejection(run('heal'))).toBe('rule_violation');
    expect(t.valid()).toBe(true);
  });
  it('a Potion of Healing is rolled by the Host, heals and leaves the inventory', () => {
    const t = table([3, 4], { itemId: 'potion_of_healing', variantId: 'healing', quantity: 2 });
    t.hurt(20);
    expect(applied(t.use())).toBe(true);
    // 2d4+2 = 3+4+2.
    expect(t.character().hp.damage).toBe(11);
    expect(t.character().inventory.items[0]?.quantity).toBe(1);
    expect(t.session.state.chat.find((e) => e.kind === 'item_used')).toMatchObject({ characterName: 'Thorin', itemName: 'Potion of Healing', left: 1 });
    expect(t.session.state.chat.findLast((e) => e.kind === 'spell_applied')).toMatchObject({ healing: { total: 9 }, results: [{ targetName: 'Thorin', notes: ['+9 PV'] }] });
    expect(applied(t.use())).toBe(true);
    expect(t.character().inventory.items).toEqual([]);
    expect(rejection(t.use())).toBe('rule_violation');
    expect(t.valid()).toBe(true);
  });

  it('heals by campaign scores, and suppresses an unused roll when the target always gets the maximum', () => {
    const homebrew = ItemSchema.parse({ id: 'homebrew_rune_tonic', name: 'Tônico rúnico', kind: 'gear', activation: 'carried',
      consumable: true, use: { parts: [{ kind: 'heal', dice: '1dw+3' }] } });
    const t = table([1], { itemId: homebrew.id, quantity: 2 }, { homebrew, homebrewPatch: { healing: { dice: '1dw+3', temporary: false } } });
    t.hurt(20);
    const before = t.session.state;
    expect(t.use().result).toMatchObject({ code: 'rule_violation' });
    expect(t.session.state).toEqual(before);

    const values = [-1, 9, 0, -1];
    expect(applied(t.session.handle(GM.playerId, { kind: 'dice.term_save', data: { denomination: 'w', label: 'Runas', values } }))).toBe(true);
    expect(applied(t.use())).toBe(true);
    expect(t.character().hp.damage).toBe(18);
    expect(t.session.state.chat.findLast(e => e.kind === 'spell_applied')?.healing).toMatchObject({ total: 2,
      rolls: [{ sides: 4, value: 1, custom: { score: -1, values } }], diceTerms: [{ total: -1 }],
    });

    expect(applied(t.session.handle(GM.playerId, { kind: 'adjustment.add', data: {
      characterId: t.id, name: 'Cura sempre máxima', effects: [{ type: 'max_healing' }],
    } }))).toBe(true);
    expect(applied(t.use())).toBe(true);
    expect(t.character().hp.damage).toBe(6);
    const latest = t.session.state.chat.findLast(e => e.kind === 'spell_applied');
    expect(latest?.healing?.rollUnused).toBe(true);
    expect(latest?.healing?.diceTerms).toBeUndefined();
    expect(latest?.results[0]?.notes).toContain('+12 PV');
    expect(t.valid()).toBe(true);
  });

  it('works without a token on the map, and on another creature', () => {
    const alone = table([4], { itemId: 'potion_of_healing', variantId: 'healing' }, { token: false });
    alone.hurt(20);
    expect(applied(alone.use())).toBe(true);
    expect(alone.character().hp.damage).toBe(10);
    expect(alone.valid()).toBe(true);

    const other = table([4], { itemId: 'potion_of_healing', variantId: 'healing' });
    other.session.handle(GM.playerId, { kind: 'hp.change', data: { target: { tokenId: other.target }, change: { kind: 'damage', amount: 500 } } });
    expect(other.session.state.tokens[other.target]?.dead).toBe(true);
    expect(applied(other.use({ self: false, targetTokenIds: [other.target] }))).toBe(true);
    expect(other.session.state.tokens[other.target]?.dead).toBe(false);
  });

  it('brings back a dying character', () => {
    const t = table([4], { itemId: 'potion_of_healing', variantId: 'healing' });
    const max = t.sheet()?.hpMax.total ?? 0;
    t.hurt(max);
    expect(t.character().conditions.active.map((c) => c.condition)).toContain('unconscious');
    expect(applied(t.use())).toBe(true);
    expect(t.character().hp.damage).toBe(max - 10);
    expect(t.character().conditions.active.map((c) => c.condition)).not.toContain('unconscious');
  });

  it('only the owner and the GM use it, with one target; a refusal spends nothing', () => {
    const t = table([4], { itemId: 'potion_of_healing', variantId: 'healing' });
    expect(rejection(t.use({}, BRUNO.playerId))).toBe('not_allowed');
    expect(rejection(t.use({ self: false }))).toBe('rule_violation');
    expect(rejection(t.use({ self: true, targetTokenIds: [t.target] }))).toBe('rule_violation');
    expect(rejection(t.use({ option: 0 }))).toBe('rule_violation');
    expect(t.character().inventory.items).toHaveLength(1);
    // O próprio token e "quem usa" são o mesmo alvo.
    expect(applied(t.use({ self: true, targetTokenIds: [t.thorin] }, GM.playerId))).toBe(true);
    const rope = table([4], { itemId: 'rope' });
    expect(rejection(rope.use())).toBe('rule_violation');
  });

  it('Heroism gives 10 temporary HP and the Bless dice, and the owner ends the effect', () => {
    const t = table([4], { itemId: 'potion_of_heroism' });
    expect(applied(t.use())).toBe(true);
    expect(t.character().hp.temp).toBe(10);
    const [effect] = t.character().adjustments;
    expect(effect).toMatchObject({ name: 'Potion of Heroism', effects: [{ type: 'd20_bonus', target: 'attack.all' }, { type: 'd20_bonus', target: 'save.all' }] });
    expect(applied(t.session.handle(ANA.playerId, { kind: 'adjustment.remove', data: { characterId: t.id, adjustmentId: effect?.id ?? '' } }))).toBe(true);
    expect(t.valid()).toBe(true);
  });

  it('Giant Strength and Resistance change the sheet; the choice is required', () => {
    const strength = table([4], { itemId: 'potion_of_giant_strength', variantId: 'hill' });
    expect(applied(strength.use())).toBe(true);
    expect(strength.sheet()?.abilities.str.total).toBe(21);

    const resistance = table([4], { itemId: 'potion_of_resistance', quantity: 2 });
    expect(rejection(resistance.use())).toBe('rule_violation');
    expect(rejection(resistance.use({ option: 10 }))).toBe('rule_violation');
    expect(applied(resistance.use({ option: 2 }))).toBe(true);
    expect(resistance.sheet()?.defenses.resistances.map((r) => r.damageType)).toContain('fire');
    // A segunda, de outro tipo, substitui a primeira.
    expect(applied(resistance.use({ option: 1 }))).toBe(true);
    expect(resistance.character().adjustments).toHaveLength(1);
  });

  it('Invisibility, Elixir of Health and Vitality change the conditions', () => {
    const invisible = table([4], { itemId: 'potion_of_invisibility' });
    expect(applied(invisible.use())).toBe(true);
    expect(invisible.character().conditions.active).toEqual([{ condition: 'invisible' }]);

    const elixir = table([4], { itemId: 'elixir_of_health' });
    for (const condition of ['blinded', 'prone'] as const) elixir.session.handle(GM.playerId, { kind: 'condition.add', data: { target: { characterId: elixir.id }, condition } });
    expect(applied(elixir.use())).toBe(true);
    expect(elixir.character().conditions.active).toEqual([{ condition: 'prone' }]);

    const vitality = table([4], { itemId: 'potion_of_vitality' });
    vitality.session.handle(GM.playerId, { kind: 'exhaustion.set', data: { target: { characterId: vitality.id }, level: 3 } });
    expect(applied(vitality.use())).toBe(true);
    expect(vitality.character().conditions.exhaustion).toBe(0);
    expect(vitality.valid()).toBe(true);
  });

  it('Potion of Poison proposes the damage and poisons on a failed save; it needs a token', () => {
    const t = table([2], { itemId: 'potion_of_poison' });
    // Anão: Vantagem contra Envenenado e Resistência a Veneno. 4d6 = 8, metade = 4.
    expect(applied(t.use())).toBe(true);
    expect(Object.values(t.session.state.proposals).map((p) => p.amount)).toEqual([4]);
    expect(t.character().hp.damage).toBe(0);
    expect(t.session.state.chat.find((e) => e.kind === 'save_roll')).toMatchObject({ dc: 13, results: [{ mode: 'advantage' }] });
    expect(t.character().conditions.active).toEqual([{ condition: 'poisoned', fromSave: expect.any(String) as unknown }]);
    expect(t.valid()).toBe(true);
    const alone = table([2], { itemId: 'potion_of_poison' }, { token: false });
    expect(rejection(alone.use())).toBe('rule_violation');
    expect(alone.character().inventory.items).toHaveLength(1);
  });

  it('Acid uses the DC of the thrower, and Holy Water spares who is not a Fiend or Undead', () => {
    const acid = table([1], { itemId: 'acid' });
    expect(applied(acid.use({ self: false, targetTokenIds: [acid.target] }))).toBe(true);
    const sheet = acid.sheet();
    const dc = 8 + (sheet?.abilities.dex.modifier ?? 0) + (sheet?.proficiencyBonus ?? 0);
    expect(acid.session.state.chat.find((e) => e.kind === 'save_roll')).toMatchObject({ dc, onSuccess: 'none' });
    expect(Object.values(acid.session.state.proposals).map((p) => p.amount)).toEqual([2]);

    const goblin = table([1], { itemId: 'holy_water' });
    expect(applied(goblin.use({ self: false, targetTokenIds: [goblin.target] }))).toBe(true);
    expect(goblin.session.state.proposals).toEqual({});
    expect(goblin.session.state.chat.findLast((e) => e.kind === 'spell_applied')).toMatchObject({ results: [{ notes: ['Não é afetado (tipo de criatura)'] }] });
    expect(goblin.character().inventory.items).toEqual([]);

    const zombie = table([1], { itemId: 'holy_water' }, { monster: 'zombie' });
    expect(applied(zombie.use({ self: false, targetTokenIds: [zombie.target] }))).toBe(true);
    expect(Object.values(zombie.session.state.proposals)).toHaveLength(1);
  });

  it('an area item takes several targets, and a legendary creature waits for the GM', () => {
    const t = table([1], { itemId: 'dust_of_sneezing_and_choking' }, { monster: 'adult_red_dragon' });
    expect(applied(t.use({ self: true, targetTokenIds: [t.target] }))).toBe(true);
    expect(t.character().conditions.active).toEqual([{ condition: 'incapacitated', fromSave: expect.any(String) as unknown }]);
    expect(t.session.state.tokens[t.target]?.conditions.active).toEqual([]);
    const [pending] = Object.values(t.session.state.pendingSaves);
    expect(t.valid()).toBe(true);
    expect(applied(t.session.handle(GM.playerId, { kind: 'save.resolve', data: { pendingId: pending?.id ?? '', useResistance: false } }))).toBe(true);
    expect(t.session.state.tokens[t.target]?.conditions.active).toEqual([{ condition: 'incapacitated', fromSave: expect.any(String) as unknown }]);
  });
});

/** Itens com área (nota 0102): o gabarito do item propõe os alvos; as cargas do uso e as magias sem cargas. */
describe('HostSession: items with an area (note 0102)', () => {
  it('Horn of Blasting: the Cone from Thorin proposes the goblin; using the item with the template clears it', () => {
    const t = table([1], { itemId: 'horn_of_blasting' });
    const mapId = Object.keys(t.session.state.maps)[0] ?? '';
    const instanceId = t.character().inventory.items[0]?.instanceId ?? '';
    expect(applied(t.session.handle(ANA.playerId, { kind: 'template.place', data: { mapId, at: { x: 10, y: 0.5 }, source: { characterId: t.id, instanceId } } }))).toBe(true);
    const template = Object.values(t.session.state.templates)[0];
    expect(template).toMatchObject({ label: 'Horn of Blasting', area: { shape: 'cone', length: 30 }, fromTokenId: t.thorin, targets: [t.target] });
    expect(applied(t.session.handle(ANA.playerId, { kind: 'item.use', data: { characterId: t.id, instanceId, self: false, targetTokenIds: [t.target], templateId: template?.id } }))).toBe(true);
    expect(t.session.state.chat.findLast((e) => e.kind === 'save_roll')).toMatchObject({ dc: 15, onSuccess: 'half', conditions: ['deafened'] });
    expect(t.session.state.templates).toEqual({});
    expect(t.valid()).toBe(true);
  });

  it('Mace of Terror spends a charge per use, and refuses without charges', () => {
    const t = table([1], { itemId: 'mace_of_terror' });
    const instanceId = t.character().inventory.items[0]?.instanceId ?? '';
    const terror = () => t.session.handle(ANA.playerId, { kind: 'item.use', data: { characterId: t.id, instanceId, self: false, targetTokenIds: [t.target] } });
    for (let i = 0; i < 3; i++) expect(applied(terror())).toBe(true);
    expect(t.character().inventory.items[0]?.chargesSpent).toBe(3);
    expect(rejection(terror())).toBe('rule_violation');
  });

  it('the Wind Fan casts Gust of Wind without charges; the Necklace of Fireballs spends beads, one level per extra bead', () => {
    const fan = table([1], { itemId: 'wind_fan' });
    const fanId = fan.character().inventory.items[0]?.instanceId ?? '';
    // O mestre passa por cima de equipar (nota 0075).
    const cast = fan.session.handle(GM.playerId, { kind: 'item.cast', data: { characterId: fan.id, instanceId: fanId, spellId: 'gust_of_wind' } });
    expect(applied(cast)).toBe(true);
    expect(fan.session.state.chat.findLast((e) => e.kind === 'spell_cast')).toMatchObject({ spellName: 'Gust of Wind', notes: expect.arrayContaining([expect.stringMatching(/^Cada uso depois do primeiro/)]) as unknown });
    const beads = table([1], { itemId: 'necklace_of_fireballs' });
    const beadsId = beads.character().inventory.items[0]?.instanceId ?? '';
    expect(applied(beads.session.handle(GM.playerId, { kind: 'item.cast', data: { characterId: beads.id, instanceId: beadsId, spellId: 'fireball', charges: 3 } }))).toBe(true);
    expect(beads.session.state.chat.findLast((e) => e.kind === 'spell_cast')).toMatchObject({ spellName: 'Fireball', effect: { saveDc: 15, area: { shape: 'sphere', radius: 20 } } });
    expect(beads.character().inventory.items[0]?.chargesSpent).toBe(3);
  });
});

describe('Published homebrew item execution', () => {
  it('rolls native healing and consumes precisely one published potion', () => {
    const homebrew = ItemSchema.parse({ id: 'homebrew_healing_test', name: 'Test potion', kind: 'magic_item',
      category: 'potion', rarity: 'common', activation: 'carried', consumable: true,
      use: { parts: [{ kind: 'heal', dice: '1d4' }] } });
    const t = table([3, 4], { itemId: homebrew.id, quantity: 2 }, { homebrew, homebrewPatch: { healing: { dice: '2d4+2', temporary: false } } });
    t.hurt(20);
    expect(applied(t.use())).toBe(true);
    expect(t.character().hp.damage).toBe(11);
    expect(t.character().inventory.items[0]?.quantity).toBe(1);
    expect(t.valid()).toBe(true);
  });
  it('activates a published passive AC bonus only when attuned', () => {
    const homebrew = ItemSchema.parse({ id: 'homebrew_protection_test', name: 'Test ring', kind: 'magic_item',
      category: 'ring', rarity: 'uncommon', activation: 'attuned', attunement: {},
      effects: [{ type: 'flat_bonus', target: 'ac', value: 1 }] });
    const t = table([4], { itemId: homebrew.id }, { homebrew, homebrewPatch: { armorClassBonus: 2 } });
    const baseline = t.session.deps.characterSheet(t.character())?.ac.total;
    expect(baseline).toBeDefined();
    const instanceId = t.character().inventory.items[0]?.instanceId ?? '';
    expect(applied(t.session.handle(ANA.playerId, { kind: 'inventory.update', data: { characterId: t.id, instanceId, equipped: true, attuned: true } }))).toBe(true);
    expect(t.session.deps.characterSheet(t.character())?.ac.total).toBe((baseline ?? 0) + 2);
    expect(applied(t.session.handle(ANA.playerId, { kind: 'inventory.update', data: { characterId: t.id, instanceId, attuned: false } }))).toBe(true);
    expect(t.session.deps.characterSheet(t.character())?.ac.total).toBe(baseline);
  });
});

describe('Published offensive homebrew consumables', () => {
  it('uses campaign face scores, snapshots faces, and refuses missing dice without consuming the item', () => {
    const homebrew = ItemSchema.parse({ id: 'homebrew_rune_jar', name: 'Runic jar', kind: 'gear', activation: 'carried',
      consumable: true, use: { parts: [{ kind: 'damage', damage: [{ dice: '1dw+6', type: 'acid' }] }] } });
    const t = table([2], { itemId: homebrew.id, quantity: 2 }, { homebrew });
    const use = () => t.use({ self: false, targetTokenIds: [t.target] });
    const before = t.session.state;
    const rejected = use().result;
    expect(rejected.status).toBe('rejected');
    if (rejected.status !== 'rejected') throw new Error('Missing custom die was accepted');
    expect(rejected.code).toBe('rule_violation');
    expect(rejected.message).toContain('dw');
    expect(t.session.state).toEqual(before);
    const values = [0, -2, -2, 8];
    expect(applied(t.session.handle(GM.playerId, { kind: 'dice.term_save', data: { denomination: 'w', label: 'Runas', values } }))).toBe(true);
    expect(applied(use())).toBe(true);
    const damage = t.session.viewFor(ANA.playerId).chat.findLast(entry => entry.kind === 'spell_damage');
    expect(damage?.results[0]).toMatchObject({ total: 4, groups: [{ rolls: [{ sides: 4, value: 2, custom: { denomination: 'w', score: -2, values } }],
      diceTerms: [{ sides: 4, count: 1, total: -2 }] }] });
    expect(t.character().inventory.items[0]?.quantity).toBe(1);
    expect(t.valid()).toBe(true);
  });

  it('proposes damage without directly changing HP and consumes one unit', () => {
    const homebrew = ItemSchema.parse({ id: 'homebrew_direct_damage', name: 'Test acid', kind: 'gear', activation: 'carried',
      consumable: true, use: { parts: [{ kind: 'damage', damage: [{ dice: '1d6', type: 'acid' }] }] } });
    const t = table([3], { itemId: homebrew.id, quantity: 2 }, { homebrew, homebrewPatch: { combat: { kind: 'damage', damage: [{ dice: '2d6', type: 'acid' }] } } });
    const hp = structuredClone(t.session.state.tokens[t.target]?.hp);
    expect(rejection(t.use({ self: true, targetTokenIds: [t.target] }))).toBe('rule_violation');
    expect(t.character().inventory.items[0]?.quantity).toBe(2);
    expect(applied(t.use({ self: false, targetTokenIds: [t.target] }))).toBe(true);
    expect(Object.values(t.session.state.proposals).map(p => p.amount)).toEqual([6]);
    expect(t.session.state.tokens[t.target]?.hp).toEqual(hp);
    expect(t.character().inventory.items[0]?.quantity).toBe(1);
    expect(t.valid()).toBe(true);
  });
  it('uses the saved DC and applies a failed save through the native proposal path', () => {
    const homebrew = ItemSchema.parse({ id: 'homebrew_save_damage', name: 'Test flask', kind: 'gear', activation: 'carried',
      consumable: true, use: { parts: [{ kind: 'save', ability: 'dex', dc: 13, damage: [{ dice: '1d6', type: 'acid' }] }] } });
    const t = table([1], { itemId: homebrew.id }, { homebrew, homebrewPatch: { combat: {
      kind: 'save', ability: 'dex', dc: 15, onSuccess: 'half', onFailConditions: [], damage: [{ dice: '2d6', type: 'acid' }],
    } } });
    expect(applied(t.use({ self: false, targetTokenIds: [t.target] }))).toBe(true);
    expect(t.session.state.chat.findLast(e => e.kind === 'save_roll')).toMatchObject({ dc: 15, onSuccess: 'half' });
    expect(Object.values(t.session.state.proposals).map(p => p.amount)).toEqual([2]);
    expect(t.character().inventory.items).toEqual([]);
    expect(t.valid()).toBe(true);
  });
  it('uses a native attack roll and does not consume on authorization failure', () => {
    const homebrew = ItemSchema.parse({ id: 'homebrew_attack_damage', name: 'Test dart', kind: 'gear', activation: 'carried',
      consumable: true, use: { parts: [{ kind: 'attack', range: 'ranged', bonus: 5, damage: [{ dice: '1d6', type: 'piercing' }] }] } });
    const t = table([19, 3], { itemId: homebrew.id, quantity: 2 }, { homebrew });
    expect(rejection(t.use({ self: false, targetTokenIds: [t.target] }, BRUNO.playerId))).toBe('not_allowed');
    expect(t.character().inventory.items[0]?.quantity).toBe(2);
    expect(applied(t.use({ self: false, targetTokenIds: [t.target] }))).toBe(true);
    expect(t.session.state.chat.findLast(e => e.kind === 'attack_roll')).toMatchObject({ label: 'Test dart', range: 'ranged', hit: true });
    expect(Object.values(t.session.state.proposals)).toHaveLength(1);
    expect(t.character().inventory.items[0]?.quantity).toBe(1);
    expect(t.valid()).toBe(true);
  });
});

describe('Published composed passive homebrew effects', () => {
  it('activates resistances, immunities and conditional AC through the native sheet', () => {
    const homebrew = ItemSchema.parse({ id: 'homebrew_passive_test', name: 'Test charm', kind: 'magic_item',
      category: 'wondrous', rarity: 'uncommon', activation: 'attuned', attunement: {},
      effects: [{ type: 'resistance', damageType: 'fire' }] });
    const t = table([3], { itemId: homebrew.id }, { homebrew, homebrewPatch: { passiveEffects: [
      { type: 'resistance', damageType: 'fire' },
      { type: 'immunity', condition: 'frightened' },
      { type: 'immunity', damageType: 'cold' },
      { type: 'flat_bonus', target: 'ac', value: 2, when: { wearingArmor: false } },
    ] } });
    const sheet = () => t.session.deps.characterSheet(t.character());
    const baseline = sheet()?.ac.total ?? 0;
    expect(sheet()?.defenses.resistances.map(r => r.damageType)).not.toContain('fire');
    const instanceId = t.character().inventory.items[0]?.instanceId ?? '';
    expect(applied(t.session.handle(ANA.playerId, { kind: 'inventory.update', data: { characterId: t.id, instanceId, equipped: true, attuned: true } }))).toBe(true);
    expect(sheet()?.ac.total).toBe(baseline + 2);
    expect(sheet()?.defenses.resistances.map(r => r.damageType)).toContain('fire');
    expect(sheet()?.defenses.conditionImmunities.map(r => r.condition)).toContain('frightened');
    expect(sheet()?.defenses.damageImmunities.map(r => r.damageType)).toContain('cold');
    expect(applied(t.session.handle(ANA.playerId, { kind: 'inventory.add', data: { characterId: t.id, itemId: 'chain_mail' } }))).toBe(true);
    const armor = t.character().inventory.items.find(entry => entry.itemId === 'chain_mail')?.instanceId ?? '';
    expect(applied(t.session.handle(ANA.playerId, { kind: 'inventory.update', data: { characterId: t.id, instanceId: armor, equipped: true } }))).toBe(true);
    const armored = sheet()?.ac.total;
    expect(applied(t.session.handle(ANA.playerId, { kind: 'inventory.update', data: { characterId: t.id, instanceId, attuned: false } }))).toBe(true);
    expect(sheet()?.ac.total).toBe(armored);
    expect(sheet()?.defenses.resistances.map(r => r.damageType)).not.toContain('fire');
    expect(sheet()?.defenses.conditionImmunities.map(r => r.condition)).not.toContain('frightened');
    expect(sheet()?.defenses.damageImmunities.map(r => r.damageType)).not.toContain('cold');
    expect(t.valid()).toBe(true);
  });
});

describe('Published linked temporary homebrew buff', () => {
  const homebrew = ItemSchema.parse({ id: 'homebrew_timed_buff', name: 'Test potion', kind: 'magic_item', category: 'potion',
    rarity: 'common', activation: 'carried', consumable: true, use: {
      duration: 'Até o início do próximo turno', parts: [{ kind: 'buff', effects: [{ type: 'flat_bonus', target: 'ac', value: 1 }] }],
    } });
  it('refuses outside combat or on another target without consuming; expires automatically', () => {
    const t = table([10], { itemId: homebrew.id, quantity: 2 }, { homebrew, homebrewPatch: { timedBuff: {
      duration: 'Até o início do próximo turno', effects: [{ type: 'flat_bonus', target: 'ac', value: 2 }],
    } } });
    const sheet = () => t.session.deps.characterSheet(t.character());
    const baseline = sheet()?.ac.total ?? 0;
    expect(rejection(t.use())).toBe('rule_violation');
    expect(t.character().inventory.items[0]?.quantity).toBe(2);
    expect(applied(t.session.handle(GM.playerId, { kind: 'combat.start', data: { tokenIds: [t.thorin, t.target] } }))).toBe(true);
    if (t.session.state.combat?.combatants[t.session.state.combat.turn]?.tokenId !== t.thorin) {
      expect(applied(t.session.handle(GM.playerId, { kind: 'combat.next', data: {} }))).toBe(true);
    }
    expect(rejection(t.use({ self: false, targetTokenIds: [t.target] }))).toBe('rule_violation');
    expect(rejection(t.use({}, BRUNO.playerId))).toBe('not_allowed');
    expect(applied(t.use())).toBe(true);
    expect(t.character().inventory.items[0]?.quantity).toBe(1);
    expect(sheet()?.ac.total).toBe(baseline + 2);
    expect(t.character().adjustments[0]?.until).toMatchObject({ at: 'turn_start', tokenId: t.thorin });
    expect(applied(t.use())).toBe(true);
    expect(t.character().adjustments).toHaveLength(1);
    expect(sheet()?.ac.total).toBe(baseline + 2);
    expect(applied(t.session.handle(GM.playerId, { kind: 'combat.next', data: {} }))).toBe(true);
    expect(sheet()?.ac.total).toBe(baseline + 2);
    expect(applied(t.session.handle(GM.playerId, { kind: 'combat.next', data: {} }))).toBe(true);
    expect(t.character().adjustments).toEqual([]);
    expect(sheet()?.ac.total).toBe(baseline);
    expect(t.valid()).toBe(true);
  });
  it('removes a buff when combat ends', () => {
    const t = table([10], { itemId: homebrew.id }, { homebrew, homebrewPatch: { timedBuff: {
      duration: 'Até o fim do próximo turno', effects: [{ type: 'resistance', damageType: 'fire' }],
    } } });
    expect(applied(t.session.handle(GM.playerId, { kind: 'combat.start', data: { tokenIds: [t.thorin, t.target] } }))).toBe(true);
    expect(applied(t.use())).toBe(true);
    expect(t.character().adjustments[0]?.until).toMatchObject({ at: 'turn_end', tokenId: t.thorin });
    expect(t.session.deps.characterSheet(t.character())?.defenses.resistances.map(r => r.damageType)).toContain('fire');
    expect(applied(t.session.handle(GM.playerId, { kind: 'combat.end', data: {} }))).toBe(true);
    expect(t.character().adjustments).toEqual([]);
    expect(t.valid()).toBe(true);
  });
});

describe('Published composite homebrew activities', () => {
  it('heals and applies a timed defense with one unit and one use', () => {
    const homebrew = ItemSchema.parse({ id: 'homebrew_composite_potion', name: 'Composite potion', kind: 'magic_item', category: 'potion',
      rarity: 'common', activation: 'carried', consumable: true, use: {
        duration: 'Até o início do próximo turno', parts: [
          { kind: 'heal', dice: '2d4+2' },
          { kind: 'buff', effects: [{ type: 'flat_bonus', target: 'ac', value: 1 }] },
        ],
      } });
    const t = table([3], { itemId: homebrew.id, quantity: 2 }, { homebrew, homebrewPatch: { timedBuff: {
      duration: 'Até o início do próximo turno', healing: { dice: '2d4+2', temporary: false }, effects: [{ type: 'flat_bonus', target: 'ac', value: 2 }],
    } } });
    const sheet = () => t.session.deps.characterSheet(t.character());
    const baseline = sheet()?.ac.total ?? 0;
    t.hurt(20);
    expect(rejection(t.use())).toBe('rule_violation');
    expect(t.character().hp.damage).toBe(20);
    expect(t.character().inventory.items[0]?.quantity).toBe(2);
    expect(applied(t.session.handle(GM.playerId, { kind: 'combat.start', data: { tokenIds: [t.thorin, t.target] } }))).toBe(true);
    expect(applied(t.use())).toBe(true);
    expect(t.character().hp.damage).toBe(12);
    expect(sheet()?.ac.total).toBe(baseline + 2);
    expect(t.character().inventory.items[0]?.quantity).toBe(1);
    expect(t.session.state.chat.filter(e => e.kind === 'item_used')).toHaveLength(1);
    expect(applied(t.session.handle(GM.playerId, { kind: 'combat.end', data: {} }))).toBe(true);
    expect(sheet()?.ac.total).toBe(baseline);
    expect(t.character().hp.damage).toBe(12);
    expect(t.valid()).toBe(true);
  });
  it('resolves combined damage in a single proposal and consumes once', () => {
    const homebrew = ItemSchema.parse({ id: 'homebrew_mixed_damage', name: 'Mixed damage', kind: 'gear', activation: 'carried', consumable: true,
      use: { parts: [{ kind: 'damage', damage: [{ dice: '1d6', type: 'acid' }, { dice: '1d4', type: 'fire' }] }] } });
    const t = table([3], { itemId: homebrew.id, quantity: 2 }, { homebrew });
    expect(applied(t.use({ self: false, targetTokenIds: [t.target] }))).toBe(true);
    expect(Object.values(t.session.state.proposals).map(p => p.amount)).toEqual([6]);
    expect(t.character().inventory.items[0]?.quantity).toBe(1);
    expect(t.valid()).toBe(true);
  });
});

describe('Published fixed advancement manuals', () => {
  it('requires GM approval, consumes once, caps ability and grants native proficiency', () => {
    const homebrew = ItemSchema.parse({ id: 'homebrew_training_manual', name: 'Training manual', kind: 'magic_item',
      category: 'wondrous', rarity: 'rare', activation: 'carried', consumable: true, use: { parts: [
        { kind: 'permanent', effects: [{ type: 'ability_increase', ability: 'str', value: 1, max: 20 }] },
      ] } });
    const t = table([3], { itemId: homebrew.id, quantity: 2 }, { homebrew, homebrewPatch: { advancement: [
      { type: 'ability_increase', ability: 'str', value: 2, max: 20 },
      { type: 'grant_proficiency', category: 'skill', id: 'arcana' },
    ] } });
    const sheet = () => t.session.deps.characterSheet(t.character());
    expect(sheet()?.abilities.str.total).toBe(18);
    expect(sheet()?.skills.arcana.proficiency).toBe('none');
    expect(rejection(t.use())).toBe('not_allowed');
    expect(t.character().inventory.items[0]?.quantity).toBe(2);
    expect(rejection(t.use({ self: false, targetTokenIds: [t.target] }, GM.playerId))).toBe('rule_violation');
    expect(applied(t.use({}, GM.playerId))).toBe(true);
    expect(sheet()?.abilities.str.total).toBe(20);
    expect(sheet()?.skills.arcana.proficiency).toBe('proficient');
    expect(t.character().inventory.items[0]?.quantity).toBe(1);
    expect(applied(t.use({}, GM.playerId))).toBe(true);
    expect(sheet()?.abilities.str.total).toBe(20);
    expect(sheet()?.skills.arcana.proficiency).toBe('proficient');
    expect(t.character().inventory.items).toEqual([]);
    expect(t.valid()).toBe(true);
  });
});

describe('Published mundane homebrew armor', () => {
  it('uses the native medium armor formula and stealth rules only while equipped', () => {
    const homebrew = ItemSchema.parse({ id: 'homebrew_medium_armor', name: 'Medium armor', kind: 'armor', category: 'medium', activation: 'equipped',
      effects: [{ type: 'set_base_ac', base: 14, abilities: ['dex'], dexCap: 2 }] });
    const t = table([3], { itemId: homebrew.id }, { homebrew, homebrewPatch: { armor: { category: 'medium', baseAc: 15, maxDex: 0, stealthDisadvantage: true } } });
    const sheet = () => t.session.deps.characterSheet(t.character());
    const baseline = sheet()?.ac.total ?? 0;
    const instanceId = t.character().inventory.items[0]?.instanceId ?? '';
    expect(applied(t.session.handle(ANA.playerId, { kind: 'inventory.update', data: { characterId: t.id, instanceId, equipped: true } }))).toBe(true);
    expect(sheet()?.ac.total).toBeGreaterThan(baseline);
    expect(sheet()?.skills.stealth.roll.mode).toBe('disadvantage');
    expect(applied(t.session.handle(ANA.playerId, { kind: 'inventory.update', data: { characterId: t.id, instanceId, equipped: false } }))).toBe(true);
    expect(sheet()?.ac.total).toBe(baseline);
    expect(t.valid()).toBe(true);
  });
  it('applies a native shield bonus to a trained wearer', () => {
    const homebrew = ItemSchema.parse({ id: 'homebrew_shield', name: 'Shield', kind: 'armor', category: 'shield', activation: 'equipped',
      effects: [{ type: 'flat_bonus', target: 'ac', value: 2 }] });
    const t = table([3], { itemId: homebrew.id }, { homebrew, homebrewPatch: { armor: { category: 'shield', baseAc: 3 } } });
    const sheet = () => t.session.deps.characterSheet(t.character());
    const baseline = sheet()?.ac.total ?? 0;
    const instanceId = t.character().inventory.items[0]?.instanceId ?? '';
    expect(applied(t.session.handle(ANA.playerId, { kind: 'inventory.update', data: { characterId: t.id, instanceId, equipped: true } }))).toBe(true);
    expect(sheet()?.ac.total).toBe(baseline + 3);
    expect(t.valid()).toBe(true);
  });
});

describe('Published mundane homebrew tools', () => {
  it('publishes native tool metadata and preserves inventory without granting proficiency', () => {
    const homebrew = ItemSchema.parse({ id: 'homebrew_music_tool', name: 'Instrument', kind: 'tool', category: 'artisan', ability: 'dex',
      activation: 'carried', utilize: 'Test use', craft: ['Test craft'] });
    const t = table([3], { itemId: homebrew.id, quantity: 2 }, { homebrew, homebrewPatch: { tool: { category: 'musical_instrument', ability: 'cha' } } });
    expect(t.session.deps.item(homebrew.id)).toMatchObject({ kind: 'tool', category: 'musical_instrument', ability: 'cha', utilize: 'Test use', craft: ['Test craft'] });
    expect(t.character().inventory.items).toMatchObject([{ itemId: homebrew.id, quantity: 2 }]);
    expect(t.session.deps.characterSheet(t.character())?.proficiencies.tools.some(tool => tool.id === homebrew.id)).toBe(false);
    expect(rejection(t.use())).toBe('rule_violation');
    expect(t.character().inventory.items[0]?.quantity).toBe(2);
    expect(t.valid()).toBe(true);
  });
});

describe('Published restoration homebrew', () => {
  it('consumes one unit, removes only selected conditions and exhaustion through the Host', () => {
    const homebrew = ItemSchema.parse({ id: 'homebrew_restore', name: 'Restore', kind: 'magic_item', category: 'potion',
      rarity: 'rare', activation: 'carried', consumable: true, use: { targets: 'one',
        parts: [{ kind: 'restore', conditions: ['blinded', 'poisoned'], exhaustion: true }] } });
    const t = table([4], { itemId: homebrew.id, quantity: 2 }, { homebrew });
    for (const condition of ['blinded', 'poisoned', 'prone'] as const) {
      expect(applied(t.session.handle(GM.playerId, { kind: 'condition.add', data: { target: { characterId: t.id }, condition } }))).toBe(true);
    }
    expect(applied(t.session.handle(GM.playerId, { kind: 'exhaustion.set', data: { target: { characterId: t.id }, level: 3 } }))).toBe(true);
    expect(rejection(t.use({}, BRUNO.playerId))).toBe('not_allowed');
    expect(rejection(t.use({ targetTokenIds: [t.target] }))).toBe('rule_violation');
    expect(t.character().inventory.items[0]?.quantity).toBe(2);
    expect(applied(t.use())).toBe(true);
    expect(t.character().conditions.active).toEqual([{ condition: 'prone' }]);
    expect(t.character().conditions.exhaustion).toBe(0);
    expect(t.character().inventory.items[0]?.quantity).toBe(1);
    expect(t.valid()).toBe(true);
  });
});
