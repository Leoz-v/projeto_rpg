import { afterEach, describe, expect, it, vi } from 'vitest';
import { selectEscapeWindow } from './sheets/window-escape';
import { FoundryBridgeAdapter } from './FoundryBridgeAdapter';
import { callHost, createWindowVttBridge, type ProjetoRpgHostBridge } from './host-api';

afterEach(() => { vi.unstubAllGlobals(); });

describe('sheet Escape routing', () => {
  const modal = { floating: false, id: 'modal' };
  const otherModal = { floating: false, id: 'other-modal' };
  const floating = { floating: true, id: 'floating' };

  it('selects the top modal even when focus lingers on another sheet', () => {
    expect(selectEscapeWindow([modal, otherModal, floating], floating, false)).toBe(otherModal);
    expect(selectEscapeWindow([modal, otherModal, floating], modal, false)).toBe(otherModal);
    expect(selectEscapeWindow([floating], floating, false)).toBe(floating);
  });

  it('falls back to the latest modal only when focus is outside host controls', () => {
    expect(selectEscapeWindow([modal, otherModal, floating], undefined, true)).toBe(otherModal);
    expect(selectEscapeWindow([floating], undefined, true)).toBeUndefined();
    expect(selectEscapeWindow([modal, floating], undefined, false)).toBeUndefined();
  });
});

describe('host bridge failures', () => {
  const applied: ProjetoRpgHostBridge = {
    characterSheet: async () => ({ ok: false, error: { code: 'TEST', message: 'stub' } }),
    sendIntent: async () => ({ ok: true, value: { status: 'applied' } }),
  };

  it('normalizes synchronous and rejected IPC failures', async () => {
    expect(await callHost(() => { throw new Error('sync'); })).toEqual({
      ok: false, error: { code: 'HOST_ERROR', message: 'sync' },
    });
    expect(await callHost(async () => { throw new Error('async'); })).toEqual({
      ok: false, error: { code: 'HOST_ERROR', message: 'async' },
    });
  });

  it('reports missing capabilities and forwards viewer role', async () => {
    vi.stubGlobal('vtt', { ...applied, getViewerRole: () => 'player' });
    const bridge = createWindowVttBridge();
    expect(bridge.getViewerRole?.()).toBe('player');
    expect(await bridge.searchItems?.('sword')).toMatchObject({ ok: false, error: { code: 'NO_HOST' } });
  });

  it('handles portrait import failures without throwing', async () => {
    const adapter = new FoundryBridgeAdapter({
      ...applied, importAsset: async () => { throw new Error('picker failed'); },
    });
    expect(await adapter.importAsset()).toEqual({ ok: false, error: 'picker failed' });
  });

  it('does not dispatch malformed hit point or exhaustion changes', async () => {
    const sendIntent = vi.fn(applied.sendIntent);
    const adapter = new FoundryBridgeAdapter({ ...applied, sendIntent });
    for (const amount of [NaN, Infinity, -1, 1.5, Number.MAX_SAFE_INTEGER + 1]) {
      expect(await adapter.changeHitPoints('pc', 'damage', amount)).not.toBeNull();
      expect(await adapter.changeTokenHitPoints('token', 'temp', amount)).not.toBeNull();
    }
    expect(await adapter.setExhaustion('pc', NaN)).not.toBeNull();
    expect(sendIntent).not.toHaveBeenCalled();
  });

  it('uses the live role and clears stale GM fallback on bridge replacement', () => {
    const adapter = new FoundryBridgeAdapter(applied);
    adapter.setUserIsGm(true);
    expect(adapter.userIsGm()).toBe(true);
    adapter.setHostBridge(applied);
    expect(adapter.userIsGm()).toBe(false);
    adapter.setHostBridge({ ...applied, getViewerRole: () => 'gm' });
    expect(adapter.userIsGm()).toBe(true);
    adapter.setHostBridge({ ...applied, getViewerRole: () => { throw new Error('role failed'); } });
    expect(adapter.userIsGm()).toBe(false);
  });
});
