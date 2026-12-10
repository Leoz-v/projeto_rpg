import { AbilitySchema, ConditionSchema, DamageTypeSchema, ItemSchema, SkillSchema, type Item } from 'rules-engine/schemas';
import { z } from 'zod';
import { UuidSchema } from './common';

export const MAX_ITEM_DEFINITION_DRAFTS = 40;
export const MAX_ITEM_DEFINITION_SIZE = 16000;

/** Rascunhos não são entradas do compêndio; a publicação será uma operação separada. */
export const DraftItemDefinitionSchema = ItemSchema.refine(
  (item) => item.id.startsWith('homebrew_') && JSON.stringify(item).length <= MAX_ITEM_DEFINITION_SIZE,
  { message: 'Definição homebrew inválida ou acima do limite' },
);
export const ItemDefinitionDraftSchema = z.strictObject({
  id: UuidSchema,
  revision: z.int().positive().max(1000000),
  definition: DraftItemDefinitionSchema,
});
export type ItemDefinitionDraft = z.infer<typeof ItemDefinitionDraftSchema>;
export const ItemDefinitionDraftsSchema = z.record(UuidSchema, ItemDefinitionDraftSchema).refine(
  (drafts) => Object.keys(drafts).length <= MAX_ITEM_DEFINITION_DRAFTS &&
    Object.entries(drafts).every(([id, draft]) => draft.id === id) &&
    new Set(Object.values(drafts).map(draft => draft.definition.id)).size === Object.keys(drafts).length,
  { message: 'Catálogo de rascunhos inválido' },
);

/** Primeiro subconjunto da tradução Tidy: texto, metadados e campos nativos de armas.
 * Campos não mapeados são recusados, nunca descartados silenciosamente. */
/** Uma fórmula limitada evita rolagens excessivas no processo principal. */
export const HomebrewHealingDiceSchema = z.string().regex(/^(?:[1-9]|1[0-9]|20)d(?:3|4|6|8|10|12|20|100)(?:\+(?:[1-9]|[1-4][0-9]|50))?$/);
export const HomebrewHealingSchema = z.strictObject({ dice: HomebrewHealingDiceSchema, temporary: z.boolean() });
export const HomebrewArmorBonusSchema = z.int().min(1).max(3);

// IDs estáveis do SRD com resolução já implementada pelo motor.
export const HomebrewCastSpellSchema = z.enum(['magic_missile', 'hold_person', 'fireball']);
export const HomebrewChargeRecoverySchema = z.string().regex(/^1d(?:4|6|8)(?:\+[1-3])?$/);
export const HomebrewCastingSchema = z.strictObject({
  spellId: HomebrewCastSpellSchema,
  cost: z.int().min(1).max(10),
  max: z.int().min(1).max(10),
  regainDice: HomebrewChargeRecoverySchema,
}).refine(value => value.cost <= value.max, { message: 'Custo maior que o máximo de cargas' });
export type HomebrewCasting = z.infer<typeof HomebrewCastingSchema>;

// Perfil nativo fechado de uso ofensivo: um alvo, uma parte, sem efeitos extras.
export const HomebrewCombatDamageSchema = z.strictObject({ dice: HomebrewHealingDiceSchema, type: DamageTypeSchema });
export const HomebrewCombatDamagePartsSchema = z.array(HomebrewCombatDamageSchema).min(1).max(3);
export const HomebrewCombatSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('damage'), damage: HomebrewCombatDamagePartsSchema }),
  z.strictObject({ kind: z.literal('save'), ability: AbilitySchema, dc: z.int().min(1).max(40),
    damage: HomebrewCombatDamagePartsSchema, onSuccess: z.enum(['none', 'half']), onFailConditions: z.tuple([]) }),
  z.strictObject({ kind: z.literal('attack'), range: z.enum(['melee', 'ranged']), bonus: z.int().min(-5).max(20),
    damage: HomebrewCombatDamagePartsSchema, onHitConditions: z.tuple([]) }),
]);
export type HomebrewCombat = z.infer<typeof HomebrewCombatSchema>;

