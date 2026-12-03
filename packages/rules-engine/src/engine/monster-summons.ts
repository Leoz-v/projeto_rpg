import type { DamageType, Size } from '../schemas/common';
import type { Split } from '../schemas/action';
import type { SeveredLimb } from '../schemas/effect';
import { isBloodied } from './hit-points';
import type { NamedEffects } from './creature-effects';

/**
 * Monstros que criam criaturas (nota 0120): o Split do Black Pudding e do
 * Ochre Jelly e o Loathsome Limbs do Troll. O Host cria e tira os tokens.
 */

const SIZES: readonly Size[] = ['tiny', 'small', 'medium', 'large', 'huge', 'gargantuan'];

/** Um tamanho menor; o Minúsculo não diminui. */
export function smallerSize(size: Size): Size | undefined {
  const i = SIZES.indexOf(size);
  return i > 0 ? SIZES[i - 1] : undefined;
}

interface HitPoints {
  max: number;
  damage: number;
}

/**
 * O dano dispara o Split? A criatura é de um dos tamanhos e tem `minHp` PV ou
 * mais (depois do dano), e ficou Sangrando com este dano ou foi submetida a
 * dano de um dos tipos, mesmo que a imunidade o zere (o Black Pudding é imune
 * a Cortante e Elétrico).
 */
export function splitTriggered(split: Split, size: Size, before: HitPoints, after: HitPoints, parts: readonly { type: DamageType; amount: number }[]): boolean {
  if (!split.sizes.includes(size)) return false;
  if (after.max - after.damage < split.minHp) return false;
  const bloodied = !isBloodied(before.max, { damage: before.damage, temp: 0 }) && isBloodied(after.max, { damage: after.damage, temp: 0 });
  return bloodied || splitDamage(split, parts);
}

/** O dano tem um dos tipos que disparam o Split (com qualquer valor). */
export function splitDamage(split: Split, parts: readonly { type: DamageType }[]): boolean {
  return parts.some((p) => split.damageTypes.includes(p.type));
}

/** As duas criaturas do Split: um tamanho menores, com metade dos PV atuais cada (arredondada para baixo). */
export function splitHalves(size: Size, hp: HitPoints): { size: Size; hp: number } | undefined {
  const smaller = smallerSize(size);
  const half = Math.floor(Math.max(0, hp.max - hp.damage) / 2);
  return smaller && half > 0 ? { size: smaller, hp: half } : undefined;
}

export interface SeveredLimbTrait extends SeveredLimb {
  name: string;
}

/** O traço que solta um membro (Loathsome Limbs), se o monstro tem. */
export function severedLimbOf(traits: readonly NamedEffects[]): SeveredLimbTrait | undefined {
  for (const t of traits) for (const e of t.effects) if (e.type === 'severed_limb') return { ...e, name: t.name };
  return undefined;
}

/** No fim de um turno: Sangrando (com PV) e com `min` ou mais do dano do tipo naquele turno. */
export function limbSevered(limb: SeveredLimb, hp: HitPoints, turnDamage: Partial<Record<DamageType, number>> | undefined): boolean {
  const current = hp.max - hp.damage;
  return current > 0 && isBloodied(hp.max, { damage: hp.damage, temp: 0 }) && (turnDamage?.[limb.damageType] ?? 0) >= limb.min;
}
