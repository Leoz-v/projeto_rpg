import type { SavedEncounter } from './protocol';

export const COINS = ['cp', 'sp', 'ep', 'gp', 'pp'] as const;
type Currency = SavedEncounter['inventory']['currency'];

/** Divide cada denominação separadamente, sem trocar moedas. */
export function splitEncounterCoins(currency: Currency, count: number) {
  if (count < 1) return null;
  const share = { ...currency };
  const remainder = { ...currency };
  for (const coin of COINS) {
    share[coin] = Math.floor(currency[coin] / count);
    remainder[coin] = currency[coin] % count;
  }
  return { share, remainder, hasShare: COINS.some(coin => share[coin] > 0) };
}