// Predicados rasos, exclusivamente sobre equipamento já interpretado pelo motor.
export const HomebrewEquipmentPredicateSchema = z.union([
  z.strictObject({ wearingArmor: z.boolean() }),
  z.strictObject({ wieldingShield: z.boolean() }),
]);
export const HomebrewPassiveEffectSchema = z.union([
  z.strictObject({ type: z.literal('flat_bonus'), target: z.literal('ac'), value: HomebrewArmorBonusSchema,
    when: HomebrewEquipmentPredicateSchema.optional() }),
  z.strictObject({ type: z.literal('flat_bonus'), target: z.enum(['initiative', 'save.all']), value: HomebrewArmorBonusSchema }),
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

// Duração de combate: a descrição corresponde a um instante de expiração nativo.
export const HomebrewBuffDurationSchema = z.enum(['Até o início do próximo turno', 'Até o fim do próximo turno']);
export const HomebrewTimedBuffSchema = z.strictObject({
  duration: HomebrewBuffDurationSchema,
  effects: HomebrewPassiveEffectsSchema,
  healing: HomebrewHealingSchema.optional(),
});
export type HomebrewTimedBuff = z.infer<typeof HomebrewTimedBuffSchema>;

// Avanços fixos de um manual; não são escolhas de construção de personagem.
export const HomebrewAdvancementEffectSchema = z.union([
  z.strictObject({ type: z.literal('ability_increase'), ability: AbilitySchema, value: z.int().min(1).max(2), max: z.literal(20) }),
  z.strictObject({ type: z.literal('grant_proficiency'), category: z.literal('skill'), id: SkillSchema }),
]);
export type HomebrewAdvancementEffect = z.infer<typeof HomebrewAdvancementEffectSchema>;
export const HomebrewAdvancementSchema = z.array(HomebrewAdvancementEffectSchema).min(1).max(4).refine(effects => {
  const keys = effects.map(e => e.type === 'ability_increase' ? 'ability:' + e.ability : 'skill:' + e.id);
  return new Set(keys).size === keys.length &&
    effects.reduce((sum, e) => sum + (e.type === 'ability_increase' ? e.value : 0), 0) <= 2 &&
    effects.filter(e => e.type === 'grant_proficiency').length <= 2;
}, { message: 'Avanços repetidos ou acima do limite' });

// Armadura mundana: fórmula e requisitos fechados; o motor calcula a CA.
export const HomebrewArmorSchema = z.discriminatedUnion('category', [
  z.strictObject({ category: z.literal('light'), baseAc: z.int().min(11).max(14), stealthDisadvantage: z.boolean() }),
  z.strictObject({ category: z.literal('medium'), baseAc: z.int().min(12).max(16), maxDex: z.int().min(0).max(3), stealthDisadvantage: z.boolean() }),
  z.strictObject({ category: z.literal('heavy'), baseAc: z.int().min(14).max(18), strengthReq: z.int().min(1).max(20), stealthDisadvantage: z.boolean() }),
  z.strictObject({ category: z.literal('shield'), baseAc: z.int().min(1).max(3) }),
]);
export type HomebrewArmor = z.infer<typeof HomebrewArmorSchema>;

export function homebrewArmor(item: Item): HomebrewArmor | undefined {
  if (item.kind !== 'armor' || item.activation !== 'equipped' || item.perPurchase !== undefined) return undefined;
  const main = item.effects[0];
  if (item.category === 'shield') {
    if (item.strength !== undefined || item.effects.length !== 1) return undefined;
    const effect = z.strictObject({ type: z.literal('flat_bonus'), target: z.literal('ac'), value: z.int().min(1).max(3) }).safeParse(main);
    return effect.success ? { category: 'shield', baseAc: effect.data.value } : undefined;
  }
  if (item.effects.length < 1 || item.effects.length > 2) return undefined;
  const ac = z.strictObject({ type: z.literal('set_base_ac'), base: z.int(), abilities: z.array(AbilitySchema), dexCap: z.int().optional() }).safeParse(main);
  if (!ac.success) return undefined;
  const { base, abilities, dexCap } = ac.data;
  const stealth = item.effects[1];
  if (stealth !== undefined && !z.strictObject({ type: z.literal('disadvantage'), target: z.literal('skill.stealth') }).safeParse(stealth).success) return undefined;
  if (item.category === 'heavy' ? abilities.length !== 0 || dexCap !== undefined
    : abilities.length !== 1 || abilities[0] !== 'dex') return undefined;
  if (item.category !== 'heavy' && item.strength !== undefined) return undefined;
  if (item.category === 'light' && dexCap !== undefined) return undefined;
  const parsed = HomebrewArmorSchema.safeParse({ category: item.category, baseAc: base, stealthDisadvantage: stealth !== undefined,
    ...(item.category === 'medium' ? { maxDex: dexCap } : {}),
    ...(item.category === 'heavy' ? { strengthReq: item.strength } : {}),
  });
  return parsed.success ? parsed.data : undefined;
}

/** Ferramenta mundana, sem efeitos automáticos ou fórmulas arbitrárias. */
export const HomebrewToolSchema = z.strictObject({
  category: z.enum(['artisan', 'gaming_set', 'musical_instrument', 'other']),
  ability: AbilitySchema,
});
export type HomebrewTool = z.infer<typeof HomebrewToolSchema>;

export function homebrewTool(item: Item): HomebrewTool | undefined {
  if (item.kind !== 'tool' || item.activation !== 'carried' || item.effects.length !== 0 ||
      item.perPurchase !== undefined || item.utilize.length > 1000 || item.craft.length > 10 ||
      item.craft.some(text => text.length > 200)) return undefined;
  return { category: item.category, ability: item.ability };
}

/** Revisão descritiva de uma definição em uso. Nenhuma regra ou identidade muda. */
export const PublishedItemMetadataPatchSchema = z.strictObject({
  name: z.string().trim().min(1).max(200).optional(),
  description: z.string().max(12000).optional(),
}).refine(patch => patch.name !== undefined || patch.description !== undefined, { message: 'Nada para alterar' });

// Somente munição física do SRD, nunca outra definição de campanha.
export const HomebrewRestoreConditionSchema = z.enum(['blinded', 'deafened', 'paralyzed', 'poisoned']);
export const HomebrewRestorationSchema = z.strictObject({
  kind: z.literal('restore'),
  conditions: z.array(HomebrewRestoreConditionSchema).max(4),
  exhaustion: z.literal(true).optional(),
}).refine(part => new Set(part.conditions).size === part.conditions.length &&
  (part.conditions.length > 0 || part.exhaustion === true), { message: 'Escolha condições distintas ou Exaustão' });
export type HomebrewRestoration = z.infer<typeof HomebrewRestorationSchema>;

export const HomebrewAmmunitionSchema = z.enum(['arrows', 'bolts', 'sling_bullets', 'needles', 'firearm_bullets']);

export const ItemDefinitionPatchSchema = z.strictObject({
  tool: HomebrewToolSchema.optional(),
  armor: HomebrewArmorSchema.optional(),
  advancement: HomebrewAdvancementSchema.optional(),
  timedBuff: HomebrewTimedBuffSchema.optional(),
  passiveEffects: HomebrewPassiveEffectsSchema.optional(),
  combat: HomebrewCombatSchema.optional(),
  chargedCasting: HomebrewCastingSchema.optional(),
  healing: HomebrewHealingSchema.optional(),
  armorClassBonus: HomebrewArmorBonusSchema.optional(),
  name: z.string().trim().min(1).max(200).optional(),
  description: z.string().max(12000).optional(),
  details: z.strictObject({
    weaponType: z.enum(['simpleM', 'simpleR', 'martialM', 'martialR']).optional(),
    damage: z.string().max(100).optional(),
    damageType: z.string().max(40).optional(),
    versatile: z.string().max(100).optional(),
    rangeNormal: z.number().optional(),
    rangeLong: z.number().optional(),
    mastery: z.string().max(40).optional(),
    ammunition: HomebrewAmmunitionSchema.optional(),
  }).optional(),
}).refine(patch => patch.name !== undefined || patch.description !== undefined || patch.healing !== undefined || patch.armorClassBonus !== undefined || patch.chargedCasting !== undefined || patch.combat !== undefined || patch.passiveEffects !== undefined || patch.timedBuff !== undefined || patch.advancement !== undefined || patch.armor !== undefined || patch.tool !== undefined ||
  (patch.details !== undefined && Object.keys(patch.details).length > 0), { message: 'Nada para alterar' });
export type ItemDefinitionPatch = z.infer<typeof ItemDefinitionPatchSchema>;

export const MAX_PUBLISHED_ITEM_DEFINITIONS = 20;
const simpleDamage = /^(?:[1-9]|1[0-9]|20)d(?:3|4|6|8|10|12|20|100)$/;

/** Perfis executáveis deliberadamente limitados. Nenhum script ou referência cruzada. */
export function homebrewHealing(item: Item): { dice: string; temporary: boolean } | undefined {
  if ((item.kind !== 'gear' && item.kind !== 'magic_item') || !item.consumable ||
      item.effects.length !== 0 || item.activation === 'attuned') return undefined;
  const use = item.use;
  if (!use || use.targets !== 'one' || use.duration !== undefined || use.area !== undefined ||
      use.charges !== undefined || use.maxCharges !== undefined || use.parts.length !== 1) return undefined;
  const part = use.parts[0];
  if (part?.kind !== 'heal' || !HomebrewHealingDiceSchema.safeParse(part.dice).success) return undefined;
  return { dice: part.dice, temporary: part.temporary === true };
}

export function homebrewArmorBonus(item: Item): number | undefined {
  if (item.kind !== 'magic_item' || !['ring', 'wondrous'].includes(item.category) ||
      item.consumable || item.use !== undefined || item.activation === 'carried' || item.effects.length !== 1) return undefined;
  const effect = item.effects[0];
  if (effect?.type !== 'flat_bonus' || effect.target !== 'ac' || effect.when !== undefined || effect.note !== undefined ||
      typeof effect.value !== 'number' || !HomebrewArmorBonusSchema.safeParse(effect.value).success) return undefined;
  return effect.value;
}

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

/** Manual consumível, uma parte permanente, sem referências ou efeitos adicionais. */
export function homebrewAdvancement(item: Item): HomebrewAdvancementEffect[] | undefined {
  if (item.kind !== 'magic_item' || item.category !== 'wondrous' || !item.consumable ||
      item.activation !== 'carried' || item.effects.length !== 0 || item.attunement !== undefined ||
      item.base !== undefined || item.variants.length !== 0 || item.charges !== undefined ||
      item.casting !== undefined || item.summon !== undefined || item.perPurchase !== undefined ||
      item.rarity === undefined) return undefined;
  const use = item.use;
  if (!use || use.targets !== 'one' || use.duration !== undefined || use.area !== undefined ||
      use.charges !== undefined || use.maxCharges !== undefined || use.parts.length !== 1) return undefined;
  const part = use.parts[0];
  if (part?.kind !== 'permanent') return undefined;
  const parsed = HomebrewAdvancementSchema.safeParse(part.effects);
  return parsed.success ? parsed.data : undefined;
}

/** Óleo temporário de arma: um bônus igual de ataque e dano, sem efeitos extras. */
export const HomebrewWeaponOilBonusSchema = z.int().min(1).max(3);
export const HOMEBREW_WEAPON_OIL_DURATION = 'Até o início do próximo turno' as const;
const WeaponOilPartSchema = z.strictObject({
  kind: z.literal('buff'),
  effects: z.tuple([
    z.strictObject({ type: z.literal('flat_bonus'), target: z.literal('attack.weapon'), value: HomebrewWeaponOilBonusSchema }),
    z.strictObject({ type: z.literal('flat_bonus'), target: z.literal('damage.weapon'), value: HomebrewWeaponOilBonusSchema }),
  ]),
  options: z.tuple([]),
  weapon: z.strictObject({ nonmagical: z.literal(true), damageTypes: z.tuple([z.literal('slashing'), z.literal('piercing')]) }),
}).refine(part => part.effects[0].value === part.effects[1].value);
export function homebrewWeaponOil(item: Item): number | undefined {
  if (item.kind !== 'magic_item' || item.category !== 'potion' || !item.consumable ||
      item.activation !== 'carried' || item.effects.length !== 0 || item.attunement !== undefined ||
      item.base !== undefined || item.variants.length !== 0 || item.charges !== undefined ||
      item.casting !== undefined || item.summon !== undefined || item.perPurchase !== undefined ||
      item.rarity === undefined) return undefined;
  const use = item.use;
  if (!use || use.targets !== 'one' || use.duration !== HOMEBREW_WEAPON_OIL_DURATION || use.area !== undefined ||
      use.charges !== undefined || use.maxCharges !== undefined || use.parts.length !== 1) return undefined;
  const parsed = WeaponOilPartSchema.safeParse(use.parts[0]);
  return parsed.success ? parsed.data.effects[0].value : undefined;
}

/** Recupera um espaço gasto de até 3º círculo, como Pearl of Power, em um consumível. */
export const HomebrewSlotRecoverySchema = z.strictObject({
  kind: z.literal('recover_slot'), maxLevel: z.int().min(1).max(3),
});
export function homebrewSlotRecovery(item: Item): z.infer<typeof HomebrewSlotRecoverySchema> | undefined {
  if (item.kind !== 'magic_item' || item.category !== 'potion' || !item.consumable ||
      item.activation !== 'carried' || item.effects.length !== 0 || item.attunement !== undefined ||
      item.base !== undefined || item.variants.length !== 0 || item.charges !== undefined ||
      item.casting !== undefined || item.summon !== undefined || item.perPurchase !== undefined ||
      item.rarity === undefined) return undefined;
  const use = item.use;
  if (!use || use.targets !== 'one' || use.duration !== undefined || use.area !== undefined ||
      use.charges !== undefined || use.maxCharges !== undefined || use.parts.length !== 1) return undefined;
  const parsed = HomebrewSlotRecoverySchema.safeParse(use.parts[0]);
  return parsed.success ? parsed.data : undefined;
}

/** Restauração imediata de um alvo, sem efeitos adicionais, conforme os usos SRD. */
export function homebrewRestoration(item: Item): HomebrewRestoration | undefined {
  if (item.kind !== 'magic_item' || item.category !== 'potion' || !item.consumable ||
      item.activation !== 'carried' || item.effects.length !== 0 || item.attunement !== undefined ||
      item.base !== undefined || item.variants.length !== 0 || item.charges !== undefined ||
      item.casting !== undefined || item.summon !== undefined || item.perPurchase !== undefined ||
      item.rarity === undefined) return undefined;
  const use = item.use;
  if (!use || use.targets !== 'one' || use.duration !== undefined || use.area !== undefined ||
      use.charges !== undefined || use.maxCharges !== undefined || use.parts.length !== 1) return undefined;
  const parsed = HomebrewRestorationSchema.safeParse(use.parts[0]);
  return parsed.success ? parsed.data : undefined;
}

/** Poção com buff e cura opcional anterior, sem opções ou referência externa. */
export function homebrewTimedBuff(item: Item): HomebrewTimedBuff | undefined {
  if (item.kind !== 'magic_item' || item.category !== 'potion' || !item.consumable ||
      item.activation !== 'carried' || item.effects.length !== 0 || item.attunement !== undefined ||
      item.base !== undefined || item.variants.length !== 0 || item.charges !== undefined ||
      item.casting !== undefined || item.summon !== undefined || item.perPurchase !== undefined ||
      item.rarity === undefined) return undefined;
  const use = item.use;
  if (!use || use.targets !== 'one' || use.area !== undefined ||
      use.charges !== undefined || use.maxCharges !== undefined || use.parts.length > 2) return undefined;
  const first = use.parts[0];
  const heal = use.parts.length === 2 ? first : undefined;
  if (heal !== undefined && heal.kind !== 'heal') return undefined;
  const part = use.parts.length === 2 ? use.parts[1] : first;
  if (part?.kind !== 'buff' || part.options.length !== 0 || part.weapon !== undefined) return undefined;
  const parsed = HomebrewTimedBuffSchema.safeParse({ duration: use.duration, effects: part.effects,
    ...(heal?.kind === 'heal' ? { healing: { dice: heal.dice, temporary: heal.temporary === true } } : {}),
  });
  return parsed.success ? parsed.data : undefined;
}

/** Apenas uma magia do SRD, sem escalonamento, com um reservatório por instância.
 * A recuperação ao amanhecer usa a mesma fórmula limitada validada no Host. */
export function homebrewChargedCasting(item: Item): HomebrewCasting | undefined {
  if (item.kind !== 'magic_item' || !['wand', 'rod', 'staff'].includes(item.category) ||
      item.consumable || item.effects.length !== 0 || item.use !== undefined ||
      item.activation !== 'attuned' || !item.attunement ||
      item.attunement.by !== undefined || item.attunement.classes.length !== 0 || item.attunement.spellcaster ||
      item.base !== undefined || item.variants.length !== 0 || item.summon !== undefined ||
      item.perPurchase !== undefined || item.rarity === undefined) return undefined;
  const casting = item.casting;
  const charges = item.charges;
  const spell = casting?.spells[0];
  if (!casting || casting.spells.length !== 1 || casting.saveDc !== undefined ||
      casting.attackBonus !== undefined || casting.carried !== undefined ||
      !spell || spell.level !== undefined || spell.maxCharges !== undefined ||
      spell.note !== undefined || spell.noConcentration !== undefined ||
      !charges || charges.lastCharge !== undefined || charges.regain !== undefined) return undefined;
  const parsed = HomebrewCastingSchema.safeParse({ spellId: spell.spellId, cost: spell.charges, max: charges.max, regainDice: charges.regainDice });
  return parsed.success ? parsed.data : undefined;
}

/** Apenas consumíveis mundanos com uma parte ofensiva, sem referências ou scripts. */
export function homebrewCombat(item: Item): HomebrewCombat | undefined {
  if (item.kind !== 'gear' || !item.consumable || item.activation !== 'carried' || item.effects.length !== 0 ||
      item.contents.length !== 0 || item.focus !== undefined || item.mount !== undefined ||
      item.vehicle !== undefined || item.service !== undefined || item.trinket !== undefined) return undefined;
  const use = item.use;
  if (!use || use.targets !== 'one' || use.duration !== undefined || use.area !== undefined ||
      use.charges !== undefined || use.maxCharges !== undefined || use.parts.length !== 1) return undefined;
  const parsed = HomebrewCombatSchema.safeParse(use.parts[0]);
  return parsed.success ? parsed.data : undefined;
}

// IDs estáveis dos itens físicos do SRD. Um único item base, sem variantes nem
// referências a outras definições homebrew, evita dependências entre publicações.
const magicWeaponBases = new Set([
  'club', 'dagger', 'greatclub', 'handaxe', 'javelin', 'light_hammer', 'mace', 'quarterstaff',
  'sickle', 'spear', 'dart', 'light_crossbow', 'shortbow', 'sling', 'battleaxe', 'flail',
  'glaive', 'greataxe', 'greatsword', 'halberd', 'lance', 'longsword', 'maul', 'morningstar',
  'pike', 'rapier', 'scimitar', 'shortsword', 'trident', 'warhammer', 'war_pick', 'whip',
  'blowgun', 'hand_crossbow', 'heavy_crossbow', 'longbow', 'musket', 'pistol',
]);
const magicArmorBases = new Set([
  'padded_armor', 'leather_armor', 'studded_leather_armor', 'hide_armor', 'chain_shirt',
  'scale_mail', 'breastplate', 'half_plate_armor', 'ring_mail', 'chain_mail', 'splint_armor',
  'plate_armor', 'shield',
]);
/** Opções de criação no editor; a publicação continua usando a mesma lista fechada. */
export function homebrewMagicBaseIds(category: 'weapon' | 'armor'): readonly string[] {
  return [...(category === 'weapon' ? magicWeaponBases : magicArmorBases)];
}

const MagicEquipmentBonusSchema = z.strictObject({
  type: z.literal('flat_bonus'),
  target: z.enum(['attack.weapon', 'damage.weapon', 'ac']),
  value: HomebrewArmorBonusSchema,
});

/** Equipamento mágico de bônus fixo, resolvido pelo motor a partir do item físico. */
export function homebrewMagicEquipment(item: Item): boolean {
  if (item.kind !== 'magic_item' || (item.category !== 'weapon' && item.category !== 'armor') ||
      item.activation !== 'equipped' || item.attunement !== undefined || item.consumable ||
      item.use !== undefined || item.casting !== undefined || item.charges !== undefined ||
      item.summon !== undefined || item.perPurchase !== undefined || item.variants.length !== 0 ||
      item.rarity === undefined || !item.base || item.base.kind !== item.category ||
      item.base.ids.length !== 1 || item.base.categories.length !== 0 ||
      item.base.attackKind !== undefined) return false;
  const id = item.base.ids[0];
  if (id === undefined || !(item.category === 'weapon' ? magicWeaponBases : magicArmorBases).has(id)) return false;
  const parsed = z.array(MagicEquipmentBonusSchema).safeParse(item.effects);
  if (!parsed.success) return false;
  const effects = parsed.data;
  if (item.category === 'armor') return effects.length === 1 && effects[0]?.target === 'ac';
  const attack = effects.find(effect => effect.target === 'attack.weapon');
  const damage = effects.find(effect => effect.target === 'damage.weapon');
  return effects.length === 2 && attack !== undefined && damage !== undefined && attack.value === damage.value;
}

// Uma variante fixa segue a tabela SRD; a magia específica pertence à entrada
// de inventário e passa pela validação de círculo e leitura do motor.
const scrollStats = [
  { level: 0, rarity: 'common', saveDc: 13, attackBonus: 5 },
  { level: 1, rarity: 'common', saveDc: 13, attackBonus: 5 },
  { level: 2, rarity: 'uncommon', saveDc: 13, attackBonus: 5 },
  { level: 3, rarity: 'uncommon', saveDc: 15, attackBonus: 7 },
  { level: 4, rarity: 'rare', saveDc: 15, attackBonus: 7 },
  { level: 5, rarity: 'rare', saveDc: 17, attackBonus: 9 },
  { level: 6, rarity: 'very_rare', saveDc: 17, attackBonus: 9 },
  { level: 7, rarity: 'very_rare', saveDc: 18, attackBonus: 10 },
  { level: 8, rarity: 'very_rare', saveDc: 18, attackBonus: 10 },
  { level: 9, rarity: 'legendary', saveDc: 19, attackBonus: 11 },
] as const;

export function homebrewScrollVariant(level: number): Extract<Item, { kind: 'magic_item' }>['variants'][number] | undefined {
  const stats = scrollStats.find(row => row.level === level);
  if (!stats) return undefined;
  return {
    id: level === 0 ? 'cantrip' : `level_${level}`,
    name: level === 0 ? 'Truque' : `${level}º círculo`,
    rarity: stats.rarity, effects: [],
    scroll: { level, saveDc: stats.saveDc, attackBonus: stats.attackBonus },
  };
}

export function homebrewScroll(item: Item): Extract<Item, { kind: 'magic_item' }>['variants'][number] | undefined {
  if (item.kind !== 'magic_item' || item.category !== 'scroll' || item.activation !== 'carried' ||
      !item.consumable || item.effects.length !== 0 || item.variants.length !== 1 ||
      item.base !== undefined || item.attunement !== undefined || item.casting !== undefined ||
      item.charges !== undefined || item.use !== undefined || item.summon !== undefined ||
      item.perPurchase !== undefined || item.rarity !== undefined) return undefined;
  const variant = item.variants[0];
  if (!variant?.scroll || variant.effects.length !== 0 || variant.use !== undefined ||
      variant.summon !== undefined || variant.cost !== undefined) return undefined;
  const expected = homebrewScrollVariant(variant.scroll.level);
  if (!expected?.scroll || variant.id !== expected.id || variant.name !== expected.name ||
      variant.rarity !== expected.rarity || variant.scroll.saveDc !== expected.scroll.saveDc ||
      variant.scroll.attackBonus !== expected.scroll.attackBonus) return undefined;
  return variant;
}

// Referências fechadas a bestas SRD de ND 0 ou 1/4; nunca blocos arbitrários.
export const HomebrewSummonCreatureSchema = z.enum(['cat', 'owl', 'rat', 'raven', 'wolf']);
export const HomebrewSummonSchema = z.strictObject({
  options: z.tuple([z.strictObject({ monsterId: HomebrewSummonCreatureSchema, count: z.literal(1) })]),
  range: z.literal(30),
  initiative: z.literal('after'),
  vanish: z.literal(true),
  withSummoner: z.literal(true),
  maxActive: z.literal(1),
  duration: z.literal('1 hora (mestre acompanha)'),
});
export function homebrewSummon(item: Item): z.infer<typeof HomebrewSummonSchema> | undefined {
  if (item.kind !== 'magic_item' || item.category !== 'wondrous' || !item.consumable ||
      item.activation !== 'carried' || item.effects.length !== 0 || item.attunement !== undefined ||
      item.base !== undefined || item.variants.length !== 0 || item.charges !== undefined ||
      item.casting !== undefined || item.use !== undefined || item.perPurchase !== undefined ||
      item.rarity === undefined) return undefined;
  const parsed = HomebrewSummonSchema.safeParse(item.summon);
  return parsed.success ? parsed.data : undefined;
}

/** Publicação conservadora: somente perfis implementados e referências SRD permitidas.
 * Limites também valem ao carregar o banco e receber snapshots. */
export const PublishedItemDefinitionSchema = DraftItemDefinitionSchema.refine(item => {
  if (JSON.stringify(item).length > 4000 || item.name.length > 200 || item.id.length > 100 ||
      (item.weight ?? 0) > 10000 || (item.cost?.amount ?? 0) > 1000000 ||
      (item.perPurchase ?? 0) > 10000) return false;
  if (item.kind === 'tool') return homebrewTool(item) !== undefined;
  if (item.kind === 'armor') return homebrewArmor(item) !== undefined;
  if (item.kind === 'weapon') return item.effects.length === 0 && item.activation !== 'attuned' && simpleDamage.test(item.damage.dice) &&
    (item.versatileDice === undefined || simpleDamage.test(item.versatileDice)) &&
    (item.ammunition === undefined || (HomebrewAmmunitionSchema.safeParse(item.ammunition).success &&
      item.attackKind === 'ranged' && item.properties.includes('range') && item.range !== undefined &&
      item.activation === 'equipped' && item.perPurchase === undefined)) && (item.range?.long ?? 0) <= 10000;
  if (item.kind === 'gear') return item.effects.length === 0 && item.activation !== 'attuned' &&
    item.contents.length === 0 && item.focus === undefined && item.mount === undefined &&
    item.vehicle === undefined && item.service === undefined && item.trinket === undefined &&
    ((!item.consumable && item.use === undefined) || homebrewHealing(item) !== undefined || homebrewCombat(item) !== undefined);
  if (homebrewMagicEquipment(item) || homebrewChargedCasting(item) !== undefined || homebrewScroll(item) !== undefined || homebrewSummon(item) !== undefined) return true;
  if (item.base !== undefined || item.variants.length !== 0 || item.charges !== undefined ||
      item.casting !== undefined || item.summon !== undefined || item.rarity === undefined ||
      item.perPurchase !== undefined) return false;
  if (item.attunement && (item.attunement.by !== undefined || item.attunement.classes.length > 0 || item.attunement.spellcaster)) return false;
  return (item.category === 'potion' && (homebrewHealing(item) !== undefined || homebrewTimedBuff(item) !== undefined || homebrewRestoration(item) !== undefined || homebrewSlotRecovery(item) !== undefined || homebrewWeaponOil(item) !== undefined)) || homebrewPassiveEffects(item) !== undefined || homebrewAdvancement(item) !== undefined;
}, { message: 'Publicação aceita armas, equipamento simples, cura consumível, efeitos passivos e temporários, conjuração com cargas, pergaminhos, restauração, recuperação de espaços, óleos de arma, invocações fixas, usos ofensivos e avanços fixos validados' });
export const PublishedItemRecordSchema = z.strictObject({
  id: UuidSchema,
  revision: z.int().positive().max(1000000),
  definition: PublishedItemDefinitionSchema,
});
export const PublishedItemDefinitionsSchema = z.record(UuidSchema, PublishedItemRecordSchema).refine(
  records => Object.keys(records).length <= MAX_PUBLISHED_ITEM_DEFINITIONS &&
    Object.entries(records).every(([id, record]) => id === record.id) &&
    new Set(Object.values(records).map(record => record.definition.id)).size === Object.keys(records).length,
  { message: 'Catálogo publicado inválido' },
);
export type PublishedItemDefinitions = z.infer<typeof PublishedItemDefinitionsSchema>;
