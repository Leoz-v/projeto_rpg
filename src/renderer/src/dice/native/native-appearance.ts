import { SHARED_DIE_FINISHES, type DiceStyle, type SharedDieFinish } from '../../../../shared/protocol';
import type { NativeDiceAppearance } from './preview';

/** Translate existing VTT style records into pure renderer values. */
export function nativeAppearance(style?: DiceStyle, finish: SharedDieFinish = 'midnight'): NativeDiceAppearance {
  const base = SHARED_DIE_FINISHES[finish];
  return {
    bodyColor: style?.diceColor ?? base.diceColor,
    labelColor: style?.labelColor ?? base.labelColor,
    outlineColor: style?.outlineColor ?? base.outlineColor,
    edgeColor: style?.edgeColor ?? base.edgeColor,
    material: style?.material ?? 'plastic',
    texture: style?.texture ?? 'none',
  };
}
