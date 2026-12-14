import { describe, expect, it } from 'vitest';
import { loadSrdCompendium } from 'rules-engine';
import { ContentCatalogSchema } from '../shared/protocol';
import { campaignCompendium } from './campaign-compendium';

describe('campaign compendium isolation', () => {
  it('reuses immutable catalog identity and never leaks definitions across campaigns', () => {
    const base = loadSrdCompendium();
    const id = '123e4567-e89b-42d3-a456-426614174000';
    const published = ContentCatalogSchema.parse({ [id]: { id, kind: 'item', status: 'published', revision: 1, definition: {
      id: 'homebrew_test_rope', name: 'Test rope', kind: 'gear',
    } } });
    const first = campaignCompendium(base, published);
    expect(first.items.find(item => item.id === 'homebrew_test_rope')?.name).toBe('Test rope');
    expect(campaignCompendium(base, published)).toBe(first);
    expect(campaignCompendium(base, { ...published })).not.toBe(first);
    expect(campaignCompendium(base, undefined)).toBe(base);
    expect(campaignCompendium(base, {}).items.some(item => item.id === 'homebrew_test_rope')).toBe(false);
    expect(base.items.some(item => item.id === 'homebrew_test_rope')).toBe(false);
  });
});
