import { loadSrdCompendium } from 'rules-engine';
import type { MagicItem } from 'rules-engine/schemas';
import { describe, expect, it } from 'vitest';
import type { SessionState } from '../../shared/protocol';
import { itemEditImpact } from './item-edit';

/** As cópias de um item publicado fora dos personagens: grupos e encontros salvos (nota 0248). */

const srd = loadSrdCompendium();
const scroll = srd.items.find((i): i is MagicItem => i.kind === 'magic_item' && i.id === 'spell_scroll');
if (!scroll) throw new Error('scroll missing');
const before: MagicItem = { ...scroll, id: 'homebrew_scroll', name: 'Pergaminho da casa' };
const [cantrip, first] = before.variants;
if (!cantrip || !first) throw new Error('variants missing');
const after: MagicItem = { ...before, variants: [first] };
const compendium = { ...srd, items: [...srd.items, after] };
const row = { itemId: 'homebrew_scroll', variantId: cantrip.id, quantity: 1 };

const state = {
  characters: {}, tokens: {},
  groups: { g: { id: 'g', name: 'Grupo', description: '', memberIds: [], revision: 4, inventory: { currency: { cp: 0, sp: 0, ep: 0, gp: 0, pp: 0 }, items: [{ ...row, instanceId: 'i', equipped: false, attuned: false }] } } },
  encounters: { e: {
    id: 'e', name: 'Covil', description: '', mapId: 'm', tokenIds: [], revision: 1,
    inventory: { currency: { cp: 0, sp: 0, ep: 0, gp: 0, pp: 0 }, items: [] },
    blueprint: { variants: [{ name: 'A', enemies: [{ monsterId: 'goblin', min: 1, positions: [{ x: 0, y: 0 }], equipment: [] }], loot: [{ ...row, chance: 50 }] }] },
  } },
} as unknown as SessionState;

describe('published item copies outside characters (note 0248)', () => {
  it('adjusts group stock and encounter loot and bumps their revisions', () => {
    const impact = itemEditImpact(state, compendium, before, after);
    expect(impact.problem).toBeUndefined();
    expect(impact.owners).toEqual([
      { owner: 'Grupo Grupo', changes: [`a variante passa a ser ${first.name}`] },
      { owner: 'Encontro Covil', changes: [`a variante passa a ser ${first.name}`] },
    ]);
    expect(impact.ops).toMatchObject([
      { op: 'replace', path: '/groups/g', value: { revision: 5, inventory: { items: [{ variantId: first.id }] } } },
      { op: 'replace', path: '/encounters/e', value: { revision: 2, blueprint: { variants: [{ loot: [{ variantId: first.id, chance: 50 }] }] } } },
    ]);
  });

  it('leaves everything alone when no copy changes', () => {
    expect(itemEditImpact(state, compendium, before, { ...before, name: 'Outro nome' })).toEqual({ ops: [], owners: [] });
  });
});
