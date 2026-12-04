import { z } from 'zod';

/**
 * O orçamento de XP dos encontros de combate (SRD 5.2.1, p. 202; nota 0129):
 * o XP por personagem em cada dificuldade, pelo nível dele.
 */
export const EncounterBudgetSchema = z.strictObject({
  xpBudget: z
    .array(z.strictObject({ level: z.int().min(1).max(20), low: z.int().positive(), moderate: z.int().positive(), high: z.int().positive() }))
    .length(20)
    .refine((rows) => rows.every((r, i) => r.level === i + 1), { message: 'um nível por linha, de 1 a 20' }),
});
export type EncounterBudget = z.infer<typeof EncounterBudgetSchema>;
