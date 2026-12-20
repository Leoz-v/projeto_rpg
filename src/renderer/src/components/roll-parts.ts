import { chatDiceParts, type CustomRollFace } from '../../../shared/protocol';

/**
 * Partes de uma rolagem para exibir: cada dado com o sinal do termo da
 * fórmula (`1d10-1d6` → o d6 subtrai) e a soma dos termos fixos (`+3`).
 */

export interface RollPart {
  sides: number;
  value: number;
  negative: boolean;
  custom?: CustomRollFace | undefined;
}

export function rollParts(formula: string, rolls: readonly Omit<RollPart, 'negative'>[]): { dice: RollPart[]; modifier: number } {
  const dice: RollPart[] = [];
  let modifier = 0;
  let next = 0;
  for (const part of chatDiceParts(formula)) {
    if ('flat' in part) {
      modifier += part.flat;
      continue;
    }
    const negative = part.sign < 0;
    const count = Math.min(part.count, rolls.length - next);
    for (let i = 0; i < count; i++) {
      const roll = rolls[next++];
      if (roll) dice.push({ ...roll, negative });
    }
  }
  return { dice, modifier };
}
