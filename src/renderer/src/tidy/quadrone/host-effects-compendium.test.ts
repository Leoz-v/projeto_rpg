import { describe, expect, it, vi } from 'vitest';
import { FoundryBridgeAdapter } from './FoundryBridgeAdapter';
import { compendiumIntentData, isCompendiumItem, type CompendiumItem } from './compendium';
import type { ProjetoRpgHostBridge } from './host-api';

const sword: CompendiumItem = {
  id: 'sword', name: 'Sword', kind: 'weapon', attunement: false, variants: [], bases: [],
};
const scroll: CompendiumItem = {
  ...sword, id: 'scroll', name: 'Scroll', kind: 'magic_item',
  variants: [{ id: 'first', name: 'Level 1', spells: [{ id: 'shield', name: 'Shield' }] }],
  bases: [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }],
};
const service: CompendiumItem = { ...sword, id: 'service', service: { per: 'day' } };

function makeBridge(overrides: Partial<ProjetoRpgHostBridge> = {}): ProjetoRpgHostBridge {
  return {
    characterSheet: async () => ({ ok: false, error: { code: 'TEST', message: 'unused' } }),
    sendIntent: async () => ({ ok: true, value: { status: 'applied' } }),
    ...overrides,
  };
}

describe('host adjustment actions', () => {
  it('adds and removes authoritative adjustments', async () => {
    const bridge = makeBridge();
    const sendIntent = vi.spyOn(bridge, 'sendIntent');
    const adapter = new FoundryBridgeAdapter(bridge);
    const effects = [{ type: 'flat_bonus', target: 'hp_max', value: 5 }];
    expect(await adapter.addAdjustment('pc', '  Bonus  ', effects)).toBeNull();
    expect(sendIntent).toHaveBeenCalledWith({ kind: 'adjustment.add', data: { characterId: 'pc', name: 'Bonus', effects } });
    expect(await adapter.removeAdjustment('pc', 'effect-id')).toBeNull();
    expect(sendIntent).toHaveBeenCalledWith({ kind: 'adjustment.remove', data: { characterId: 'pc', adjustmentId: 'effect-id' } });
  });

  it('rejects invalid adjustments and returns host rejections', async () => {
    const bridge = makeBridge({ sendIntent: async () => ({ ok: true, value: { status: 'rejected', message: 'GM only' } }) });
    const sendIntent = vi.spyOn(bridge, 'sendIntent');
    const adapter = new FoundryBridgeAdapter(bridge);
    expect(await adapter.addAdjustment('pc', '', [{}])).not.toBeNull();
    expect(await adapter.addAdjustment('pc', 'x', [])).not.toBeNull();
    expect(await adapter.addAdjustment('pc', 'x', [null])).not.toBeNull();
    expect(sendIntent).not.toHaveBeenCalled();
    expect(await adapter.addAdjustment('pc', 'x', [{ type: 'flat_bonus', target: 'ac', value: 1 }])).toBe('GM only');
  });
});

describe('host compendium', () => {
  it('validates item summaries and reports malformed or failed searches', async () => {
    expect(isCompendiumItem(sword)).toBe(true);
    expect(isCompendiumItem({ ...sword, variants: [{ id: 'x' }] })).toBe(false);
    const adapter = new FoundryBridgeAdapter(makeBridge({ searchItems: async () => ({ ok: true, value: [sword] }) }));
    expect(await adapter.searchCompendiumItems(' sword ')).toEqual({ ok: true, value: [sword] });
    adapter.setHostBridge(makeBridge({ searchItems: async () => ({ ok: true, value: [null] }) }));
    expect(await adapter.searchCompendiumItems('sword')).toMatchObject({ ok: false, error: { code: 'INVALID_ITEMS' } });
    adapter.setHostBridge(makeBridge({ searchItems: async () => { throw new Error('offline'); } }));
    expect(await adapter.searchCompendiumItems('sword')).toMatchObject({ ok: false, error: { message: 'offline' } });
  });

  it('validates variants, bases, spells and quantity', () => {
    expect(compendiumIntentData(scroll, { quantity: 1 })).toBeNull();
    expect(compendiumIntentData(scroll, { quantity: 1, variantId: 'first', baseItemId: 'a', spellId: 'wrong' })).toBeNull();
    expect(compendiumIntentData(scroll, { quantity: 1, variantId: 'first', baseItemId: 'a', spellId: 'shield' })).toEqual({
      kind: 'inventory.add', data: { itemId: 'scroll', quantity: 1, variantId: 'first', baseItemId: 'a', spellId: 'shield' },
    });
    for (const quantity of [NaN, -1, 0, 1.5, 10000]) expect(compendiumIntentData(sword, { quantity })).toBeNull();
    expect(compendiumIntentData(service, { quantity: 1001 })).toBeNull();
  });

  it('routes service payments separately from inventory additions', async () => {
    const bridge = makeBridge();
    const sendIntent = vi.spyOn(bridge, 'sendIntent');
    const adapter = new FoundryBridgeAdapter(bridge);
    expect(await adapter.addCompendiumItem('pc', sword, { quantity: 2 })).toBeNull();
    expect(sendIntent).toHaveBeenCalledWith({ kind: 'inventory.add', data: { characterId: 'pc', itemId: 'sword', quantity: 2 } });
    expect(await adapter.addCompendiumItem('pc', service, { quantity: 3 })).toBeNull();
    expect(sendIntent).toHaveBeenCalledWith({ kind: 'inventory.pay', data: { characterId: 'pc', itemId: 'service', quantity: 3 } });
  });
});
