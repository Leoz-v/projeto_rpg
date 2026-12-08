import { z } from 'zod';
import {
  AbilitySchema,
  AttackKindSchema,
  ConditionSchema,
  CreatureTypeSchema,
  DamageSchema,
  DamageTypeSchema,
  DiceSchema,
  FeetSchema,
  IdSchema,
  RestSchema,
  SenseSchema,
  SizeSchema,
  SkillSchema,
  SpellSchoolSchema,
  WeaponMasterySchema,
  WeaponPropertySchema,
} from './common';
import { PredicateSchema } from './predicate';
import { AreaSchema } from './area';

/**
 * Catálogo fechado de efeitos (docs/effects-spec.md). Para criar um tipo novo,
 * atualize primeiro o documento, depois este arquivo, o interpretador e os testes.
 */

/** Campos comuns a todo efeito (seção 1). */
const common = {
  when: PredicateSchema.optional(),
  note: z.string().min(1).optional(),
};

const Ability = AbilitySchema;
const AttackKind = AttackKindSchema;

// --- flat_bonus (3.1) -------------------------------------------------------

export const FlatBonusTargetSchema = z.union([
  z.enum(['ac', 'initiative', 'hp_max', 'speed.walk', 'speed.fly', 'speed.swim', 'speed.climb', 'speed.burrow', 'save.all', 'spell_save_dc', 'attunement_slots', 'attack.weapon', 'damage.weapon', 'proficiency_bonus']),
  z.templateLiteral(['attack.', AttackKind]),
  z.templateLiteral(['damage.', AttackKind]),
  z.templateLiteral(['save.', Ability]),
  z.templateLiteral(['check.', Ability]),
  z.templateLiteral(['skill.', SkillSchema]),
  z.templateLiteral(['passive.', SkillSchema]),
]);
export type FlatBonusTarget = z.infer<typeof FlatBonusTargetSchema>;

export const BonusValueSchema = z.union([
  z.int(),
  /** Modificador do atributo; `min` é o piso ("mínimo +1"). */
  z.strictObject({ ability: Ability, min: z.int().optional() }),
  z.strictObject({ proficiency: z.int().positive() }),
  z.strictObject({ perLevel: z.int() }),
]);
export type BonusValue = z.infer<typeof BonusValueSchema>;

const FlatBonusSchema = z.strictObject({
  type: z.literal('flat_bonus'),
  target: FlatBonusTargetSchema,
  value: BonusValueSchema,
  ...common,
});

// --- set_base_ac (3.2) ------------------------------------------------------

const SetBaseAcSchema = z.strictObject({
  type: z.literal('set_base_ac'),
  base: z.int().nonnegative(),
  abilities: z.array(Ability),
  dexCap: z.int().nonnegative().optional(),
  ...common,
});

// --- advantage / disadvantage (3.3) -----------------------------------------

export const RollTargetSchema = z.union([
  z.enum(['attack.all', 'save.all', 'initiative', 'death_save']),
  z.templateLiteral(['attack.', AttackKind]),
  z.templateLiteral(['save.', Ability]),
  z.templateLiteral(['check.', Ability]),
  z.templateLiteral(['skill.', SkillSchema]),
]);
export type RollTarget = z.infer<typeof RollTargetSchema>;

const AdvantageSchema = z.strictObject({ type: z.literal('advantage'), target: RollTargetSchema, ...common });
const DisadvantageSchema = z.strictObject({ type: z.literal('disadvantage'), target: RollTargetSchema, ...common });

// --- resistance / vulnerability / immunity (3.4) ----------------------------

const ResistanceSchema = z.strictObject({ type: z.literal('resistance'), damageType: DamageTypeSchema, ...common });
const VulnerabilitySchema = z.strictObject({ type: z.literal('vulnerability'), damageType: DamageTypeSchema, ...common });
/** `immunity` aceita `damageType` ou `condition`, exatamente um. */
const ImmunitySchema = z
  .strictObject({
    type: z.literal('immunity'),
    damageType: DamageTypeSchema.optional(),
    condition: ConditionSchema.optional(),
    ...common,
  })
  .refine((e) => (e.damageType === undefined) !== (e.condition === undefined), {
    message: 'immunity exige exatamente um entre damageType e condition',
  });

// --- grant_proficiency (3.5) ------------------------------------------------

const ExpertiseLevelSchema = z.enum(['proficient', 'expertise']);
const grantProficiency = { type: z.literal('grant_proficiency'), ...common };

const GrantProficiencySchema = z.discriminatedUnion('category', [
  z.strictObject({ ...grantProficiency, category: z.literal('skill'), id: SkillSchema, level: ExpertiseLevelSchema.optional() }),
  z.strictObject({ ...grantProficiency, category: z.literal('tool'), id: IdSchema, level: ExpertiseLevelSchema.optional() }),
  z.strictObject({ ...grantProficiency, category: z.literal('save'), id: Ability }),
  /** `self`: treinado com o próprio item que carrega o efeito (Elven Chain), não com a categoria. */
  z.strictObject({ ...grantProficiency, category: z.literal('armor'), id: z.enum(['light', 'medium', 'heavy', 'shield', 'self']) }),
  z
    .strictObject({
      ...grantProficiency,
      category: z.literal('weapon'),
      id: IdSchema,
      /** Só armas da categoria com alguma destas propriedades (ex.: marciais Leves, para o Monge). */
      properties: z.array(WeaponPropertySchema).min(1).optional(),
    })
    .refine((e) => e.properties === undefined || e.id === 'simple' || e.id === 'martial', {
      message: 'properties só vale para as categorias simple e martial',
    }),
  z.strictObject({ ...grantProficiency, category: z.literal('language'), id: IdSchema }),
]);

// --- grant_spell (3.6) ------------------------------------------------------

export const SpellUsesSchema = z.union([
  z.literal('at_will'),
  z.literal('slot'),
  /** `slots: true`: também pode ser conjurada com espaços de magia. */
  z.strictObject({
    per: RestSchema,
    /** Inteiro ou múltiplo do bônus de proficiência. */
    count: z.union([
      z.int().positive(),
      z.strictObject({ proficiency: z.int().positive() }),
      /** Tabela pelo nível na escala da fonte (índice 0 = nível 1). */
      z.strictObject({ byLevel: z.array(z.int().nonnegative()).length(20) }),
    ]),
    slots: z.literal(true).optional(),
  }),
]);

/** Atributo fixo ou o escolhido numa escolha `ability` da mesma fonte. */
export const AbilityRefSchema = z.union([Ability, z.strictObject({ choice: IdSchema })]);
export type AbilityRef = z.infer<typeof AbilityRefSchema>;

const GrantSpellSchema = z.strictObject({
  type: z.literal('grant_spell'),
  spellId: IdSchema,
  ability: AbilityRefSchema,
  uses: SpellUsesSchema,
  ...common,
});

// --- grant_sense (3.7) ------------------------------------------------------

const GrantSenseSchema = z
  .strictObject({
    type: z.literal('grant_sense'),
    sense: SenseSchema,
    range: FeetSchema.positive(),
    /** Soma ao alcance dado por outras fontes (ou concede, se não houver). */
    extend: z.literal(true).optional(),
    /** Enxerga normalmente na escuridão mágica até o alcance concedido (só `darkvision`). */
    magicalDarkness: z.literal(true).optional(),
    ...common,
  })
  .refine((e) => e.magicalDarkness === undefined || e.sense === 'darkvision', {
    message: 'magicalDarkness só vale para darkvision',
  });

// --- vision_range (3.32) ----------------------------------------------------

/** Dado de dano do Ataque Desarmado no lugar do 1 (Martial Arts; nota 0083). O maior vale. */
const UnarmedDamageSchema = z.strictObject({
  type: z.literal('unarmed_damage'),
  dice: z.union([DiceSchema, z.strictObject({ byLevel: z.array(DiceSchema).length(20) })]),
  ...common,
});

/**
 * Evasion (3.36, nota 0086): numa salvaguarda deste atributo que dá metade do
 * dano no sucesso, o sucesso não sofre dano e a falha sofre metade.
 */
const EvasionSchema = z.strictObject({ type: z.literal('evasion'), ability: Ability, ...common });

/** Rola os dados de dano da arma duas vezes e fica com o maior, no acerto (Savage Attacker; 3.37, nota 0086). */
const DamageTwiceSchema = z.strictObject({ type: z.literal('damage_twice'), oncePerTurn: z.literal(true).optional(), ...common });

// --- extra_attack (3.49), two_weapon_fighting (3.50), pact_weapon (3.51) ------

/** Ataques por ação Attack no seu turno (Extra Attack: 2); `pactWeapon`: só com a arma do pacto (Thirsting Blade; nota 0104). Vale o maior. */
const ExtraAttackSchema = z.strictObject({ type: z.literal('extra_attack'), attacks: z.int().min(2).max(5), pactWeapon: z.literal(true).optional(), ...common });
/** O ataque extra da propriedade Light soma o modificador de atributo ao dano (Two-Weapon Fighting). */
const TwoWeaponFightingSchema = z.strictObject({ type: z.literal('two_weapon_fighting'), ...common });
/** Pode vincular uma arma corpo a corpo do inventário ao pacto: proficiência, `ability` no ataque e no dano, e os `damageTypes` à escolha (Pact of the Blade). */
const PactWeaponSchema = z.strictObject({ type: z.literal('pact_weapon'), ability: Ability, damageTypes: z.array(DamageTypeSchema).min(1).max(5), ...common });

// --- attack_advantage (3.52), mastery_swap (3.53), unarmed_damage_type (3.54) ---

/**
 * Vantagem nos ataques contra um alvo (nota 0105): marcado pela sua magia
 * `markedBy` (Precise Hunter), Agarrado por você (Grappler), ou que você
 * errou antes (`missed`: o próximo ataque contra ele, até o fim do seu
 * próximo turno; Studied Attacks).
 */
