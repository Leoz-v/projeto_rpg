import { useEffect, useState } from 'react';
import type { InventoryLabelRef, ItemSummary } from '../../../shared/ipc';
import { MAX_ITEM_QUANTITY } from '../../../shared/protocol';

/** Busca um item do compêndio e escolhe versão, item base e magia, até ele estar pronto para um inventário. */
export function ItemPicker({ label, action, busy, onAdd }: { label: string; action: string; busy: boolean; onAdd: (item: InventoryLabelRef & { quantity: number }) => boolean | Promise<boolean> }) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<{ query: string; items: ItemSummary[] }>({ query: '', items: [] });
  const [selectedItem, selectItem] = useState<ItemSummary | null>(null);
  const [variantId, setVariant] = useState('');
  const [baseId, setBase] = useState('');
  const [spellId, setSpell] = useState('');
  const [quantity, setQuantity] = useState('1');
  const [searchError, setSearchError] = useState<string | null>(null);
  useEffect(() => {
    if (query.trim().length < 2 || selectedItem) return;
    let alive = true;
    const timer = setTimeout(() => { void window.vtt.searchItems(query).then((r) => {
      if (!alive) return;
      setResults({ query, items: r.ok ? r.value.filter((i) => !i.service) : [] });
      setSearchError(r.ok ? null : r.error.message);
    }, (failure: unknown) => { if (alive) setSearchError(String(failure)); }); }, 150);
    return () => { alive = false; clearTimeout(timer); };
  }, [query, selectedItem]);
  const spells = selectedItem?.variants.find((v) => v.id === variantId)?.spells ?? [];
  const valid = /^\d+$/.test(quantity) && Number(quantity) >= 1 && Number(quantity) <= MAX_ITEM_QUANTITY;
  return <form className="stack" onSubmit={(e) => {
    e.preventDefault(); if (!selectedItem || busy || !valid) return;
    void Promise.resolve(onAdd({ itemId: selectedItem.id, quantity: Number(quantity), ...(variantId ? { variantId } : {}), ...(baseId ? { baseItemId: baseId } : {}), ...(spellId ? { spellId } : {}) })).then((ok) => { if (ok) { selectItem(null); setQuery(''); } });
  }}>
    <label>{label}<input value={query} onChange={(e) => { setQuery(e.target.value); selectItem(null); }} /></label>
    {searchError && <p role="alert">{searchError}</p>}
    {!selectedItem && results.query === query && query.trim().length >= 2 && <ul>{results.items.map((i) => <li key={i.id}><button type="button" onClick={() => { selectItem(i); setVariant(i.variants[0]?.id ?? ''); setBase(i.bases[0]?.id ?? ''); setSpell(i.variants[0]?.spells?.[0]?.id ?? ''); setQuantity('1'); }}>{i.name}</button></li>)}</ul>}
    {selectedItem && <>
      <strong>{selectedItem.name}</strong>
      {selectedItem.variants.length > 0 && <label>Variante<select value={variantId} onChange={(e) => { setVariant(e.target.value); setSpell(selectedItem.variants.find((v) => v.id === e.target.value)?.spells?.[0]?.id ?? ''); }}>{selectedItem.variants.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}</select></label>}
      {selectedItem.bases.length > 0 && <label>Item base<select value={baseId} onChange={(e) => { setBase(e.target.value); }}>{selectedItem.bases.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}</select></label>}
      {spells.length > 0 && <label>Magia<select value={spellId} onChange={(e) => { setSpell(e.target.value); }}>{spells.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>}
      <label>Quantidade<input type="number" min={1} max={MAX_ITEM_QUANTITY} value={quantity} onChange={(e) => { setQuantity(e.target.value); }} /></label>
      <button type="submit" disabled={busy || !valid}>{action}</button>
    </>}
  </form>;
}
