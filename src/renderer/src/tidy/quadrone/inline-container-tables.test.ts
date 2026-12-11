import { describe, expect, it } from 'vitest';
import { childContainer, containerPreview } from './sheets/container-preview';
import { containerForest, filterContainerForest, containerSectionKeys } from './components/InlineContainerTables';
import type { InventoryContainerView } from './host-api';
function container(id: string, parentId: string | null, items: InventoryContainerView['items'] = []): InventoryContainerView {
  return { id, parentId, name: id, items, currency: {pp:0,gp:0,ep:0,sp:0,cp:0}, weightlessContents:false, contentWeight:0, unknownItems:0, carriedWeight:0, carriedUnknown:0, coinWeight:0, carriedCoinWeight:0 };
}
describe('nested inventory presentation', () => {
  it('preserves ancestors of matching stored items and does not duplicate containers', () => {
    const forest = containerForest([container('bag',null),container('box','bag',[{id:'gem',name:'Ruby',quantity:1}])]);
    expect(forest.length).toBe(1);
    expect(filterContainerForest(forest,'ruby')[0]?.children[0]?.container.items[0]?.name).toBe('Ruby');
    expect(filterContainerForest(forest,'unknown')).toEqual([]);
    expect(containerSectionKeys(forest)).toEqual(['containers:root','containers:bag','container-items:box:other']);
  });
  it('retains orphan and cyclic entries without recursing forever', () => {
    const forest = containerForest([container('a','b'),container('b','a'),container('c','missing')]);
    expect(forest.map(node => node.container.id)).toEqual(['a','b','c']);
    expect(forest.every(node => !node.children.length)).toBe(true);
  });
});

it('preserves partial weight and allows only exact direct child navigation', () => {
  const parent = {...container('bag', null), capacity: 30, contentWeight: 10, unknownItems: 2, coinWeight: 1};
  const child = {...container('box', 'bag'), carriedWeight: 5, carriedUnknown: 1};
  const grandchild = container('pouch', 'box');
  const entries = [parent, child, grandchild];
  const preview = containerPreview('pc', parent, entries);
  expect(preview.capacity).toMatchObject({ value: 10, max: 30, unknownItems: 2, coinWeight: 1 });
  expect(preview.items).toEqual([{ id: 'box', name: 'box', kind: 'container', quantity: 1 }]);
  expect(childContainer(parent, 'box', entries, ['bag'])).toBe(child);
  expect(childContainer(parent, 'pouch', entries, ['bag'])).toBeUndefined();
  expect(childContainer(parent, 'box', entries, ['bag', 'box'])).toBeUndefined();
  expect(childContainer(parent, 'box', [...entries, child], ['bag'])).toBeUndefined();
  expect(childContainer({...parent, items: [{ id: 'box', name: 'Item', quantity: 1 }]}, 'box', entries, ['bag'])).toBeUndefined();
});