const AttackAdvantageSchema = z.strictObject({
  type: z.literal('attack_advantage'),
  id: IdSchema,
  name: z.string().min(1).max(100),
  against: z.union([
    z.strictObject({ markedBy: IdSchema }),
    z.strictObject({ grappledByYou: z.literal(true) }),
    z.strictObject({ missed: z.literal(true) }),
    /** O alvo que quem ataca marcou com esta marca de característica ou item (Oathbow; nota 0117). */
    z.strictObject({ marked: IdSchema }),
  ]),
  /** Só nos ataques com a arma que concede (Oathbow). */
  scope: z.literal('weapon').optional(),
  ...common,
});
/** Num ataque com uma arma de maestria que você usa, troca a maestria por uma destas (Tactical Master; nota 0105). */
const MasterySwapSchema = z.strictObject({ type: z.literal('mastery_swap'), masteries: z.array(WeaponMasterySchema).min(1).max(8), ...common });
/** O Ataque Desarmado pode causar um destes tipos no lugar do normal (Empowered Strikes; nota 0105). */
const UnarmedDamageTypeSchema = z.strictObject({ type: z.literal('unarmed_damage_type'), damageTypes: z.array(DamageTypeSchema).min(1).max(5), ...common });

// --- hit_defense (3.55), ignore_resistance (3.56) -----------------------------

/** Quem acerta você com uma jogada de ataque tem Desvantagem nos outros ataques contra você neste turno (Multiattack Defense; nota 0106). */
const HitDefenseSchema = z.strictObject({ type: z.literal('hit_defense'), ...common });
/** O dano destes tipos que você causa com ataques ignora a Resistência do alvo (Overcome Defenses; nota 0106). */
const IgnoreResistanceSchema = z.strictObject({ type: z.literal('ignore_resistance'), damageTypes: z.array(DamageTypeSchema).min(1).max(13), ...common });

const VisionRangeSchema = z.strictObject({
  type: z.literal('vision_range'),
  range: z.union([FeetSchema, z.literal('unlimited')]),
  mode: z.enum(['set', 'cap']).optional(),
  ...common,
});

// --- ability_increase (3.8.1) ----------------------------------------------

const AbilityIncreaseSchema = z.strictObject({
  type: z.literal('ability_increase'),
  ability: Ability,
  value: z.int().positive(),
  /** Teto publicado pela fonte ("to a maximum of 20"). */
  max: z.int().min(1).max(30),
  ...common,
});

// --- extra_damage (3.15) / crit_range (3.16) --------------------------------

const ExtraDamageSchema = z.strictObject({
  type: z.literal('extra_damage'),
  dice: DiceSchema,
  /** Ausente: o mesmo tipo do dano da arma. */
  damageType: DamageTypeSchema.optional(),
  /** `weapon`: só nos ataques com a arma que carrega o efeito (itens). */
  scope: z.literal('weapon').optional(),
  ...common,
});

/**
 * Dano extra do ataque com arma que depende do alvo, do d20 ou da escolha de
 * quem ataca (3.29, nota 0077): Sneak Attack, Colossus Slayer, Dragon Slayer.
 */
const AttackRiderSchema = z.strictObject({
  type: z.literal('attack_rider'),
  /** O de mesmo id que vem depois substitui (Improved Divine Strike). */
  id: IdSchema,
  name: z.string().min(1).max(100),
  /** Dados, ou uma tabela pelo nível na escala da fonte (índice 0 = nível 1). */
  dice: z.union([DiceSchema, z.strictObject({ byLevel: z.array(DiceSchema).length(20) })]),
  /** Um tipo, ou os tipos à escolha; ausente, o da arma. */
  damageType: z.union([DamageTypeSchema, z.array(DamageTypeSchema).min(2)]).optional(),
  mode: z.enum(['auto', 'choice']),
  scope: z.literal('weapon').optional(),
  /** Só nos ataques com a arma do pacto (Lifedrinker; nota 0104). */
  pactWeapon: z.literal(true).optional(),
  oncePerTurn: z.literal(true).optional(),
  ability: Ability.optional(),
  onlyTypes: z.array(CreatureTypeSchema).min(1).optional(),
  exceptTypes: z.array(CreatureTypeSchema).min(1).optional(),
  injured: z.literal(true).optional(),
  natural20: z.literal(true).optional(),
  sneak: z.literal(true).optional(),
  /** Abre mão de toda Vantagem do ataque, e não pode com Desvantagem (Brutal Strike; nota 0105). */
  forgoAdvantage: z.literal(true).optional(),
  /** Só enquanto o estado desta característica dura (Brutal Strike: Reckless Attack; nota 0105). */
  requiresUse: IdSchema.optional(),
  /** Só contra o alvo que quem ataca marcou com esta marca (Oathbow: o inimigo jurado; nota 0117). */
  marked: IdSchema.optional(),
  /**
   * No acerto em que o dano extra entra, o alvo rola esta salvaguarda (nota
   * 0117): as `conditions` na falha e `failNote`, o que mais a falha faz
   * (Staff of Withering, Sword of Wounding).
   */
  onHitSave: z
    .strictObject({
      ability: Ability,
      dc: z.int().min(1).max(40),
      conditions: z.array(ConditionSchema.exclude(['exhaustion'])).default([]),
      failNote: z.string().min(1).max(200).optional(),
      /** O dano da salvaguarda (o veneno da arma; nota 0127), com `onSuccess` no sucesso. */
      damage: z.strictObject({ dice: DiceSchema, type: DamageTypeSchema }).optional(),
      onSuccess: z.enum(['half', 'none']).default('none'),
    })
    .optional(),
  /** Entregue uma vez (o veneno na arma; nota 0127): o ajuste que dá o efeito sai no acerto em que ele entra. */
  consumed: z.literal(true).optional(),
  /**
   * Depois do dano aplicado (Mace of Disruption; nota 0147): o alvo com
   * `maxHp` PV ou menos rola a salvaguarda; na falha, é destruído; no
   * sucesso, as `onSuccess` até o fim do próximo turno de quem atacou.
   */
  afterDamage: z
    .strictObject({
      maxHp: z.int().min(1).max(1000),
      ability: Ability,
      dc: z.int().min(1).max(40),
      onSuccess: z.array(ConditionSchema.exclude(['exhaustion'])).default([]),
    })
    .optional(),
  /** O que gasta no acerto: um uso do recurso, o espaço de Pacto (`perSlotLevel` por círculo) ou cargas da arma. */
  cost: z
    .union([
      z.strictObject({ resource: IdSchema }),
      z.strictObject({ pactSlot: z.literal(true), perSlotLevel: DiceSchema }),
      z.strictObject({ charges: z.int().positive() }),
    ])
    .optional(),
  ...common,
});

const CritRangeSchema = z.strictObject({
  type: z.literal('crit_range'),
  /** Crítico com este valor ou mais no d20. */
  min: z.int().min(2).max(20),
  ...common,
});

// --- d20_rule (3.17) / damage_die_minimum (3.18) ---------------------------

/** Alvos de `advantage` e mais: todo Teste d20, todo teste de atributo, testes com proficiência. */
export const D20RuleTargetSchema = z.union([RollTargetSchema, z.enum(['d20_test', 'check.all', 'check.proficient'])]);
export type D20RuleTarget = z.infer<typeof D20RuleTargetSchema>;

const D20Face = z.int().min(1).max(20);
const d20Rule = { type: z.literal('d20_rule'), target: D20RuleTargetSchema, ...common };

const D20RuleSchema = z.discriminatedUnion('rule', [
  /** Rola de novo cada d20 que mostrar `on` (Halfling Luck). */
  z.strictObject({ ...d20Rule, rule: z.literal('reroll'), on: D20Face }),
  /** O d20 mantido vale pelo menos `value` (Reliable Talent). */
  z.strictObject({ ...d20Rule, rule: z.literal('minimum_die'), value: D20Face }),
  /** O total vale pelo menos `value`: inteiro ou o valor do atributo (Indomitable Might). */
  z.strictObject({ ...d20Rule, rule: z.literal('minimum_total'), value: z.union([z.int(), z.strictObject({ score: Ability })]) }),
  /** Sucesso automático (Greater Magic Resistance). */
  z.strictObject({ ...d20Rule, rule: z.literal('auto_success') }),
  /** Um d20 de `min` ou mais vale como 20 natural (Survivor). */
  z.strictObject({ ...d20Rule, rule: z.literal('count_as_20'), min: z.int().min(2).max(20) }),
]);

// --- d20_bonus (3.25) --------------------------------------------------------

/**
 * Dado somado (ou subtraído, `subtract`) ao Teste d20, rolado a cada rolagem
 * (Bless: "adds 1d4 to the attack roll or save"; Guidance, numa perícia).
 */
const D20BonusSchema = z.strictObject({
  type: z.literal('d20_bonus'),
  dice: DiceSchema,
  target: D20RuleTargetSchema,
  subtract: z.literal(true).optional(),
  ...common,
});

// --- attacks_against (3.26) / minimum_ac (3.27) --------------------------------

/**
 * Ataques contra a criatura têm Vantagem ou Desvantagem (Faerie Fire, Blur),
 * ou nenhum tem Vantagem (`no_advantage`: Elusive; nota 0086).
 */
const AttacksAgainstSchema = z.strictObject({
  type: z.literal('attacks_against'),
  /** `miss`: o ataque erra sozinho (Greater Magic Resistance; nota 0093). */
  mode: z.enum(['advantage', 'disadvantage', 'no_advantage', 'miss']),
  /** Só de atacantes destes tipos (Protection from Evil and Good). */
  from: z.array(CreatureTypeSchema).min(1).optional(),
  /** Para depois de sofrer dano, até o início do próximo turno, e com Deslocamento 0 (Cloak of Displacement; nota 0147). */
  suppressible: z.literal(true).optional(),
  ...common,
});

/**
 * Dano extra de quem conjurou quando acerta com uma jogada de ataque (3.28).
 * Sem `within`, o efeito fica no alvo marcado (Hex, Hunter's Mark); com ele,
 * fica em quem conjurou e vale contra alvos até essa distância.
 */
