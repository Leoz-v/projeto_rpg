import { expect, it } from 'vitest';
import { toTabConfiguration } from '../../settings/sheet-configuration';
import { itemSheetTabs } from './item-tab-presentation';

const available = ['description', 'details', 'effects'].map(id => ({ id, title: id }));
const config = toTabConfiguration([{ id: 'effects', title: 'effects', show: true }, { id: 'details', title: 'details', show: false }, { id: 'description', title: 'description', show: true }]);
const options = { editMode: false, requireDetails: false };
it('honors order and visibility in preview, keeps necessary fields reachable in edit mode', () => {
  expect(itemSheetTabs(available, config, options).map(tab => tab.id)).toEqual(['effects', 'description']);
  expect(itemSheetTabs(available, config, { ...options, editMode: true }).map(tab => tab.id)).toEqual(['effects', 'details', 'description']);
  expect(itemSheetTabs(available, config, { ...options, requireDetails: true }).map(tab => tab.id)).toEqual(['effects', 'details', 'description']);
});
it('never restores a concealed details tab even with a saved preference or header jump', () => {
  expect(itemSheetTabs(available.filter(tab => tab.id === 'description'), config, { editMode: true, requireDetails: true })).toEqual([available[0]]);
});
