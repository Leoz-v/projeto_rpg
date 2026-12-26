import { z } from 'zod';
import { AbilitySchema, ConditionSchema, EffectDiceSchema, DamageTypeSchema, DiceSchema, IdSchema, RepeatStageSchema, SpellSchoolSchema, TextSchema } from './common';
import { AreaSchema } from './area';
import { EffectSchema } from './effect';
import { ShapeSchema } from './form';
import { SummonSchema } from './summon';

/**
 * Magia do compêndio: metadados, texto e, nas magias de dano, cura e
 * condição, a resolução estruturada (notas 0054 e 0056). As demais seguem
 * como texto, classificadas no backlog de automação.
 */

export { SpellSchoolSchema } from './common';

/**
 * Dano de uma parte da magia, no círculo dela (ou no primeiro patamar do
 * truque). `type` com mais de um tipo: quem conjura escolhe (Chromatic Orb).
 */
export const SpellDamageSchema = z.strictObject({
  dice: EffectDiceSchema,
  type: z.union([DamageTypeSchema, z.array(DamageTypeSchema).min(2)]),
  /** Dados somados por círculo acima do da magia ("increases by 1d6 for each spell slot level above 3"). */
  perSlot: EffectDiceSchema.optional(),
  /** Soma o modificador do atributo de conjuração ("plus your spellcasting ability modifier"). */
  addModifier: z.literal(true).optional(),
});
export type SpellDamage = z.infer<typeof SpellDamageSchema>;

/** Nome da parte quando a magia tem mais de uma (Ice Knife: "Fragmento" e "Explosão"). */
const partLabel = { label: TextSchema.optional() };
/**
 * Quantidade e o acréscimo por círculo acima. Ataque e dano direto: ataques
 * ou projéteis (Scorching Ray: 3, +1). Salvaguarda, cura e condição: o
 * máximo de alvos (Hold Person: 1, +1); sem `count`, quantos a mesa marcar.
 */
export const MAX_SPELL_TARGETS = 20;
const partCount = { count: z.strictObject({ base: z.int().positive(), perSlot: z.int().positive().optional() }).optional() };
const spellPartBase = { ...partLabel, damage: z.array(SpellDamageSchema).default([]), ...partCount };

/**
 * Até quando duram as condições que a parte impõe (nota 0056): `spell`, até
 * a magia acabar (com Concentração, caem com ela); `caster_turn_start` e
 * `caster_turn_end`, até o início ou o fim do próximo turno de quem conjura.
 * Sem o campo, ficam até alguém tirar (Caído, "for 1 minute" com
 * salvaguardas repetidas).
 */
/** `target_turn_end`: até o fim do turno do alvo, o atual se é a vez dele (Stinking Cloud; nota 0146). */
export const SpellConditionEndSchema = z.enum(['spell', 'caster_turn_start', 'caster_turn_end', 'target_turn_end']);
export type SpellConditionEnd = z.infer<typeof SpellConditionEndSchema>;

/** Ataque de magia corpo a corpo ou à distância contra a CA do alvo. */
export const SpellAttackPartSchema = z.strictObject({
  ...spellPartBase,
  kind: z.literal('attack'),
  attackKind: z.enum(['melee', 'ranged']),
  /** No erro, metade do dano (Acid Arrow). */
  onMiss: z.literal('half').optional(),
  onHitConditions: z.array(ConditionSchema).default([]),
  conditionsEnd: SpellConditionEndSchema.optional(),
  /** Quem conjura recupera metade do dano que o alvo sofreu (Vampiric Touch; nota 0140). */
  drain: z.literal('half').optional(),
});

/** Um conjunto de efeitos à escolha; `upcast`: efeitos somados por círculo acima. */
export const SpellOptionSchema = z.strictObject({ label: TextSchema, effects: z.array(EffectSchema).default([]), upcast: z.array(EffectSchema).default([]) });

