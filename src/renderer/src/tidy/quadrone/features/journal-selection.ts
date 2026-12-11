/** Navigation is restricted to the current authorized, filtered list. */
export function journalSelection<T extends { id: string }>(entries: readonly T[], selectedId: string | null) {
  const index = entries.findIndex(entry => entry.id === selectedId);
  const selected = index < 0 ? 0 : index;
  return { active: entries[selected], previous: selected > 0 ? entries[selected - 1] : undefined, next: entries[selected + 1] };
}
