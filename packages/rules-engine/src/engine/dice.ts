import type { Dice } from '../schemas/common';

/**
 * Rolagem de dados auditável. O RNG é injetado: na sessão, o Host passa o seu
 * (rolagem autoritativa, Fase 2); nos testes, um RNG com semente. Cada rolagem
 * devolve os dados individuais, para o log e para o override do mestre.
 */

export interface Rng {
  /** Inteiro uniforme em [1, sides]. */
  roll(sides: number): number;
  customFaces?(denomination: string): readonly number[];
  fixed?: true;
}

/** RNG determinístico (mulberry32) a partir de uma semente: reproduzível em testes e replays. */
export function seededRng(seed: number): Rng {
  let state = seed >>> 0;
  const next = (): number => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return { roll: (sides) => 1 + Math.floor(next() * sides) };
}

/** Todo dado sai no máximo (Overchannel; nota 0110): a rolagem fica registrada como as outras. */
export const MAX_RNG: Rng = { roll: (sides) => sides, fixed: true };

export function maximumDiceRng(rng: Rng): Rng {
  const customFaces = rng.customFaces?.bind(rng);
  return { ...MAX_RNG, ...(customFaces ? { customFaces } : {}) };
}

export interface ScoredDie {
  denomination: string;
  score: number;
  effectiveScore?: number | undefined;
  // Optional for campaign histories recorded before face snapshots.
  values?: number[] | undefined;
}

export class InvalidCampaignDice extends Error {}

export interface DiceRoll {
  expression: Dice;
  /** Cada dado rolado, na ordem da expressão; `rolled` é o valor do dado quando `minimumDie` o subiu. */
  rolls: { sides: number; value: number; rolled?: number | undefined; fixed?: true | undefined; custom?: ScoredDie | undefined }[];
  total: number;
}

export interface RollDiceOptions {
  /** Cada dado abaixo disto vale isto (`damage_die_minimum`, Great Weapon Fighting). */
  minimumDie?: number | undefined;
}

/** Rola uma expressão no formato do DiceSchema (`2d8`, `1d10+1d6-1`, `5`). */
export function rollDice(expression: Dice, rng: Rng, options: RollDiceOptions = {}): DiceRoll {
  const rolls: DiceRoll['rolls'] = [];
  let total = 0;
  const parts = [...expression.matchAll(/([+-]?)(?:(\d+)d(\d+|[abeg-z])|(\d+))/gu)].map(([, sign, count, denomination, flat]) => {
    const values = denomination !== undefined && /^[abeg-z]$/u.test(denomination) ? rng.customFaces?.(denomination) : undefined;
    if (denomination !== undefined && /^[abeg-z]$/u.test(denomination) && !values) {
      throw new InvalidCampaignDice('O dado d' + denomination + ' não existe nesta campanha.');
    }
    return { sign, count, denomination, flat, values };
  });
  if (parts.some(part => part.values !== undefined)
      && (expression.length > 100 || parts.reduce((sum, part) => sum + Number(part.count ?? 0), 0) > 200)) {
    throw new InvalidCampaignDice('A fórmula ultrapassou o limite de dados após a ampliação.');
  }
  for (const { sign, count, denomination, flat, values } of parts) {
    const s = sign === '-' ? -1 : 1;
    if (flat !== undefined) {
      total += s * Number(flat);
      continue;
    }
    for (let i = 0; i < Number(count); i++) {
      if (values && denomination !== undefined) {
        const face = rng.fixed ? values.indexOf(Math.max(...values)) + 1 : rng.roll(values.length);
        const score = values[face - 1];
        if (score === undefined) throw new InvalidCampaignDice('Face de dado de campanha inválida.');
        const effectiveScore = Math.max(score, options.minimumDie ?? score);
        rolls.push({ sides: values.length, value: face, custom: {
          denomination, score, values: [...values], ...(effectiveScore === score ? {} : { effectiveScore }),
        }, ...(rng.fixed ? { fixed: true } : {}) });
        total += s * effectiveScore;
      } else {
        const sides = Number(denomination);
        const rolled = rng.roll(sides);
        const value = Math.max(rolled, options.minimumDie ?? rolled);
        rolls.push({ sides, value, ...(value !== rolled ? { rolled } : {}), ...(rng.fixed ? { fixed: true } : {}) });
        total += s * value;
      }
    }
  }
  return { expression, rolls, total };
}
