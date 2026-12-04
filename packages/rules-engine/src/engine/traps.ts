import type { Trap, TrapEffect } from '../schemas/trap';

/**
 * Armadilhas (nota 0128): o efeito na faixa de nível escolhida. `tier` 0 é a
 * base; 1 a 3, as faixas da escala, que trocam a CD, o dano ou a área.
 */
export function trapEffect(trap: Trap, tier: number): TrapEffect | undefined {
  const base = trap.effect;
  if (!base) return undefined;
  const scaled = tier > 0 ? trap.tiers[tier - 1] : undefined;
  return {
    ...base,
    ...(base.save && scaled?.dc !== undefined ? { save: { ...base.save, dc: scaled.dc } } : {}),
    ...(scaled?.damage ? { damage: scaled.damage } : {}),
    ...(scaled?.area ? { area: scaled.area } : {}),
  };
}

/** A faixa de nível da armadilha nesse `tier` ("1-4", "5-10"); `undefined` fora da escala. */
export function trapLevels(trap: Trap, tier: number): string | undefined {
  return tier === 0 ? trap.levels : trap.tiers[tier - 1]?.levels;
}

/** Multiplica a quantidade de dados ("1d6" vezes 3 = "3d6"), para o dano que entra várias vezes (os dardos). */
export function timesDice(dice: string, times: number): string {
  return dice.replace(/^(\d+)d/, (_, n: string) => `${Number(n) * times}d`);
}
