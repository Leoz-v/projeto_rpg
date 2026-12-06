/**
 * Cura e restauração (nota 0140): as contas do Mass Heal, do Vampiric Touch
 * e da Greater Restoration. O Host aplica nos PV e nas condições.
 */

/**
 * Mass Heal: até `total` PV divididos entre os alvos, à escolha de quem
 * conjura. Um valor por alvo, inteiro e não negativo, somando no máximo o total.
 */
export function splitHealingProblem(total: number, amounts: readonly number[] | undefined, targets: number): string | undefined {
  if (amounts?.length !== targets) return 'Diga quantos PV vão para cada alvo';
  if (amounts.some((a) => !Number.isInteger(a) || a < 0)) return 'Os PV de cada alvo são um inteiro, 0 ou mais';
  const sum = amounts.reduce((s, a) => s + a, 0);
  return sum > total ? `No máximo ${total} PV no total (pedidos ${sum})` : undefined;
}

/** Vampiric Touch: quem conjura recupera metade (para baixo) do dano que o alvo sofreu. */
export const drainedHealing = (dealt: number): number => Math.floor(Math.max(0, dealt) / 2);

/** Greater Restoration: os níveis de Exaustão depois de tirar `levels` (no mínimo 0). */
export const exhaustionAfterCure = (current: number, levels: number): number => Math.max(0, current - levels);

// --- Defesas de magia (nota 0141) ------------------------------------------

/** Mirror Image: com algum d6 em `hitOn` ou mais, uma duplicata leva o golpe. */
export const mirrorImageDiverts = (rolls: readonly number[], hitOn: number): boolean => rolls.some((r) => r >= hitOn);

/** Mirror Image não engana quem está Cego ou tem Blindsight ou Truesight. */
export const mirrorImageIgnored = (attacker: { blinded: boolean; senses: readonly string[] }): boolean =>
  attacker.blinded || attacker.senses.includes('blindsight') || attacker.senses.includes('truesight');
