import { z } from 'zod';
import { AbilitySchema, ConditionSchema, CreatureTypeSchema, DamageSchema, DamageTypeSchema, DiceSchema, EffectDiceSchema, IdSchema, SizeSchema, TextSchema } from './common';
import { AreaSchema } from './area';
import { EffectSchema } from './effect';

/**
 * Usar um item consumível (nota 0074): o que acontece com os alvos, em
 * partes que o Host resolve na ordem. O que não cabe aqui fica no texto do
 * item, que vai para o chat.
 */

/** CD fixa do item, ou 8 + modificador + bônus de proficiência de quem usa (Acid, Holy Water). */
export const ItemDcSchema = z.union([z.int().min(1).max(40), z.strictObject({ ability: AbilitySchema })]);

/** Uma linha de tabela rolada (Wand of Wonder; nota 0147), com a sub-rolagem da linha (o d10 das magias). */
const TableRowSchema = z.strictObject({ min: z.int().min(1).max(100), max: z.int().min(1).max(100), text: z.string().min(1).max(600) });
export const ItemTableRowSchema = TableRowSchema.extend({ sub: z.strictObject({ dice: DiceSchema, rows: z.array(TableRowSchema).min(2).max(20) }).optional() });

export const ItemUsePartSchema = z.discriminatedUnion('kind', [
  /** Cura, ou PV temporários, rolados pelo Host e aplicados direto. */
  z.strictObject({ kind: z.literal('heal'), dice: EffectDiceSchema, temporary: z.literal(true).optional() }),
  /** Condições que terminam, e a Exaustão (Elixir of Health, Potion of Vitality). */
  z.strictObject({ kind: z.literal('restore'), conditions: z.array(ConditionSchema.exclude(['exhaustion'])).default([]), exhaustion: z.literal(true).optional() }),
  /** Condição sem salvaguarda (Potion of Invisibility). */
  z.strictObject({ kind: z.literal('condition'), conditions: z.array(ConditionSchema.exclude(['exhaustion'])).min(1) }),
  /** Efeitos do catálogo, ou um conjunto à escolha de quem usa (Potion of Resistance). */
  z.strictObject({
    kind: z.literal('buff'),
    effects: z.array(EffectSchema).default([]),
    options: z.array(z.strictObject({ label: TextSchema, effects: z.array(EffectSchema).min(1) })).default([]),
    /**
     * Os efeitos vão numa arma do alvo, escolhida no uso (Oil of Sharpness;
     * nota 0116): corpo a corpo, não mágica e destes tipos de dano.
     */
    weapon: z
      .strictObject({
        nonmagical: z.literal(true).optional(),
        damageTypes: z.array(DamageTypeSchema).min(1).optional(),
        /** Também uma arma à distância (o veneno na munição; nota 0127). */
        ranged: z.literal(true).optional(),
      })
      .optional(),
  }),
  /**
   * Uma jogada de ataque de quem usa contra o alvo (nota 0117): o bônus é
   * fixo (`bonus`, o do item: Ring of the Ram +7) ou a soma de `bonusFrom`
   * (Iron Bands: DES + proficiência). No acerto, o dano (vezes as cargas
   * gastas, com `perCharge`) vira proposta e as condições entram direto;
   * `maxSize`: só em alvos desse tamanho ou menores.
   */
  z
    .strictObject({
      kind: z.literal('attack'),
      range: z.enum(['melee', 'ranged']),
      spell: z.literal(true).optional(),
      bonus: z.int().min(-5).max(20).optional(),
      bonusFrom: z.array(z.union([z.strictObject({ ability: AbilitySchema }), z.strictObject({ proficiency: z.literal(1) })])).min(1).optional(),
      damage: z.array(DamageSchema).default([]),
      perCharge: z.literal(true).optional(),
      onHitConditions: z.array(ConditionSchema.exclude(['exhaustion'])).default([]),
      maxSize: SizeSchema.optional(),
    })
    .refine((p) => (p.bonus === undefined) !== (p.bonusFrom === undefined), { message: 'bonus ou bonusFrom' }),
  /**
   * Efeitos para sempre na ficha de quem usa (Manuals e Tomes; nota 0147):
   * um ajuste permanente no personagem, e o item perde a magia (sai do
   * inventário). Só com quem usa como alvo.
   */
  z.strictObject({ kind: z.literal('permanent'), effects: z.array(EffectSchema).min(1) }),
  /** Rola na tabela e mostra a linha no chat (Wand of Wonder; nota 0147); o que ela faz fica com a mesa. */
  z.strictObject({ kind: z.literal('table'), dice: DiceSchema, rows: z.array(ItemTableRowSchema).min(2).max(40) }),
  /** Recupera o maior espaço de magia gasto até `maxLevel` (Pearl of Power; nota 0116). */
  z.strictObject({ kind: z.literal('recover_slot'), maxLevel: z.int().min(1).max(9) }),
  /** Dano sem salvaguarda: proposta para o mestre. */
  z.strictObject({ kind: z.literal('damage'), damage: z.array(DamageSchema).min(1) }),
  /** Salvaguarda dos alvos: o dano vira proposta, as condições entram direto na falha. */
  z.strictObject({
    kind: z.literal('save'),
    ability: AbilitySchema,
    dc: ItemDcSchema,
    damage: z.array(DamageSchema).default([]),
    onSuccess: z.enum(['half', 'none']).default('none'),
    onFailConditions: z.array(ConditionSchema.exclude(['exhaustion'])).default([]),
    /** Só afeta estes tipos (Holy Water: Fiend e Undead). */
    onlyTypes: z.array(CreatureTypeSchema).min(1).optional(),
    /** Estes tipos passam sem rolar (Dust of Sneezing and Choking). */
    exceptTypes: z.array(CreatureTypeSchema).min(1).optional(),
    /** Estes tipos rolam com Desvantagem (a fenda dos talismãs; nota 0147). */
    disadvantageTypes: z.array(CreatureTypeSchema).min(1).optional(),
    /** Na falha, o alvo é destruído (cai a 0 PV, morto). */
    onFailDestroyed: z.literal(true).optional(),
    /** O dano só de quem passa (a fenda: 4d6 Psíquico), proposto ao mestre. */
    successDamage: z.array(DamageSchema).min(1).optional(),
  }),
]);
export type ItemUsePart = z.infer<typeof ItemUsePartSchema>;
export type ItemTableRow = z.infer<typeof ItemTableRowSchema>;

