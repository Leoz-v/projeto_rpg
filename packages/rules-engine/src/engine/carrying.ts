import type { Size } from '../schemas/common';
import type { Inventory } from '../schemas/inventory';
import type { ResolvedEntry } from './items';
import type { InventoryLine, InventoryLoad } from './types';
import type { ContainerView } from './containers';

const SIZES: readonly Size[] = ['tiny', 'small', 'medium', 'large', 'huge', 'gargantuan'];
const SIZE_FACTORS: Record<Size, number> = { tiny: 0.5, small: 1, medium: 1, large: 2, huge: 4, gargantuan: 8 };

/** Peso por unidade: o catálogo registra peso por lote quando perPurchase existe.
 * Para uma arma/armadura mágica genérica, o peso explícito do item mágico
 * substitui o físico; caso contrário, vale o peso do item base resolvido.
 * Pacotes com peso publicado já incluem seu conteúdo. Não somar novamente.
 */
export function inventoryUnitWeight(resolved: ResolvedEntry | undefined): number | undefined {
  if (!resolved) return undefined;
  if (resolved.entry.itemId === 'bag_of_holding') return 5;
  const definition = resolved.magic?.item.weight !== undefined ? resolved.magic.item : resolved.item;
  return definition.weight === undefined ? undefined : definition.weight / (definition.perPurchase ?? 1);
}

export function carryingCapacity(strength: number, size: Size | undefined, sizeSteps = 0): number | undefined {
  if (size === undefined || !Number.isFinite(strength)) return undefined;
  const effectiveSize = SIZES[Math.min(SIZES.length - 1, Math.max(0, SIZES.indexOf(size) + sizeSteps))];
  return effectiveSize === undefined ? undefined : Math.max(0, strength) * 15 * SIZE_FACTORS[effectiveSize];
}

/** SRD 5.2.1: 50 moedas pesam 1 libra. Sem peso conhecido, a soma é um limite inferior. */
export function deriveInventoryLoad(
  lines: readonly InventoryLine[], currency: Inventory['currency'],
  strength: number, size: Size | undefined, sizeSteps: number, melded: boolean, containers: readonly ContainerView[] = [],
): InventoryLoad {
  const roots = containers.filter((c) => c.parentId === null);
  const itemWeight = melded ? 0 : lines.reduce((sum, line) => sum + (line.totalWeight ?? 0), 0) + roots.reduce((sum, c) => sum + c.carriedWeight - c.carriedCoinWeight, 0);
  const coinWeight = melded ? 0 : Object.values(currency).reduce((sum, count) => sum + count, 0) / 50 + roots.reduce((sum, c) => sum + c.carriedCoinWeight, 0);
  const weight = itemWeight + coinWeight;
  const unknownItems = melded ? 0 : lines.filter((line) => line.totalWeight === undefined).length + roots.reduce((sum, c) => sum + c.carriedUnknown, 0);
  const capacity = carryingCapacity(strength, size, sizeSteps);
  return {
    itemWeight, coinWeight, weight, unknownItems, melded,
    ...(capacity === undefined ? {} : { capacity, pushDragLift: capacity * 2 }),
    status: capacity !== undefined && weight > capacity ? 'overloaded'
      : capacity === undefined || unknownItems > 0 ? 'unknown' : 'within',
  };
}

/** Regra opcional da mesa, somente deslocamento: limites proporcionais à capacidade.
 * Peso parcial é limite inferior; não inferir carga desconhecida. */
export function encumbranceSpeedPenalty(load: InventoryLoad): number {
  if (load.capacity === undefined || load.melded) return 0;
  return load.weight > load.capacity * 2 / 3 ? 20 : load.weight > load.capacity / 3 ? 10 : 0;
}
