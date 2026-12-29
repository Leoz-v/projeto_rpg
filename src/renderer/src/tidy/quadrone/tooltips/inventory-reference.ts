import { convertWeight, formatLength, weightUnitLabel } from '../../../store/measurements';
import type { InventoryLine, InventoryLoad } from '../host-api';

export function attunedInventoryItems(inventory: readonly InventoryLine[]) {
  const items = new Map<string, { id: string; name: string }>();
  for (const line of inventory) {
    if (line.attuned && !items.has(line.instanceId)) {
      items.set(line.instanceId, { id: line.instanceId, name: line.name });
    }
  }
  return [...items.values()].sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
}

export function inventoryWeightSummary(load: InventoryLoad) {
  const entries = [
    { id: 'items', name: 'Itens', weight: convertWeight(load.itemWeight), icon: 'fa-solid fa-box' },
    { id: 'coins', name: 'Moedas', weight: convertWeight(load.coinWeight), icon: 'fa-solid fa-coins' },
  ];
  const notices = [
    load.unknownItems > 0 ? 'Peso parcial: há entradas sem peso conhecido.' : undefined,
    load.status === 'overloaded' ? 'Carga acima da capacidade.' : undefined,
    load.capacity === undefined ? 'Capacidade não informada pelo Host.' : undefined,
    load.melded ? 'Equipamento e moedas fundidos à forma; não contam como carga.' : undefined,
    load.movementPenalty !== undefined ? 'Penalidade de deslocamento: −' + formatLength(load.movementPenalty) + '.' : undefined,
  ].filter((notice): notice is string => notice !== undefined);
  return { entries, total: convertWeight(load.weight), units: weightUnitLabel(), partial: load.unknownItems > 0, notices };
}