const TargetDamageSchema = z.strictObject({
  type: z.literal('target_damage'),
  dice: DiceSchema,
  damageType: DamageTypeSchema,
  within: FeetSchema.positive().optional(),
  ...common,
});

/** CA mínima, depois de fórmulas e bônus (Barkskin: 17). */
const MinimumAcSchema = z.strictObject({
  type: z.literal('minimum_ac'),
  value: z.int().min(1).max(30),
  ...common,
});

const DamageDieMinimumSchema = z.strictObject({
  type: z.literal('damage_die_minimum'),
  /** Cada dado de dano abaixo disto vale isto (Great Weapon Fighting: 3). */
  min: z.int().min(2),
  ...common,
});

// --- minimum_speed (3.19) / base_override (3.20) ---------------------------

const MinimumSpeedSchema = z.strictObject({
  type: z.literal('minimum_speed'),
  /** Deslocamento a pé mínimo, em pés (Boots of Striding and Springing: 30). */
  value: FeetSchema.positive(),
  /** A armadura com FOR não atendida não reduz o deslocamento. */
  ignoreArmorPenalty: z.literal(true).optional(),
  ...common,
});

/** Altera o item base da mesma entrada do inventário (Mithral Armor, Sun Blade). */
const BaseOverrideSchema = z
  .strictObject({
    type: z.literal('base_override'),
    removeStrength: z.literal(true).optional(),
    removeStealthDisadvantage: z.literal(true).optional(),
    addProperties: z.array(WeaponPropertySchema).min(1).optional(),
    damageType: DamageTypeSchema.optional(),
    /** Troca o dado de dano, também com as duas mãos (Shillelagh). */
    damageDice: DiceSchema.optional(),
    /** Proficiente se tiver proficiência com alguma destas armas. */
    proficiencyWith: z.array(IdSchema).min(1).optional(),
    ...common,
  })
  .refine(
    (e) =>
      e.removeStrength !== undefined ||
      e.removeStealthDisadvantage !== undefined ||
      e.addProperties !== undefined ||
      e.damageType !== undefined ||
      e.damageDice !== undefined ||
      e.proficiencyWith !== undefined,
    { message: 'base_override exige pelo menos um campo' },
  );

// --- damage_reduction (3.14) ------------------------------------------------

const DamageReductionSchema = z.strictObject({
  type: z.literal('damage_reduction'),
  damageType: DamageTypeSchema,
  /** Dados ou inteiro, rolados a cada dano recebido do tipo. */
  amount: DiceSchema,
  ...common,
});

// --- set_minimum_score (3.8) ------------------------------------------------

const SetMinimumScoreSchema = z.strictObject({
  type: z.literal('set_minimum_score'),
  ability: Ability,
  value: z.int().min(1).max(30),
  ...common,
});

// --- weapon_mastery (3.9) ---------------------------------------------------

// --- half_proficiency (3.11), grant_speed (3.12), attack_ability (3.13) -----

const HalfProficiencySchema = z.strictObject({
  type: z.literal('half_proficiency'),
  scope: z.literal('unproficient_skills'),
  ...common,
});

export const SpecialSpeedSchema = z.enum(['fly', 'swim', 'climb', 'burrow']);

const GrantSpeedSchema = z.strictObject({
  type: z.literal('grant_speed'),
  speed: SpecialSpeedSchema,
  /** Pés, ou `walk` = igual ao deslocamento a pé. */
  value: z.union([FeetSchema.positive(), z.literal('walk')]),
  ...common,
});

const AttackAbilitySchema = z.strictObject({
  type: z.literal('attack_ability'),
  ability: Ability,
  /** Só na arma que carrega o efeito (Shillelagh). */
  scope: z.literal('weapon').optional(),
  /** Usa este atributo no lugar do normal, mesmo menor (True Strike; nota 0143). */
  replaces: z.literal(true).optional(),
  ...common,
});

const WeaponMasteryEffectSchema = z.strictObject({
  type: z.literal('weapon_mastery'),
  weaponId: IdSchema,
  ...common,
});

// --- condition (3.10) -------------------------------------------------------

const ConditionEffectSchema = z.discriminatedUnion('condition', [
  z.strictObject({ type: z.literal('condition'), condition: z.literal('exhaustion'), level: z.int().min(1).max(6), ...common }),
  z.strictObject({ type: z.literal('condition'), condition: ConditionSchema.exclude(['exhaustion']), ...common }),
]);

// --- reminder (3.21), turn_start_heal (3.22) --------------------------------

/** Momento do combate em que o Host publica um lembrete (nota 0043). */
export const TriggerMomentSchema = z.enum(['initiative', 'turn_start', 'turn_end']);
export type TriggerMoment = z.infer<typeof TriggerMomentSchema>;

const ReminderSchema = z.strictObject({
  type: z.literal('reminder'),
  on: TriggerMomentSchema,
  ...common,
  /** O texto do lembrete (pt-BR): obrigatório neste tipo. */
  note: z.string().min(1),
});

const TurnStartHealSchema = z.strictObject({
  type: z.literal('turn_start_heal'),
  value: z.int().min(0).max(100),
  /** Soma o modificador do atributo. */
  ability: Ability.optional(),
  /** Só Sangrando (metade dos PV ou menos) e com pelo menos 1 PV. */
  bloodiedOnly: z.boolean(),
  /** Só em monstro (Regeneration do Troll; nota 0094): cura também com 0 PV. */
  fromZero: z.literal(true).optional(),
  /** Só com 0 PV (a Aura of Life; nota 0139): o personagem que começa o turno morrendo. */
  atZero: z.literal(true).optional(),
  /** Só em monstro: com dano de um destes tipos, não cura no próximo turno. */
  suppressedBy: z.array(DamageTypeSchema).min(1).optional(),
  ...common,
});

// --- resource (3.24) ---------------------------------------------------------

/**
 * Como os descansos devolvem os usos: só o longo, o curto também (todos), ou
 * o curto 1 e o longo todos. `turn_start`: todos no início do seu turno no
 * combate, e em qualquer descanso (Peerless Aim; nota 0105).
 */
export const ResourceRechargeSchema = z.enum(['long_rest', 'short_rest', 'short_rest_one', 'turn_start']);
export type ResourceRecharge = z.infer<typeof ResourceRechargeSchema>;

/** Recurso de uso limitado que os descansos devolvem (Rage, Bardic Inspiration, Lay On Hands; nota 0052). */
const ResourceSchema = z.strictObject({
  type: z.literal('resource'),
  id: IdSchema,
  name: z.string().min(1).max(100),
  /** Um valor (3.1) ou uma tabela pelo nível na escala da fonte (índice 0 = nível 1). */
  max: z.union([BonusValueSchema, z.strictObject({ byLevel: z.array(z.int().nonnegative()).length(20) })]),
  recharge: ResourceRechargeSchema,
  ...common,
});

// --- keep_concentration (3.23) -----------------------------------------------

/** Dano não quebra a Concentração nesta magia (Relentless Hunter; nota 0045). */
const KeepConcentrationSchema = z.strictObject({
  type: z.literal('keep_concentration'),
  spellId: IdSchema,
  ...common,
});

/**
 * Aura de um personagem para os aliados (3.67, nota 0114): uma Emanação de
 * `radius` ft em volta dele, pela distância no mapa. As de mesmo `id` se
 * juntam: vale o maior raio (Aura Expansion) e os efeitos somam (Aura of
 * Courage, Aura of Devotion). Os `effects` valem nos aliados dentro dela;
 * `enemyTurnStart` causa dano a cada inimigo que começa o turno dentro (Holy
 * Nimbus). Inativa com o dono Incapacitado.
 */
const AllyAuraSchema = z.strictObject({
  type: z.literal('ally_aura'),
  id: IdSchema,
  radius: FeetSchema.positive().optional(),
  effects: z.array(z.discriminatedUnion('type', [FlatBonusSchema, ResistanceSchema, ImmunitySchema])).max(10).default([]),
  enemyTurnStart: z.strictObject({ bonus: z.array(BonusValueSchema).min(1), type: DamageTypeSchema }).optional(),
  ...common,
});

// --- União -------------------------------------------------------------------

/** Todos os efeitos, menos os de usar características (que contêm efeitos). */
export const BaseEffectSchema = z.discriminatedUnion('type', [
  AllyAuraSchema,
  FlatBonusSchema,
  SetBaseAcSchema,
  AdvantageSchema,
  DisadvantageSchema,
  ResistanceSchema,
  VulnerabilitySchema,
  ImmunitySchema,
  GrantProficiencySchema,
  GrantSpellSchema,
  GrantSenseSchema,
  DamageReductionSchema,
  ExtraDamageSchema,
  AttackRiderSchema,
  CritRangeSchema,
  D20RuleSchema,
  D20BonusSchema,
  AttacksAgainstSchema,
  MinimumAcSchema,
  TargetDamageSchema,
  DamageDieMinimumSchema,
  MinimumSpeedSchema,
  BaseOverrideSchema,
  AbilityIncreaseSchema,
  SetMinimumScoreSchema,
  WeaponMasteryEffectSchema,
  ConditionEffectSchema,
  HalfProficiencySchema,
  GrantSpeedSchema,
  AttackAbilitySchema,
  ReminderSchema,
  TurnStartHealSchema,
  KeepConcentrationSchema,
  ResourceSchema,
  VisionRangeSchema,
  UnarmedDamageSchema,
  EvasionSchema,
  DamageTwiceSchema,
  ExtraAttackSchema,
  TwoWeaponFightingSchema,
  PactWeaponSchema,
  AttackAdvantageSchema,
  MasterySwapSchema,
  UnarmedDamageTypeSchema,
  HitDefenseSchema,
  IgnoreResistanceSchema,
]);
export type BaseEffect = z.infer<typeof BaseEffectSchema>;

// --- feature_use (3.30), feature_use_part (3.31) -----------------------------

const LevelDiceSchema = z.union([DiceSchema, z.strictObject({ byLevel: z.array(DiceSchema).length(20) })]);
const UntilTurnSchema = z.enum(['user_turn_start', 'user_turn_end']).optional();

