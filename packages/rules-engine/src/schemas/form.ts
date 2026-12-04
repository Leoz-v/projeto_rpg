import { z } from 'zod';
import { AbilitySchema, CreatureTypeSchema, SizeSchema } from './common';

/**
 * Magia que troca a forma (notas 0121 e 0124): quem muda (`self`: quem
 * conjura; `other`: uma criatura escolhida, que pode ser quem conjura), que
 * criaturas servem (os tipos, os excluídos, o tamanho máximo e o Nível de
 * Desafio máximo: um número, o nível de quem conjura ou o do alvo) e o que a
 * criatura guarda: INT, SAB e CAR (`keepMental`) e a conjuração (`spells`).
 * PV temporários iguais aos PV da primeira forma de cada alvo.
 */
export const ShapeSchema = z.strictObject({
  target: z.enum(['self', 'other']),
  types: z.array(CreatureTypeSchema).min(1).optional(),
  excludeTypes: z.array(CreatureTypeSchema).min(1).optional(),
  maxSize: SizeSchema.optional(),
  maxCr: z.union([z.number().min(0).max(30), z.enum(['level', 'target'])]),
  keepMental: z.boolean(),
  spells: z.literal(true).optional(),
  /** O alvo que não quer mudar faz esta salvaguarda (Polymorph, True Polymorph). */
  save: AbilitySchema.optional(),
  /** Vários alvos na mesma conjuração (Animal Shapes); sem isso, um só. */
  many: z.literal(true).optional(),
  /** Trocar de forma enquanto a magia dura (Shapechange, Animal Shapes); sem isso, a forma escolhida fica. */
  reshape: z.literal(true).optional(),
  /** A forma acaba quando o alvo fica sem PV temporários (Polymorph). */
  endsWithoutTempHp: z.literal(true).optional(),
  /** O alvo encerra a forma quando quiser (Animal Shapes); sem isso, num alvo que não conjurou, só o fim da magia. */
  targetEnds: z.literal(true).optional(),
  /** O alvo assume também o tipo de criatura da forma (True Polymorph); sem isso, guarda o próprio. */
  takesType: z.literal(true).optional(),
});
export type Shape = z.infer<typeof ShapeSchema>;
