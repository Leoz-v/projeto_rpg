import { z } from 'zod';

/**
 * Regras homebrew opcionais da campanha (nota 0384).
 * Todos os valores padrão reproduzem exatamente o SRD 5.2.1.
 */

export const CriticalHitRuleSchema = z.enum([
  /** Padrão SRD: dobra os dados de dano rolados (2d6+3 -> 4d6+3). */
  'srd',
  /** Crítico brutal (Perkins): um conjunto de dados no máximo + rolagem normal (2d6+3 -> 12 + 2d6 + 3). */
  'max_plus_roll',
  /** Rola os dados normais uma vez e dobra a soma dos dados (2d6+3 -> (2d6) × 2 + 3). */
  'double_rolled_dice',
  /** Rola o dano normal e dobra o total, incluindo modificadores fixos (2d6+3 -> (2d6+3) × 2). */
  'double_total',
  /** Todos os dados dobrados saem no valor máximo sem rolar (2d6+3 -> 24 + 3). */
  'max_all',
]);
export type CriticalHitRule = z.infer<typeof CriticalHitRuleSchema>;

export const ZeroHpExhaustionRuleSchema = z.enum([
  /** Padrão SRD: cair a 0 PV não aplica Exaustão. */
  'off',
  /** Anti-ioiô: ganha 1 nível de Exaustão sempre que cair a 0 PV (sem morrer). */
  'always',
  /** Anti-ioiô apenas em combate ativo: ganha 1 nível de Exaustão ao cair a 0 PV em combate. */
  'combat_only',
]);
export type ZeroHpExhaustionRule = z.infer<typeof ZeroHpExhaustionRuleSchema>;

export const SpellMaterialsRuleSchema = z.enum([
  /** Padrão SRD: exige e consome todos os componentes materiais declarados. */
  'srd',
  /** Exige apenas materiais com preço em PO (ex.: diamante); ignora materiais sem custo. */
  'priced_only',
  /** Exige apenas materiais com preço em PO que sejam consumidos pela conjuração. */
  'priced_consumed_only',
  /** Magias não exigem nem consomem componentes materiais. */
  'none',
]);
export type SpellMaterialsRule = z.infer<typeof SpellMaterialsRuleSchema>;

export const HealingPotionRuleSchema = z.enum([
  /** Padrão SRD 5.2.1: poções de cura rolam seus dados normalmente. */
  'srd',
  /** Ação bônus rola os dados; ação completa restaura o valor máximo da poção. */
  'bonus_roll_action_max',
  /** Poções de cura sempre restauram o valor máximo sem rolar. */
  'always_max',
]);
export type HealingPotionRule = z.infer<typeof HealingPotionRuleSchema>;

export const FlankingRuleSchema = z.enum([
  /** Padrão SRD 2024: flanqueamento desativado. */
  'off',
  /** Regra opcional DMG 2014: ataques corpo a corpo flanqueando têm Vantagem. */
  'advantage',
  /** Tweak popular: ataques corpo a corpo flanqueando ganham +2 na jogada de ataque. */
  'bonus_2',
  /** Tweak moderado: ataques corpo a corpo flanqueando ganham +1 na jogada de ataque. */
  'bonus_1',
]);
export type FlankingRule = z.infer<typeof FlankingRuleSchema>;

export const HomebrewRulesSchema = z.strictObject({
  criticalHit: CriticalHitRuleSchema.default('srd'),
  criticalHitAppliesToMonsters: z.boolean().default(true),
  zeroHpExhaustion: ZeroHpExhaustionRuleSchema.default('off'),
  zeroHpExhaustionAppliesToNpcs: z.boolean().default(false),
  spellMaterials: SpellMaterialsRuleSchema.default('srd'),
  healingPotions: HealingPotionRuleSchema.default('srd'),
  flanking: FlankingRuleSchema.default('off'),
  flankingRequiresOppositeSides: z.boolean().default(true),
  flankingAppliesToMonsters: z.boolean().default(true),
  flankingBlockedWhenFlanked: z.boolean().default(false),
});
export type HomebrewRules = z.infer<typeof HomebrewRulesSchema>;

export const DEFAULT_HOMEBREW_RULES: Readonly<HomebrewRules> = Object.freeze({
  criticalHit: 'srd',
  criticalHitAppliesToMonsters: true,
  zeroHpExhaustion: 'off',
  zeroHpExhaustionAppliesToNpcs: false,
  spellMaterials: 'srd',
  healingPotions: 'srd',
  flanking: 'off',
  flankingRequiresOppositeSides: true,
  flankingAppliesToMonsters: true,
  flankingBlockedWhenFlanked: false,
});

export function resolveHomebrewRules(rules?: Partial<HomebrewRules> | null): HomebrewRules {
  if (!rules) return { ...DEFAULT_HOMEBREW_RULES };
  return {
    criticalHit: rules.criticalHit ?? DEFAULT_HOMEBREW_RULES.criticalHit,
    criticalHitAppliesToMonsters: rules.criticalHitAppliesToMonsters ?? DEFAULT_HOMEBREW_RULES.criticalHitAppliesToMonsters,
    zeroHpExhaustion: rules.zeroHpExhaustion ?? DEFAULT_HOMEBREW_RULES.zeroHpExhaustion,
    zeroHpExhaustionAppliesToNpcs: rules.zeroHpExhaustionAppliesToNpcs ?? DEFAULT_HOMEBREW_RULES.zeroHpExhaustionAppliesToNpcs,
    spellMaterials: rules.spellMaterials ?? DEFAULT_HOMEBREW_RULES.spellMaterials,
    healingPotions: rules.healingPotions ?? DEFAULT_HOMEBREW_RULES.healingPotions,
    flanking: rules.flanking ?? DEFAULT_HOMEBREW_RULES.flanking,
    flankingRequiresOppositeSides: rules.flankingRequiresOppositeSides ?? DEFAULT_HOMEBREW_RULES.flankingRequiresOppositeSides,
    flankingAppliesToMonsters: rules.flankingAppliesToMonsters ?? DEFAULT_HOMEBREW_RULES.flankingAppliesToMonsters,
    flankingBlockedWhenFlanked: rules.flankingBlockedWhenFlanked ?? DEFAULT_HOMEBREW_RULES.flankingBlockedWhenFlanked,
  };
}

/** Quantas das 5 categorias de regras homebrew estão fora do padrão SRD. */
export function activeHomebrewRuleCount(rules?: Partial<HomebrewRules> | null): number {
  const resolved = resolveHomebrewRules(rules);
  let count = 0;
  if (resolved.criticalHit !== 'srd') count++;
  if (resolved.zeroHpExhaustion !== 'off') count++;
  if (resolved.spellMaterials !== 'srd') count++;
  if (resolved.healingPotions !== 'srd') count++;
  if (resolved.flanking !== 'off') count++;
  return count;
}
