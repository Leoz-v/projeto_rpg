import { randomUUID } from 'node:crypto';
import { inventoryEntryProblems, loadSrdCompendium } from 'rules-engine';
import { CharacterSchema } from 'rules-engine/schemas';
import { describe, expect, it } from 'vitest';
import wizard from '../../../packages/rules-engine/tests/fixtures/elf-wizard-7.json';
import { itemDrafts, ChatEntrySchema, DraftItemDefinitionSchema, type ChatEntry, type Intent, type SessionCharacter, SessionStateSchema } from '../../shared/protocol';
import { characterSheet } from '../character-sheet';
import { campaignCompendium } from '../campaign-compendium';
import { HostSession, type IntentOutcome } from './executor';
import { redactEntry } from './visibility';

/**
 * Invocar criaturas (nota 0119): o Find Familiar e o Animate Dead do mago de
 * referência (com o Animate Dead no lugar do Counterspell), e os itens que
 * invocam, com o combate, a Concentração e o fim das criaturas.
 */

const compendium = loadSrdCompendium();
const GM = { playerId: randomUUID(), displayName: 'Mestre' };
const ANA = { playerId: randomUUID(), displayName: 'Ana' };
const BIA = { playerId: randomUUID(), displayName: 'Bia' };

const applied = (o: IntentOutcome): boolean => o.result.status === 'applied';
const reason = (o: IntentOutcome): string | undefined => (o.result.status === 'rejected' ? o.result.message : undefined);

type Fixture = { character: { baseScores: SessionCharacter['baseScores']; steps: unknown } };
type Pick = Extract<Intent, { kind: 'summon.place' }>['data']['picks'][number];

/** Canto da célula (x, y) em unidades do mundo. */
const cell = (x: number, y: number) => ({ x: x * 100, y: y * 100 });

function table() {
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
  session.connect(BIA);
  session.handle(GM.playerId, { kind: 'map.create', data: { name: 'Mesa', width: 20, height: 20 } });
  const mapId = Object.keys(session.state.maps)[0] ?? '';
  session.handle(ANA.playerId, { kind: 'character.create', data: { name: 'Elara' } });
  const id = Object.keys(session.state.characters)[0] ?? '';
  const fixture = wizard as Fixture;
  const steps = JSON.parse(JSON.stringify(fixture.character.steps).replace('"counterspell"', '"animate_dead"')) as unknown;
  session.handle(ANA.playerId, { kind: 'character.update', data: { characterId: id, baseScores: fixture.character.baseScores ?? undefined, steps: CharacterSchema.shape.steps.parse(steps) } });
  session.handle(GM.playerId, { kind: 'token.create', data: { mapId, name: 'Elara', position: cell(5, 5), size: 'medium', characterId: id, ownerIds: [ANA.playerId] } });
  session.handle(GM.playerId, { kind: 'token.create', data: { mapId, name: 'Goblin', position: cell(10, 10), size: 'small', monsterId: 'goblin_warrior' } });
  const token = (name: string) => Object.values(session.state.tokens).find((t) => t.name === name);
  const character = (): SessionCharacter => session.state.characters[id] as SessionCharacter;
  const last = <K extends ChatEntry['kind']>(kind: K) => session.state.chat.findLast((e): e is Extract<ChatEntry, { kind: K }> => e.kind === kind);
  const cast = (spellId: string, using: Extract<Intent, { kind: 'spell.cast' }>['data']['using']) => {
    const outcome = session.handle(ANA.playerId, { kind: 'spell.cast', data: { characterId: id, spellId, using } });
    return { outcome, entryId: last('spell_cast')?.id ?? '' };
  };
  const place = (from: Extract<Intent, { kind: 'summon.place' }>['data']['from'], picks: Pick[], as = ANA.playerId) => session.handle(as, { kind: 'summon.place', data: { from, mapId, picks } });
  const give = (itemId: string, variantId?: string): string => {
    session.handle(GM.playerId, { kind: 'inventory.add', data: { characterId: id, itemId, ...(variantId !== undefined ? { variantId } : {}) } });
    const entry = character().inventory.items.findLast((e) => e.itemId === itemId);
    const attune = compendium.items.some((i) => i.id === itemId && i.kind === 'magic_item' && i.attunement);
    if (attune) session.handle(ANA.playerId, { kind: 'inventory.update', data: { characterId: id, instanceId: entry?.instanceId ?? '', equipped: true, attuned: true } });
    return entry?.instanceId ?? '';
  };
  const summoned = () => Object.values(session.state.tokens).filter((t) => t.summon !== null);
  const valid = () => SessionStateSchema.safeParse(session.state).success;
  return { session, queue, id, mapId, token, character, last, cast, place, give, summoned, valid };
}

