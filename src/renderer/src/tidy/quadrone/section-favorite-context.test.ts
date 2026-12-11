import { describe,expect,it } from 'vitest';
import { renameCustomSection } from './features/custom-item-sections';
import { buildFavoriteContextMenu,buildSectionContextMenu } from './context-menu/builders';
describe('section and favorite commands',()=>{
  const noop=()=>{};
  it('renames all matching assignments only in the requested domain',()=>{
    const assignments={'item:a':'Old','item:b':'Old','spell:a':'Old','item:c':'Other'};
    expect(renameCustomSection(assignments,'custom:inventory:Old','New')).toEqual({'item:a':'New','item:b':'New','spell:a':'Old','item:c':'Other'});
    expect(renameCustomSection(assignments,'custom:inventory:Old',null)).toEqual({'spell:a':'Old','item:c':'Other'});
    expect(renameCustomSection(assignments,'inventory:weapon','New')).toEqual(assignments);
  });
  it('does not show collapse for forced-open sections',()=>{
    expect(buildSectionContextMenu({canEdit:true,collapsed:false,onRename:noop}).map(row=>row.id)).toEqual(['rename-section']);
  });
  it('distinguishes inspection from execution and unpin from destruction',()=>{
    const menu=buildFavoriteContextMenu({onUse:noop,onInspect:noop,onRemoveFavorite:noop,pin:true});
    expect(menu.map(row=>row.id)).toEqual(['inspect-favorite','use','unfav']);
    expect(menu.at(-1)?.label).toBe('Desafixar da ficha');
    expect(menu.at(-1)?.danger).toBeUndefined();
  });
});
