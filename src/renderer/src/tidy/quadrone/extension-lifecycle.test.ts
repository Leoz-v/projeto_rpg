import { describe, expect, it, vi } from 'vitest';
import { ProjetoRpgTidyApi } from './ProjetoRpgTidyApi';
import { reconcileRegisteredTabRows } from './applications/SettingsEditors';

describe('extension registration lifecycle', () => {
  it('tracks each instance and ignores duplicate IDs and stale disposers', () => {
    const api = ProjetoRpgTidyApi.create();
    const other = ProjetoRpgTidyApi.create();
    const listener = vi.fn();
    const stop = api.subscribeExtensions(listener);
    const first = api.registerCharacterTab({ id: 'notes', title: 'Notes' });
    const duplicate = api.registerCharacterTab({ id: 'notes', title: 'Ignored' });
    duplicate();
    expect(api.getRegisteredCharacterTabs().map(tab => tab.title)).toEqual(['Notes']);
    expect(api.getExtensionRevision()).toBe(1);
    expect(other.getExtensionRevision()).toBe(0);
    first();
    const replacement = api.registerCharacterTab({ id: 'notes', title: 'Replacement' });
    first();
    expect(api.getRegisteredCharacterTabs().map(tab => tab.title)).toEqual(['Replacement']);
    expect(listener).toHaveBeenCalledTimes(3);
    stop();
    replacement();
    expect(api.getRegisteredCharacterTabs()).toEqual([]);
    expect(listener).toHaveBeenCalledTimes(3);
  });

  it('preserves defensive copies and isolates failing subscribers', () => {
    const api = ProjetoRpgTidyApi.create();
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const listener = vi.fn();
    try {
      api.subscribeExtensions(() => { throw new Error('unrelated listener'); });
      api.subscribeExtensions(listener);
      const registration = { id: 'area', injectParams: { selector: '.original' } };
      const dispose = api.registerCharacterContent(registration);
      registration.injectParams.selector = '.mutated';
      const first = api.getRegisteredCharacterContent()[0]!;
      first.injectParams.selector = '.snapshot-mutated';
      expect(api.getRegisteredCharacterContent()[0]?.injectParams.selector).toBe('.original');
      dispose();
      expect(api.getRegisteredCharacterContent()).toEqual([]);
      expect(listener).toHaveBeenCalledTimes(2);
      expect(error).toHaveBeenCalledTimes(2);
    } finally { error.mockRestore(); }
  });

  it('retains draft order and visibility without keeping disposed controls or writing settings', () => {
    expect(reconcileRegisteredTabRows(
      [{ id: 'gone', title: 'Gone', show: false }, { id: 'one', title: 'Old', show: false }],
      [{ id: 'new', title: 'New', show: true }, { id: 'one', title: 'Updated', show: true }],
    )).toEqual([{ id: 'one', title: 'Updated', show: false }, { id: 'new', title: 'New', show: true }]);
  });
});
