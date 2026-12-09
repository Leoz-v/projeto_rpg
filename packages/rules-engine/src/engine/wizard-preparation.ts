/** A lista de preparação do Mago é uma seleção do grimório, não um valor editável da ficha. */
export function validWizardPreparation(known: readonly string[], limit: number, selected: readonly string[]): boolean {
  const book = new Set(known);
  return selected.length === Math.min(book.size, limit) && new Set(selected).size === selected.length && selected.every(id => book.has(id));
}

/** Mudanças na construção podem remover magias ou reduzir o limite. Nunca habilita uma magia desconhecida. */
export function effectiveWizardPreparation(known: readonly string[], limit: number, selected: readonly string[]): string[] {
  const book = new Set(known);
  return [...new Set(selected)].filter(id => book.has(id)).slice(0, limit);
}
