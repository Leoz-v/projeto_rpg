/** Display declared or resolved dice without evaluating a rule or guessing a formula. */
export function spellActivityFormula(part: unknown): string | undefined {
  if (typeof part !== 'object' || part === null) return undefined;
  const formula = (value: unknown): string | undefined => {
    if (typeof value === 'string') return value === 'full' ? 'PV máximos' : value;
    if (typeof value !== 'object' || value === null || !('dice' in value) || typeof value.dice !== 'string') return undefined;
    return value.dice + ('addModifier' in value && value.addModifier === true ? ' + mod.' : '');
  };
  const dice = 'damage' in part && Array.isArray(part.damage) ? part.damage.flatMap(value => formula(value) ?? []) : [];
  if ('healing' in part) { const value = formula(part.healing); if (value) dice.push(value); }
  if ('extra' in part && typeof part.extra === 'string') dice.push(part.extra);
  return dice.length ? dice.join(' / ') : undefined;
}