export const FeatureUsePartSchema = z.discriminatedUnion('kind', [
  /**
   * Cura (ou PV temporários): dados e bônus somados, com o mínimo. `chosen`:
   * na criatura escolhida à parte (`targetTokenId`), e não nos alvos do uso
   * (Land's Aid: uma criatura na área recupera PV; nota 0114).
   */
  z.strictObject({
    kind: z.literal('heal'),
    dice: LevelDiceSchema.optional(),
    bonus: z.array(BonusValueSchema).default([]),
    minimum: z.int().optional(),
    temporary: z.literal(true).optional(),
    chosen: z.literal(true).optional(),
  }),
  /** Cura da reserva, na quantidade que quem usa escolher (Lay On Hands). */
  z.strictObject({ kind: z.literal('pool_heal') }),
  /** Condições que a reserva termina, com o custo de cada uma. */
  z.strictObject({ kind: z.literal('pool_restore'), cost: z.int().positive(), conditions: z.array(ConditionSchema.exclude(['exhaustion'])).min(1) }),
  /** Condições que terminam. */
  z.strictObject({ kind: z.literal('restore'), conditions: z.array(ConditionSchema.exclude(['exhaustion'])).min(1) }),
  z.strictObject({
    kind: z.literal('condition'),
    conditions: z.array(ConditionSchema.exclude(['exhaustion'])).min(1),
    until: UntilTurnSchema,
    /** Só em alvos deste tamanho ou menores (o Caído do Eldritch Smite: Enorme ou menor; nota 0083). */
    maxSize: SizeSchema.optional(),
  }),
  /** Só um texto para a mesa, no registro do uso (Addle: sem Ataques de Oportunidade; nota 0083). */
  z.strictObject({ kind: z.literal('note'), text: z.string().min(1).max(200) }),
  /**
   * Marca o alvo com este id, um de cada vez: marcar outro substitui
   * (Quivering Palm; nota 0085). Uma característica com `marked` age nele.
   */
  z.strictObject({
    kind: z.literal('mark'),
    id: IdSchema,
    /** Marca todos os alvos do uso de uma vez, trocando os marcados antes (Gift of the Protectors; nota 0112). */
    many: z.literal(true).optional(),
  }),
  /**
   * Cura dividida entre os alvos, na quantidade que quem usa escolhe para cada
   * um, somando até `total` (Preserve Life; nota 0112). `bloodied`: só em quem
   * está Sangrando; `upToHalf`: ninguém passa da metade dos PV máximos.
   */
  z.strictObject({ kind: z.literal('split_heal'), total: BonusValueSchema, bloodied: z.literal(true).optional(), upToHalf: z.literal(true).optional() }),
  /** Mais uma ação no turno de quem usa, no combate: a ação Attack conta de novo (Action Surge; nota 0104). */
  z.strictObject({ kind: z.literal('extra_action') }),
  /**
   * Efeito temporário do combate (nota 0105): `steady` em quem usa (Vantagem
   * no próximo ataque, até o fim do turno; Steady Aim); no alvo, `hamstring`
   * (deslocamento −15 ft), `staggering` (Desvantagem na próxima salvaguarda) e
   * `sundering` (+5 no próximo ataque de outra criatura contra ele), até o
   * início do próximo turno de quem usou (Brutal Strike).
   */
  z.strictObject({ kind: z.literal('combat_effect'), effect: z.enum(['steady', 'hamstring', 'staggering', 'sundering']) }),
  /** Quem usa gasta o maior Dado de Vida disponível e recupera o rolado mais CON, no mínimo 1 (Lifedrinker; nota 0106). */
  z.strictObject({ kind: z.literal('hit_die') }),
  /** Outro ataque com a mesma arma do ataque de origem, contra o segundo alvo, que não conta na ação Attack (Horde Breaker). */
  z.strictObject({ kind: z.literal('weapon_attack') }),
  /** O dano extra da marca desta magia (o do alvo do ataque) no segundo alvo, como proposta (Superior Hunter's Prey). */
  z.strictObject({ kind: z.literal('mark_damage'), spellId: IdSchema }),
  /**
   * Recupera os usos gastos de outro recurso: todos (Uncanny Metabolism) ou
   * até `amount`, um valor ou uma tabela pelo nível na escala da fonte
   * (Sorcerous Restoration: metade do nível de Feiticeiro; nota 0109).
   */
  z.strictObject({ kind: z.literal('regain'), resource: IdSchema, amount: z.union([BonusValueSchema, z.strictObject({ byLevel: z.array(z.int().nonnegative()).length(20) })]).optional() }),
  /** Gasta usos de outro recurso, além do custo (Wild Resurgence: um uso de Wild Shape; nota 0111). */
  z.strictObject({ kind: z.literal('spend'), resource: IdSchema, amount: z.int().positive().max(20).default(1) }),
  /**
   * Cria um espaço de magia, que some no descanso longo (nota 0111): de
   * `level`, ou com `perUse`, gastando os usos que quem usa escolhe desse
   * recurso, `levels` círculos por uso (Nature Magician: 2 por Wild Shape).
   */
  z
    .strictObject({
      kind: z.literal('create_slot'),
      level: z.int().min(1).max(9).optional(),
      perUse: z.strictObject({ resource: IdSchema, levels: z.int().min(1).max(9) }).optional(),
    })
    .refine((p) => (p.level === undefined) !== (p.perUse === undefined), { message: 'level ou perUse' }),
  /**
   * Recupera espaços de magia gastos (nota 0111): os da Magia de Pacto
   * (`pact`: até a metade do máximo, arredondada para cima, ou todos), ou os
   * círculos que quem usa escolhe, somando até `levels` e nenhum acima de
   * `maxSlotLevel` (Arcane Recovery).
   */
  z
    .strictObject({
      kind: z.literal('recover_slots'),
      pact: z.enum(['half', 'all']).optional(),
      levels: z.union([BonusValueSchema, z.strictObject({ byLevel: z.array(z.int().nonnegative()).length(20) })]).optional(),
      maxSlotLevel: z.int().min(1).max(9).optional(),
    })
    .refine((p) => (p.pact === undefined) !== (p.levels === undefined), { message: 'pact ou levels' }),
  /**
   * Salvaguarda dos alvos (nota 0082): CD de magia da classe da fonte (`spell`)
   * ou 8 + proficiência + atributo; dano rolado uma vez, metade ou nada no
   * sucesso; condições na falha, que podem acabar com dano (Turn Undead).
   */
  z.strictObject({
    kind: z.literal('save'),
    ability: AbilitySchema,
    dc: z.union([z.literal('spell'), z.strictObject({ ability: AbilitySchema })]),
    damage: z
      .strictObject({
        dice: LevelDiceSchema,
        bonus: z.array(BonusValueSchema).default([]),
        /** Um tipo, ou os tipos à escolha de quem usa (Divine Spark). */
        type: z.union([DamageTypeSchema, z.array(DamageTypeSchema).min(2)]),
        /** Criaturas destes tipos não sofrem o dano (Hurl Through Hell: Infernais; nota 0083). */
        exceptTypes: z.array(CreatureTypeSchema).min(1).optional(),
      })
      .optional(),
    onSuccess: z.enum(['half', 'none']).default('none'),
    conditions: z.array(ConditionSchema.exclude(['exhaustion'])).default([]),
    /** As condições acabam se o alvo sofrer dano (o dano desta mesma característica não conta). */
    endsOnDamage: z.literal(true).optional(),
    /** Só criaturas destes tipos (Turn Undead); as outras ficam de fora, com nota. */
    onlyTypes: z.array(CreatureTypeSchema).min(1).optional(),
    /**
     * As condições duram até o início ou o fim do próximo turno de quem usou
     * (Stunning Strike; nota 0083), ou até o fim do próximo turno do alvo
     * (Obscure; nota 0085).
     */
    until: z.enum(['user_turn_start', 'user_turn_end', 'target_turn_end']).optional(),
    /** Só alvos deste tamanho ou menores rolam; os maiores ficam de fora, com nota (Trip: Grande ou menor; nota 0085). */
    maxSize: SizeSchema.optional(),
    /** O que a falha faz além das condições, para a mesa (Push: empurrado até 15 ft). */
    failNote: z.string().min(1).max(200).optional(),
    /** No sucesso, um efeito temporário no combate (Stunning Strike: Vantagem no próximo ataque contra o alvo). */
    successEffect: z.literal('stunning').optional(),
  }),
  /** Dano nos alvos que falharam na salvaguarda anterior, rolado uma vez (Sear Undead: um d8 por modificador de SAB). */
  z.strictObject({ kind: z.literal('fail_damage'), count: BonusValueSchema, sides: z.int().positive(), type: DamageTypeSchema }),
  /** Dá um dado de inspiração ao alvo, que o guarda e soma depois de uma rolagem (Bardic Inspiration; nota 0079). */
  z.strictObject({ kind: z.literal('inspire'), dice: LevelDiceSchema }),
  /** Estado em quem usou: efeitos na ficha até ser encerrado. */
  z.strictObject({
    kind: z.literal('buff'),
    effects: z.array(BaseEffectSchema).min(1).max(20),
    until: UntilTurnSchema,
    /** O que o encerra sozinho (a morte, sempre). */
    endsOn: z.array(z.enum(['incapacitated', 'unconscious', 'heavy_armor'])).optional(),
    /** Enquanto dura, não conjura nem se concentra (Rage). */
    noSpells: z.literal(true).optional(),
    /** Os efeitos são de uma arma corpo a corpo empunhada (Sacred Weapon). */
    weapon: z.literal(true).optional(),
  }),
]);
export type FeatureUsePart = z.infer<typeof FeatureUsePartSchema>;

