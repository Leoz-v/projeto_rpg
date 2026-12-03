import { z } from 'zod';
import { CreatureTypeSchema, SizeSchema } from './common';

/**
 * Magia que troca a forma (nota 0121): quem muda (`self`: quem conjura;
 * `other`: um alvo), que criaturas servem (os tipos, os excluídos, o tamanho
 * máximo e o Nível de Desafio máximo: um número, o nível de quem conjura ou o
 * do alvo) e o que a criatura guarda: INT, SAB e CAR (`keepMental`) e a
 * conjuração (`spells`). PV temporários iguais aos PV da primeira forma.
 */
export const ShapeSchema = z.strictObject({
  target: z.enum(['self', 'other']),
  types: z.array(CreatureTypeSchema).min(1).optional(),
  excludeTypes: z.array(CreatureTypeSchema).min(1).optional(),
  maxSize: SizeSchema.optional(),
  maxCr: z.union([z.number().min(0).max(30), z.enum(['level', 'target'])]),
  keepMental: z.boolean(),
  spells: z.literal(true).optional(),
});
export type Shape = z.infer<typeof ShapeSchema>;
