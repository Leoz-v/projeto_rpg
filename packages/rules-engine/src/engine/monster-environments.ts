import suggested from '../content/monster-environments.json';
import { type Environment, EnvironmentSchema } from '../schemas/random-table';

/**
 * Onde cada criatura do SRD costuma aparecer (nota 0327). O SRD não traz essa
 * informação: é uma sugestão nossa, e o mestre a muda na campanha.
 */
export const SUGGESTED_ENVIRONMENTS: ReadonlyMap<string, readonly Environment[]> = new Map(
  Object.entries(suggested).map(([id, environments]) => [id, environments.map((each) => EnvironmentSchema.parse(each))]),
);
