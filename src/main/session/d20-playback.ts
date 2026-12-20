import type { D20RollInput, D20RollResult, D20Step } from 'rules-engine';
import { chatDiceParts, type ChatEntry, type RecordedDiceTerm } from '../../shared/protocol';

/** Keep the exact authored groups; incomplete or truncated logs opt out. */
export function recordedSheetDiceTerms(result: D20RollResult, mode: D20RollInput['mode']): { diceTerms?: RecordedDiceTerm[] } {
  if (result.keptIndex === undefined) return {};
  const first: RecordedDiceTerm = {
    sides: 20, count: result.dice.length, total: result.die,
    ...(mode === 'normal' ? {} : { keep: mode === 'advantage' ? 'kh1' : 'kl1' }),
    results: result.dice.map((face, index) => index === result.keptIndex
      ? { face, status: 'kept', ...(face === result.die ? {} : { effective: result.die }) }
      : { face, status: 'discarded' }),
  };
  const diceTerms = [first];
  let count = first.results.length;
  let bonuses = 0;
  for (const step of result.steps) {
    if (step.kind === 'reroll') {
      first.results.push({ face: step.from, status: 'rerolled' });
      count++;
    }
    if (step.kind !== 'bonus_dice') continue;
    if (++bonuses > 50) return {};
    let offset = 0;
    for (const part of chatDiceParts(step.dice)) {
      if ('flat' in part || part.count === 0) continue;
      const sides = Number(part.denomination);
      const rolls = step.faces.slice(offset, offset + part.count);
      if (rolls.length !== part.count || rolls.some(roll => roll.sides !== sides || roll.fixed || roll.value > sides)) return {};
      offset += part.count;
      count += rolls.length;
      diceTerms.push({
        sides, count: rolls.length, total: rolls.reduce((sum, roll) => sum + roll.value, 0),
        sign: (part.sign < 0) !== step.subtract ? -1 : 1,
        results: rolls.map(roll => ({ face: roll.value, status: 'kept' })),
      });
    }
    if (offset !== step.faces.length) return {};
  }
  return count > 100 || diceTerms.length > 100 ? {} : { diceTerms };
}

export type ModifierDice = NonNullable<Extract<ChatEntry, { kind: 'd20_roll' }>['modifierDice']>;

/** Project only recorded faces, leaving the rule engine's signed total untouched. */
export function modifierDiceFields(steps: readonly D20Step[]): { modifierDice?: ModifierDice } {
  return mergedModifierDice(steps.flatMap(step => step.kind === 'bonus_dice'
    ? [{ rolls: step.faces, subtract: step.subtract }] : []));
}

export function mergedModifierDice(...sources: (ModifierDice | undefined)[]): { modifierDice?: ModifierDice } {
  const modifierDice: ModifierDice = [];
  let remaining = 196; // Leave room for the original d20 faces.
  for (const group of sources.flatMap(source => source ?? [])) {
    if (group.rolls.length === 0 || group.rolls.length > remaining) continue;
    modifierDice.push(group);
    remaining -= group.rolls.length;
    if (modifierDice.length === 50 || remaining === 0) break;
  }
  return modifierDice.length ? { modifierDice } : {};
}