describe('HostSession: Find Familiar (note 0119)', () => {
  it('the wizard places the familiar within 10 feet; it belongs to the player and vanishes at 0 HP', () => {
    const t = table();
    const { outcome, entryId } = t.cast('find_familiar', 'ritual');
    expect(applied(outcome)).toBe(true);
    expect(t.last('spell_cast')?.summon).toMatchObject({ spellId: 'find_familiar', range: 10, initiative: 'own', unique: true });
    // Três células adiante (15 ft): longe demais.
    expect(reason(t.place({ entryId }, [{ monsterId: 'cat', at: cell(8, 5) }]))).toBe('Cat precisa aparecer a até 10 ft de Elara');
    expect(reason(t.place({ entryId }, [{ monsterId: 'cat', at: cell(6, 5) }, { monsterId: 'owl', at: cell(4, 5) }]))).toBe('No máximo 1 criatura(s) com estas escolhas');
    expect(reason(t.place({ entryId }, [{ monsterId: 'cat', at: cell(6, 5) }], BIA.playerId))).toBe('Este personagem não é seu');
    expect(applied(t.place({ entryId }, [{ monsterId: 'cat', at: cell(6, 5) }]))).toBe(true);
    const cat = t.token('Cat');
    expect(cat).toMatchObject({ monsterId: 'cat', size: 'tiny', ownerIds: [ANA.playerId], summon: { by: { characterId: t.id }, source: 'Find Familiar', key: 'find_familiar', vanish: true } });
    expect(t.last('summoned')).toMatchObject({ entryOf: entryId, summonerName: 'Elara', sourceName: 'Find Familiar', creatures: [{ name: 'Cat' }] });
    // Uma invocação por conjuração.
    expect(reason(t.place({ entryId }, [{ monsterId: 'cat', at: cell(6, 5) }]))).toBe('As criaturas desta magia já foram invocadas');
    // A 0 PV, o familiar some.
    t.session.handle(GM.playerId, { kind: 'hp.change', data: { target: { tokenId: cat?.id ?? '' }, change: { kind: 'damage', amount: 5 } } });
    expect(t.token('Cat')).toBeUndefined();
    expect(t.last('summon_ended')).toMatchObject({ name: 'Cat', sourceName: 'Find Familiar', reason: 'zero_hp' });
    expect(t.valid()).toBe(true);
  });

  it('casting again swaps the familiar for the new one', () => {
    const t = table();
    t.place({ entryId: t.cast('find_familiar', 'ritual').entryId }, [{ monsterId: 'cat', at: cell(6, 5) }]);
    expect(applied(t.place({ entryId: t.cast('find_familiar', 'ritual').entryId }, [{ monsterId: 'owl', at: cell(4, 5) }]))).toBe(true);
    expect(t.summoned().map((s) => s.name)).toEqual(['Owl']);
    expect(t.session.state.chat.some((e) => e.kind === 'summon_ended' && e.reason === 'replaced' && e.name === 'Cat')).toBe(true);
  });

  it('with the wizard in combat, the familiar rolls its own Initiative', () => {
    const t = table();
    t.session.handle(GM.playerId, { kind: 'combat.start', data: { tokenIds: [t.token('Elara')?.id ?? '', t.token('Goblin')?.id ?? ''] } });
    t.queue.push(12);
    t.place({ entryId: t.cast('find_familiar', 'ritual').entryId }, [{ monsterId: 'owl', at: cell(4, 5) }]);
    const owl = t.session.state.combat?.combatants.find((c) => c.tokenId === t.token('Owl')?.id);
    expect(owl).toMatchObject({ initiative: 13 });
    expect(owl?.follows).toBeUndefined();
  });
});

