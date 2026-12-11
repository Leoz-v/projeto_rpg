import { describe, expect, it, vi } from 'vitest';
import { buildDescriptionContextMenu } from './context-menu/builders';
import { plainNpcDescription } from './components/NpcBiography';
describe('description context commands',()=>{
  it('preserves upstream ordering and requires explicit capabilities',()=>{
    const action=vi.fn();
    expect(buildDescriptionContextMenu({onEdit:action,onCopy:action,onCopyPlain:action,onDisplayCard:action}).map(item=>item.id))
      .toEqual(['edit-description','copy-description','copy-plain-description','display-description']);
    expect(buildDescriptionContextMenu({onCopy:action,onCopyPlain:action}).map(item=>item.id)).toEqual(['copy-description','copy-plain-description']);
    expect(buildDescriptionContextMenu({})).toEqual([]);
  });
  it('strips supported emphasis but preserves literal unsupported content',()=>{
    expect(plainNpcDescription('**Bold** and *italic*\n\n@UUID[x] <b>literal</b>')).toBe('Bold and italic\n\n@UUID[x] <b>literal</b>');
  });
});