/**
 * A salvaguarda que o alvo que falhou repete (nota 0144): no fim ou no
 * início de cada turno dele, por uma ação dele (`action`, só pelo botão) ou
 * ao sofrer dano (`onDamage`, com Vantagem em `advantage`). No sucesso, a
 * magia acaba nele. `damage`: o dano de cada falha (`same`, o da parte;
 * Phantasmal Killer). `whileCondition`: só enquanto o alvo tem a condição
 * (Weird: Amedrontado).
 */
export const SpellRepeatSchema = z
  .strictObject({
    at: z.enum(['turn_end', 'turn_start', 'action']).optional(),
    onDamage: z.enum(['normal', 'advantage']).optional(),
    damage: z.union([z.literal('same'), z.array(SpellDamageSchema).min(1)]).optional(),
    whileCondition: ConditionSchema.exclude(['exhaustion']).optional(),
    /** Outro atributo que o da salvaguarda da parte (o raio Indigo do Prismatic Spray repete com Constituição). */
    ability: AbilitySchema.optional(),
    /** As etapas (nota 0145): Flesh to Stone, Contagion, Sleep. */
    stage: RepeatStageSchema.optional(),
  })
  .refine((r) => r.at !== undefined || r.onDamage !== undefined, { message: 'repeat: at ou onDamage' });

/** Salvaguarda contra a CD de magia de quem conjura. */
export const SpellSavePartSchema = z.strictObject({
  ...spellPartBase,
  kind: z.literal('save'),
  ability: AbilitySchema,
  onSuccess: z.enum(['half', 'none']),
  onFailConditions: z.array(ConditionSchema).default([]),
  /** Quem conjura escolhe uma das condições da falha (Blindness/Deafness). */
  conditionChoice: z.literal(true).optional(),
  /** Efeitos do catálogo na falha, até a magia acabar (Bane, Slow; nota 0062). */
  onFailEffects: z.array(EffectSchema).default([]),
  /** Conjuntos de efeitos da falha à escolha de quem conjura (Bestow Curse). */
  options: z.array(SpellOptionSchema).default([]),
  conditionsEnd: SpellConditionEndSchema.optional(),
  /** No sucesso, Desvantagem na próxima jogada de ataque do alvo até o início do próximo turno de quem conjura (Ray of Enfeeblement; nota 0142). */
  onSuccessNextAttack: z.literal('disadvantage').optional(),
  /** O alvo que falhou repete a salvaguarda (nota 0144). */
  repeat: SpellRepeatSchema.optional(),
  /** Quem é imune a esta condição passa sozinho (Sleep: a Exaustão; nota 0145). */
  autoSuccessIfImmune: ConditionSchema.optional(),
  /**
   * A área que fica no mapa (nota 0146): o Host rola a salvaguarda de quem
   * começa o turno no gabarito da magia e, com `enter`, de quem entra nele;
   * uma vez por turno da criatura (Stinking Cloud, Sleet Storm).
   */
  zone: z.strictObject({ enter: z.literal(true).optional() }).optional(),
  /** Na falha, o alvo perde a Concentração (Sleet Storm). */
  breaksConcentration: z.literal(true).optional(),
});

/** Dano sem rolagem de ataque nem salvaguarda (Magic Missile, Divine Smite). */
export const SpellDamagePartSchema = z.strictObject({
  ...spellPartBase,
  kind: z.literal('damage'),
  damage: z.array(SpellDamageSchema).min(1),
});

/** Quantidade de cura: dados no círculo da magia, acréscimo por círculo acima e o modificador de conjuração. */
export const SpellAmountSchema = z.strictObject({
  dice: EffectDiceSchema,
  perSlot: EffectDiceSchema.optional(),
  addModifier: z.literal(true).optional(),
});

/**
 * Cura aplicada direto nos PV dos alvos (decisão do usuário, nota 0054), rolada
 * uma vez para todos. `full`: todos os PV (Power Word Heal). `temporary`: PV
 * temporários (False Life). `endConditions`: condições que a cura termina (Heal).
 */