/** Característica que o jogador usa na mesa (nota 0078). A de mesmo id que vem depois substitui. */
const FeatureUseSchema = z.strictObject({
  type: z.literal('feature_use'),
  id: IdSchema,
  name: z.string().min(1).max(100),
  action: z.string().min(1).max(100).optional(),
  cost: z.strictObject({ resource: IdSchema, amount: z.int().positive().default(1) }).optional(),
  /** `many`: vários alvos (área ou "criaturas à sua escolha"), até `maxTargets`. */
  targets: z.enum(['self', 'one', 'many']).default('self'),
  maxTargets: BonusValueSchema.optional(),
  duration: z.string().min(1).max(100).optional(),
  forbidHeavyArmor: z.literal(true).optional(),
  /**
   * Usada a partir de um ataque que acertou (nota 0083): o alvo é o do ataque.
   * `attacks`: os ataques que valem (`unarmed`: Ataque Desarmado; `monk`: ele
   * ou uma arma de Monge). `rider`: só se esse dano extra entrou no ataque.
   * `afterUse`: só depois desta característica no mesmo turno (Flurry of
   * Blows). `group`: uma só do grupo por ataque.
   */
  onHit: z
    .strictObject({
      attacks: z.enum(['any', 'unarmed', 'monk']).default('any'),
      oncePerTurn: z.literal(true).optional(),
      rider: IdSchema.optional(),
      afterUse: IdSchema.optional(),
      group: IdSchema.optional(),
      /** Também num ataque que errou (Horde Breaker; nota 0106). */
      miss: z.literal(true).optional(),
      /** Só se o alvo do ataque tem a marca desta magia de quem usa (Superior Hunter's Prey). */
      markedBy: IdSchema.optional(),
      /** Age num segundo alvo, outra criatura a até `within` ft do alvo do ataque (Horde Breaker, Superior Hunter's Prey). */
      secondTarget: z.strictObject({ within: FeetSchema.positive() }).optional(),
    })
    .optional(),
  /** O alvo é o que a parte `mark` deste id marcou, e a marca sai com o uso (encerrar o Quivering Palm; nota 0085). */
  marked: IdSchema.optional(),
  /** Só durante um descanso curto de quem usa (Sorcerous Restoration; nota 0109). */
  during: z.literal('short_rest').optional(),
  /** Custa um espaço de magia que quem usa escolhe, entre esses círculos (Font of Inspiration; nota 0111). */
  slotCost: z.strictObject({ minLevel: z.int().min(1).max(9).optional(), maxLevel: z.int().min(1).max(9).optional() }).optional(),
  /** Só sem usos deste recurso (Wild Resurgence: sem Wild Shape). */
  whenEmpty: IdSchema.optional(),
  /** Uma vez em cada turno de quem usa, no combate (Wild Resurgence). */
  oncePerTurn: z.literal(true).optional(),
  /**
   * A área que o uso põe no mapa, como gabarito que dura até alguém tirar
   * (Nature's Sanctuary; nota 0114). `allies`: quem é do lado de quem usa e
   * está dentro ganha as Resistências da ficha de quem usa que vêm da fonte
   * `resistancesFrom`, e o `reminder` nos ataques contra ele (meia cobertura).
   */
  area: AreaSchema.optional(),
  areaAllies: z.strictObject({ resistancesFrom: IdSchema.optional(), reminder: z.string().min(1).max(200).optional() }).optional(),
  parts: z.array(FeatureUsePartSchema).min(1).max(6),
  ...common,
});
export type FeatureUse = z.infer<typeof FeatureUseSchema>;

/**
 * Opção de um dano extra marcado (3.35, nota 0085): troca `dice` dados dele
 * pelas partes, contra o alvo do ataque (Cunning Strike no Sneak Attack).
 * `requires`: um item no inventário (o Poisoner's Kit do Poison).
 */
const RiderOptionSchema = z.strictObject({
  type: z.literal('rider_option'),
  rider: IdSchema,
  id: IdSchema,
  name: z.string().min(1).max(100),
  /** 0: não custa dados (os efeitos do Brutal Strike; nota 0105). */
  dice: z.int().nonnegative(),
  requires: z.strictObject({ item: IdSchema }).optional(),
  parts: z.array(FeatureUsePartSchema).min(1).max(6),
  ...common,
});
export type RiderOption = z.infer<typeof RiderOptionSchema>;

/** Quantas opções do dano extra cabem num ataque; sem este efeito, uma (Improved Cunning Strike: duas). Vale o maior. */
const RiderOptionLimitSchema = z.strictObject({ type: z.literal('rider_option_limit'), rider: IdSchema, max: z.int().min(1).max(5), ...common });

/** Parte a mais de uma característica de outra fonte (Restoring Touch em Lay On Hands). */
const FeatureUseExtensionSchema = z.strictObject({ type: z.literal('feature_use_part'), use: IdSchema, part: FeatureUsePartSchema, ...common });
export type FeatureUseExtension = z.infer<typeof FeatureUseExtensionSchema>;

/**
 * Uso próprio depois de ver uma rolagem sua que falhou, gastando um uso do
 * recurso (nota 0079): somar um dado (Peerless Skill, Dark One's Own Luck),
 * rolar de novo com um bônus (`reroll`: Indomitable) ou virar 20 (`twenty`:
 * Stroke of Luck; nota 0087).
 */
const SelfInspirationSchema = z
  .strictObject({
    type: z.literal('self_inspiration'),
    id: IdSchema,
    name: z.string().min(1).max(100),
    /** O recurso que o uso gasta; ou `charges`, as cargas do item que concede (Ring of Evasion; nota 0116). */
    resource: IdSchema.optional(),
    charges: z.int().min(1).max(10).optional(),
    /**
     * `hit`: o ataque que errou acerta, sem ser crítico (Peerless Aim; nota
     * 0105); só em jogadas de ataque. `succeed`: a salvaguarda que falhou passa
     * (Ring of Evasion; nota 0116); só em salvaguardas.
     */
    use: z.enum(['die', 'reroll', 'twenty', 'hit', 'succeed']).default('die'),
    /** Só nas salvaguardas deste atributo (Ring of Evasion: Destreza). */
    ability: Ability.optional(),
    /** O dado somado (`die`). */
    dice: LevelDiceSchema.optional(),
    /** Somado à nova rolagem (`reroll`: o nível de Guerreiro). */
    bonus: z.array(BonusValueSchema).default([]),
    /** As rolagens em que vale: testes de atributo, jogadas de ataque, salvaguardas. */
    rolls: z.array(z.enum(['check', 'attack', 'save'])).min(1),
    /** Se a rolagem continuar falhando, o uso não é gasto. */
    keepOnFailure: z.literal(true).optional(),
    ...common,
  })
  .refine((e) => (e.use === 'die') === (e.dice !== undefined), { message: 'dice só no uso que soma um dado, e nele é obrigatório' })
  .refine((e) => e.use !== 'hit' || (e.rolls.length === 1 && e.rolls[0] === 'attack'), { message: 'hit só em jogadas de ataque' })
  .refine((e) => e.use !== 'succeed' || (e.rolls.length === 1 && e.rolls[0] === 'save'), { message: 'succeed só em salvaguardas' })
  .refine((e) => (e.resource === undefined) !== (e.charges === undefined), { message: 'resource ou charges (exatamente um)' });
export type SelfInspiration = z.infer<typeof SelfInspirationSchema>;

/**
 * Reação ao sofrer dano (3.38, nota 0088), usada na proposta de dano antes de
 * o mestre aplicar: corta pela metade (Uncanny Dodge), reduz por uma rolagem
 * (Deflect Attacks, Stone's Endurance) ou dá Resistência ao tipo até o fim do
 * turno (Superior Hunter's Defense). `attack_hit`: só no dano de um ataque que
 * acertou; `damage`: em qualquer dano. `damageTypes`: só se o dano tiver um
 * desses tipos.
 */
const DamageReactionSchema = z.strictObject({
  type: z.literal('damage_reaction'),
  id: IdSchema,
  name: z.string().min(1).max(100),
  trigger: z.enum(['attack_hit', 'damage']),
  reduce: z
    .discriminatedUnion('kind', [
      z.strictObject({ kind: z.literal('halve') }),
      z.strictObject({ kind: z.literal('roll'), dice: DiceSchema, bonus: z.array(BonusValueSchema).default([]) }),
      z.strictObject({ kind: z.literal('resistance') }),
      /** Reduz a soma dos `bonus` (Slow Fall: 5 por nível; nota 0106). */
      z.strictObject({ kind: z.literal('flat'), bonus: z.array(BonusValueSchema).min(1) }),
    ])
    .optional(),
  /**
   * Revida em quem causou o dano, a até `within` ft (nota 0106): `damage` rola
   * o dano nele, como proposta (Storm's Thunder); `attack` faz um ataque
   * corpo a corpo com a arma escolhida (Retaliation).
   */
  strikeBack: z
    .discriminatedUnion('kind', [
      z.strictObject({ kind: z.literal('damage'), dice: DiceSchema, damageType: DamageTypeSchema, within: FeetSchema.positive() }),
      z.strictObject({ kind: z.literal('attack'), within: FeetSchema.positive() }),
    ])
    .optional(),
  damageTypes: z.array(DamageTypeSchema).min(1).optional(),
  /** Só no dano de um ataque deste alcance, e com `weaponOnly`, com arma (Gloves of Missile Snaring; nota 0117). */
  attackRange: z.enum(['melee', 'ranged']).optional(),
  weaponOnly: z.literal(true).optional(),
  /** Gasta um uso deste recurso, além da Reação. */
  resource: IdSchema.optional(),
  /** `note` (de `common`): o que mais a reação permite, para a mesa (o redirecionamento do Deflect Attacks). */
  ...common,
}).refine((r) => r.reduce !== undefined || r.strikeBack !== undefined, { message: 'reduce ou strikeBack' });
export type DamageReaction = z.infer<typeof DamageReactionSchema>;

/**
 * Uso ao cair a 0 PV sem morrer na hora (3.39, nota 0089): os PV passam a
 * `hp` em vez de 0, gastando um uso do recurso (Relentless Endurance). Com
 * `save`, o Host rola a salvaguarda antes, com a CD subindo `step` a cada uso
 * já gasto do recurso (Relentless Rage). `whileFeature`: só com o estado dessa
 * característica ativo ao cair (a Rage).
 */
