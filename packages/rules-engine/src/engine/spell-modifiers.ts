import type { Condition, CreatureType } from '../schemas/common';
import type { Effect } from '../schemas/effect';

/**
 * Modificadores de magia (nota 0142): o Faerie Fire tira o benefício de
 * Invisível, a Protection from Evil and Good e a Freedom of Movement barram
 * condições, e a Holy Aura cega quem acerta o alvo. Regras puras; o Host lê
 * os efeitos dos ajustes do personagem ou dos efeitos do token.
 */

/** De onde vem a condição: o tipo de quem a impõe e se é mágica. Sem saber, a proteção não barra (o mestre decide). */
export interface ConditionOrigin {
  creatureType?: CreatureType | undefined;
  magical?: boolean | undefined;
}

/** A proteção que barra a condição vinda desta origem, ou `undefined`. */
export function conditionWard(effects: readonly Effect[], condition: Condition, origin: ConditionOrigin): Extract<Effect, { type: 'condition_ward' }> | undefined {
  for (const effect of effects) {
    if (effect.type !== 'condition_ward' || !(effect.conditions as readonly Condition[]).includes(condition)) continue;
    const byType = effect.from !== undefined && origin.creatureType !== undefined && effect.from.includes(origin.creatureType);
    const byMagic = effect.magical === true && origin.magical === true;
    if (byType || byMagic) return effect;
  }
  return undefined;
}

/** As condições que valem nas rolagens: com `revealed` (Faerie Fire), sem o benefício de Invisível. */
export function withoutRevealed(conditions: ReadonlySet<Condition>, effects: readonly Effect[]): Set<Condition> {
  const out = new Set(conditions);
  if (effects.some((e) => e.type === 'revealed')) out.delete('invisible');
  return out;
}

/**
 * A Holy Aura vale contra este acerto? `yes`; `no`; `unknown` quando o Host
 * não sabe o alcance do ataque ou o tipo de quem atacou (vira lembrete).
 */
export function retaliationApplies(
  effect: Extract<Effect, { type: 'hit_retaliation' }>,
  attack: { range: 'melee' | 'ranged' | undefined; attackerType: CreatureType | undefined },
): 'yes' | 'no' | 'unknown' {
  if (attack.range === 'ranged') return 'no';
  if (effect.from && attack.attackerType !== undefined && !effect.from.includes(attack.attackerType)) return 'no';
  if (attack.range === undefined || (effect.from && attack.attackerType === undefined)) return 'unknown';
  return 'yes';
}

/**
 * Quanto a penalidade tira do dano (notas 0142 e 0143): os dados rolados, sem
 * deixar o total abaixo de `minimum` (Reduce: "can't reduce the damage below
 * 1"). Sem `minimum`, tudo; o dano abaixo de 0 fica em 0 na aplicação.
 */
export function damagePenaltyAmount(total: number, rolled: number, minimum: number | undefined): number {
  if (minimum === undefined) return rolled;
  return Math.max(0, Math.min(rolled, total - minimum));
}