export const SpellHealPartSchema = z.strictObject({
  ...partLabel,
  ...partCount,
  kind: z.literal('heal'),
  healing: z.union([SpellAmountSchema, z.literal('full')]),
  temporary: z.literal(true).optional(),
  endConditions: z.array(ConditionSchema).default([]),
  /** A cura é um total dividido entre os alvos, à escolha de quem conjura (Mass Heal; nota 0140). */
  split: z.literal(true).optional(),
});

/** Condição imposta sem salvaguarda (Invisibility). */
export const SpellConditionPartSchema = z.strictObject({
  ...partLabel,
  ...partCount,
  kind: z.literal('condition'),
  conditions: z.array(ConditionSchema).min(1),
  conditionsEnd: SpellConditionEndSchema.optional(),
});

/**
 * Bônus ou penalidade enquanto a magia dura (nota 0060): efeitos do catálogo
 * (docs/effects-spec.md) que entram na ficha do alvo como ajuste ligado à
 * magia. `upcast`: efeitos somados por círculo acima (Aid, +5 PV). `options`:
 * quem conjura escolhe um conjunto (Protection from Energy: o tipo).
 * `endConditions`: condições que a magia termina (Protection from Poison).
 */
export const SpellBuffPartSchema = z.strictObject({
  ...partLabel,
  ...partCount,
  kind: z.literal('buff'),
  effects: z.array(EffectSchema).default([]),
  upcast: z.array(EffectSchema).default([]),
  options: z.array(SpellOptionSchema).default([]),
  /** Efeitos que trocam `effects` a partir de um círculo (`slot`) ou nível de personagem (`level`, truques); vale o último que se aplica. */
  variants: z.array(z.strictObject({ slot: z.int().min(1).max(9).optional(), level: z.int().min(1).max(20).optional(), effects: z.array(EffectSchema).min(1) })).default([]),
  /** Os efeitos são de uma arma empunhada do alvo (nota 0063). */
  weapon: z
    .strictObject({
      nonmagical: z.literal(true).optional(),
      itemIds: z.array(IdSchema).min(1).optional(),
      /** Pode atacar com o atributo de conjuração (Shillelagh). */
      spellcastingAbility: z.literal(true).optional(),
    })
    .optional(),
  /** Até quando duram os efeitos, se não até a magia acabar (Shield). */
  effectsEnd: z.enum(['caster_turn_start', 'caster_turn_end']).optional(),
  endConditions: z.array(ConditionSchema).default([]),
  /** PV máximos a mais, rolados por alvo, que também curam (Heroes' Feast; nota 0140). */
  hpMax: DiceSchema.optional(),
  /**
   * Reação a uma entrada (Shield; nota 0141): conjurada contra o ataque que
   * acertou quem conjura, os efeitos entram nele na hora e o ataque é
   * conferido de novo; contra as magias de `negates`, o dano nele sai.
   */
  reaction: z.strictObject({ recheckAttack: z.literal(true), negates: z.array(IdSchema).default([]) }).optional(),
  /** Efeitos em quem conjura, ligados à mesma magia (Hunter's Mark: Vantagem para achar o alvo; nota 0142). */
  casterEffects: z.array(EffectSchema).default([]),
});

/**
 * O que uma restauração pode acabar (nota 0140): as condições, níveis de
 * Exaustão, uma maldição (`one`) ou todas (`all`), ou a redução dos PV
 * máximos. Quem conjura escolhe uma das opções da parte.
 */
export const SpellCureOptionSchema = z
  .strictObject({
    label: TextSchema,
    conditions: z.array(ConditionSchema.exclude(['exhaustion'])).min(1).optional(),
    exhaustion: z.int().min(1).max(6).optional(),
    curses: z.enum(['one', 'all']).optional(),
    hpMax: z.literal(true).optional(),
  })
  .refine((o) => [o.conditions, o.exhaustion, o.curses, o.hpMax].filter((x) => x !== undefined).length === 1, { message: 'uma coisa por opção' });

