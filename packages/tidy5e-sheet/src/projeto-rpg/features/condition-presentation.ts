import type { ConditionState } from '../host-api';

type Immunity = { condition: string; sources?: readonly { name: string }[] };
type TokenNames = Readonly<Record<string, { name: string }>>;

/** Only use explicit host state. Do not infer derived condition implications
 * or remove pre-existing conditions when immunity changes. */
export function conditionPresentation(id: string, conditions: ConditionState,
  immunities: readonly Immunity[], tokens: TokenNames) {
  const entry = conditions.active.find(condition => condition.condition === id);
  const active = id === 'exhaustion' ? conditions.exhaustion > 0 : entry !== undefined;
  const matching = immunities.filter(immunity => immunity.condition === id);
  const immune = matching.length > 0;
  const sources = [...new Set(matching.flatMap(immunity => (immunity.sources ?? []).map(source => source.name)).filter(Boolean))];
  const immunityLabel = immune ? 'Imunidade' + (sources.length ? ': ' + sources.join(', ') : '') : undefined;
  const until = entry?.until;
  const duration = until ? [
    until.at === 'turn_start' ? 'Início do turno' : 'Fim do turno',
    Object.hasOwn(tokens, until.tokenId) ? tokens[until.tokenId]?.name ?? 'Fora da visão' : 'Fora da visão',
    'Rodada ' + until.round,
  ].join(' · ') : undefined;
  return { active, immune, immunityLabel, duration, subtitle: [immunityLabel, duration].filter(Boolean).join(' · ') };
}

/** The host allows the GM to override immunity, but owners may only remove
 * an existing condition or lower exhaustion when immune. */
export function canChangeCondition(state: { immune: boolean },
  permissions: { canEdit: boolean; isGm: boolean }, change: 'add' | 'remove'): boolean {
  return permissions.canEdit && (change === 'remove' || !state.immune || permissions.isGm);
}
