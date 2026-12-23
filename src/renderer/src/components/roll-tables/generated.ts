import type { ChatEntry, EncounterRequest } from '../../../../shared/protocol';
import { CREATURE_TYPES } from '../../tidy/quadrone/sheets/item/activity-special-configuration';
import { crLabel } from '../sheet-labels';
import { ENVIRONMENT_LABEL } from './draft';

export type GeneratedEntry = Extract<ChatEntry, { kind: 'encounter_generated' }>;
export const DIFFICULTY_NAME = { low: 'baixa', moderate: 'moderada', high: 'alta' } as const;

/** "Dificuldade alta · Floresta · Besta · ND 1 a 4". */
export function requestLabel({ difficulty, environment, creatureType, minCr, maxCr }: EncounterRequest): string {
  const cr = minCr !== undefined && maxCr !== undefined ? `ND ${crLabel(minCr)} a ${crLabel(maxCr)}` : minCr !== undefined ? `ND ${crLabel(minCr)} ou mais` : maxCr !== undefined ? `ND até ${crLabel(maxCr)}` : '';
  return [`Dificuldade ${DIFFICULTY_NAME[difficulty]}`, environment && ENVIRONMENT_LABEL[environment], creatureType && CREATURE_TYPES[creatureType], cr].filter(Boolean).join(' · ');
}

export const generatedText = (entry: GeneratedEntry): string => entry.creatures.map((each) => `${each.count} × ${each.name}`).join('\n');
