import type { ExhaustionCause, HazardApply } from '../schemas/hazard';

/**
 * Perigos, ambiente e medo (nota 0132): as contas que o Host faz ao aplicar
 * um perigo do catálogo e a Exaustão presa às causas (desidratação,
 * desnutrição, sufocamento), que o descanso longo não tira.
 */

/** O máximo de dados da queda (SRD 5.2.1, "Falling"). */
export const MAX_FALL_DICE = 20;

/** O dano da queda de `feet` pés: 1d6 a cada 10 ft, até 20d6; `undefined` abaixo de 10 ft. */
export function fallDice(feet: number): string | undefined {
  const dice = Math.min(MAX_FALL_DICE, Math.floor(feet / 10));
  return dice > 0 ? `${dice}d6` : undefined;
}

/** A CD na repetição `repeat` (1 é a primeira): o calor extremo sobe 1 por hora depois da primeira. */
export function hazardDc(apply: Extract<HazardApply, { kind: 'save' }>, repeat: number): number {
  return Math.min(40, apply.dc + (apply.dcStep ?? 0) * Math.max(0, repeat - 1));
}

/** Os níveis de Exaustão presos às causas que ainda não acabaram. */
export function lockedExhaustion(from: Partial<Record<ExhaustionCause, number>> | undefined): number {
  return Object.values(from ?? {}).reduce((sum, n) => sum + n, 0);
}

/**
 * As causas depois de a Exaustão mudar para `level` (o mestre baixou, o
 * descanso tirou): nenhuma causa guarda mais níveis do que o personagem tem,
 * tirando primeiro das que vieram por último na lista.
 */
export function clampExhaustionCauses(from: Partial<Record<ExhaustionCause, number>> | undefined, level: number): Partial<Record<ExhaustionCause, number>> | undefined {
  if (!from) return undefined;
  let room = Math.max(0, level);
  const out: Partial<Record<ExhaustionCause, number>> = {};
  for (const cause of ['suffocation', 'dehydration', 'malnutrition', 'contagion'] as const) {
    const n = Math.min(from[cause] ?? 0, room);
    if (n > 0) out[cause] = n;
    room -= n;
  }
  return Object.keys(out).length > 0 ? out : undefined;
}
