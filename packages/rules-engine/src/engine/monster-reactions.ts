import type { DamageType } from '../schemas/common';
import type { Effect } from '../schemas/effect';
import type { NamedEffects } from './creature-effects';
import type { DamagePart } from './damage-reactions';
import { isBloodied } from './hit-points';
import { DAMAGE_NAME } from './names';
import { evaluatePredicate, type PredicateContext } from './predicates';

/**
 * Traços de monstro que reagem ao dano e ao turno (nota 0094): absorção,
 * Undead Fortitude, Aversion to Fire, Freeze, Swarm, Corrosive Form, Barbed
 * Hide, Regeneration e Berserk. O motor decide o que vale; o Host rola,
 * aplica e registra.
 */

type Of<T extends Effect['type']> = Extract<Effect, { type: T }>;

/** Os efeitos do tipo nos traços, com o nome do traço. */
function traitEffects<T extends Effect['type']>(traits: readonly NamedEffects[], type: T): { name: string; effect: Of<T> }[] {
  return traits.flatMap((t) => t.effects.filter((e): e is Of<T> => e.type === type).map((effect) => ({ name: t.name, effect })));
}

/** O dano do tipo nas partes: depois das defesas, ou antes (`incoming`). */
function damageOf(parts: readonly DamagePart[], types: readonly DamageType[], before: boolean): number {
  return parts.filter((p) => types.includes(p.type)).reduce((sum, p) => sum + (before ? (p.incoming ?? p.amount) : p.amount), 0);
}

/** A cura das absorções: o dano do tipo antes das defesas (Lightning Absorption). */
export function absorbedHealing(traits: readonly NamedEffects[], parts: readonly DamagePart[]): { name: string; amount: number }[] {
  return traitEffects(traits, 'damage_absorption')
    .map(({ name, effect }) => ({ name, amount: damageOf(parts, [effect.damageType], true) }))
    .filter((a) => a.amount > 0);
}

/** O traço que impede a cura (Swarm), se houver. */
export function noHealingTrait(traits: readonly NamedEffects[]): string | undefined {
  return traitEffects(traits, 'no_healing')[0]?.name;
}

export type ZeroHpSaveCheck = { name: string; ability: Of<'zero_hp_save'>['ability']; dc: number } | { name: string; blocked: string };

/**
 * A salvaguarda ao cair a 0 PV (Undead Fortitude): CD base mais o dano; não
 * vale com dano de um tipo de `unlessDamageTypes` nem num Acerto Crítico.
 */
export function zeroHpSaveOf(traits: readonly NamedEffects[], hit: { parts: readonly DamagePart[]; critical: boolean; damage: number }): ZeroHpSaveCheck | undefined {
  const found = traitEffects(traits, 'zero_hp_save')[0];
  if (!found) return undefined;
  const { name, effect } = found;
  const blockedType = (effect.unlessDamageTypes ?? []).find((t) => hit.parts.some((p) => p.type === t && (p.incoming ?? p.amount) > 0));
  if (blockedType !== undefined) return { name, blocked: `${name} não vale: dano ${DAMAGE_NAME[blockedType]}` };
  if (effect.unlessCritical === true && hit.critical) return { name, blocked: `${name} não vale: Acerto Crítico` };
  return { name, ability: effect.ability, dc: effect.dc + hit.damage };
}

/** O que vale até o fim do próximo turno do monstro depois do dano (Aversion to Fire, Freeze). */
export function damageTakenEffects(traits: readonly NamedEffects[], parts: readonly DamagePart[]): { name: string; effects: Of<'on_damage'>['effects'] }[] {
  return traitEffects(traits, 'on_damage')
    .filter(({ effect }) => damageOf(parts, effect.damageTypes, false) > 0)
    .map(({ name, effect }) => ({ name, effects: effect.effects }));
}

/** As curas do início do turno que o dano suspende no próximo turno (Regeneration do Troll). */
export function suppressedHealing(traits: readonly NamedEffects[], parts: readonly DamagePart[]): string[] {
  return traitEffects(traits, 'turn_start_heal')
    .filter(({ effect }) => effect.suppressedBy !== undefined && damageOf(parts, effect.suppressedBy, false) > 0)
    .map(({ name }) => name);
}

export interface ContactDamageTrait {
  name: string;
  dice?: string;
  damageType?: DamageType;
  note?: string;
}

/** O dano em quem acerta o monstro ou se agarra com ele (Corrosive Form, Barbed Hide). */
export function contactDamageOf(traits: readonly NamedEffects[], on: Of<'contact_damage'>['on']): ContactDamageTrait[] {
  return traitEffects(traits, 'contact_damage')
    .filter(({ effect }) => effect.on === on)
    .map(({ name, effect }) => ({
      name,
      ...(effect.dice !== undefined ? { dice: effect.dice } : {}),
      ...(effect.damageType !== undefined ? { damageType: effect.damageType } : {}),
      ...(effect.note !== undefined ? { note: effect.note } : {}),
    }));
}

export interface TurnStartHeal {
  name: string;
  amount: number;
}

/**
 * As curas do início do turno de um monstro (Regeneration): `value` PV, com
 * pelo menos 1 PV (ou 0, com `fromZero`), menos as suspensas pelo dano.
 * `bloodiedOnly`: só Sangrando e com 1 PV ou mais.
 */
export function monsterTurnStartHeal(traits: readonly NamedEffects[], hp: { max: number; damage: number; temp: number }, suppressed: (name: string) => boolean): TurnStartHeal[] {
  const current = Math.max(0, hp.max - hp.damage);
  return traitEffects(traits, 'turn_start_heal')
    .filter(({ name, effect }) => {
      if (suppressed(name) || effect.value <= 0) return false;
      if (current < 1 && effect.fromZero !== true) return false;
      return !effect.bloodiedOnly || (current >= 1 && isBloodied(hp.max, hp));
    })
    .map(({ name, effect }) => ({ name, amount: effect.value }));
}

/** As auras do monstro (nota 0100), no momento: o dano no fim do turno dele ou a salvaguarda de quem começa o turno dentro. */
export function aurasOf(traits: readonly NamedEffects[], on: Of<'aura'>['on']): { name: string; aura: Of<'aura'> }[] {
  return traitEffects(traits, 'aura')
    .filter(({ effect }) => effect.on === on)
    .map(({ name, effect }) => ({ name, aura: effect }));
}

/** As rolagens do início do turno (Berserk), com o `when` avaliado no estado do monstro. */
export function turnStartRolls(traits: readonly NamedEffects[], context: PredicateContext): { effect: Of<'turn_start_roll'>; holds: boolean | undefined }[] {
  return traitEffects(traits, 'turn_start_roll').map(({ effect }) => ({ effect, holds: evaluatePredicate(effect.when, context) }));
}
