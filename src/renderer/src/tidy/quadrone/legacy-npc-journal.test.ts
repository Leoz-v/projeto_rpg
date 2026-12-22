import { afterEach, describe, expect, it, vi } from 'vitest';
import { legacyNpcJournalNotes } from './tabs/SyncedJournalTab';

afterEach(() => { vi.unstubAllGlobals(); });

describe('legacy NPC journal import', () => {
  it('offers the old local text and unsaved draft separately without writing storage', () => {
    const getItem = vi.fn((key: string) => key === 'npc' ? 'Original note' : JSON.stringify({ text: 'Uncommitted draft', revision: 2 }));
    const removeItem = vi.fn();
    const setItem = vi.fn();
    vi.stubGlobal('localStorage', { getItem, removeItem, setItem });
    expect(legacyNpcJournalNotes('npc')).toMatchObject([
      { id: 'legacy-note', content: 'Original note' },
      { id: 'legacy-draft', content: 'Uncommitted draft' },
    ]);
    expect(removeItem).not.toHaveBeenCalled();
    expect(setItem).not.toHaveBeenCalled();
  });
  it('retains a readable note if the previous draft is corrupt', () => {
    vi.stubGlobal('localStorage', { getItem: (key: string) => key === 'npc' ? 'Original note' : '{bad json' });
    expect(legacyNpcJournalNotes('npc')).toMatchObject([{ id: 'legacy-note', content: 'Original note' }]);
  });
});
