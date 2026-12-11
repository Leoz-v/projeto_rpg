import { describe, expect, it } from 'vitest';
import { scopedStorageKey } from './persistence-scope';
import { TidySettingsStore } from './settings/store';

describe('scoped persistence', () => {
  const a = { campaignId: 'campaign-a', playerId: 'player-a' };
  const b = { campaignId: 'campaign-b', playerId: 'player-a' };
  const c = { campaignId: 'campaign-a', playerId: 'player-b' };

  it('separates campaigns, players and document IDs without delimiter collisions', () => {
    const key = scopedStorageKey('journal', a, 'pc');
    expect(key).not.toBe(scopedStorageKey('journal', b, 'pc'));
    expect(key).not.toBe(scopedStorageKey('journal', c, 'pc'));
    expect(key).not.toBe(scopedStorageKey('journal', a, 'other'));
    expect(scopedStorageKey('journal', { campaignId: 'a:b', playerId: 'c' }, 'd'))
      .not.toBe(scopedStorageKey('journal', { campaignId: 'a', playerId: 'b:c' }, 'd'));
  });

  it('persists settings independently and does not import unscoped records', () => {
    const backing = new Map<string, string>();
    const storage = {
      getItem: (key: string) => backing.get(key) ?? null,
      setItem: (key: string, value: string) => { backing.set(key, value); },
    };
    const legacy = new TidySettingsStore(storage);
    legacy.set('swapAbilityScoreAndBonus', true);
    const first = new TidySettingsStore(storage, a);
    expect(first.get('swapAbilityScoreAndBonus')).toBe(false);
    first.set('swapAbilityScoreAndBonus', true);
    expect(new TidySettingsStore(storage, a).get('swapAbilityScoreAndBonus')).toBe(true);
    expect(new TidySettingsStore(storage, b).get('swapAbilityScoreAndBonus')).toBe(false);
    expect(new TidySettingsStore(storage, c).get('swapAbilityScoreAndBonus')).toBe(false);
    expect(new TidySettingsStore(storage).get('swapAbilityScoreAndBonus')).toBe(true);
  });
});
