import type { TidyContainerSheetProps } from 'tidy5e-sheet';

export type EmbeddedThemeParent = NonNullable<TidyContainerSheetProps['themeParent']>;
type ActorThemeOwner = { id: string; type: 'character' | 'npc' };
type StoredContainerIdentity = { shell: { instanceId: string }; parentId: string | null };

export function actorThemeParent(owner: ActorThemeOwner): EmbeddedThemeParent {
  return { id: owner.id, documentName: 'Actor', type: owner.type };
}

/** Reuse the window's existing instance key, never the shared item definition ID. */
export function containerThemeId(owner: ActorThemeOwner, containerId: string): string {
  return JSON.stringify(owner.type === 'npc' ? ['npc', owner.id, containerId] : [owner.id, containerId]);
}

export function containerThemeReference(id: string): EmbeddedThemeParent {
  return { id, documentName: 'Item', type: 'container' };
}

function uniqueContainer(containers: readonly StoredContainerIdentity[], id: string): StoredContainerIdentity | undefined {
  const matches = containers.filter(container => container.shell.instanceId === id);
  return matches.length === 1 ? matches[0] : undefined;
}

/** Read the persisted parent from this inventory, not from a cross-sheet ID or navigation history. */
export function inventoryContainerThemeParent(
  owner: ActorThemeOwner,
  containerId: string,
  containers: readonly StoredContainerIdentity[],
): EmbeddedThemeParent | undefined {
  const current = uniqueContainer(containers, containerId);
  if (!current) return;
  if (current.parentId === null) return actorThemeParent(owner);

  // Reject broken or cyclic containment before passing the immediate parent to Tidy.
  const visited = new Set([containerId]);
  let ancestor: string | null = current.parentId;
  while (ancestor !== null) {
    if (visited.has(ancestor)) return;
    visited.add(ancestor);
    const entry = uniqueContainer(containers, ancestor);
    if (!entry) return;
    ancestor = entry.parentId;
  }
  return containerThemeReference(containerThemeId(owner, current.parentId));
}
