import type { ChatEntry, EncounterRequest, TreasureRequest } from '../../../../shared/protocol';
import { CREATURE_TYPES } from '../../tidy/quadrone/sheets/item/activity-special-configuration';
import { crLabel } from '../sheet-labels';
import { COINS } from '../../../../shared/encounter-coins';
import { ENVIRONMENT_LABEL } from './draft';

export type GeneratedEntry = Extract<ChatEntry, { kind: 'encounter_generated' }>;
export const DIFFICULTY_NAME = { low: 'baixa', moderate: 'moderada', high: 'alta' } as const;

/** "Dificuldade alta · Floresta · Besta · ND 1 a 4". */
export function requestLabel({ difficulty, environment, creatureType, minCr, maxCr }: EncounterRequest): string {
  const cr = minCr !== undefined && maxCr !== undefined ? `ND ${crLabel(minCr)} a ${crLabel(maxCr)}` : minCr !== undefined ? `ND ${crLabel(minCr)} ou mais` : maxCr !== undefined ? `ND até ${crLabel(maxCr)}` : '';
  return [`Dificuldade ${DIFFICULTY_NAME[difficulty]}`, environment && ENVIRONMENT_LABEL[environment], creatureType && CREATURE_TYPES[creatureType], cr].filter(Boolean).join(' · ');
}

export const generatedText = (entry: GeneratedEntry): string => entry.creatures.map((each) => `${each.count} × ${each.name}`).join('\n');

export type TreasureEntry = Extract<ChatEntry, { kind: 'treasure_generated' }>;
export const TREASURE_NAME: Record<TreasureRequest['size'], string> = { pocket: 'Bolsos', small: 'Tesouro pequeno', large: 'Tesouro de covil' };
export const COIN_LABEL = { cp: 'PC', sp: 'PP', ep: 'PE', gp: 'PO', pp: 'PL' } as const;
export const treasureLabel = ({ party, size }: TreasureRequest): string => ('count' in party ? `${TREASURE_NAME[size]} · ${party.count} de nível ${party.level}` : TREASURE_NAME[size]);

/** Uma linha com as moedas e uma por item. */
export const treasureText = ({ coins, items }: TreasureEntry): string =>
  [COINS.filter((coin) => coins[coin] > 0).reverse().map((coin) => `${coins[coin].toLocaleString('pt-BR')} ${COIN_LABEL[coin]}`).join(', '), ...items.map((item) => `${item.quantity} × ${item.name}`)].filter(Boolean).join('\n') || 'Nada.';
