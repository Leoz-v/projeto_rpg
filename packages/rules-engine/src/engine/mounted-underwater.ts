import { type DamageType, type Size, SizeSchema } from '../schemas/common';

/**
 * Combate montado e subaquático (SRD 5.2.1, "Mounted Combat" e "Underwater
 * Combat", pp. 15-16; nota 0136).
 */

/** A salvaguarda de Destreza para não cair da montaria. */
export const MOUNT_FALL_DC = 10;

const SIZES = SizeSchema.options;

/** A montaria precisa ser pelo menos um tamanho maior que quem monta; o motivo quando não é. */
export function mountProblem(riderSize: Size, mountSize: Size): string | undefined {
  return SIZES.indexOf(mountSize) > SIZES.indexOf(riderSize) ? undefined : 'A montaria precisa ser pelo menos um tamanho maior que quem monta';
}

/** Montar ou desmontar custa metade do Deslocamento (para baixo). */
export function mountMovementCost(speed: number): number {
  return Math.floor(Math.max(0, speed) / 2);
}

/** O ataque com arma de quem está debaixo d'água. */
export interface UnderwaterAttack {
  kind: 'melee' | 'ranged';
  /** Quem ataca tem deslocamento de natação. */
  swims: boolean;
  /** O tipo do dano da arma (o primeiro grupo). */
  damageType?: DamageType | undefined;
  /** A distância até o alvo e o alcance normal da arma, em pés, quando se sabe. */
  distanceFeet?: number | undefined;
  normalRange?: number | undefined;
}

/**
 * "Impeded Weapons": corpo a corpo, Desvantagem para quem não nada, a menos
 * que a arma cause dano Perfurante; à distância, erra além do alcance normal
 * e tem Desvantagem dentro dele.
 */
export function underwaterAttack(attack: UnderwaterAttack): { disadvantage?: string; miss?: string } {
  if (attack.kind === 'melee') {
    return attack.swims || attack.damageType === 'piercing' ? {} : { disadvantage: "Debaixo d'água: arma corpo a corpo sem deslocamento de natação" };
  }
  if (attack.distanceFeet !== undefined && attack.normalRange !== undefined && attack.distanceFeet > attack.normalRange) {
    return { miss: "Debaixo d'água: alvo além do alcance normal" };
  }
  return { disadvantage: "Debaixo d'água: ataque à distância" };
}

/** "Fire Resistance": tudo debaixo d'água resiste a fogo. */
export const UNDERWATER_RESISTANCE: DamageType = 'fire';