const ZeroHpSchema = z.strictObject({
  type: z.literal('zero_hp'),
  id: IdSchema,
  name: z.string().min(1).max(100),
  resource: IdSchema,
  hp: BonusValueSchema,
  save: z.strictObject({ ability: AbilitySchema, dc: z.int().min(1).max(30), step: z.int().min(0).max(10).default(0) }).optional(),
  whileFeature: IdSchema.optional(),
  ...common,
});
export type ZeroHp = z.infer<typeof ZeroHpSchema>;

/**
 * Uso na rolagem de outra criatura (3.40, notas 0090 e 0091), depois de vê-la
 * no chat: rola os dados e subtrai (`subtract`: Cutting Words) ou soma ou
 * subtrai, à escolha (`choose`: Improve Fate), no d20 (`attack`, `check`,
 * `save`) ou no dano (`damage`); ou rola a salvaguarda que falhou de novo
 * (`reroll`, com `advantage`: Countercharm), só contra efeitos que impõem uma
 * das condições de `against`. `reaction`: gasta a Reação; `resource`, um uso.
 */
const RollReactionSchema = z
  .strictObject({
    type: z.literal('roll_reaction'),
    id: IdSchema,
    name: z.string().min(1).max(100),
    resource: IdSchema.optional(),
    dice: LevelDiceSchema.optional(),
    apply: z.enum(['subtract', 'choose', 'reroll']),
    advantage: z.literal(true).optional(),
    against: z.array(ConditionSchema).min(1).max(15).optional(),
    rolls: z.array(z.enum(['attack', 'check', 'save', 'damage'])).min(1),
    reaction: z.literal(true).optional(),
    ...common,
  })
  .refine((e) => (e.apply === 'reroll') === (e.dice === undefined), { message: 'dice em todo uso, menos no que rola de novo' })
  .refine((e) => e.apply === 'reroll' || e.advantage === undefined, { message: 'advantage só no uso que rola de novo' })
  .refine((e) => e.apply !== 'reroll' || (e.rolls.length === 1 && e.rolls[0] === 'save'), { message: 'rolar de novo só vale em salvaguardas' });
export type RollReaction = z.infer<typeof RollReactionSchema>;

// --- Traços de monstro que reagem ao dano e ao turno (3.41 a 3.46, nota 0094) ---

/** O dano do tipo, antes das defesas, vira cura (Lightning Absorption). */
const DamageAbsorptionSchema = z.strictObject({ type: z.literal('damage_absorption'), damageType: DamageTypeSchema, ...common });
export type DamageAbsorption = z.infer<typeof DamageAbsorptionSchema>;

/** Ao cair a 0 PV por dano, a salvaguarda contra `dc` + o dano; no sucesso, 1 PV (Undead Fortitude). */
const ZeroHpSaveSchema = z.strictObject({
  type: z.literal('zero_hp_save'),
  ability: AbilitySchema,
  dc: z.int().min(0).max(30),
  unlessDamageTypes: z.array(DamageTypeSchema).min(1).optional(),
  unlessCritical: z.literal(true).optional(),
  ...common,
});
export type ZeroHpSave = z.infer<typeof ZeroHpSaveSchema>;

/**
 * Os efeitos que valem no monstro depois do dano (como os de magia num token):
 * uma união curta, porque a de todos os efeitos repetida aqui fica longa
 * demais para o compilador escrever nas declarações do protocolo (TS7056).
 */
export const OnDamageEffectSchema = z.discriminatedUnion('type', [FlatBonusSchema, AdvantageSchema, DisadvantageSchema, ReminderSchema]);

/** Ao sofrer dano de um dos tipos, os efeitos valem até o fim do próximo turno (Aversion to Fire). */
const OnDamageSchema = z.strictObject({
  type: z.literal('on_damage'),
  damageTypes: z.array(DamageTypeSchema).min(1),
  effects: z.array(OnDamageEffectSchema).min(1).max(10),
  ...common,
});
export type OnDamage = z.infer<typeof OnDamageSchema>;

/** Não recupera PV nem ganha PV temporários (Swarm). */
const NoHealingSchema = z.strictObject({ type: z.literal('no_healing'), ...common });

/** Dano em quem acerta o monstro ou se agarra com ele (Corrosive Form, Barbed Hide); sem dado, só o `note`. */
const ContactDamageSchema = z
  .strictObject({
    type: z.literal('contact_damage'),
    on: z.enum(['hit', 'melee_hit', 'grapple_turn_start']),
    dice: DiceSchema.optional(),
    damageType: DamageTypeSchema.optional(),
    ...common,
  })
  .refine((e) => (e.dice === undefined) === (e.damageType === undefined), { message: 'dice e damageType juntos' })
  .refine((e) => e.dice !== undefined || e.note !== undefined, { message: 'sem dano, o note é obrigatório' });
export type ContactDamage = z.infer<typeof ContactDamageSchema>;

/** No início do turno, com o `when` valendo, rola; com `min` ou mais, o estado entra e dura enquanto o `when` valer (Berserk). */
const TurnStartRollSchema = z.strictObject({
  type: z.literal('turn_start_roll'),
  id: IdSchema,
  name: z.string().min(1).max(100),
  dice: DiceSchema,
  min: z.int().min(1),
  when: PredicateSchema,
  note: z.string().min(1),
});
export type TurnStartRoll = z.infer<typeof TurnStartRollSchema>;

/**
 * Aura de monstro (3.47, notas 0100 e 0101), numa Emanação de `radius` ft:
 * `owner_turn_end`, o dano (ou a salvaguarda) em quem está dentro no fim do
 * turno do dono (Fire Aura, Mucus Cloud); `turn_start`, a salvaguarda de quem
 * começa o turno dentro, com as condições na falha até o início do próximo
 * turno dele (Fear Aura, Stench); `owner_death`, a salvaguarda contra o dano
 * quando o dono morre (Death Burst); `passive`, os `effects` nos aliados do
 * dono dentro dela (Aura of Authority).
 */
const AuraSchema = z
  .strictObject({
    type: z.literal('aura'),
    radius: FeetSchema.positive(),
    on: z.enum(['owner_turn_end', 'turn_start', 'owner_death', 'passive']),
    damage: z.array(DamageSchema).min(1).max(3).optional(),
    save: z.strictObject({ ability: AbilitySchema, dc: z.int().min(1).max(30) }).optional(),
    /** Na salvaguarda com dano: metade no sucesso (o padrão é nada). */
    onSuccess: z.enum(['half', 'none']).optional(),
    conditions: z.array(ConditionSchema.exclude(['exhaustion'])).min(1).max(3).optional(),
    /** Na `passive`: os efeitos nos aliados dentro (e no próprio dono). */
    effects: z.array(OnDamageEffectSchema).min(1).max(5).optional(),
    /** No sucesso, imune a esta aura deste monstro (24 horas: o resto da sessão). */
    immuneOnSuccess: z.literal(true).optional(),
    /** Só os inimigos do dono (o outro lado da mesa). */
    enemiesOnly: z.literal(true).optional(),
    /** Inativa com o dono Incapacitado. */
    notWhileIncapacitated: z.literal(true).optional(),
    /** Só com o dono debaixo d'água (Mucus Cloud; nota 0137). */
    underwaterOnly: z.literal(true).optional(),
    ...common,
  })
  .refine((a) => a.on !== 'turn_start' || a.save !== undefined, { message: 'no início do turno de quem está dentro, a salvaguarda' })
  .refine((a) => a.on !== 'owner_turn_end' || a.damage !== undefined || a.save !== undefined, { message: 'no fim do turno do dono, dano ou salvaguarda' })
  .refine((a) => a.on !== 'owner_death' || (a.save !== undefined && a.damage !== undefined), { message: 'ao morrer, salvaguarda e dano' })
  .refine((a) => (a.on === 'passive') === (a.effects !== undefined), { message: 'effects só (e sempre) na aura passiva' })
  .refine((a) => a.on !== 'passive' || (a.save === undefined && a.damage === undefined), { message: 'a aura passiva não rola' })
  .refine((a) => a.save !== undefined || (a.conditions === undefined && a.immuneOnSuccess === undefined && a.onSuccess === undefined), { message: 'condições, imunidade e sucesso só com salvaguarda' });
export type Aura = z.infer<typeof AuraSchema>;

// --- spell_boost (3.48) ------------------------------------------------------

/** O que o reforço muda na magia ao conjurar (nota 0103). */
export const SpellBoostBonusSchema = z.discriminatedUnion('kind', [
  /** Soma o modificador do atributo ao dano; `once`: a uma rolagem só (Empowered Evocation). */
  z.strictObject({ kind: z.literal('damage'), ability: Ability, once: z.literal(true).optional() }),
  /** Truque: metade do dano no erro do ataque ou no sucesso da salvaguarda (Potent Cantrip). */
  z.strictObject({ kind: z.literal('half_on_miss') }),
  /** Cura a mais em cada alvo: `base` mais o círculo do espaço (Disciple of Life). */
  z.strictObject({ kind: z.literal('healing'), base: z.int().min(0).max(20) }),
  /** Os dados da cura no máximo (Supreme Healing). */
  z.strictObject({ kind: z.literal('max_healing') }),
  /** Quem conjura recupera `base` mais o círculo do espaço (Blessed Healer): uma parte de cura a mais. */
  z.strictObject({ kind: z.literal('self_heal'), base: z.int().min(0).max(20) }),
  /** PV temporários de `times` vezes o modificador, se a magia causa dano (Improved Blessed Strikes): uma parte a mais. */
  z.strictObject({ kind: z.literal('temp_hp'), ability: Ability, times: z.int().min(1).max(5) }),
  /** Alcance a mais: `feet`, mais `perLevel` vezes o nível da classe que concede (Eldritch Spear). */
  z
    .strictObject({ kind: z.literal('range'), feet: FeetSchema.optional(), perLevel: z.int().min(1).max(60).optional() })
    .refine((r) => r.feet !== undefined || r.perLevel !== undefined, { message: 'feet ou perLevel' }),
  /** Só um texto no registro da magia (Repelling Blast). */
  z.strictObject({ kind: z.literal('note'), text: z.string().min(1).max(200) }),
  /** O dano extra da marca (`target_damage`) usa dados deste tamanho (Foe Slayer: d10; nota 0105). */
  z.strictObject({ kind: z.literal('die'), sides: z.int().min(2).max(20) }),
]);
export type SpellBoostBonus = z.infer<typeof SpellBoostBonusSchema>;