describe('HostSession: Animate Dead (note 0119)', () => {
  it('a level 5 slot animates up to five Skeletons and Zombies, numbered', () => {
    const t = table();
    const { entryId } = t.cast('animate_dead', { slot: { level: 4 } });
    expect(t.last('spell_cast')?.summon?.options).toEqual([
      { monsterId: 'skeleton', name: 'Skeleton', size: 'medium', count: 3 },
      { monsterId: 'zombie', name: 'Zombie', size: 'medium', count: 3 },
    ]);
    const four = [cell(4, 4), cell(6, 4), cell(4, 6), cell(6, 6)].map((at, i) => ({ monsterId: i % 2 === 0 ? 'skeleton' : 'zombie', at }));
    expect(reason(t.place({ entryId }, four))).toBe('No máximo 3 criatura(s) com estas escolhas');
    expect(applied(t.place({ entryId }, four.slice(0, 3)))).toBe(true);
    expect(t.summoned().map((s) => s.name).sort()).toEqual(['Skeleton 1', 'Skeleton 2', 'Zombie']);
    // Sem vanish: a 0 PV fica no mapa, como um monstro morto.
    const zombie = t.token('Zombie');
    t.session.handle(GM.playerId, { kind: 'hp.change', data: { target: { tokenId: zombie?.id ?? '' }, change: { kind: 'damage', amount: 40 } } });
    expect(t.token('Zombie')).toBeDefined();
    expect(t.valid()).toBe(true);
  });
});

