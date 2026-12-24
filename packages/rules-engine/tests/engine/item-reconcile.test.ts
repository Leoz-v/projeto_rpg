import { describe, expect, it } from 'vitest';
import { publishedItemChangeProblem, reconcileInventoryEntry } from '../../src/engine';
import { ItemSchema, type InventoryEntry, type Item, type MagicItem } from '../../src/schemas';
import { loadSrdCompendium } from '../../src/srd';

/** A mecânica de um item publicado muda e as cópias se ajustam (nota 0248). */

const srd = loadSrdCompendium();
const find = <T extends Item>(test: (item: Item) => item is T): T => {
  const item = srd.items.find(test);
  if (!item) throw new Error('SRD item missing');
  return item;
};
const isMagic = (item: Item): item is MagicItem => item.kind === 'magic_item';
const charged = find((i): i is MagicItem => isMagic(i) && i.charges !== undefined && i.attunement !== undefined && i.variants.length === 0 && !i.base);
const scroll = find((i): i is MagicItem => isMagic(i) && i.id === 'spell_scroll');
const slayer = find((i): i is MagicItem => isMagic(i) && i.id === 'dragon_slayer');
// Uma arma mágica genérica com variantes (como Weapon, +1/+2/+3), montada para o teste.
const generic: MagicItem = { ...slayer, variants: scroll.variants.slice(0, 2).map((v) => ({ ...v, scroll: undefined })) };
const longsword = srd.items.find((i) => i.id === 'longsword');
if (!longsword || longsword.kind !== 'weapon') throw new Error('longsword missing');

const homebrew = <T extends Item>(item: T): T => ({ ...item, id: 'homebrew_x' });
const compendiumWith = (item: Item) => ({ ...srd, items: [...srd.items, item] });
const entry = (extra: Partial<InventoryEntry>): InventoryEntry => ({ instanceId: 'a', itemId: 'homebrew_x', quantity: 1, equipped: false, attuned: false, ...extra });