/** Restauração (Lesser e Greater Restoration, Remove Curse; nota 0140): uma das opções, à escolha de quem conjura. */
export const SpellCurePartSchema = z.strictObject({
  ...partLabel,
  ...partCount,
  kind: z.literal('cure'),
  options: z.array(SpellCureOptionSchema).min(1),
});

/**
 * De volta da morte (nota 0139): `stabilize`, a criatura com 0 PV e viva fica
 * Estável (Spare the Dying); `revive`, a criatura morta volta com `hp` PV
 * (`full`: todos). `diedWithin`: o prazo da morte, nota para a mesa ("1
 * minuto"). `penalty`: o -N nos Testes d20 que cai 1 a cada descanso longo
 * (Raise Dead). `endConditions`: as condições que acabam (os venenos);
 * `endAfflictions`: acaba com as maldições e os contágios (True Resurrection).
 */
export const SpellRevivePartSchema = z
  .strictObject({
    ...partLabel,
    ...partCount,
    kind: z.literal('revive'),
    mode: z.enum(['stabilize', 'revive']),
    hp: z.union([z.int().min(1), z.literal('full')]).optional(),
    diedWithin: TextSchema.optional(),
    penalty: z.int().min(1).max(10).optional(),
    endConditions: z.array(ConditionSchema).default([]),
    endAfflictions: z.literal(true).optional(),
  })
  .refine((p) => (p.mode === 'revive') === (p.hp !== undefined), { message: 'hp só (e sempre) no revive' })
  .refine((p) => p.mode === 'revive' || (p.penalty === undefined && p.diedWithin === undefined && p.endAfflictions === undefined && p.endConditions.length === 0), {
    message: 'estabilizar não tem prazo, penalidade nem condições',
  });

/**
 * Um ataque com a arma usada ao conjurar (True Strike; nota 0143): com o
 * atributo de conjuração no lugar de FOR ou DES, o dano no tipo da arma ou
 * em `damageType`, à escolha, e o dano extra de `damageType` a partir de um
 * nível de personagem (vale o último que se aplica).
 */
export const SpellWeaponAttackPartSchema = z.strictObject({
  ...partLabel,
  ...partCount,
  kind: z.literal('weapon_attack'),
  damageType: DamageTypeSchema,
  extra: z.array(z.strictObject({ level: z.int().min(1).max(20), dice: DiceSchema })).default([]),
});

/** `#rrggbb`. The content editor shows a color picker for this pattern. */
export const HEX_COLOR_PATTERN = /^#[0-9a-fA-F]{6}$/;

/** Declarative, bounded effects: no script, executable expression or URL.
 * Defaults retain the existing silvery mist for older spell definitions. */
export const TeleportAnimationPresetSchema = z.enum(['mist','flash','rings','none']);
export const TeleportAnimationSchema = z.strictObject({
  departure: TeleportAnimationPresetSchema,
  arrival: TeleportAnimationPresetSchema,
  color: z.int().min(0).max(0xffffff).optional(),
  durationMs: z.int().min(150).max(2000).optional(),
});
export type TeleportAnimation = z.infer<typeof TeleportAnimationSchema>;

/** Shared catalog and resolved-wire contract. All movement is Host validated.
 * Timing is explicit for compound or lasting spells; no spell ID dispatch. */
export const teleportPartFields = {
  count: z.never().optional(),
  kind: z.literal('teleport'),
  subject: z.literal('self'),
  distanceFeet: z.int().positive().max(10000),
  requiresSight: z.boolean(),
  requiresUnoccupiedSpace: z.literal(true),
  timing: z.enum(['cast','manual']).optional(),
  animation: TeleportAnimationSchema.optional(),
};
export const SpellTeleportPartSchema = z.strictObject({
  ...partLabel,
  ...teleportPartFields,
  distancePerSlotFeet: z.int().positive().max(10000).optional(),
});

export const SpellPartSchema = z.discriminatedUnion('kind', [
  SpellTeleportPartSchema,
  SpellAttackPartSchema,
  SpellSavePartSchema,
  SpellDamagePartSchema,
  SpellHealPartSchema,
  SpellConditionPartSchema,
  SpellBuffPartSchema,
  SpellRevivePartSchema,
  SpellCurePartSchema,
  SpellWeaponAttackPartSchema,
]);
export type SpellPart = z.infer<typeof SpellPartSchema>;

