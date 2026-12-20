import type { DamageGroup, DiceRoll } from 'rules-engine';
import { ChatDiceFormulaSchema, chatDiceParts, type RecordedDiceTerm } from '../../shared/protocol';

/** Pair the exact recipe used by the engine with its ordered physical faces. Neither totals nor chat text supply faces. */
export function recordedDiceTerms(
  recipe: string | undefined,
  rolls: DiceRoll['rolls'],
  discarded = false,
): { diceTerms?: RecordedDiceTerm[] } {
  if (recipe === undefined || rolls.length === 0 || rolls.length > 100 || !ChatDiceFormulaSchema.safeParse(recipe).success) return {};
  const diceTerms: RecordedDiceTerm[] = [];
  let offset = 0;
  for (const part of chatDiceParts(recipe)) {
    if ('flat' in part || part.count === 0) continue;
    const faces = rolls.slice(offset, offset + part.count);
    const custom = /^[abeg-z]$/u.test(part.denomination);
    const sides = custom ? faces[0]?.sides : Number(part.denomination);
    if (sides === undefined || faces.length !== part.count || faces.some(die => die.sides !== sides
      || (die.rolled ?? die.value) > sides || die.value > 100
      || (custom ? die.custom?.denomination !== part.denomination : die.custom !== undefined))) return {};
    offset += part.count;
    if (faces.every(die => die.fixed)) continue;
    if (faces.some(die => die.fixed)) return {};
    diceTerms.push({
      sides, count: faces.length, total: discarded ? 0 : faces.reduce((sum, die) => sum + (die.custom?.effectiveScore ?? die.custom?.score ?? die.value), 0),
      ...(part.sign === -1 ? { sign: -1 as const } : {}),
      results: faces.map(die => ({
        face: die.rolled ?? die.value,
        status: discarded ? 'discarded' : 'kept',
        ...(!discarded && die.rolled !== undefined && die.rolled !== die.value ? { effective: die.value } : {}),
      })),
    });
  }
  return offset === rolls.length && diceTerms.length > 0 ? { diceTerms } : {};
}

export function withRecordedDamageTerms(group: DamageGroup): DamageGroup & { diceTerms?: RecordedDiceTerm[] } {
  return { ...group, ...recordedDiceTerms(group.dice, group.rolls) };
}
