import { z } from 'zod';
import { IdSchema, TextSchema } from './common';
import { SpellBlockSchema } from './spell-block';

/**
 * Invocar criaturas (nota 0119): a magia, o item ou a característica cria
 * tokens a partir de blocos do compêndio, que quem invoca põe no mapa e
 * controla. O que não cabe aqui (o tipo da criatura do Find Familiar, a
 * tabela da Efreeti Bottle, as recargas em dias) fica no texto, para a mesa.
 */

/**
 * Uma criatura que a invocação pode criar: o bloco e quantas no círculo
 * `minSlot` (ou no da magia, ou num item), com `perSlot` a mais por círculo
 * acima. `minSlot`: só a partir desse círculo (os Ghasts do Create Undead).
 */
export const SummonOptionSchema = z.strictObject({
  monsterId: IdSchema,
  count: z.int().min(1).max(20),
  perSlot: z.int().min(1).max(5).optional(),
  minSlot: z.int().min(1).max(9).optional(),
});
export type SummonOption = z.infer<typeof SummonOptionSchema>;

export const SummonSchema = z
  .strictObject({
    /** As criaturas à escolha. Quem invoca escolhe a de cada uma; somadas, não passam da menor quantidade das escolhidas. */
    options: z.array(SummonOptionSchema).max(40).default([]),
    /** O bloco dentro da magia (nota 0126), no lugar das opções do compêndio. */
    block: SpellBlockSchema.optional(),
    /** O Host sorteia a criatura entre as opções (Bag of Tricks): uma por uso. */
    random: z.literal(true).optional(),
    /** Até onde a criatura aparece, em pés, a partir de quem invoca. */
    range: z.int().min(5).max(1000),
    /** `after`: age logo depois de quem invocou, na mesma iniciativa; `own`: rola a sua. */
    initiative: z.enum(['after', 'own']),
    /** Some a 0 PV (em vez de ficar caída como um monstro morto). */
    vanish: z.literal(true).optional(),
    /** Termina com a Concentração de quem invocou (Ring of Djinni Summoning); numa magia, vale a Concentração da magia. */
    concentration: z.literal(true).optional(),
    /** Uma de cada vez: invocar de novo troca a anterior (Find Familiar). */
    unique: z.literal(true).optional(),
    /** Duração para a mesa acompanhar ("1 hora"); o mestre ou o dono encerra. */
    duration: TextSchema.optional(),
    /** Sai quando quem invocou morre ou sai da mesa (as árvores do Treant; nota 0120). */
    withSummoner: z.literal(true).optional(),
    /** No máximo tantas desta fonte de quem invocou ao mesmo tempo (os sete Specters do Wraith; nota 0120). */
    maxActive: z.int().min(1).max(20).optional(),
    /** Ressalva do bloco (a árvore do Treant: INT e CAR 1, não fala, sem a ação). */
    note: TextSchema.optional(),
  })
  .superRefine((s, ctx) => {
    if ((s.options.length > 0) === (s.block !== undefined)) ctx.addIssue({ code: 'custom', path: ['options'], message: 'opções do compêndio ou o bloco da magia, um dos dois' });
    if (new Set(s.options.map((o) => o.monsterId)).size !== s.options.length) ctx.addIssue({ code: 'custom', path: ['options'], message: 'criatura repetida' });
    if (s.random && s.options.some((o) => o.count !== 1 || o.perSlot !== undefined || o.minSlot !== undefined)) ctx.addIssue({ code: 'custom', path: ['random'], message: 'sorteio só com uma criatura por opção' });
  });
export type Summon = z.infer<typeof SummonSchema>;
