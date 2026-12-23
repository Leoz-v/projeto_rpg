import { randomUUID } from 'node:crypto';
import { inventoryEntryProblems, loadSrdCompendium, type RandomTable, type Rng, seededRng } from 'rules-engine';
import { describe, expect, it } from 'vitest';
import { type Intent, SessionStateSchema, type TreasureCoins, type TreasureItem } from '../../shared/protocol';
import { characterSheet } from '../character-sheet';
import { HostSession } from './executor';

/** Tesouros (nota 0328): sorteio, revisão do mestre e entrega. */
const srd = loadSrdCompendium();
const GM = { playerId: randomUUID(), displayName: 'Mestre' };
const ANA = { playerId: randomUUID(), displayName: 'Ana' };
const COINS: TreasureCoins = { cp: 0, sp: 5, ep: 0, gp: 30, pp: 0 };
const base = seededRng(11);
const rng: Rng = { roll: (sides) => { if (sides < 1) throw new RangeError('dado sem faces'); return base.roll(sides); } };

function setup() {
  const session = new HostSession({ id: randomUUID(), name: 'Mesa' }, GM, {
    rng, now: () => 1763769600000, newId: randomUUID, monsterExists: () => true, assetExists: () => true, compendium: () => srd,
    pruneSteps: (s) => s, itemProblems: (entry) => inventoryEntryProblems(entry, srd), characterSheet: (c) => characterSheet(c, srd).sheet ?? undefined, monsterHpMax: () => 20,
    creature: (id) => srd.creatures.find((x) => x.id === id), item: (id) => srd.items.find((x) => x.id === id), spell: (id) => srd.spells.find((x) => x.id === id),
  });
  session.connect(ANA);
  const ok = (intent: Intent) => {
    const outcome = session.handle(GM.playerId, intent);
    expect(outcome.result, JSON.stringify(outcome.result)).toMatchObject({ status: 'applied' });
    return outcome;
  };
  const refused = (intent: Intent, message: RegExp, who = GM.playerId) => { expect(session.handle(who, intent).result).toMatchObject({ status: 'rejected', message: expect.stringMatching(message) as string }); };
  ok({ kind: 'map.create', data: { name: 'Covil', width: 10, height: 10 } });
  ok({ kind: 'encounter.create', data: { name: 'Covil', description: '', mapId: Object.keys(session.state.maps)[0] ?? '', tokenIds: [] } });
  ok({ kind: 'character.create', data: { name: 'Ana', ownerId: ANA.playerId } });
  const encounter = () => { const found = Object.values(session.state.encounters ?? {})[0]; if (!found) throw new Error('sem encontro'); return found; };
  const character = () => { const found = Object.values(session.state.characters)[0]; if (!found) throw new Error('sem personagem'); return found; };
  const give = (target: 'encounter' | 'character', items: TreasureItem[], coins = COINS): Intent => ({ kind: 'treasure.give', data: {
    target: target === 'encounter' ? { encounterId: encounter().id, expectedRevision: encounter().revision } : { characterId: character().id }, items, coins,
  } });
  return { session, ok, refused, encounter, character, give };
}

