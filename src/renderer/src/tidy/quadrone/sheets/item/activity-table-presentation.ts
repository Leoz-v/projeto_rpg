import { activityTypeLabel } from './definition-editing';
import type { TidyItemActivity, TidyItemEffect } from '../../host-api';
import { availableEffectDefinitions } from './activity-configuration';

/** Local theme-tinted icon fallbacks; the host does not project native activity images. */
export function activityIcon(type: string): string {
  switch (type) {
    case 'attack': case 'weapon_attack': case 'damage': return 'weapon';
    case 'save': return 'abjuration';
    case 'heal': return 'feature';
    case 'cast': return 'spell';
    case 'enchant': return 'enchantment';
    case 'summon': return 'conjuration';
    case 'transform': return 'transmutation';
    case 'teleport': return 'conjuration';
    case 'order': return 'gear';
    default: return 'feature';
  }
}

/** Generated labels are UI; an authored activity label is kept verbatim. */
export function spellActivityLabel(type:string):string {
  return ({weapon_attack:'Ataque com arma',buff:'Benefício',condition:'Condição',revive:'Reviver',cure:'Remover condição'} as Record<string,string>)[type]??activityTypeLabel(type);
}

/** Read-only direct declarations; never apply effects or infer target eligibility. */
export function activityEffectRows(entry: TidyItemActivity, effects: readonly TidyItemEffect[]) {
  const available = availableEffectDefinitions(effects);
  return (entry.configuration?.appliedEffects ?? []).map((reference, index) => {
    const effect = available.find(row => row.id === reference.effectId);
    return {
      key: reference.effectId + ':' + index,
      name: effect?.name ?? reference.effectId,
      unavailable: effect === undefined,
      disabled: effect?.disabled === true,
      levels: reference.minLevel === undefined && reference.maxLevel === undefined ? undefined :
        (reference.minLevel ?? '—') + '–' + (reference.maxLevel ?? '—'),
    };
  });
}