export const ItemUseSchema = z.strictObject({
  /** Quantos alvos: um (poção, frasco arremessado) ou quantos a mesa marcar (área). */
  targets: z.enum(['one', 'many']).default('one'),
  /** Duração para a mesa acompanhar ("1 hora"). */
  duration: TextSchema.optional(),
  parts: z.array(ItemUsePartSchema).min(1).max(5),
  /** A área de efeito (o Cone do Horn of Blasting; nota 0102), para o gabarito no mapa. */
  area: AreaSchema.optional(),
  /** Cargas do item gastas a cada uso (Mace of Terror; nota 0102). */
  charges: z.int().min(1).max(10).optional(),
  /** Quem usa escolhe gastar de `charges` até esta quantidade (Ring of the Ram: 1 a 3; nota 0117). */
  maxCharges: z.int().min(2).max(10).optional(),
});
export type ItemUse = z.infer<typeof ItemUseSchema>;

/** Custos adicionais, sempre retirados das reservas nativas de quem usa. */
export const ItemActivityCostSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('material'), itemId: IdSchema, quantity: z.int().min(1).max(99) }),
  z.strictObject({ kind: z.literal('spell_slot'), level: z.int().min(1).max(9), quantity: z.int().min(1).max(10) }),
  z.strictObject({ kind: z.literal('pact_slot'), quantity: z.int().min(1).max(10) }),
  z.strictObject({ kind: z.literal('resource'), resourceId: IdSchema, amount: z.int().min(1).max(20) }),
]);
export type ItemActivityCost = z.infer<typeof ItemActivityCostSchema>;
const activityCostKey = (cost: ItemActivityCost): string => cost.kind === 'material' ? 'item:' + cost.itemId
  : cost.kind === 'resource' ? 'resource:' + cost.resourceId : cost.kind === 'spell_slot' ? 'slot:' + String(cost.level) : 'pact';
