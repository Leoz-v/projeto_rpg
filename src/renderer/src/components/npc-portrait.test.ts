import { describe, expect, it, vi } from 'vitest';
import type { VttApi } from '../../../shared/ipc';
import { createNpcPortraitActions } from './npc-portrait';

const sha = 'a'.repeat(64);
const prior = 'b'.repeat(64);
const npc = { id: 'token', image: prior, characterId: null, monsterId: 'goblin', form: null, shift: null, summon: null };
const asset = { sha256: sha, mime: 'image/png' as const, size: 128 };

function setup(result: Awaited<ReturnType<VttApi['importAsset']>>) {
  const importAsset = vi.fn(() => Promise.resolve(result));
  const dispatch = vi.fn(() => Promise.resolve(null));
  const actions = createNpcPortraitActions(npc, 'gm', importAsset, dispatch);
  if (!actions) throw new Error('Expected actions for independent NPC');
  return { actions, importAsset, dispatch };
}

describe('native NPC portrait picker', () => {
  it('imports, assigns and clears on the captured token only', async () => {
    const t = setup({ ok: true, value: asset });
    expect(await t.actions.choose()).toBeNull();
    expect(t.importAsset).toHaveBeenCalledTimes(1);
    expect(t.dispatch).toHaveBeenCalledWith({ kind: 'token.update', data: { tokenId: npc.id, expectedNpcPortrait: prior, npcPortrait: sha } });
    expect(await t.actions.remove()).toBeNull();
    expect(t.importAsset).toHaveBeenCalledTimes(1);
    expect(t.dispatch).toHaveBeenLastCalledWith({ kind: 'token.update', data: { tokenId: npc.id, expectedNpcPortrait: prior, npcPortrait: null } });
  });
  it('keeps token mode separate from explicitly empty or custom sheet artwork', async () => {
    const t = setup({ ok: true, value: asset });
    const custom = createNpcPortraitActions({ ...npc, npcPortrait: null }, 'gm', t.importAsset, t.dispatch);
    if (!custom) throw new Error('Missing portrait editor');
    await custom.choose();
    expect(t.dispatch).toHaveBeenLastCalledWith({ kind: 'token.update', data: { tokenId: npc.id, expectedNpcPortrait: null, npcPortrait: sha } });
    await custom.choose(true);
    expect(t.dispatch).toHaveBeenLastCalledWith({ kind: 'token.update', data: { tokenId: npc.id, expectedImage: prior, image: sha } });
    await custom.remove(true);
    expect(t.dispatch).toHaveBeenLastCalledWith({ kind: 'token.update', data: { tokenId: npc.id, expectedImage: prior, image: null } });
  });
  it('handles cancel and non-image selection without sending an intent', async () => {
    const cancelled = setup({ ok: true, value: null });
    expect(await cancelled.actions.choose()).toBeNull();
    expect(cancelled.dispatch).not.toHaveBeenCalled();
    const json = setup({ ok: true, value: { ...asset, mime: 'application/json' } });
    expect(await json.actions.choose()).toContain('Selecione uma imagem');
    expect(json.dispatch).not.toHaveBeenCalled();
  });
  it('offers no callbacks for players, linked characters or generic tokens', () => {
    const t = setup({ ok: true, value: asset });
    expect(createNpcPortraitActions(npc, 'player', t.importAsset, t.dispatch)).toBeUndefined();
    expect(createNpcPortraitActions({ ...npc, characterId: 'pc' }, 'gm', t.importAsset, t.dispatch)).toBeUndefined();
    expect(createNpcPortraitActions({ ...npc, monsterId: null }, 'gm', t.importAsset, t.dispatch)).toBeUndefined();
  });
});
