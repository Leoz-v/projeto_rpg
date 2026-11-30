import { z } from 'zod';
import { FeetSchema } from './common';

/**
 * Área de efeito (nota 0098; SRD 5.2.1, "Areas of Effect"): a forma e o
 * tamanho em pés. Cone, Linha e Emanação partem de quem conjura (ou do
 * monstro); Esfera e Cilindro ficam centrados num ponto; o Cubo fica num
 * ponto ou parte de quem conjura (`origin: "self"`, Thunderwave). `count`:
 * mais de uma área (as quatro esferas do Meteor Swarm).
 */
const Feet = FeetSchema.positive();
const count = { count: z.int().min(2).max(10).optional() };
export const AreaSchema = z.discriminatedUnion('shape', [
  z.strictObject({ shape: z.literal('sphere'), radius: Feet, ...count }),
  z.strictObject({ shape: z.literal('cylinder'), radius: Feet, height: Feet, ...count }),
  z.strictObject({ shape: z.literal('cone'), length: Feet }),
  z.strictObject({ shape: z.literal('line'), length: Feet, width: Feet }),
  z.strictObject({ shape: z.literal('cube'), size: Feet, origin: z.enum(['point', 'self']), ...count }),
  z.strictObject({ shape: z.literal('emanation'), radius: Feet }),
]);
export type Area = z.infer<typeof AreaSchema>;
