import { describe, expect, it } from 'vitest';
import { definitionDraftStatus, definitionSaveRequest, stageDefinitionPatch } from './sheets/item-definition-save';

describe('authoritative item definition drafts', () => {
  it('buffers changes in a single revision-aware patch', () => {
    const draft = stageDefinitionPatch(null, 4, { name: 'New name' });
    const next = stageDefinitionPatch(draft, 4, { description: 'New description' });
    expect(definitionSaveRequest('item-1', next, 4)).toEqual({
      itemId: 'item-1', expectedRevision: 4, patch: { name: 'New name', description: 'New description' },
    });
    expect(draft?.patch).toEqual({ name: 'New name' });
  });
  it('never silently rebases stale edits or emits stale requests', () => {
    const draft = stageDefinitionPatch(null, 'v1', { name: 'Draft' });
    expect(definitionDraftStatus(draft, 'v2')).toBe('conflict');
    expect(stageDefinitionPatch(draft, 'v2', { name: 'Other' })).toBe(draft);
    expect(definitionSaveRequest('item-1', draft, 'v2')).toBeNull();
  });
  it('retains an acknowledged draft until a new host revision arrives', () => {
    const draft = { revision: 4, patch: { name: 'Draft' }, acknowledged: true };
    expect(definitionDraftStatus(draft, 4)).toBe('awaiting-refresh');
    expect(definitionSaveRequest('item-1', draft, 4)).toBeNull();
    expect(stageDefinitionPatch(draft, 4, { name: 'Other' })).toBe(draft);
    expect(definitionDraftStatus(draft, 5)).toBe('clean');
    expect(stageDefinitionPatch(draft, 5, { description: 'Next' })).toEqual({ revision: 5, patch: { description: 'Next' } });
  });
  it('does not create save requests for pristine or discarded drafts', () => {
    expect(definitionSaveRequest('item-1', null, 1)).toBeNull();
    expect(definitionDraftStatus(null, 1)).toBe('clean');
  });
});
