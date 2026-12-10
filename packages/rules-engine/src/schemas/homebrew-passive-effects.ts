import { z } from 'zod';
import { ConditionSchema, DamageTypeSchema } from './common';
import type { Item } from './item';

// Predicados rasos, exclusivamente sobre equipamento já interpretado pelo motor.
export const HomebrewEquipmentPredicateSchema = z.union([
  z.strictObject({ wearingArmor: z.boolean() }),
  z.strictObject({ wieldingShield: z.boolean() }),
]);
export const HomebrewPassiveEffectSchema = z.union([
  z.strictObject({ type: z.literal('flat_bonus'), target: z.literal('ac'), value: z.int().min(1).max(3),
    when: HomebrewEquipmentPredicateSchema.optional() }),
  z.strictObject({ type: z.literal('flat_bonus'), target: z.enum(['initiative', 'save.all']), value: z.int().min(1).max(3) }),
  z.strictObject({ type: z.literal('resistance'), damageType: DamageTypeSchema }),
  z.strictObject({ type: z.literal('immunity'), damageType: DamageTypeSchema }),
  z.strictObject({ type: z.literal('immunity'), condition: ConditionSchema.exclude(['exhaustion']) }),
]);
export type HomebrewPassiveEffect = z.infer<typeof HomebrewPassiveEffectSchema>;
const passiveKey = (effect: HomebrewPassiveEffect): string =>
  effect.type === 'flat_bonus' ? 'bonus:' + effect.target
    : 'condition' in effect ? 'condition:' + effect.condition : 'damage:' + effect.damageType;
export const HomebrewPassiveEffectsSchema = z.array(HomebrewPassiveEffectSchema).min(1).max(6)
  .refine(effects => new Set(effects.map(passiveKey)).size === effects.length, { message: 'Efeitos repetidos ou conflitantes' });

/** Um conjunto de efeitos passivos sem scripts, referências ou duração. */
export function homebrewPassiveEffects(item: Item): HomebrewPassiveEffect[] | undefined {
  if (item.kind !== 'magic_item' || !['ring', 'wondrous'].includes(item.category) ||
      item.consumable || item.use !== undefined || item.activation === 'carried' ||
      item.base !== undefined || item.variants.length !== 0 || item.charges !== undefined ||
      item.casting !== undefined || item.summon !== undefined || item.perPurchase !== undefined ||
      item.rarity === undefined || (item.attunement && (item.attunement.by !== undefined ||
        item.attunement.classes.length !== 0 || item.attunement.spellcaster))) return undefined;
  const parsed = HomebrewPassiveEffectsSchema.safeParse(item.effects);
  return parsed.success ? parsed.data : undefined;
}

