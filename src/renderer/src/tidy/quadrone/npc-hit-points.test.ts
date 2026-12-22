import { describe, expect, it, vi } from 'vitest';
import { FoundryBridgeAdapter } from './FoundryBridgeAdapter';
import { npcHpChange, parseNpcHpAmount, resolveNpcHitPoints } from './sheets/npc-hit-points';
import type { ProjetoRpgHostBridge } from './host-api';

describe('NPC HP contract', () => {
  it('uses host damage rather than defaulting injured tokens to full HP', () => {
    expect(resolveNpcHitPoints({ max: 20, damage: 8, temp: 4 }, 7)).toEqual({ max: 20, current: 12, temp: 4 });
    expect(resolveNpcHitPoints({ max: 7, damage: 0, temp: 0 }, 7)).toEqual({ max: 7, current: 7, temp: 0 });
    expect(resolveNpcHitPoints({ max: 7, damage: 10, temp: 0 }, 7).current).toBe(0);
  });

  it('accepts old bridge snapshots and template previews', () => {
    expect(resolveNpcHitPoints({ max: 10, current: 3, temp: 2 }, 7)).toEqual({ max: 10, current: 3, temp: 2 });
    expect(resolveNpcHitPoints(null, 7)).toEqual({ max: 7, current: 7, temp: 0 });
  });

  it('validates maximum and temporary HP', () => {
    expect(parseNpcHpAmount('0', 'max')).toBeNull();
    expect(parseNpcHpAmount('0', 'temp')).toBe(0);
    expect(parseNpcHpAmount('100000', 'max')).toBe(100000);
    for (const raw of ['', '1.5', '-2', '12abc', '100001']) {
      expect(parseNpcHpAmount(raw, 'max')).toBeNull();
    }
  });

  it('sends changes to the selected token, never the monster template', async () => {
    const bridge: ProjetoRpgHostBridge = {
      characterSheet: async () => ({ ok: false, error: { code: 'TEST', message: 'unused' } }),
      sendIntent: async () => ({ ok: true, value: { status: 'applied' } }),
    };
    const sendIntent = vi.fn(bridge.sendIntent);
    const adapter = new FoundryBridgeAdapter({ ...bridge, sendIntent });
    expect(await adapter.changeTokenHitPoints('token-a', 'max', 22)).toBeNull();
    expect(await adapter.changeTokenHitPoints('token-b', 'temp', 4)).toBeNull();
    expect(await adapter.changeTokenHitPoints('token-a', 'max', 0)).not.toBeNull();
    expect(sendIntent.mock.calls).toEqual([
      [{ kind: 'hp.change', data: { target: { tokenId: 'token-a' }, change: { kind: 'max', amount: 22 } } }],
      [{ kind: 'hp.change', data: { target: { tokenId: 'token-b' }, change: { kind: 'temp', amount: 4 } } }],
    ]);
    expect(await adapter.addMaxHpAdjustment('pc', -5)).toBeNull();
    expect(sendIntent).toHaveBeenLastCalledWith({
      kind: 'adjustment.add', data: { characterId: 'pc', name: 'Ajuste de PV máximos (Tidy)', effects: [{ type: 'flat_bonus', target: 'hp_max', value: -5 }] },
    });
  });
});

describe('NPC shared HP editor', () => {
  it('maintains signed damage/healing and absolute token maximum semantics', () => {
    expect(npcHpChange('value', 10, '-3')).toEqual({ kind: 'damage', amount: 3 });
    expect(npcHpChange('value', 10, '5')).toEqual({ kind: 'damage', amount: 5 });
    expect(npcHpChange('value', 10, '+3')).toEqual({ kind: 'healing', amount: 3 });
    expect(npcHpChange('temp', 8, '-9')).toEqual({ kind: 'temp', amount: 0 });
    expect(npcHpChange('temp', 8, '+4')).toEqual({ kind: 'temp', amount: 12 });
    expect(npcHpChange('max', 10, '20')).toEqual({ kind: 'max', amount: 20 });
    expect(npcHpChange('max', 10, '+5')).toBeNull();
    expect(npcHpChange('value', 10, 'nan')).toBeNull();
  });
});