/**
 * How the spell looks on the map (note 0278). Only appearance: nothing here
 * changes a rule or a roll. What is left out follows the damage and the shape
 * of the spell, as in the spells that declare nothing.
 */
export const SpellAnimationSchema = z.strictObject({
  /** What crosses the map. `missiles`: one per target, on separate curves. `impact_only`: only where it lands. */
  motion: z.enum(['projectile', 'missiles', 'arrow_shot', 'blade', 'impact_only', 'no_animation']).optional(),
  /** Looks like damage of this type, whatever the real one is. */
  look: DamageTypeSchema.optional(),
  color: z.string().regex(HEX_COLOR_PATTERN, 'cor no formato #rrggbb').optional(),
});
export type SpellAnimation = z.infer<typeof SpellAnimationSchema>;

export const InterceptionElementSchema = z.enum(['acid', 'cold', 'fire', 'lightning', 'thunder']);
export const InterceptionDieSchema = z.enum(['1d4', '1d6', '1d8', '1d10', '1d12']);
export const InterceptionElementsSchema = z.array(InterceptionElementSchema).min(1).max(5)
  .refine(types => new Set(types).size === types.length);
const InterceptionSchema = z.strictObject({
  kind: z.literal('damage_interception'), damageTypes: InterceptionElementsSchema, die: InterceptionDieSchema,
});

/** Material físico explícito do catálogo. Preço mínimo do lote, não moeda
 * gasta na conjuração; o texto da magia continua sendo a referência. */
export const SpellMaterialRequirementSchema = z.strictObject({
  itemId: IdSchema,
  quantity: z.int().min(1).max(9999).default(1),
  costGp: z.number().min(0).max(1000000).multipleOf(0.01).default(0),
  consumed: z.boolean().default(false),
});
export type SpellMaterialRequirement = z.infer<typeof SpellMaterialRequirementSchema>;

/** Exact numeric range in feet, without a condition or alternative target.
 * The SRD and Studio use different spellings of the same native unit. */
export function exactSpellRangeFeet(value: string): number | undefined {
  const match = /^(\d+(?:\.\d+)?)\s*(?:feet|foot|ft)$/i.exec(value.trim());
  const amount = match ? Number(match[1]) : undefined;
  return amount !== undefined && Number.isFinite(amount) && amount > 0 && amount <= Number.MAX_SAFE_INTEGER ? amount : undefined;
}

