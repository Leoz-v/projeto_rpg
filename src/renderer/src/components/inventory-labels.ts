import { useEffect, useState } from 'react';
import type { ItemAppearance, ItemIdentification } from 'rules-engine/schemas';
import type { InventoryLabelRef } from '../../../shared/ipc';

const keyOf = (entry: InventoryLabelRef): string => JSON.stringify([entry.itemId, entry.variantId ?? null, entry.baseItemId ?? null, entry.spellId ?? null]);
const fallback = (entry: InventoryLabelRef): string => [entry.itemId, entry.variantId, entry.baseItemId, entry.spellId].filter(Boolean).join(' · ').replaceAll('_', ' ');
type IdentifiableRef = InventoryLabelRef & { identification?: ItemIdentification; appearance?: ItemAppearance };
export function useInventoryLabels(entries: readonly IdentifiableRef[], reveal = false): (entry: IdentifiableRef) => string {
  const refs = [...new Set(entries.map(keyOf))].sort();
  const key = JSON.stringify(refs);
  const [loaded, setLoaded] = useState<ReadonlyMap<string, string>>(new Map());
  useEffect(() => {
    let alive = true;
    const keys = JSON.parse(key) as string[];
    const requests = keys.map((encoded): InventoryLabelRef => {
      const [itemId, variantId, baseItemId, spellId] = JSON.parse(encoded) as [string, string | null, string | null, string | null];
      return { itemId, ...(variantId === null ? {} : { variantId }), ...(baseItemId === null ? {} : { baseItemId }), ...(spellId === null ? {} : { spellId }) };
    });
    const batches = Array.from({ length: Math.ceil(requests.length / 500) }, (_, i) => requests.slice(i * 500, (i + 1) * 500));
    void Promise.allSettled(batches.map((batch) => window.vtt.inventoryLabels(batch))).then((results) => {
      if (!alive) return;
      const names = new Map<string, string>();
      results.forEach((r, i) => {
        if (r.status !== 'fulfilled' || !r.value.ok) return;
        r.value.value.forEach((name, j) => { const k = keys[i * 500 + j]; if (k !== undefined) names.set(k, name); });
      });
      setLoaded(names);
    });
    return () => { alive = false; };
  }, [key]);
  return (entry) => !reveal && entry.identification?.identified === false ? entry.identification.name : entry.appearance?.name ?? loaded.get(keyOf(entry)) ?? fallback(entry);
}