/** A quais magias o reforço vale: todas as chaves presentes precisam valer. */
export const SpellBoostFilterSchema = z.strictObject({
  spellId: IdSchema.optional(),
  /** A magia é desta classe na ficha: truque ou magia dela ("Cleric cantrip", "Wizard spell"). */
  classId: IdSchema.optional(),
  school: SpellSchoolSchema.optional(),
  cantrip: z.literal(true).optional(),
  /** Conjurada com um espaço de magia. */
  slot: z.literal(true).optional(),
});
export type SpellBoostFilter = z.infer<typeof SpellBoostFilterSchema>;

const SpellBoostSchema = z.strictObject({ type: z.literal('spell_boost'), spell: SpellBoostFilterSchema, bonus: SpellBoostBonusSchema, ...common });

// --- Metamagic e os Pontos de Feitiçaria (3.57 a 3.60, nota 0109) ------------

/** As opções de Metamagic do SRD 5.2.1. */
export const MetamagicOptionSchema = z.enum(['careful', 'distant', 'empowered', 'extended', 'heightened', 'quickened', 'seeking', 'subtle', 'transmuted', 'twinned']);
export type MetamagicOption = z.infer<typeof MetamagicOptionSchema>;

/** Uma opção de Metamagic que o personagem conhece, com o custo no recurso (3.57). */
const MetamagicSchema = z.strictObject({
  type: z.literal('metamagic'),
  option: MetamagicOptionSchema,
  name: z.string().min(1).max(100),
  resource: IdSchema,
  cost: z.int().positive().max(20),
  ...common,
});

/**
 * Enquanto o estado da característica `whileFeature` está ativo (3.58):
 * `second_option`, duas opções na mesma magia (Sorcery Incarnate);
 * `free_once_per_turn`, uma opção por turno sem custo (Arcane Apotheosis).
 */
const MetamagicBoostSchema = z.strictObject({
  type: z.literal('metamagic_boost'),
  boost: z.enum(['second_option', 'free_once_per_turn']),
  whileFeature: IdSchema,
  ...common,
});

/**
 * Troca entre espaços de magia e um recurso (3.59, Font of Magic): um espaço
 * gasto vira pontos iguais ao círculo; os pontos criam um espaço de um dos
 * círculos de `create`, a partir de `minLevel` na escala da fonte. Os espaços
 * criados somem no descanso longo.
 */
const SlotConversionSchema = z.strictObject({
  type: z.literal('slot_conversion'),
  resource: IdSchema,
  create: z
    .array(z.strictObject({ slotLevel: z.int().min(1).max(9), cost: z.int().positive().max(20), minLevel: z.int().min(1).max(20) }))
    .min(1)
    .max(9),
  ...common,
});

/** Outro custo para a característica `use` quando os usos dela acabaram (3.60, Sorcery Incarnate: 2 Pontos de Feitiçaria no Innate Sorcery). */
const FeatureUseCostSchema = z.strictObject({
  type: z.literal('feature_use_cost'),
  use: IdSchema,
  resource: IdSchema,
  amount: z.int().positive().max(20),
  ...common,
});

/**
 * Dano máximo numa magia conjurada com espaço (3.61, Overchannel; nota 0110):
 * as magias de `spell`, com espaço de 1º a `maxSlotLevel` círculo, que causam
 * dano. Do segundo uso até o descanso longo, quem conjura sofre `backlash`:
 * tantos dados por círculo do espaço quanto o número do uso, ignorando
 * Resistência e Imunidade.
 */
const OverchannelSchema = z.strictObject({
  type: z.literal('overchannel'),
  spell: SpellBoostFilterSchema,
  maxSlotLevel: z.int().min(1).max(9),
  backlash: z.strictObject({ die: z.int().min(2).max(20), damageType: DamageTypeSchema }),
  ...common,
});

/**
 * Ao conjurar com um espaço de até `maxSlotLevel`, rola um d`die`: se der o
 * círculo do espaço, ele não é gasto (Free Casting; 3.62, nota 0111).
 */
const SlotRefundSchema = z.strictObject({ type: z.literal('slot_refund'), maxSlotLevel: z.int().min(1).max(9), die: z.int().min(2).max(20), ...common });

/**
 * As magias de 1º círculo ou mais concedidas por `source` (o id da classe,
 * subclasse ou talento que as concede) podem ser conjuradas sem espaço,
 * gastando um uso do recurso (Natural Recovery; 3.63, nota 0111).
 */
const FreeCastSchema = z.strictObject({ type: z.literal('free_cast'), resource: IdSchema, source: IdSchema, /** Só esta magia da fonte (Wild Companion: Find Familiar; nota 0119). */ spellId: IdSchema.optional(), ...common });

/**
 * No fim de um descanso de quem tem (3.64, nota 0112): tira `exhaustion`
 * níveis de Exaustão (Tireless) ou dá a Inspiração Heroica (Resourceful).
 */
const RestRecoverySchema = z.strictObject({
  type: z.literal('rest_recovery'),
  rest: z.enum(['short', 'long']),
  exhaustion: z.int().min(1).max(6).optional(),
  heroicInspiration: z.literal(true).optional(),
  ...common,
});

/**
 * Quem tem a marca `mark` deste personagem e cai a 0 PV sem morrer fica com
 * `hp` PV, gastando um uso do recurso (Gift of the Protectors; 3.65, nota 0112).
 */
const ZeroHpWardSchema = z.strictObject({ type: z.literal('zero_hp_ward'), mark: IdSchema, resource: IdSchema, hp: z.int().min(1).max(100), ...common });

/**
 * Num ataque com 20 natural que acerta, dano extra igual ao valor do atributo
 * (não o modificador), do tipo do dano do ataque (Overwhelming Strike; 3.66,
 * nota 0112). `ability`: fixo ou a escolha da mesma fonte.
 */
const Natural20DamageSchema = z.strictObject({ type: z.literal('natural_20_damage'), ability: AbilityRefSchema, ...common });

/**
 * Nas magias do filtro, quem conjura escolhe até 1 + o círculo da magia
 * criaturas que passam sozinhas na salvaguarda e não sofrem dano no
 * sucesso com metade (Sculpt Spells; 3.68, nota 0114).
 */
const SculptSpellsSchema = z.strictObject({ type: z.literal('sculpt_spells'), spell: SpellBoostFilterSchema, ...common });

/**
 * Defesa contra os ataques de um alcance (3.69, nota 0116): `ac` a mais na CA
 * (Arrow-Catching Shield: +2 contra ataques à distância) e `resistance` a
 * todo o dano deles (Shield of Missile Attraction); `weaponOnly`: só ataques
 * com arma (não os de magia).
 */
const DefenseAgainstSchema = z.strictObject({
  type: z.literal('defense_against'),
  range: z.enum(['melee', 'ranged']),
  ac: z.int().min(1).max(10).optional(),
  resistance: z.literal(true).optional(),
  weaponOnly: z.literal(true).optional(),
  ...common,
});

/** Um Acerto Crítico contra o personagem vira um acerto normal (Adamantine Armor; 3.70, nota 0116). */
const CritImmunitySchema = z.strictObject({ type: z.literal('crit_immunity'), ...common });

/**
 * A cura de um Dado de Vida (3.71, nota 0116): `double`, o dobro dos PV
 * (Periapt of Wound Closure); `maximum`, o dado no máximo (Potion of Vitality).
 */
const HitDieHealingSchema = z.strictObject({ type: z.literal('hit_die_healing'), double: z.literal(true).optional(), maximum: z.literal(true).optional(), ...common });

/**
 * Membro decepado (3.72, nota 0120; Loathsome Limbs do Troll): no fim de
 * qualquer turno em que o monstro está Sangrando e sofreu `min` ou mais de
 * dano `damageType` naquele turno, um membro cai e vira uma criatura do bloco
 * `monsterId`, e o monstro ganha 1 nível de Exaustão por membro perdido, até
 * recuperar PV. Só de monstro.
 */
const SeveredLimbSchema = z.strictObject({ type: z.literal('severed_limb'), monsterId: IdSchema, damageType: DamageTypeSchema, min: z.int().min(1).max(100), ...common });
export type SeveredLimb = z.infer<typeof SeveredLimbSchema>;

/** Forma de Fera conhecida para o Wild Shape (3.73, nota 0121): vem da escolha `beast_form`. */
const KnownFormSchema = z.strictObject({ type: z.literal('known_form'), monsterId: IdSchema, ...common });

/**
 * Magia refletida (3.74, nota 0138; Reflective Carapace do Tarrasque): as
 * magias `spellIds` e as que pedem um ataque de magia à distância
 * (`rangedSpellAttacks`) não afetam o monstro; o Host rola um d`die` e, com
 * `reflectOn` ou mais, a magia vai para quem conjurou. Só de monstro.
 */
const SpellReflectionSchema = z
  .strictObject({
    type: z.literal('spell_reflection'),
    spellIds: z.array(IdSchema).max(10),
    rangedSpellAttacks: z.literal(true).optional(),
    die: z.int().min(2).max(20),
    reflectOn: z.int().min(1).max(20),
    ...common,
  })
  .refine((e) => e.reflectOn <= e.die, { message: 'reflectOn cabe no dado' })
  .refine((e) => e.spellIds.length > 0 || e.rangedSpellAttacks === true, { message: 'alguma magia reflete' });
export type SpellReflection = z.infer<typeof SpellReflectionSchema>;

/**
 * Proteção contra a morte (3.75, nota 0139; Death Ward): a primeira vez que
 * cairia a 0 PV, fica com `hp`, e o efeito (o ajuste da magia) acaba.
 */
