import { describe, expect, it, vi } from 'vitest';
import { ProjetoRpgTidyApi } from '../ProjetoRpgTidyApi';
import { buildRowExtensionItems, characterRowCommandContext } from './row-commands';

const spell = (canEdit = true, rowKey = 'spell:class:wizard:shield') =>
  characterRowCommandContext('actor-1', canEdit, 'spellbook', 'spells:1', 'spell', 'shield', rowKey, 'Shield')!;

describe('row extension commands', () => {
  it('keeps placements distinct, filters by kind, and gates edits by default', () => {
    const api = ProjetoRpgTidyApi.create();
    api.registerRowCommand({ id: 'inventory-only', label: 'Inventory', rowKind: 'inventory', onSelect: vi.fn() });
    api.registerRowCommand({ id: 'edit-action', label: 'Edit action', rowKind: 'spell', placement: 'inline', onSelect: vi.fn() });
    const onSelect = vi.fn();
    api.registerRowCommand({ id: 'inspect', label: 'Read notes', rowKind: 'spell', requiresEdit: false, onSelect });
    const editable = { api, context: spell() };
    expect(buildRowExtensionItems(editable, () => editable).inline.map(item => item.id)).toEqual(['row-extension:edit-action']);
    const readOnly = { api, context: spell(false) };
    const surface = buildRowExtensionItems(readOnly, () => readOnly);
    expect(surface.inline).toEqual([]);
    surface.menu[0]?.onSelect();
    expect(onSelect).toHaveBeenCalledWith(readOnly.context);
    expect(Object.isFrozen(readOnly.context)).toBe(true);
    expect(characterRowCommandContext('actor', true, 'features', 's', 'spell', 's', 's', 'S')).toBeUndefined();
  });

  it('revalidates source identity, API, placement availability and registration at invocation', () => {
    const api = ProjetoRpgTidyApi.create();
    const onSelect = vi.fn();
    const install = () => api.registerRowCommand({ id: 'action', label: 'Action', rowKind: 'spell', onSelect });
    const dispose = install();
    const initial = { api, context: spell() };
    let live: typeof initial | undefined = initial;
    const read = vi.fn(() => live);
    const [oldItem] = buildRowExtensionItems(initial, read).menu;
    live = undefined; oldItem?.onSelect();
    live = { api, context: spell(false) }; oldItem?.onSelect();
    live = { api, context: spell(true, 'spell:grant:shield') }; oldItem?.onSelect();
    live = { api: ProjetoRpgTidyApi.create(), context: spell() }; oldItem?.onSelect();
    live = initial; dispose(); install(); oldItem?.onSelect();
    expect(read).toHaveBeenCalledWith('menu');
    expect(onSelect).not.toHaveBeenCalled();
    buildRowExtensionItems(initial, read).menu[0]?.onSelect();
    expect(onSelect).toHaveBeenCalledOnce();
  });
});
