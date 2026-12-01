import type { Armor } from '../schemas/item';
import type { Ability, Condition } from '../schemas/common';
import type { Predicate } from '../schemas/predicate';

/** Predicados `when` (docs/effects-spec.md, seção 2): o contexto e a avaliação. */

/** Uma rolagem concreta: o que é atacado ou evitado. */
export interface RollContext {
  attack?:
    | {
        kind: 'melee' | 'ranged' | 'spell';
        properties: readonly string[];
        category?: 'simple' | 'martial' | undefined;
        weaponId?: string | undefined;
        /** Empunhada com as duas mãos (Two-Handed, ou Versatile com as duas mãos). */
        twoHanded?: boolean | undefined;
        /** Corpo a corpo ou à distância, também num ataque de magia (`attackRange`). */
        range?: 'melee' | 'ranged' | undefined;
        /** O atributo do ataque com arma (`attackAbility`). */
        ability?: Ability | undefined;
      }
    | undefined;
  /** O alvo do ataque (`targetInjured`, `allyNearTarget`); `undefined` em cada campo que o Host não sabe. */
  target?: { injured?: boolean | undefined; allyNear?: boolean | undefined } | undefined;
  /**
   * O que a rolagem evita: uma condição e/ou a origem (`spell` = magia; `magic` = outro
   * efeito mágico). Contra uma magia, use `spell`: ela satisfaz também `against.source: magic`.
   */
  against?: { condition?: Condition | undefined; source?: 'spell' | 'magic' | undefined; concentration?: boolean | undefined } | undefined;
}

/** Contexto para avaliar `when`. Sem `roll`, é a ficha estática. */
export interface PredicateContext {
  armor?: Armor | undefined;
  shield: boolean;
  /** Condições atuais da criatura (para `hasCondition`). */
  conditions: ReadonlySet<Condition>;
  /** Espécie do personagem (para `species`); ausente em criaturas sem espécie. */
  speciesId?: string | undefined;
  /** A criatura está Sangrando (`bloodied`); `undefined` sem PV conhecidos (a ficha estática). */
  bloodied?: boolean | undefined;
  roll?: RollContext | undefined;
}

/**
 * Avalia um predicado com lógica de três valores (docs/effects-spec.md, seção 2):
 * `undefined` = desconhecido, quando o predicado depende de uma rolagem e não há
 * rolagem no contexto.
 */
export function evaluatePredicate(p: Predicate, ctx: PredicateContext): boolean | undefined {
  if ('wearingArmor' in p) return p.wearingArmor === (ctx.armor !== undefined);
  if ('armorCategory' in p) return ctx.armor?.category === p.armorCategory;
  if ('wieldingShield' in p) return p.wieldingShield === ctx.shield;
  const { roll } = ctx;
  if ('attackKind' in p) return roll ? roll.attack?.kind === p.attackKind : undefined;
  if ('weaponProperty' in p) return roll ? (roll.attack?.properties.includes(p.weaponProperty) ?? false) : undefined;
  if ('against' in p) {
    if (!roll) return undefined;
    if ('condition' in p.against) return roll.against?.condition === p.against.condition;
    if ('concentration' in p.against) return roll.against?.concentration === true;
    const source = roll.against?.source;
    return p.against.source === 'spell' ? source === 'spell' : source === 'spell' || source === 'magic';
  }
  if ('weaponCategory' in p) return roll ? roll.attack?.category === p.weaponCategory : undefined;
  if ('weaponId' in p) return roll ? roll.attack?.weaponId === p.weaponId : undefined;
  if ('twoHanded' in p) return roll ? (roll.attack?.twoHanded ?? false) === p.twoHanded : undefined;
  if ('hasCondition' in p) return ctx.conditions.has(p.hasCondition);
  if ('species' in p) return ctx.speciesId === p.species;
  if ('bloodied' in p) return ctx.bloodied === undefined ? undefined : ctx.bloodied === p.bloodied;
  if ('targetInjured' in p) {
    const injured = roll?.target?.injured;
    return injured === undefined ? undefined : injured === p.targetInjured;
  }
  if ('allyNearTarget' in p) {
    const near = roll?.target?.allyNear;
    return near === undefined ? undefined : near === p.allyNearTarget;
  }
  if ('attackRange' in p) return roll ? (roll.attack?.range === undefined ? undefined : roll.attack.range === p.attackRange) : undefined;
  if ('attackAbility' in p) return roll ? (roll.attack?.ability === undefined ? undefined : roll.attack.ability === p.attackAbility) : undefined;
  if ('not' in p) {
    const inner = evaluatePredicate(p.not, ctx);
    return inner === undefined ? undefined : !inner;
  }
  const results = ('all' in p ? p.all : p.any).map((x) => evaluatePredicate(x, ctx));
  if ('all' in p) return results.includes(false) ? false : results.includes(undefined) ? undefined : true;
  return results.includes(true) ? true : results.includes(undefined) ? undefined : false;
}
