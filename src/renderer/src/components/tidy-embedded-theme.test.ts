import { describe, expect, it } from 'vitest';
import { actorThemeParent, containerThemeId, containerThemeReference, inventoryContainerThemeParent } from './tidy-embedded-theme';

const character = { id: 'actor-1', type: 'character' as const };
const npc = { id: 'token-1', type: 'npc' as const };
const stored = (instanceId: string, parentId: string | null) => ({ shell: { instanceId }, parentId });

describe('embedded Tidy appearance provenance', () => {
  it('uses an actor instance for a root container and an item instance for a nested container', () => {
    const contents = [stored('parent', null), stored('child', 'parent')];
    expect(inventoryContainerThemeParent(character, 'parent', contents)).toEqual(actorThemeParent(character));
    expect(inventoryContainerThemeParent(character, 'child', contents)).toEqual(
      containerThemeReference(JSON.stringify(['actor-1', 'parent'])),
    );
    expect(inventoryContainerThemeParent(npc, 'child', contents)).toEqual(
      containerThemeReference(JSON.stringify(['npc', 'token-1', 'parent'])),
    );
    expect(containerThemeId(npc, 'child')).not.toEqual(containerThemeId(character, 'child'));
  });

  it('does not infer parent metadata from missing, ambiguous, or cyclic containment', () => {
    expect(inventoryContainerThemeParent(character, 'missing', [])).toBeUndefined();
    expect(inventoryContainerThemeParent(character, 'child', [stored('child', 'parent')])).toBeUndefined();
    expect(inventoryContainerThemeParent(character, 'child', [stored('child', 'child')])).toBeUndefined();
    expect(inventoryContainerThemeParent(character, 'child', [stored('child', 'parent'), stored('parent', 'child')])).toBeUndefined();
    expect(inventoryContainerThemeParent(character, 'child', [stored('child', 'parent'), stored('parent', null), stored('parent', null)])).toBeUndefined();
  });
});
