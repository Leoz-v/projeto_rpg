import { CONDITION_LABEL, TABLE_CONDITIONS } from '../labels';

/** The effective defense bridge exposes condition identifiers/display labels.
 * Match only a canonical ID or exact known label, never free-form text.
 * A published block is not authoritative effective token immunity. */
export function npcConditionImmunities(values: readonly string[] | undefined): { condition: string }[] {
  return [...TABLE_CONDITIONS, 'exhaustion' as const].filter(condition =>
    values?.some(value => value === condition || value === CONDITION_LABEL[condition]) === true
  ).map(condition => ({ condition }));
}
