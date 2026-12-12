/** Preserva a ordem da mira e nunca seleciona tokens ausentes do mapa visível. */
export function defaultSpellTargets(marked: readonly string[], visible: readonly string[], slots: number, limit?: number) {
  const ids = [...new Set(marked)].filter(id => visible.includes(id));
  return {
    picks: Array.from({ length: slots }, (_, index) => ids.length === 1 ? ids[0] ?? '' : ids[index] ?? ''),
    selected: ids.slice(0, limit),
  };
}
