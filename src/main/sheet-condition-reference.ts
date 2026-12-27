import { conditionSource, type Condition, type DerivedSheet, type Effect, type SpellPart } from 'rules-engine';
import { CONDITION_SUMMARIES } from '../shared/condition-summaries';
import type { SheetConditionReference } from '../shared/ipc';

function references(ids: readonly Condition[]): SheetConditionReference[] {
  return [...new Set(ids)].map(id => ({
    id, name: conditionSource(id).name, terms: [id], summary: CONDITION_SUMMARIES[id],
  }));
}

function effectIds(effect: Effect): Condition[] {
  switch (effect.type) {
    case 'condition': return [effect.condition];
    case 'immunity': return effect.condition ? [effect.condition] : [];
    case 'condition_ward':
    case 'hit_retaliation': return effect.conditions;
    default: return [];
  }
}

export function spellConditionReferences(parts: readonly SpellPart[]): SheetConditionReference[] {
  const ids = parts.flatMap((part): Condition[] => {
    switch (part.kind) {
      case 'attack': return part.onHitConditions;
      case 'save': return [...part.onFailConditions, ...part.onFailEffects.flatMap(effectIds),
        ...part.options.flatMap(option => [...option.effects, ...option.upcast].flatMap(effectIds)),
        ...(part.repeat?.whileCondition ? [part.repeat.whileCondition] : []),
        ...(part.autoSuccessIfImmune ? [part.autoSuccessIfImmune] : [])];
      case 'condition': return part.conditions;
      case 'heal':
      case 'revive': return part.endConditions;
      case 'buff': return [...part.endConditions, ...part.effects.flatMap(effectIds), ...part.upcast.flatMap(effectIds),
        ...part.casterEffects.flatMap(effectIds), ...part.variants.flatMap(variant => variant.effects.flatMap(effectIds)),
        ...part.options.flatMap(option => [...option.effects, ...option.upcast].flatMap(effectIds))];
      case 'cure': return part.options.flatMap(option => option.conditions ?? (option.exhaustion ? ['exhaustion'] : []));
      default: return [];
    }
  });
  return references(ids);
}

/** Only exact derived owner/source combinations, never labels or description keywords. */
export function featureConditionReferences(sheet: Pick<DerivedSheet, 'features' | 'featureUses'>): Record<string, SheetConditionReference[]> {
  const byOrigin = new Map<string, Condition[]>();
  for (const use of sheet.featureUses) {
    if (!use.originFeatureId) continue;
    const key = JSON.stringify([use.source.kind, use.source.id, use.originFeatureId]);
    const ids = use.parts.flatMap((part): Condition[] => {
      if ('conditions' in part) return part.conditions;
      if (part.kind === 'buff') return [...part.effects.flatMap(effectIds), ...(part.endsOn ?? []).flatMap(id => id === 'heavy_armor' ? [] : [id])];
      return [];
    });
    if (ids.length) byOrigin.set(key, [...(byOrigin.get(key) ?? []), ...ids]);
  }
  const result: Record<string, SheetConditionReference[]> = {};
  for (const { source, feature } of sheet.features) {
    const key = JSON.stringify([source.kind, source.id, feature.id]);
    const linked = references([...feature.effects.flatMap(effectIds), ...(byOrigin.get(key) ?? [])]);
    if (linked.length) result[key] = linked;
  }
  return result;
}
