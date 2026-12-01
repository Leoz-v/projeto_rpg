import { z } from 'zod';
import { AbilitySchema, ArmorCategorySchema, AttackKindSchema, ConditionSchema, IdSchema, WeaponPropertySchema } from './common';

/**
 * Predicados `when` (docs/effects-spec.md, seção 2). Lista fechada: cada
 * predicado é um objeto com exatamente uma chave.
 */
export type Predicate =
  | { wearingArmor: boolean }
  | { armorCategory: z.infer<typeof ArmorCategorySchema> }
  | { wieldingShield: boolean }
  | { attackKind: z.infer<typeof AttackKindSchema> }
  | { weaponProperty: z.infer<typeof WeaponPropertySchema> }
  /** A rolagem é para evitar ou encerrar a condição. */
  | { against: { condition: z.infer<typeof ConditionSchema> } }
  /** A rolagem é contra uma magia (`spell`) ou contra magia ou outro efeito mágico (`magic`). */
  | { against: { source: 'spell' | 'magic' } }
  /** A rolagem é a salvaguarda para manter a Concentração (nota 0045). */
  | { against: { concentration: true } }
  /** A arma usada é da categoria. */
  | { weaponCategory: 'simple' | 'martial' }
  /** A arma usada é este item (id do compêndio; numa arma mágica, o id do item base). */
  | { weaponId: string }
  /** A arma é empunhada com as duas mãos (Two-Handed, ou Versatile usada com as duas mãos). */
  | { twoHanded: boolean }
  /** A espécie do personagem é esta (id do compêndio). */
  | { species: string }
  /** A criatura está com a condição. */
  | { hasCondition: z.infer<typeof ConditionSchema> }
  /** A criatura está Sangrando (metade dos PV ou menos; nota 0093). */
  | { bloodied: boolean }
  /** O alvo do ataque já perdeu PV ("doesn't have all its Hit Points"; nota 0093). */
  | { targetInjured: boolean }
  /** Um aliado de quem ataca, sem estar Incapacitado, a até 5 ft do alvo (Pack Tactics; nota 0093). */
  | { allyNearTarget: boolean }
  /** O ataque é corpo a corpo ou à distância (também nos ataques de magia; nota 0093). */
  | { attackRange: 'melee' | 'ranged' }
  /** O atributo da jogada de ataque com arma (Reckless Attack: Força; nota 0105). */
  | { attackAbility: z.infer<typeof AbilitySchema> }
  | { not: Predicate }
  | { all: Predicate[] }
  | { any: Predicate[] };

export const PredicateSchema: z.ZodType<Predicate> = z.lazy(() =>
  z.union([
    z.strictObject({ wearingArmor: z.boolean() }),
    z.strictObject({ armorCategory: ArmorCategorySchema }),
    z.strictObject({ wieldingShield: z.boolean() }),
    z.strictObject({ attackKind: AttackKindSchema }),
    z.strictObject({ weaponProperty: WeaponPropertySchema }),
    z.strictObject({ against: z.strictObject({ condition: ConditionSchema }) }),
    z.strictObject({ against: z.strictObject({ source: z.enum(['spell', 'magic']) }) }),
    z.strictObject({ against: z.strictObject({ concentration: z.literal(true) }) }),
    z.strictObject({ weaponCategory: z.enum(['simple', 'martial']) }),
    z.strictObject({ weaponId: IdSchema }),
    z.strictObject({ twoHanded: z.boolean() }),
    z.strictObject({ species: IdSchema }),
    z.strictObject({ hasCondition: ConditionSchema }),
    z.strictObject({ bloodied: z.boolean() }),
    z.strictObject({ targetInjured: z.boolean() }),
    z.strictObject({ allyNearTarget: z.boolean() }),
    z.strictObject({ attackRange: z.enum(['melee', 'ranged']) }),
    z.strictObject({ attackAbility: AbilitySchema }),
    z.strictObject({ not: PredicateSchema }),
    z.strictObject({ all: z.array(PredicateSchema).min(1) }),
    z.strictObject({ any: z.array(PredicateSchema).min(1) }),
  ]),
);