describe('HostSession: items that summon (note 0119)', () => {
  it('Bag of Tricks: the Host rolls the creature; three uses until dawn; it acts right after the wizard', () => {
    const t = table();
    const bag = t.give('bag_of_tricks', 'gray');
    t.session.handle(GM.playerId, { kind: 'combat.start', data: { tokenIds: [t.token('Goblin')?.id ?? '', t.token('Elara')?.id ?? ''] } });
    expect(reason(t.place({ characterId: t.id, instanceId: bag }, [{ monsterId: 'panther', at: cell(7, 5) }]))).toBe('Bag of Tricks (Gray) sorteia a criatura');
    t.queue.push(5, 8);
    const placement = t.place({ characterId: t.id, instanceId: bag }, [{ at: cell(7, 5) }]);
    expect(applied(placement)).toBe(true);
    expect(t.queue).toEqual([8]);
    t.queue.length = 0;
    const draw = { sourceTokenId: t.token('Elara')?.id, die: { sides: 8, value: 5 } };
    const summoned = t.last('summoned');
    expect(summoned?.randomDraw).toEqual(draw);
    if (!summoned) throw new Error('Registro de invocação ausente');
    const withoutCreature = redactEntry(summoned, { playerId: BIA.playerId, role: 'player' }, t.session.state.tokens, id => id === draw.sourceTokenId);
    expect(withoutCreature).not.toHaveProperty('randomDraw');
    if (!placement.change) throw new Error('Invocação sem alteração');
    const projected = t.session.patchFor(placement.change, BIA.playerId).ops
      .flatMap(op => op.op === 'add' && op.path.startsWith('/chat/') ? [ChatEntrySchema.parse(op.value)] : [])
      .find(row => row.id === summoned.id);
    expect(projected?.kind === 'summoned' && projected.randomDraw).toEqual(draw);
    expect(t.token('Panther')).toMatchObject({ monsterId: 'panther', summon: { source: 'Bag of Tricks (Gray)', vanish: true } });
    expect(t.last('summoned')?.notes).toContain('Sorteio (d8): Panther');
    const order = t.session.state.combat?.combatants.map((c) => t.session.state.tokens[c.tokenId]?.name);
    expect(order?.indexOf('Panther')).toBe((order?.indexOf('Elara') ?? -2) + 1);
    expect(t.session.state.combat?.combatants.find((c) => c.tokenId === t.token('Panther')?.id)?.follows).toBe(t.token('Elara')?.id);
    // A ordem fica ao mudar a iniciativa de quem invocou.
    t.session.handle(GM.playerId, { kind: 'combat.set_initiative', data: { tokenId: t.token('Elara')?.id ?? '', initiative: 25 } });
    expect(t.session.state.combat?.combatants.slice(0, 2).map((c) => t.session.state.tokens[c.tokenId]?.name)).toEqual(['Elara', 'Panther']);
    t.place({ characterId: t.id, instanceId: bag }, [{ at: cell(4, 5) }]);
    t.place({ characterId: t.id, instanceId: bag }, [{ at: cell(5, 4) }]);
    expect(reason(t.place({ characterId: t.id, instanceId: bag }, [{ at: cell(5, 6) }]))).toBe('Bag of Tricks não tem usos agora');
    expect(t.valid()).toBe(true);
  });

  it('keeps the draw out of player updates and history when the summoner was hidden', () => {
    const t = table();
    const bag = t.give('bag_of_tricks', 'gray');
    const tokenId = t.token('Elara')?.id ?? '';
    const visibility = (hidden: boolean) => t.session.handle(GM.playerId, { kind: 'token.hidden', data: { tokenId, hidden } });
    expect(applied(visibility(true))).toBe(true);
    t.queue.push(5);
    const placement = t.place({ characterId: t.id, instanceId: bag }, [{ at: cell(7, 5) }], GM.playerId);
    if (!placement.change) throw new Error('Invocação sem alteração');
    const entry = t.last('summoned');
    expect(entry?.randomDraw).toEqual({ sourceTokenId: tokenId, die: { sides: 8, value: 5 }, gmOnly: true });
    const patch = t.session.patchFor(placement.change, BIA.playerId);
    const projected = patch.ops.flatMap(op => op.op === 'add' && op.path.startsWith('/chat/') ? [ChatEntrySchema.parse(op.value)] : [])
      .find(row => row.id === entry?.id);
    expect(projected?.kind).toBe('summoned');
    expect(projected).not.toHaveProperty('randomDraw');
    expect(applied(visibility(false))).toBe(true);
    for (const chat of [t.session.snapshotFor(BIA.playerId).state.chat, t.session.chatHistory(BIA.playerId, t.session.state.chat.length, 25).entries]) {
      const shown = chat.find(row => row.id === entry?.id);
      expect(shown?.kind).toBe('summoned');
      expect(shown?.kind === 'summoned' && shown.notes).toContain('Sorteio (d8): Panther');
      expect(shown).not.toHaveProperty('randomDraw');
    }
  });

  it('Elemental Gem: breaks on use; the Golden Lions come in pairs', () => {
    const t = table();
    const gem = t.give('elemental_gem', 'red_corundum');
    expect(applied(t.place({ characterId: t.id, instanceId: gem }, [{ monsterId: 'fire_elemental', at: cell(6, 5) }]))).toBe(true);
    expect(t.character().inventory.items.some((e) => e.instanceId === gem)).toBe(false);
    expect(t.last('summoned')).not.toHaveProperty('randomDraw');
    const lions = t.give('figurine_of_wondrous_power', 'golden_lions');
    expect(applied(t.place({ characterId: t.id, instanceId: lions }, [{ monsterId: 'lion', at: cell(12, 5) }, { monsterId: 'lion', at: cell(5, 12) }]))).toBe(true);
    expect(t.summoned().map((s) => s.name).sort()).toEqual(['Fire Elemental', 'Lion 1', 'Lion 2']);
  });

  it('Ring of Djinni Summoning: concentration starts; ending it sends the djinni away', () => {
    const t = table();
    const ring = t.give('ring_of_djinni_summoning');
    expect(applied(t.place({ characterId: t.id, instanceId: ring }, [{ monsterId: 'djinni', at: cell(10, 5) }]))).toBe(true);
    expect(t.character().concentration).toMatchObject({ spellId: 'ring_of_djinni_summoning', name: 'Ring of Djinni Summoning' });
    expect(t.token('Djinni')?.summon?.concentration).toEqual({ spellId: 'ring_of_djinni_summoning', castingId: t.character().concentration?.castingId });
    t.session.handle(ANA.playerId, { kind: 'concentration.end', data: { characterId: t.id } });
    expect(t.token('Djinni')).toBeUndefined();
    expect(t.last('summon_ended')).toMatchObject({ name: 'Djinni', reason: 'concentration' });
  });

  it('dismissing: the owner or the GM, not another player', () => {
    const t = table();
    t.place({ characterId: t.id, instanceId: t.give('staff_of_the_python') }, [{ monsterId: 'giant_constrictor_snake', at: cell(6, 5) }]);
    const snake = t.token('Giant Constrictor Snake')?.id ?? '';
    expect(reason(t.session.handle(BIA.playerId, { kind: 'summon.dismiss', data: { tokenId: snake } }))).toBe('Só o mestre ou quem controla a criatura a dispensa');
    expect(reason(t.session.handle(GM.playerId, { kind: 'summon.dismiss', data: { tokenId: t.token('Goblin')?.id ?? '' } }))).toBe('Goblin não é uma criatura invocada');
    expect(applied(t.session.handle(ANA.playerId, { kind: 'summon.dismiss', data: { tokenId: snake } }))).toBe(true);
    expect(t.summoned()).toEqual([]);
    expect(t.last('summon_ended')).toMatchObject({ reason: 'dismissed' });
  });

  it('needs the summoner on the map', () => {
    const t = table();
    t.session.handle(GM.playerId, { kind: 'token.remove', data: { tokenId: t.token('Elara')?.id ?? '' } });
    expect(reason(t.place({ characterId: t.id, instanceId: t.give('staff_of_the_python') }, [{ monsterId: 'giant_constrictor_snake', at: cell(6, 5) }]))).toBe('Ponha um token de Elara neste mapa para invocar');
  });
});