/** Estrutura legada para abrir campanhas e bibliotecas já existentes sem perda de dados. */
export const StoredSpellSchema = z
  .strictObject({
    id: IdSchema,
    name: TextSchema,
    /** 0 = truque. */
    level: z.int().min(0).max(9),
    school: SpellSchoolSchema,
    castingTime: TextSchema,
    range: TextSchema,
    components: z.strictObject({
      verbal: z.boolean(),
      somatic: z.boolean(),
      material: z.string().min(1).optional(),
    }),
    /** Somente componentes explicitamente vinculados ao estoque são automáticos. */
    materialRequirements: z.array(SpellMaterialRequirementSchema).max(8).optional(),
    duration: TextSchema,
    concentration: z.boolean().default(false),
    ritual: z.boolean().default(false),
    /** Classes cuja lista inclui a magia. */
    classes: z.array(IdSchema).default([]),
    description: TextSchema,
    chatDescription: z.string().max(2000).optional(),
    /**
     * Melhoria do truque nos níveis 5, 11 e 17 do personagem: `damage`
     * multiplica os dados de dano (1d10, 2d10, 3d10, 4d10) e `count`, os
     * ataques (Eldritch Blast).
     */
    cantripUpgrade: z.enum(['damage', 'count']).optional(),
    /** Sem método explícito, Counterspell mantém a salvaguarda das regras de 2024. */
    reaction: z.discriminatedUnion('kind', [
      z.strictObject({ kind: z.literal('counterspell'), method: z.literal('ability_check').optional() }),
      z.strictObject({ kind: z.literal('damage_retaliation'), rangeFeet: z.int().min(1).max(120) }),
      InterceptionSchema,
      z.strictObject({ kind: z.literal('successful_roll_interrupt') }),
    ]).optional(),
    /** Partes da resolução, na ordem do texto; vazia nas magias só de texto. */
    resolution: z.array(SpellPartSchema).default([]),
    /** A área de efeito (nota 0098), para o gabarito no mapa. */
    area: AreaSchema.optional(),
    /** A aparência no mapa, só visual (nota 0278). */
    animation: SpellAnimationSchema.optional(),
    /** As criaturas que a magia cria (Find Familiar, Animate Dead; nota 0119). */
    summon: SummonSchema.optional(),
    /** A forma que a magia dá (Shapechange; nota 0121). */
    shape: ShapeSchema.optional(),
  })
  .superRefine((spell, ctx) => {
    if (spell.materialRequirements?.length && !spell.components.material)
      ctx.addIssue({ code: 'custom', path: ['materialRequirements'], message: 'Suprimentos exigem componente material' });
    if (spell.materialRequirements && new Set(spell.materialRequirements.map(row => row.itemId)).size !== spell.materialRequirements.length)
      ctx.addIssue({ code: 'custom', path: ['materialRequirements'], message: 'Suprimento de magia repetido' });

    if (spell.reaction?.kind === 'successful_roll_interrupt' && (!isReactionCastingTime(spell.castingTime) ||
        spell.level !== 1 || exactSpellRangeFeet(spell.range) !== 60 || spell.duration !== 'Instantaneous' || spell.concentration ||
        spell.ritual || spell.resolution.length || spell.area || spell.summon || spell.shape || spell.cantripUpgrade)) {
      ctx.addIssue({ code: 'custom', message: 'Interrupção de sucesso requer reação instantânea de 1º círculo a 60 ft, sem partes adicionais' });
    }
    if (spell.reaction?.kind === 'counterspell' && (!isReactionCastingTime(spell.castingTime) || spell.level !== 3 || (spell.reaction.method === 'ability_check' && (exactSpellRangeFeet(spell.range) !== 60 || spell.cantripUpgrade)) || spell.duration !== 'Instantaneous' || spell.concentration || spell.ritual || spell.resolution.length || spell.area || spell.summon || spell.shape)) {
      ctx.addIssue({ code: 'custom', message: 'Counterspell requer conjuração de reação instantânea de 3º círculo, sem partes adicionais' });
    }
    if (spell.reaction?.kind === 'damage_interception' && (!isReactionCastingTime(spell.castingTime) ||
        spell.level !== 1 || spell.range !== 'Self' || spell.duration !== '1 round' || spell.concentration ||
        spell.ritual || spell.resolution.length || spell.area || spell.summon || spell.shape)) {
      ctx.addIssue({ code: 'custom', message: 'Interceptação requer reação pessoal de 1º círculo por uma rodada, sem partes adicionais' });
    }
    if (spell.reaction?.kind === 'damage_retaliation') {
      const [part] = spell.resolution;
      if (!isReactionCastingTime(spell.castingTime) || spell.level === 0 || spell.duration !== 'Instantaneous' ||
          spell.concentration || spell.ritual || spell.area || spell.summon || spell.shape || spell.resolution.length !== 1 ||
          part?.kind !== 'save' || part.damage.length === 0 || (part.count && (part.count.base !== 1 || part.count.perSlot !== undefined)) ||
          part.options.length || part.conditionChoice || part.repeat || part.zone) {
        ctx.addIssue({ code: 'custom', message: 'Retaliação requer uma salvaguarda instantânea de dano, contra uma criatura' });
      }
    }
    if (spell.cantripUpgrade && spell.level !== 0) ctx.addIssue({ code: 'custom', message: 'melhoria de truque numa magia de círculo' });
    if (spell.level === 0 && spell.resolution.some((p) => ('damage' in p && p.damage.some((d) => d.perSlot)) || p.count?.perSlot)) {
      ctx.addIssue({ code: 'custom', message: 'truque não escala por círculo' });
    }
    if (spell.resolution.filter((p) => !p.label).length > 1) ctx.addIssue({ code: 'custom', message: 'mais de uma parte sem nome' });
    for (const p of spell.resolution) {
      if (p.kind === 'teleport' && p.distancePerSlotFeet !== undefined &&
        (spell.level === 0 || p.distanceFeet + (9-spell.level)*p.distancePerSlotFeet > 10000)) {
        ctx.addIssue({code:'custom',message:'alcance escalado de teleporte inválido'});
      }
      if (p.kind === 'save' && p.conditionChoice && p.onFailConditions.length < 2) ctx.addIssue({ code: 'custom', message: 'escolha de condição com menos de duas' });
      if (p.kind === 'heal' && p.healing === 'full' && p.temporary) ctx.addIssue({ code: 'custom', message: 'PV temporários não podem ser "todos"' });
      if (p.kind === 'buff' && p.effects.length === 0 && p.options.length === 0) ctx.addIssue({ code: 'custom', message: 'bônus de magia sem efeito' });
      if ((p.kind === 'buff' || p.kind === 'save') && p.options.length === 1) ctx.addIssue({ code: 'custom', message: 'escolha com uma opção só' });
      const conditions = p.kind === 'attack' ? p.onHitConditions : p.kind === 'save' ? p.onFailConditions : p.kind === 'condition' ? p.conditions : [];
      if ('conditionsEnd' in p && p.conditionsEnd && conditions.length === 0) ctx.addIssue({ code: 'custom', message: 'duração de condição numa parte sem condição' });
    }
  });
