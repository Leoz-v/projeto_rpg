import { z } from 'zod';
import { DiceSchema, IdSchema, SkillSchema, TextSchema } from './common';

const NameSchema = z.string().min(1).max(100);

/**
 * Viagem (SRD 5.2.1, pp. 12 e 192; nota 0134): os ritmos, com a distância e o
 * efeito nos testes, e os terrenos, com o ritmo máximo, a distância do
 * encontro e as CDs de forragear, navegar e buscar.
 */

export const TravelPaceSchema = z.enum(['fast', 'normal', 'slow']);
export type TravelPace = z.infer<typeof TravelPaceSchema>;

export const TravelDataSchema = z.strictObject({
  paces: z
    .array(
      z.strictObject({
        pace: TravelPaceSchema,
        perMinuteFeet: z.int().positive(),
        perHourMiles: z.int().positive(),
        perDayMiles: z.int().positive(),
        advantage: z.array(SkillSchema),
        disadvantage: z.array(SkillSchema),
      }),
    )
    .length(3),
  terrains: z
    .array(
      z.strictObject({
        id: IdSchema,
        name: NameSchema,
        /** `special`: na água, a distância é a do navio. */
        maxPace: z.enum(['fast', 'normal', 'slow', 'special']),
        /** Ártico: o ritmo Rápido só com equipamento (esquis). */
        fastNeedsEquipment: z.literal(true).optional(),
        /** A distância do encontro, em dados vezes 10 ft. */
        encounterDistance: DiceSchema,
        foragingDc: z.int().min(1).max(40),
        navigationDc: z.int().min(1).max(40),
        searchDc: z.int().min(1).max(40),
      }),
    )
    .min(1),
  description: TextSchema,
  toolbox: TextSchema,
});
export type TravelData = z.infer<typeof TravelDataSchema>;
export type TravelTerrain = TravelData['terrains'][number];

/** Como o grupo viaja: no ritmo (a pé, montado ou em veículo de terra), no deslocamento especial ou num navio. */
export const TravelModeSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('pace'), pace: TravelPaceSchema }),
  /** Deslocamento especial (Wind Walk, Carpet of Flying): o Speed em ft. */
  z.strictObject({ kind: z.literal('speed'), pace: TravelPaceSchema, speed: z.int().min(1).max(1000) }),
  /** Navio: a velocidade do equipamento, sem ritmo. */
  z.strictObject({ kind: z.literal('vessel'), itemId: IdSchema, name: NameSchema, mph: z.number().positive().max(100) }),
]);
export type TravelMode = z.infer<typeof TravelModeSchema>;

/** O que o mestre escolhe para a etapa da viagem. */
export const TravelSetupSchema = z.strictObject({
  terrainId: IdSchema,
  mode: TravelModeSchema,
  /** Estrada boa: o ritmo máximo sobe um passo. */
  road: z.boolean(),
  /** Voando (ou ignorando o Terreno Difícil): Rápido em qualquer terreno. */
  flying: z.boolean(),
  /** Alguém com o Deslocamento na metade ou menos: só Lento. */
  slower: z.boolean(),
  /** Equipamento para o Rápido no Ártico (esquis). */
  gear: z.boolean(),
  /** Grande altitude: cada hora conta como 2 para a viagem estendida. */
  highAltitude: z.boolean(),
});
export type TravelSetup = z.infer<typeof TravelSetupSchema>;

/** O modo escolhido na tela: o navio só pelo id do equipamento (o Host põe o nome e a velocidade). */
export const TravelModeChoiceSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('pace'), pace: TravelPaceSchema }),
  z.strictObject({ kind: z.literal('speed'), pace: TravelPaceSchema, speed: z.int().min(1).max(1000) }),
  z.strictObject({ kind: z.literal('vessel'), itemId: IdSchema }),
]);
export type TravelModeChoice = z.infer<typeof TravelModeChoiceSchema>;
