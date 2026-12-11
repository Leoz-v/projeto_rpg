import type { DerivedSheet, SourceLabel } from 'rules-engine';
import { availableUses } from 'rules-engine/resources';
import type { VisualEffectEntry } from './active-effects-model';
import type { EffectSummaryChange } from './actor-effect-summary';
import { ABILITY_LABEL } from './sheet-labels';

const sameSource = (candidate: SourceLabel, source: SourceLabel, name: string) =>
  candidate.kind === source.kind && candidate.id === source.id && candidate.name === name;
const RECHARGE = { long_rest: 'Descanso longo', short_rest: 'Descanso curto ou longo',
  short_rest_one: '+1 no descanso curto; todos no longo', turn_start: 'Início do turno ou descanso' } as const;

/** Display real, directly granted rule effects without making them mutable
 * Active Effect documents. Ambiguous origins are not guessed. */
export function derivedActorEffects(sheet: Pick<DerivedSheet, 'features' | 'resources' | 'saves'>,
  spent: Readonly<Record<string, number>>): VisualEffectEntry[] {
  return sheet.features.flatMap(({ feature, source }) => {
    const key = (entry: typeof sheet.features[number]) => entry.source.kind === source.kind && entry.source.id === source.id && entry.feature.id === feature.id;
    if (sheet.features.filter(key).length !== 1) return [];
    // The rules engine's namedSource uses the enclosing feature name plus source.
    const name = feature.name === source.name ? source.name : `${feature.name} (${source.name})`;
    const changes = feature.effects.flatMap((effect): EffectSummaryChange[] => {
      if (effect.when) return [];
      if (effect.type === 'advantage' || effect.type === 'disadvantage') {
        const ability = Object.keys(ABILITY_LABEL).find(id => effect.target === 'save.' + id) as keyof typeof ABILITY_LABEL | undefined;
        if (!ability || !sheet.saves[ability].roll[effect.type].some(candidate => sameSource(candidate, source, name))) return [];
        return [{ key: effect.target, name: 'Salvaguarda de ' + ABILITY_LABEL[ability].long,
          mode: effect.type === 'advantage' ? 'Vantagem' : 'Desvantagem', value: 'Concedida pela característica' }];
      }
      if (effect.type === 'resource') {
        const pool = sheet.resources.find(resource => resource.id === effect.id && sameSource(resource.source, source, name));
        if (!pool) return [];
        const remaining = availableUses(pool.max, spent, pool.id);
        return [{ key: 'resource.' + pool.id, name: pool.name, mode: 'Recurso',
          value: `${remaining}/${pool.max}\n${RECHARGE[pool.recharge]}` }];
      }
      return [];
    });
    if (!changes.length) return [];
    return [{ id: 'rule-feature:' + JSON.stringify([source.kind, source.id, feature.id]), name: feature.name,
      category: 'passive', icon: changes.some(change => change.mode === 'Recurso') ? 'feature' : 'resistance',
      tint: changes.some(change => change.mode === 'Recurso') ? '#8cb063' : '#8cc3bb', sourceLabel: feature.name,
      rulesReference: true, changes, pills: [{ label: 'Regra da ficha' }] }];
  });
}
