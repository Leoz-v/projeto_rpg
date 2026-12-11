import { describe, expect, it, vi } from 'vitest';
import { ProjetoRpgTidyApi } from '../ProjetoRpgTidyApi';
import { buildSectionExtensionItems, characterSectionContext } from './section-commands';

const context = (canEdit = true, rowCount = 3, section = 'inventory:weapon') =>
  characterSectionContext('actor-1', canEdit, 'inventory', section, rowCount, false)!;

describe('section extension commands', () => {
  it('uses a read-only filtered summary and neither overrides built-ins nor leaks row records', () => {
    const api = ProjetoRpgTidyApi.create();
    const onSelect = vi.fn();
    api.registerSectionCommand({ id: 'rename', label: 'Count shown', requiresEdit: false, onSelect });
    api.registerSectionCommand({ id: 'edit', label: 'Edit-only', onSelect });
    const initial = { api, context: context(false) };
    const items = buildSectionExtensionItems(initial, () => ({ api, context: context(false, 1) }));
    expect(items.map(item => item.id)).toEqual(['section-extension:rename']);
    items[0]?.onSelect();
    expect(onSelect).toHaveBeenCalledWith({
      sheetKind: 'character', documentId: 'actor-1', tab: 'inventory', sectionKey: 'inventory:weapon',
      rowCount: 1, collapsed: false, canEdit: false,
    });
    expect(Object.isFrozen(onSelect.mock.calls[0]?.[0])).toBe(true);
    expect(characterSectionContext('actor-1', true, 'effects', 'section', 2, false)).toBeUndefined();
  });

  it('rejects stale permissions, removed sections and re-registered IDs', () => {
    const api = ProjetoRpgTidyApi.create();
    const onSelect = vi.fn();
    const install = () => api.registerSectionCommand({ id: 'test', label: 'Test', enabled: value => value.rowCount > 0, onSelect });
    const dispose = install();
    const initial = { api, context: context() };
    let live: typeof initial | undefined = initial;
    const [item] = buildSectionExtensionItems(initial, () => live);
    live = { api, context: context(false) }; item?.onSelect();
    live = { api, context: context(true, 0) }; item?.onSelect();
    live = { api, context: context(true, 3, 'inventory:tool') }; item?.onSelect();
    live = undefined; item?.onSelect();
    live = { api: ProjetoRpgTidyApi.create(), context: context() }; item?.onSelect();
    live = initial; dispose(); install(); item?.onSelect();
    expect(onSelect).not.toHaveBeenCalled();
    buildSectionExtensionItems(initial, () => live)[0]?.onSelect();
    expect(onSelect).toHaveBeenCalledOnce();
  });

  it('isolates failing predicates and reports callback errors', async () => {
    const api = ProjetoRpgTidyApi.create();
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const onError = vi.fn();
    const initial = { api, context: context(), onError };
    try {
      api.registerSectionCommand({ id: 'bad-visibility', label: 'Hidden', visible: () => { throw new Error('predicate'); }, onSelect: vi.fn() });
      api.registerSectionCommand({ id: 'bad-callback', label: 'Broken', onSelect: async () => { throw new Error('callback'); } });
      const items = buildSectionExtensionItems(initial, () => initial);
      expect(items.map(item => item.label)).toEqual(['Broken']);
      items[0]?.onSelect();
      await Promise.resolve();
      expect(onError).toHaveBeenCalledWith('callback');
    } finally { error.mockRestore(); }
  });
});
