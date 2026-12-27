import type { TidyItemSheetData } from '../tidy';
import type { HomebrewPassiveEffect } from '../../../shared/protocol';

type Effect = NonNullable<TidyItemSheetData['effects']>[number];

/** A lista de modificações corresponde ao conjunto ordenado de efeitos nativos. */
export function projectPassiveEffects(effects: readonly HomebrewPassiveEffect[]): Effect[] {
  return [{ id: 'passive', name: 'Efeitos passivos', configuration: { kind: 'base', magical: true,
    changes: effects.map((effect, index) => ({
      id: `passive:${index}`, type: effect.type,
      key: effect.type === 'flat_bonus' ? effect.target
        : 'condition' in effect ? 'condition.' + effect.condition : 'damage.' + effect.damageType,
      value: effect.type === 'flat_bonus' ? String(effect.value) : 'true',
      ...('when' in effect && effect.when !== undefined ? { conditions: JSON.stringify(effect.when) } : {}),
    })),
  } }];
}