const DeathWardSchema = z.strictObject({ type: z.literal('death_ward'), hp: z.int().min(1).max(10), ...common });

/**
 * Penalidade em todos os Testes d20 (3.76, nota 0139; voltar dos mortos):
 * -`value`, somada à da Exaustão. `wanes`: cai 1 a cada descanso longo, e o
 * ajuste sai no 0.
 */
const D20PenaltySchema = z.strictObject({ type: z.literal('d20_penalty'), value: z.int().min(1).max(10), wanes: z.literal('long_rest').optional(), ...common });

/**
 * Duplicatas ilusórias (3.78, nota 0141; Mirror Image): a cada acerto de uma
 * rolagem de ataque, um d6 por duplicata que resta; com `hitOn` ou mais em
 * algum, uma duplicata leva o golpe e some. Sem duplicatas, o efeito acaba.
 */
const MirrorImageSchema = z.strictObject({ type: z.literal('mirror_image'), images: z.int().min(1).max(10), hitOn: z.int().min(1).max(6), ...common });

/**
 * Santuário (3.79, nota 0141; Sanctuary): quem ataca a criatura, ou a mira
 * com uma magia de dano sem área, faz a salvaguarda de SAB contra `dc` (a de
 * quem conjurou, posta pelo Host) e, na falha, perde o ataque ou a magia.
 */
const SanctuarySchema = z.strictObject({ type: z.literal('sanctuary'), dc: z.int().min(1).max(40).optional(), ...common });

/** Não se beneficia da condição Invisível (3.80, nota 0142; Faerie Fire). */
const RevealedSchema = z.strictObject({ type: z.literal('revealed'), ...common });

/**
 * Não ganha as `conditions` (3.81, nota 0142): das criaturas de `from`
 * (Protection from Evil and Good) ou de magias e efeitos mágicos (`magical`;
 * Freedom of Movement). Pelo menos um dos dois.
 */
const ConditionWardSchema = z
  .strictObject({
    type: z.literal('condition_ward'),
    conditions: z.array(ConditionSchema.exclude(['exhaustion'])).min(1),
    from: z.array(CreatureTypeSchema).min(1).optional(),
    magical: z.literal(true).optional(),
    ...common,
  })
  .refine((e) => e.from !== undefined || e.magical === true, { message: 'condition_ward: from ou magical' });

/**
 * Quem acerta a criatura com um ataque corpo a corpo faz a salvaguarda
 * (3.82, nota 0142; Holy Aura): na falha, as `conditions` até o fim do
 * próximo turno dele. `from`: só criaturas destes tipos. `dc`: a de quem
 * conjurou, posta pelo Host.
 */
const HitRetaliationSchema = z.strictObject({
  type: z.literal('hit_retaliation'),
  from: z.array(CreatureTypeSchema).min(1).optional(),
  ability: Ability,
  dc: z.int().min(1).max(40).optional(),
  conditions: z.array(ConditionSchema.exclude(['exhaustion'])).min(1),
  ...common,
});

/**
 * Subtrai os dados do dano dos ataques da criatura (3.83, nota 0142; Ray of
 * Enfeeblement). `weapon`: só nos ataques com arma e desarmados (Reduce;
 * nota 0143). `minimum`: o dano não fica abaixo dele ("can't reduce the
 * damage below 1").
 */
const DamagePenaltySchema = z.strictObject({
  type: z.literal('damage_penalty'),
  dice: DiceSchema,
  weapon: z.literal(true).optional(),
  minimum: z.int().min(1).max(10).optional(),
  ...common,
});

/** O tamanho da criatura muda `steps` categorias (3.84, nota 0143; Enlarge/Reduce): o Host muda o token. */
const SizeChangeSchema = z.strictObject({ type: z.literal('size_change'), steps: z.union([z.literal(1), z.literal(-1)]), ...common });

/** A cura recupera o máximo possível (3.77, nota 0140; Beacon of Hope): os dados no máximo. */
const MaxHealingSchema = z.strictObject({ type: z.literal('max_healing'), ...common });

const EffectUnionSchema = z.discriminatedUnion('type', [
  ...BaseEffectSchema.options,
  FeatureUseSchema,
  FeatureUseExtensionSchema,
  SelfInspirationSchema,
  RiderOptionSchema,
  RiderOptionLimitSchema,
  DamageReactionSchema,
  ZeroHpSchema,
  RollReactionSchema,
  DamageAbsorptionSchema,
  ZeroHpSaveSchema,
  OnDamageSchema,
  NoHealingSchema,
  ContactDamageSchema,
  TurnStartRollSchema,
  AuraSchema,
  SpellBoostSchema,
  MetamagicSchema,
  MetamagicBoostSchema,
  SlotConversionSchema,
  FeatureUseCostSchema,
  OverchannelSchema,
  SlotRefundSchema,
  FreeCastSchema,
  RestRecoverySchema,
  ZeroHpWardSchema,
  Natural20DamageSchema,
  SculptSpellsSchema,
  DefenseAgainstSchema,
  CritImmunitySchema,
  HitDieHealingSchema,
  SeveredLimbSchema,
  KnownFormSchema,
  SpellReflectionSchema,
  DeathWardSchema,
  D20PenaltySchema,
  MaxHealingSchema,
  MirrorImageSchema,
  SanctuarySchema,
  RevealedSchema,
  ConditionWardSchema,
  HitRetaliationSchema,
  DamagePenaltySchema,
  SizeChangeSchema,
]);

/**
 * Um efeito do catálogo, como uma união escrita com nome (nota 0100): o
 * compilador cita `Effect` pelo nome nas declarações do protocolo, em vez de
 * expandir a união inteira em cada lugar que tem efeitos (o estado da sessão
 * passava do tamanho que ele escreve, TS7056).
 */
export type Effect = z.infer<typeof BaseEffectSchema> | z.infer<typeof FeatureUseSchema> | z.infer<typeof FeatureUseExtensionSchema> | z.infer<typeof SelfInspirationSchema> | z.infer<typeof RiderOptionSchema> | z.infer<typeof RiderOptionLimitSchema> | z.infer<typeof DamageReactionSchema> | z.infer<typeof ZeroHpSchema> | z.infer<typeof RollReactionSchema> | z.infer<typeof DamageAbsorptionSchema> | z.infer<typeof ZeroHpSaveSchema> | z.infer<typeof OnDamageSchema> | z.infer<typeof NoHealingSchema> | z.infer<typeof ContactDamageSchema> | z.infer<typeof TurnStartRollSchema> | z.infer<typeof AuraSchema> | z.infer<typeof SpellBoostSchema> | z.infer<typeof MetamagicSchema> | z.infer<typeof MetamagicBoostSchema> | z.infer<typeof SlotConversionSchema> | z.infer<typeof FeatureUseCostSchema> | z.infer<typeof OverchannelSchema> | z.infer<typeof SlotRefundSchema> | z.infer<typeof FreeCastSchema> | z.infer<typeof RestRecoverySchema> | z.infer<typeof ZeroHpWardSchema> | z.infer<typeof Natural20DamageSchema> | z.infer<typeof SculptSpellsSchema> | z.infer<typeof DefenseAgainstSchema> | z.infer<typeof CritImmunitySchema> | z.infer<typeof HitDieHealingSchema> | z.infer<typeof SeveredLimbSchema> | z.infer<typeof KnownFormSchema> | z.infer<typeof SpellReflectionSchema> | z.infer<typeof DeathWardSchema> | z.infer<typeof D20PenaltySchema> | z.infer<typeof MaxHealingSchema> | z.infer<typeof MirrorImageSchema> | z.infer<typeof SanctuarySchema> | z.infer<typeof RevealedSchema> | z.infer<typeof ConditionWardSchema> | z.infer<typeof HitRetaliationSchema> | z.infer<typeof DamagePenaltySchema> | z.infer<typeof SizeChangeSchema>;
export type EffectInput = z.input<typeof BaseEffectSchema> | z.input<typeof FeatureUseSchema> | z.input<typeof FeatureUseExtensionSchema> | z.input<typeof SelfInspirationSchema> | z.input<typeof RiderOptionSchema> | z.input<typeof RiderOptionLimitSchema> | z.input<typeof DamageReactionSchema> | z.input<typeof ZeroHpSchema> | z.input<typeof RollReactionSchema> | z.input<typeof DamageAbsorptionSchema> | z.input<typeof ZeroHpSaveSchema> | z.input<typeof OnDamageSchema> | z.input<typeof NoHealingSchema> | z.input<typeof ContactDamageSchema> | z.input<typeof TurnStartRollSchema> | z.input<typeof AuraSchema> | z.input<typeof SpellBoostSchema> | z.input<typeof MetamagicSchema> | z.input<typeof MetamagicBoostSchema> | z.input<typeof SlotConversionSchema> | z.input<typeof FeatureUseCostSchema> | z.input<typeof OverchannelSchema> | z.input<typeof SlotRefundSchema> | z.input<typeof FreeCastSchema> | z.input<typeof RestRecoverySchema> | z.input<typeof ZeroHpWardSchema> | z.input<typeof Natural20DamageSchema> | z.input<typeof SculptSpellsSchema> | z.input<typeof DefenseAgainstSchema> | z.input<typeof CritImmunitySchema> | z.input<typeof HitDieHealingSchema> | z.input<typeof SeveredLimbSchema> | z.input<typeof KnownFormSchema> | z.input<typeof SpellReflectionSchema> | z.input<typeof DeathWardSchema> | z.input<typeof D20PenaltySchema> | z.input<typeof MaxHealingSchema> | z.input<typeof MirrorImageSchema> | z.input<typeof SanctuarySchema> | z.input<typeof RevealedSchema> | z.input<typeof ConditionWardSchema> | z.input<typeof HitRetaliationSchema> | z.input<typeof DamagePenaltySchema> | z.input<typeof SizeChangeSchema>;
export const EffectSchema: z.ZodType<Effect, EffectInput> = EffectUnionSchema;
export type EffectType = Effect['type'];
