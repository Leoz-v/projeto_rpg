import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { AttunementSummaryTooltip, ContainerCapacityTooltip, WeightDistributionTooltip } from './QuadroneTooltips';
import { attunedInventoryItems, inventoryWeightSummary } from './inventory-reference';
import type { InventoryLine } from '../host-api';

describe('inventory rich tooltip data', () => {
  it('keeps authoritative attunement count and unique item instances', () => {
    const line: InventoryLine = { instanceId: 'a', name: 'Ring', quantity: 1, equipped: false, attuned: true, requiresAttunement: true };
    const items = attunedInventoryItems([line, line, { ...line, instanceId: 'b' }, { ...line, instanceId: 'c', attuned: false }]);
    expect(items.map(item => item.id)).toEqual(['a', 'b']);
    const html = renderToStaticMarkup(createElement(AttunementSummaryTooltip, { attunedItems: items, used: 3, max: 2 }));
    expect(html).toContain('3/2');
    expect(html).toContain('não corresponde ao total');
  });
  it('preserves host totals, partial weight and zero coin weight', () => {
    const summary = inventoryWeightSummary({ itemWeight: 10, coinWeight: 0, weight: 0, unknownItems: 2, status: 'unknown', melded: true });
    expect(summary.total).toBe(0);
    expect(summary.entries[1]?.weight).toBe(0);
    const html = renderToStaticMarkup(createElement(WeightDistributionTooltip, summary));
    expect(html).toContain('0+ lb');
    expect(html).toContain('Peso parcial');
    expect(html).toContain('fundidos');
  });
  it('does not claim concealed container contents are empty', () => {
    const props = { value: 5, max: 10, units: 'lb', unknownItems: 1, coinWeight: 0 };
    const unknown = renderToStaticMarkup(createElement(ContainerCapacityTooltip, props));
    expect(unknown).not.toContain('Entradas armazenadas');
    expect(unknown).toContain('Peso parcial');
    expect(renderToStaticMarkup(createElement(ContainerCapacityTooltip, { ...props, itemCount: 0 }))).toContain('Entradas armazenadas: 0');
  });
});