describe('treasure.give', () => {
  it('adds coins and items to the loot of an encounter, one copy per charged item', () => {
    const { session, ok, refused, encounter, give } = setup();
    refused(give('encounter', []), /mestre/i, ANA.playerId);
    ok(give('encounter', [{ itemId: 'potion_of_healing', variantId: 'greater', quantity: 3 }, { itemId: 'wand_of_magic_missiles', quantity: 2 }]));
    expect(encounter().inventory.currency).toEqual(COINS);
    expect(encounter().inventory.items.map(({ itemId, quantity }) => [itemId, quantity])).toEqual([['potion_of_healing', 3], ['wand_of_magic_missiles', 1], ['wand_of_magic_missiles', 1]]);
    ok(give('encounter', []));
    expect(encounter()).toMatchObject({ revision: 3, inventory: { currency: { sp: 10, gp: 60 } } });
    expect(encounter().inventory.items).toHaveLength(3);
    expect(SessionStateSchema.safeParse(session.state).success).toBe(true);
  });

  it('goes straight to a character, and changes nothing when an item is incomplete or the encounter changed', () => {
    const { session, ok, refused, character, encounter, give } = setup();
    ok(give('character', [{ itemId: 'weapon_plus', variantId: 'plus_1', baseItemId: 'longsword', quantity: 1 }]));
    expect(character().inventory).toMatchObject({ currency: { sp: 5, gp: 30 }, items: [{ itemId: 'weapon_plus', variantId: 'plus_1', baseItemId: 'longsword', equipped: false, attuned: false }] });
    const before = session.state;
    refused(give('character', [{ itemId: 'rope', quantity: 1 }, { itemId: 'weapon_plus', quantity: 1 }]), /variante/);
    refused(give('character', [{ itemId: 'wand_of_magic_missiles', quantity: 9999 }]), /Limite/);
    refused({ kind: 'treasure.give', data: { target: { encounterId: encounter().id, expectedRevision: 9 }, items: [], coins: COINS } }, /alterado/);
    expect(session.state).toEqual(before);
  });
});

describe('drawn treasure', () => {
  it('stays with the GM and can always be stored as it came', () => {
    const { session, ok } = setup();
    for (let i = 0; i < 12; i += 1) {
      const { change } = ok({ kind: 'treasure.generate', data: { party: { count: 4, level: 1 + i }, size: 'large' } });
      const entry = session.state.chat.at(-1);
      if (entry?.kind !== 'treasure_generated' || !change) throw new Error('sem tesouro');
      expect(entry.items.length).toBeGreaterThan(0);
      for (const { name } of entry.items) expect(JSON.stringify(session.patchFor(change, ANA.playerId))).not.toContain(name);
      const encounter = Object.values(session.state.encounters ?? {})[0];
      if (!encounter) throw new Error('sem encontro');
      ok({ kind: 'treasure.give', data: { target: { encounterId: encounter.id, expectedRevision: encounter.revision }, coins: entry.coins, items: entry.items.map(({ itemId, variantId, baseItemId, spellId, quantity }) => ({ itemId, quantity, ...(variantId ? { variantId } : {}), ...(baseItemId ? { baseItemId } : {}), ...(spellId ? { spellId } : {}) })) } });
    }
    expect(session.viewFor(ANA.playerId).chat.every((each) => each.kind === 'hidden_roll' && each.silent)).toBe(true);
  });

  it('comes complete from a table roll, for the GM only', () => {
    const { session, ok } = setup();
    const table: RandomTable = { name: 'Cofre', dice: '1d4', rows: [{ min: 1, max: 4, results: [{ kind: 'item', name: 'Spell Scroll', itemId: 'spell_scroll', variantId: 'level_1', count: '1' }, { kind: 'item', name: 'Coisa do livro', count: '1' }, { kind: 'coins', coin: 'gp', amount: '2', times: 100 }] }] };
    ok({ kind: 'roll_table.create', data: { table } });
    const id = Object.keys(session.state.rollTables ?? {})[0] ?? '';
    ok({ kind: 'roll_table.roll', data: { id, visibility: 'public' } });
    const entry = session.state.chat.at(-1);
    if (entry?.kind !== 'roll') throw new Error('sem rolagem');
    expect(entry.tableOutcome).toMatchObject({ creatures: [], coins: { gp: 200 }, items: [{ itemId: 'spell_scroll', variantId: 'level_1', spellId: expect.any(String) as string, quantity: 1 }] });
    expect(entry.tableResult).toMatch(/^1 × Spell Scroll \(Level 1\) · .+\n1 × Coisa do livro\n200 PO$/);
    expect(session.viewFor(ANA.playerId).chat.at(-1)).not.toHaveProperty('tableOutcome');
  });
});
