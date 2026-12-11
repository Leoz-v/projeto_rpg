import { describe,expect,it,vi } from 'vitest';
import { buildItemContextMenu } from './context-menu/builders';
describe('item command parity',()=>{
  const action=vi.fn();
  it('orders upstream common commands before standalone use and destructive actions',()=>{
    const items=buildItemContextMenu({canEdit:true,onInspect:action,onEdit:action,requiresAttunement:true,onToggleAttune:action,onToggleEquip:action,prepared:true,onTogglePrepare:action,onToggleFavorite:action,onUse:action,onChooseSection:action,onTogglePin:action,onDelete:action});
    expect(items.map(item=>item.id)).toEqual(['inspect','edit','attune','equip','prepare','favorite','use','section','pin','delete']);
    expect(items.at(-1)?.danger).toBe(true);
    expect(items.find(item=>item.id==='prepare')?.label).toBe('Despreparar magia');
  });
  it('never invents editing or preparation capabilities',()=>{
    expect(buildItemContextMenu({canEdit:false,onInspect:action,onTogglePrepare:action,prepared:true,onDelete:action}).map(item=>item.id)).toEqual(['inspect']);
    expect(buildItemContextMenu({canEdit:true,onTogglePrepare:action})).toEqual([]);
  });
});

it('labels the supported spell route as opening options, not casting or preparing', () => {
  const action = () => {};
  const items = buildItemContextMenu({ canEdit: true, onInspect: action, onUse: action, useLabel: 'Opções de conjuração', useIcon: 'fa-solid fa-wand-sparkles' });
  expect(items.map(({ id, label }) => ({ id, label }))).toEqual([
    { id: 'inspect', label: 'Ver detalhes' },
    { id: 'use', label: 'Opções de conjuração' },
  ]);
});

it('keeps sharing independent of casting and section assignment gated by editing', () => {
  const display = vi.fn();
  const assign = vi.fn();
  const allowed = buildItemContextMenu({ canEdit: true, onDisplayInChat: display, onChooseSection: assign });
  expect(allowed.map(item => item.id)).toEqual(['display-chat','section']);
  allowed[0]?.onSelect();
  expect(display).toHaveBeenCalledOnce();
  expect(assign).not.toHaveBeenCalled();
  expect(buildItemContextMenu({ canEdit: false, onDisplayInChat: display, onChooseSection: assign }).map(item => item.id)).toEqual(['display-chat']);
});
