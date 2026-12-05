import type { Affliction, AfflictionState } from '../schemas/affliction';

/**
 * Maldições e contágios (nota 0133): as regras que o Host consulta ao infectar,
 * ao combater o contágio no descanso e ao amanhecer, ao gastar Dados de Vida
 * e ao descansar.
 */

/** Quem não pega: imune pela espécie, imune por ter vencido o contágio, ou já com ele. */
export function catchesAffliction(
  affliction: Pick<Affliction, 'id' | 'immuneSpecies'>,
  holder: { speciesId?: string | undefined; afflictions?: readonly Pick<AfflictionState, 'id'>[] | undefined; guard?: readonly { id: string; from?: string | undefined }[] | undefined },
  from?: string,
): 'yes' | 'species' | 'immune' | 'has' | 'resisted' {
  if (holder.speciesId !== undefined && affliction.immuneSpecies.includes(holder.speciesId)) return 'species';
  if ((holder.afflictions ?? []).some((a) => a.id === affliction.id)) return 'has';
  const guard = holder.guard ?? [];
  if (guard.some((g) => g.id === affliction.id && g.from === undefined)) return 'immune';
  if (from !== undefined && guard.some((g) => g.id === affliction.id && g.from === from)) return 'resisted';
  return 'yes';
}

/** Os efeitos já começaram (passou a incubação). */
export const symptomatic = (state: Pick<AfflictionState, 'incubating'>): boolean => state.incubating === undefined;

/**
 * O resultado de uma salvaguarda para combater o contágio. `exhaustion`: o
 * nível atual de Exaustão (Sewer Plague: a falha dá um nível, o sucesso tira
 * um e acaba no 0).
 */
export function fightAffliction(
  fight: NonNullable<Affliction['fight']>,
  state: Pick<AfflictionState, 'successes'>,
  success: boolean,
  exhaustion: number,
): { ends: boolean; successes?: number; exhaustion: -1 | 0 | 1; immune: boolean } {
  if (fight.exhaustionSteps) {
    if (!success) return { ends: false, exhaustion: 1, immune: false };
    const ends = exhaustion <= 1;
    return { ends, exhaustion: exhaustion > 0 ? -1 : 0, immune: ends && fight.immuneAfter === true };
  }
  if (!success) return { ends: false, ...(state.successes !== undefined ? { successes: state.successes } : {}), exhaustion: 0, immune: false };
  const successes = (state.successes ?? 0) + 1;
  const ends = successes >= (fight.successes ?? 1);
  return { ends, ...(ends ? {} : { successes }), exhaustion: 0, immune: ends && fight.immuneAfter === true };
}

/** O que os contágios ativos mudam no descanso (Sewer Plague: Weakness e Restlessness, só com Exaustão). */
export function afflictionRestRules(
  afflictions: readonly { affliction: Pick<Affliction, 'whileExhausted' | 'noRest' | 'name'>; state: Pick<AfflictionState, 'incubating' | 'suppressed'> }[],
  exhaustion: number,
): { halfHitDice: boolean; noLongRestRecovery: boolean; noBenefit: { short?: string; long?: string } } {
  const active = exhaustion > 0 ? afflictions.filter((a) => symptomatic(a.state)) : [];
  // As maldições dos monstros (nota 0137): sem os benefícios do descanso, o nome de quem tira.
  const blocking = (kind: 'short' | 'long') => afflictions.find((a) => symptomatic(a.state) && a.affliction.noRest?.includes(kind))?.affliction.name;
  const short = blocking('short');
  const long = blocking('long');
  return {
    halfHitDice: active.some((a) => a.affliction.whileExhausted?.halfHitDice === true),
    noLongRestRecovery: active.some((a) => a.affliction.whileExhausted?.noLongRestRecovery === true),
    noBenefit: { ...(short !== undefined ? { short } : {}), ...(long !== undefined ? { long } : {}) },
  };
}

/** Não recupera PV pela maldição (nota 0137): o nome dela, ou `undefined`. `underwater`: algum token do personagem está debaixo d'água. */
export function healingBlocked(afflictions: readonly { affliction: Pick<Affliction, 'noHealing' | 'name'>; state: Pick<AfflictionState, 'incubating' | 'suppressed'> }[], underwater: boolean): string | undefined {
  return afflictions.find((a) => symptomatic(a.state) && (a.affliction.noHealing === 'always' || (a.affliction.noHealing === 'unless_underwater' && !underwater)))?.affliction.name;
}

/** A cura de um Dado de Vida com a Weakness: metade, arredondada para baixo. */
export const halvedHitDieHealing = (healing: number): number => Math.floor(healing / 2);

/** O riso acabou sozinho: `rounds` rodadas desde que começou (1 minuto = 10 rodadas). */
export const laughterOver = (since: number | undefined, round: number, rounds: number): boolean => since !== undefined && round - since >= rounds;