describe('published item changes (note 0248)', () => {
  it('refuses another kind of item and shield/armor swaps', () => {
    const armor = srd.items.find((i) => i.kind === 'armor' && i.category === 'light');
    const shield = srd.items.find((i) => i.kind === 'armor' && i.category === 'shield');
    if (!armor || !shield) throw new Error('armor missing');
    expect(publishedItemChangeProblem(longsword, { ...charged, id: longsword.id })).toContain('tipo');
    expect(publishedItemChangeProblem(armor, { ...shield, id: armor.id })).toContain('escudo');
    expect(publishedItemChangeProblem(longsword, { ...longsword, name: 'Outra' })).toBeUndefined();
  });

  it('keeps an untouched copy as the same object', () => {
    const item = homebrew(charged);
    const copy = entry({ attuned: true, chargesSpent: 1 });
    expect(reconcileInventoryEntry(copy, item, { ...item, name: 'Renomeado' }, compendiumWith(item))).toEqual({ entry: copy, changes: [] });
  });

  it('preserves spent activity uses and rejects incompatible revisions', () => {
    const before = ItemSchema.parse({ id: 'homebrew_x', name: 'Kit', kind: 'gear', activities: [{ id: 'recover', name: 'Recover', uses: { max: 3, recovery: 'dawn' }, use: { parts: [{ kind: 'heal', dice: '1d4' }] } }] });
    const copy = entry({ activityUsesSpent: { recover: 2 } });
    const changed = { ...before, name: 'New kit' };
    expect(reconcileInventoryEntry(copy, before, changed, compendiumWith(changed)).entry).toBe(copy);
    const removed = ItemSchema.parse({ id: 'homebrew_x', name: 'Kit', kind: 'gear' });
    expect(reconcileInventoryEntry(copy, before, removed, compendiumWith(removed)).problem).toContain('usos gastos');
    const smaller = ItemSchema.parse({ id: 'homebrew_x', name: 'Kit', kind: 'gear', activities: [{ id: 'recover', name: 'Recover', uses: { max: 1, recovery: 'dawn' }, use: { parts: [{ kind: 'heal', dice: '1d4' }] } }] });
    expect(reconcileInventoryEntry(copy, before, smaller, compendiumWith(smaller)).problem).toContain('usos gastos');
  });

  it('caps spent charges, drops charges and attunement the item no longer has', () => {
    const before = homebrew(charged);
    const fewer = { ...before, charges: { max: 2 } };
    const copy = entry({ attuned: true, chargesSpent: 5 });
    expect(reconcileInventoryEntry(copy, before, fewer, compendiumWith(fewer))).toMatchObject({ entry: { chargesSpent: 2, attuned: true }, changes: ['as cargas gastas caem para 2 (o novo máximo)'] });
    const plain: MagicItem = { ...before, charges: undefined, attunement: undefined };
    const result = reconcileInventoryEntry(copy, before, plain, compendiumWith(plain));
    expect(result.entry).toMatchObject({ attuned: false });
    expect(result.entry.chargesSpent).toBeUndefined();
    expect(result.changes).toHaveLength(2);
  });

  it('moves a removed variant to the first one and a base that no longer fits to one that does', () => {
    const before = homebrew(generic);
    const [first, second] = before.variants;
    if (!first || !second) throw new Error('variants missing');
    const after: MagicItem = { ...before, variants: [first], base: { kind: 'weapon', ids: ['longsword'], categories: [] } };
    const copy = entry({ variantId: second.id, baseItemId: 'dagger', equipped: true });
    const result = reconcileInventoryEntry(copy, before, after, compendiumWith(after));
    expect(result.entry).toMatchObject({ variantId: first.id, equipped: true });
    // Uma base só: a cópia passa a usá-la sem guardar o id.
    expect(result.entry.baseItemId).toBeUndefined();
    expect(result.changes).toEqual([`a variante passa a ser ${first.name}`, 'o item base passa a ser Longsword']);
  });

  it('preserves explicit training and refuses revising a trained copy into another physical type', () => {
    const before = homebrew(generic);
    const copy = entry({ variantId: before.variants[0]?.id, baseItemId: 'longsword', trainingOverride: false });
    expect(reconcileInventoryEntry(copy, before, { ...before, name: 'Revised' }, compendiumWith(before)).entry).toBe(copy);
    const after: MagicItem = { ...before, base: { kind: 'armor', ids: [], categories: ['light'] } };
    expect(reconcileInventoryEntry(copy, before, after, compendiumWith(after)).problem).toContain('treinamento');
  });

  it('unequips and unbinds the pact weapon when the base stops being a weapon', () => {
    const before = homebrew(generic);
    const after: MagicItem = { ...before, base: { kind: 'armor', ids: [], categories: ['light'] } };
    const copy = entry({ variantId: before.variants[0]?.id, baseItemId: 'longsword', equipped: true, pact: true });
    const result = reconcileInventoryEntry(copy, before, after, compendiumWith(after));
    expect(result.entry.equipped).toBe(false);
    expect(result.entry.pact).toBeUndefined();
    expect(result.entry.baseItemId).not.toBe('longsword');
    expect(result.changes).toContain('foi desequipado');
    expect(result.changes).toContain('deixa de ser a arma do pacto');
  });

  it('refuses a scroll whose stored spell no longer fits', () => {
    const before = homebrew(scroll);
    const first = before.variants.find((v) => v.scroll?.level === 1);
    const third = before.variants.find((v) => v.scroll?.level === 3);
    const spell = srd.spells.find((s) => s.level === 1 && s.classes.includes('wizard'));
    if (!first || !third || !spell) throw new Error('scroll data missing');
    const copy = entry({ variantId: first.id, spellId: spell.id });
    expect(reconcileInventoryEntry(copy, before, { ...before, name: 'Outro' }, compendiumWith(before)).changes).toEqual([]);
    const after: MagicItem = { ...before, variants: [third] };
    expect(reconcileInventoryEntry(copy, before, after, compendiumWith(after)).problem).toContain('círculo novo');
  });
});
