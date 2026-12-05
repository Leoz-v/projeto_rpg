import type { Inventory } from '../schemas/inventory';
import type { Coin, Item } from '../schemas/item';

/**
 * Moedas (SRD 5.2.1, "Coins"; nota 0130): o valor de cada uma em peças de cobre
 * e o pagamento de um preço com as moedas da bolsa, com troco.
 */

type Purse = Inventory['currency'];
type Cost = { amount: number; coin: Coin };

export const COIN_VALUE_CP: Record<Coin, number> = { cp: 1, sp: 10, ep: 50, gp: 100, pp: 1000 };
const HIGH_FIRST: readonly Coin[] = ['pp', 'gp', 'ep', 'sp', 'cp'];
/** O troco vem em ouro, prata e cobre (o comerciante não dá platina nem electro). */
const CHANGE: readonly Coin[] = ['gp', 'sp', 'cp'];

export const costInCp = (cost: Cost): number => Math.round(cost.amount * COIN_VALUE_CP[cost.coin]);

export const purseInCp = (purse: Purse): number => HIGH_FIRST.reduce((sum, coin) => sum + purse[coin] * COIN_VALUE_CP[coin], 0);

/**
 * A bolsa depois de pagar `cp` peças de cobre; `null` se não dá. Gasta
 * primeiro as moedas menores: guarda as maiores que cabem no que sobra e
 * devolve o resto como troco, em ouro, prata e cobre.
 */
export function payCoins(purse: Purse, cp: number): Purse | null {
  let rest = purseInCp(purse) - cp;
  if (cp < 0 || rest < 0) return null;
  const after: Purse = { cp: 0, sp: 0, ep: 0, gp: 0, pp: 0 };
  for (const coin of HIGH_FIRST) {
    const keep = Math.min(purse[coin], Math.floor(rest / COIN_VALUE_CP[coin]));
    after[coin] = keep;
    rest -= keep * COIN_VALUE_CP[coin];
  }
  for (const coin of CHANGE) {
    const change = Math.floor(rest / COIN_VALUE_CP[coin]);
    after[coin] += change;
    rest -= change * COIN_VALUE_CP[coin];
  }
  return after;
}

/** O serviço do item (nota 0130), ou `undefined` se o item não é um serviço. */
export function serviceOf(item: Item | undefined): { per?: 'day' | 'mile' | undefined; cost: Cost } | undefined {
  if (item?.kind !== 'gear' || !item.service) return undefined;
  return { per: item.service.per, cost: item.cost ?? { amount: 0, coin: 'gp' } };
}

/** O preço de `quantity` dias, milhas ou vezes, na moeda do item. */
export const servicePrice = (cost: Cost, quantity: number): Cost => ({ amount: cost.amount * quantity, coin: cost.coin });