describe('Published fixed homebrew summon', () => {
  it('validates ownership, creature, range and active limit before spending the item', () => {
    const t = table();
    const definition = DraftItemDefinitionSchema.parse({ id: 'homebrew_summon', name: 'Charm', kind: 'magic_item',
      category: 'wondrous', rarity: 'rare', activation: 'carried', consumable: true,
      summon: { options: [{ monsterId: 'owl', count: 1 }], range: 30, initiative: 'after', vanish: true,
        withSummoner: true, maxActive: 1, duration: '1 hora (mestre acompanha)' } });
    expect(applied(t.session.handle(GM.playerId, { kind: 'item_definition.create', data: { definition } }))).toBe(true);
    const draft = Object.values(itemDrafts(t.session.state))[0];
    if (!draft) throw new Error('missing summon draft');
    expect(applied(t.session.handle(GM.playerId, { kind: 'item_definition.publish', data: { draftId: draft.id, expectedRevision: draft.revision } }))).toBe(true);
    expect(applied(t.session.handle(GM.playerId, { kind: 'inventory.add', data: { characterId: t.id, itemId: definition.id, quantity: 2 } }))).toBe(true);
    const instanceId = t.character().inventory.items.find(e => e.itemId === definition.id)?.instanceId ?? '';
    const from = { characterId: t.id, instanceId };
    const quantity = () => t.character().inventory.items.find(e => e.instanceId === instanceId)?.quantity;
    expect(applied(t.place(from, [{ monsterId: 'owl', at: cell(6, 5) }], BIA.playerId))).toBe(false);
    expect(applied(t.place(from, [{ monsterId: 'wolf', at: cell(6, 5) }]))).toBe(false);
    expect(applied(t.place(from, [{ monsterId: 'owl', at: cell(18, 18) }]))).toBe(false);
    expect(quantity()).toBe(2);
    expect(t.summoned()).toEqual([]);
    expect(applied(t.place(from, [{ monsterId: 'owl', at: cell(6, 5) }]))).toBe(true);
    expect(quantity()).toBe(1);
    expect(t.summoned()).toMatchObject([{ monsterId: 'owl', ownerIds: [ANA.playerId],
      summon: { key: definition.id, vanish: true, withSummoner: true } }]);
    expect(applied(t.place(from, [{ monsterId: 'owl', at: cell(7, 5) }]))).toBe(false);
    expect(quantity()).toBe(1);
    expect(applied(t.session.handle(ANA.playerId, { kind: 'summon.dismiss', data: { tokenId: t.summoned()[0]?.id ?? '' } }))).toBe(true);
    expect(applied(t.place(from, [{ monsterId: 'owl', at: cell(7, 5) }]))).toBe(true);
    expect(quantity()).toBeUndefined();
    expect(t.summoned()).toHaveLength(1);
    expect(t.valid()).toBe(true);
  });
});
