import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { CompactInventoryLoad, InventoryWorkspace } from './components/InventoryWorkspace';
import type { InventoryLoad } from './host-api';

const load: InventoryLoad = { itemWeight: 44, coinWeight: 0.1, weight: 44.1, capacity: 135, unknownItems: 0, melded: false, status: 'within' };

describe('compact inventory workspace', () => {
  it('shows the Host load, strength and size while keeping management and the breakdown collapsed', () => {
    const html = renderToStaticMarkup(createElement(InventoryWorkspace, {
      load, strength: 9, size: 'Pequeno', management: () => createElement('button', {}, 'Mover entre recipientes'),
      pinControl: createElement('button', {}, 'Configurar fixados'),
    }));
    expect(html).toContain('44,1 / 135 lb');
    expect(html).toContain('<strong>9</strong>');
    expect(html).toContain('<strong>Pequeno</strong>');
    expect(html).toContain('role="meter" aria-label="Carga transportada"');
    expect(html).toContain('aria-expanded="false"');
    expect(html).toMatch(/class="inventory-workspace-details"[^>]* hidden=""[^]*Mover entre recipientes/);
  });

  it('does not hide overload, incomplete weight, merged equipment or movement effects', () => {
    const html = renderToStaticMarkup(createElement(CompactInventoryLoad, {
      load: { ...load, weight: 140, unknownItems: 2, melded: true, movementPenalty: 20, status: 'overloaded' },
    }));
    expect(html).toContain('aria-valuenow="100"');
    expect(html).toContain('140+ / 135 lb');
    for (const notice of ['Carga acima da capacidade', 'Peso parcial', 'Carga fundida', '−20 ft']) expect(html).toContain(notice);
  });

  it('does not invent capacity or a meter percentage for an older Host', () => {
    const html = renderToStaticMarkup(createElement(CompactInventoryLoad, { load: { ...load, capacity: undefined } }));
    expect(html).not.toContain('role="meter"');
    expect(html).not.toContain('aria-valuenow');
    expect(html).toContain('44,1 / — lb');
  });
});