/** Validação de novas definições, sem impedir a recuperação/edição de conteúdo legado. */
export const SpellSchema = StoredSpellSchema.superRefine((spell, ctx) => {
  for (const [index, p] of spell.resolution.entries()) {
    const maximum = ((p.count?.base ?? 1) + (p.count?.perSlot ?? 0) * (spell.level === 0 ? 0 : 9 - spell.level)) *
      (spell.level === 0 && spell.cantripUpgrade === 'count' ? 4 : 1);
    if (maximum > MAX_SPELL_TARGETS || (p.count?.perSlot ?? 0) > MAX_SPELL_TARGETS) {
      ctx.addIssue({ code: 'custom', path: ['resolution', index, 'count'], message: 'Quantidade escalada excede o limite de 20 alvos/aplicações' });
    }
  }
});
export type Spell = z.infer<typeof SpellSchema>;

/** Native imports use "1 reaction (...)" while the SRD uses "Reaction, ...". */
export function isReactionCastingTime(value: string): boolean {
  return /^(?:1\s+)?reaction\b/i.test(value.trim());
}

export type SpellReactionProfile = NonNullable<Spell['reaction']> | { kind: 'shield'; negates: readonly string[] };

/** Catalog capabilities, never inferred from a spell's display name. Canonical
 * Counterspell remains compatible with older SRD packs. */
export function spellReactionProfile(spell: Pick<Spell, 'id' | 'castingTime' | 'reaction' | 'resolution'>): SpellReactionProfile | undefined {
  if (!isReactionCastingTime(spell.castingTime)) return undefined;
  if (spell.reaction?.kind === 'counterspell') return spell.reaction;
  if (spell.id === 'counterspell') return { kind: 'counterspell' };
  if (spell.reaction) return spell.reaction;
  if (spell.id === 'hellish_rebuke' && spell.resolution.length === 1 && spell.resolution[0]?.kind === 'save') return { kind: 'damage_retaliation', rangeFeet: 60 };
  const defense = spell.resolution.find(p => p.kind === 'buff' && p.reaction?.recheckAttack === true);
  return defense?.kind === 'buff' && defense.reaction ? { kind: 'shield', negates: defense.reaction.negates } : undefined;
}
