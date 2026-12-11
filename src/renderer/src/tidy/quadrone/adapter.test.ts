import { describe, expect, it } from 'vitest';
import { FoundryBridgeAdapter } from './FoundryBridgeAdapter';
import { tidy5eProjetoRpgApi } from './ProjetoRpgTidyApi';
import { resolveCharacterPortrait, splitModifier } from './adapter';
import type { ProjetoRpgHostBridge, ProjetoRpgIntent, SessionCharacter, TableView } from './host-api';

describe('tidy-sheet adapter helpers', () => {
  it('splits positive, zero, and negative modifiers cleanly', () => {
    expect(splitModifier(4)).toEqual({ sign: '+', value: '4' });
    expect(splitModifier(0)).toEqual({ sign: '+', value: '0' });
    expect(splitModifier(-2)).toEqual({ sign: '-', value: '2' });
  });

  it('dispatches monster and group intents through FoundryBridgeAdapter', async () => {
    const sent: ProjetoRpgIntent[] = [];
    const bridge: ProjetoRpgHostBridge = {
      characterSheet: async () => ({ ok: false, error: { code: 'TEST', message: 'stub' } }),
      sendIntent: async (intent) => {
        sent.push(intent);
        return { ok: true, value: { status: 'applied', rev: 1 } };
      },
    };
    const adapter = new FoundryBridgeAdapter(bridge);

    expect(await adapter.monsterUse('tok-1', 'breath', 'spend')).toBeNull();
    expect(await adapter.monsterCast('tok-1', 'fireball', 'act-cast')).toBeNull();
    expect(await adapter.monsterSetLair('tok-1', true)).toBeNull();
    expect(await adapter.monsterRest('tok-1', 'long')).toBeNull();
    expect(await adapter.startGroupRest(['pc-1', 'pc-2'], 'short')).toBeNull();
    expect(await adapter.setHeroicInspiration('pc-1', true)).toBeNull();

    expect(sent.map((i) => i.kind)).toEqual([
      'monster.use',
      'monster.cast',
      'monster.lair',
      'monster.rest',
      'rest.start',
      'heroic.set',
    ]);
  });

  it('registers tabs and identifies all ported Quadrone sheet kinds', () => {
    expect(tidy5eProjetoRpgApi.isTidy5eCharacterSheet({ sheetKind: 'character' })).toBe(true);
    expect(tidy5eProjetoRpgApi.isTidy5eNpcSheet({ sheetKind: 'npc' })).toBe(true);
    expect(tidy5eProjetoRpgApi.isTidy5eItemSheet({ sheetKind: 'item' })).toBe(true);
    expect(tidy5eProjetoRpgApi.isTidy5eContainerSheet({ sheetKind: 'container' })).toBe(true);
    expect(tidy5eProjetoRpgApi.isTidy5eGroupSheet({ sheetKind: 'group' })).toBe(true);
    expect(tidy5eProjetoRpgApi.isTidy5eEncounterSheet({ sheetKind: 'encounter' })).toBe(true);
    expect(tidy5eProjetoRpgApi.isTidy5eVehicleSheet({ sheetKind: 'vehicle' })).toBe(true);
    expect(tidy5eProjetoRpgApi.isTidy5eFactionSheet({ sheetKind: 'faction' })).toBe(true);
  });

  it('matches the upstream transparent fallback without stamping over theme settings', () => {
    expect(tidy5eProjetoRpgApi.config.defaultPortraitShape).toBe('transparent');
  });

  it('uses character artwork unless Token mode selects unambiguous linked artwork', () => {
    const baseView = (portrait: string | null | undefined, tokenImage: string | null): TableView => ({
      info: { mode: 'player', role: 'player', playerId: 'p1', campaignName: 'Mesa' },
      state: {
        campaign: { id: 'camp1', name: 'Mesa' },
        players: {},
        characters: {
          c1: { id: 'c1', name: 'Thorin', ownerId: 'p1', portrait } as unknown as SessionCharacter,
        },
        tokens: {
          t1: {
            id: 't1',
            mapId: 'm1',
            name: 'Thorin',
            characterId: 'c1',
            monsterId: null,
            image: tokenImage,
            ownerIds: ['p1'],
            conditions: { active: [], exhaustion: 0 },
          },
        },
        activeMapId: null,
        combat: null,
        rest: null,
      },
    });

    expect(resolveCharacterPortrait(baseView('a'.repeat(64), 'b'.repeat(64)), 'c1')).toBe(`vtt-asset://${'a'.repeat(64)}`);
    expect(resolveCharacterPortrait(baseView(null, 'b'.repeat(64)), 'c1')).toBe(`vtt-asset://${'b'.repeat(64)}`);
    expect(resolveCharacterPortrait(baseView(null, null), 'c1')).toBeNull();

    const view = baseView('character-art', 'token-art');
    const token = view.state.tokens.t1!;
    const next = (tokens: typeof view.state.tokens, activeMapId: string | null = 'm1'): TableView =>
      ({ ...view, state: { ...view.state, activeMapId, tokens } });
    expect(resolveCharacterPortrait(view, 'c1', 'token')).toBe('vtt-asset://token-art');
    expect(resolveCharacterPortrait(next({
      elsewhere: { ...token, id: 'elsewhere', mapId: 'm2', image: 'other-map-art' }, t1: token,
    }), 'c1', 'token')).toBe('vtt-asset://token-art');
    expect(resolveCharacterPortrait(next({
      t1: token, duplicate: { ...token, id: 'duplicate', image: 'different-active-art' },
    }), 'c1', 'token')).toBe('vtt-asset://character-art');
    expect(resolveCharacterPortrait(next({
      t1: token, unrelated: { ...token, id: 'unrelated', characterId: 'other', image: 'foreign-art' },
    }), 'c1', 'token')).toBe('vtt-asset://token-art');
    expect(resolveCharacterPortrait(view, 'c1', 'round')).toBe('vtt-asset://character-art');
  });

  it('imports and dispatches character portrait updates through FoundryBridgeAdapter', async () => {
    const sent: ProjetoRpgIntent[] = [];
    const sha = 'c'.repeat(64);
    const bridge: ProjetoRpgHostBridge = {
      characterSheet: async () => ({ ok: false, error: { code: 'TEST', message: 'stub' } }),
      sendIntent: async (intent) => {
        sent.push(intent);
        return { ok: true, value: { status: 'applied', rev: 1 } };
      },
      importAsset: async () => ({ ok: true, value: { sha256: sha, mime: 'image/png', size: 128 } }),
    };
    const adapter = new FoundryBridgeAdapter(bridge);

    const imported = await adapter.importAsset();
    expect(imported).toEqual({ ok: true, asset: { sha256: sha, mime: 'image/png', size: 128 } });
    expect(await adapter.setCharacterPortrait('pc-1', sha)).toBeNull();
    expect(await adapter.setCharacterPortrait('pc-1', null)).toBeNull();
    expect(sent).toEqual([
      { kind: 'character.update', data: { characterId: 'pc-1', portrait: sha } },
      { kind: 'character.update', data: { characterId: 'pc-1', portrait: null } },
    ]);
  });
});
