/** Limites de instalações especiais por nível, descritos na apresentação pública de Bastions (2024). */
export function bastionSpecialSlots(level: number): number {
  return level >= 17 ? 6 : level >= 13 ? 5 : level >= 9 ? 4 : level >= 5 ? 2 : 0;
}