export const ItemActivityCostsSchema = z.array(ItemActivityCostSchema).max(8)
  .refine(costs => new Set(costs.map(activityCostKey)).size === costs.length, { message: 'Reserva repetida; combine os custos' });

export const ItemActivityUsesSchema = z.strictObject({
  max: z.int().min(1).max(1000),
  recovery: z.enum(['short_rest', 'long_rest', 'dawn', 'manual']),
  /** Ausente: recupera todos os usos. */
  amount: z.int().min(1).max(1000).optional(),
}).refine(rule => rule.amount === undefined || rule.amount <= rule.max, { message: 'A recuperação não pode exceder o máximo' });
export type ItemActivityUses = z.infer<typeof ItemActivityUsesSchema>;

/** Uma atividade selecionável de uso, resolvida pelo mesmo motor dos itens.
 * O tempo é informação da ação; a mesa não automatiza economia de ações aqui. */
export const ItemActivitySchema = z.strictObject({
  id: IdSchema,
  name: TextSchema,
  activation: z.enum(['carried', 'equipped', 'attuned']).default('carried'),
  time: z.enum(['action', 'bonus', 'reaction', 'minute', 'hour', 'special']).optional(),
  quantity: z.int().min(0).max(99).default(0),
  costs: ItemActivityCostsSchema.optional(),
  uses: ItemActivityUsesSchema.optional(),
  use: ItemUseSchema,
}).superRefine((activity, ctx) => {
  if (activity.uses && activity.quantity > 0) ctx.addIssue({ code: 'custom', path: ['quantity'], message: 'Usos independentes pertencem a uma cópia reutilizável' });
  if (activity.quantity > 0 && activity.use.charges !== undefined) ctx.addIssue({ code: 'custom', path: ['quantity'], message: 'Escolha consumo de unidades ou de cargas' });
  if (activity.use.maxCharges !== undefined && (activity.use.charges === undefined || activity.use.maxCharges < activity.use.charges)) ctx.addIssue({ code: 'custom', path: ['use','maxCharges'], message: 'Custo máximo exige custo mínimo válido' });
  if (activity.use.parts.some(part => part.kind === 'permanent' || part.kind === 'buff')) ctx.addIssue({ code: 'custom', path: ['use','parts'], message: 'Efeitos permanentes ou bônus temporários usam os perfis nativos existentes' });
  if (activity.use.parts.filter(part => part.kind === 'table').length > 1) ctx.addIssue({ code: 'custom', path: ['use','parts'], message: 'Apenas uma tabela por atividade' });
  if (activity.use.parts.filter(part => part.kind === 'recover_slot').length > 1) ctx.addIssue({ code: 'custom', path: ['use','parts'], message: 'Apenas uma recuperação de espaço por atividade' });
});
export type ItemActivity = z.infer<typeof ItemActivitySchema>;
export const ItemActivitiesSchema = z.array(ItemActivitySchema).max(20)
  .refine(rows => new Set(rows.map(row => row.id)).size === rows.length, { message: 'Identificador de atividade repetido' })
  .refine(rows => !rows.some(row => row.uses !== undefined) || rows.every(row => row.quantity <= 1), { message: 'Uma cópia com usos independentes não permite consumo de múltiplas unidades' });
