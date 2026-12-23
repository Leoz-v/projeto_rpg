import { useEffect, useState } from 'react';
import type { Coin, RandomTableResult } from 'rules-engine/schemas';
import type { RollTableRecord } from '../../../../shared/roll-tables';
import type { ContentRef } from '../content/references';
import { Icon } from '../Icon';

export interface TableLookups { creatures: ReadonlyMap<string, ContentRef>; items: ReadonlyMap<string, ContentRef>; tables: readonly RollTableRecord[] }
export const CREATURE_LIST = 'roll-table-creatures';
export const ITEM_LIST = 'roll-table-items';
export const nameKey = (name: string): string => name.trim().toLowerCase();

const KIND_LABEL: Record<RandomTableResult['kind'], string> = { text: 'Texto', creature: 'Criatura', item: 'Item', coins: 'Moedas', table: 'Outra tabela' };
const COINS: readonly (readonly [Coin, string])[] = [['cp', 'PC'], ['sp', 'PP'], ['ep', 'PE'], ['gp', 'PO'], ['pp', 'PL']];

const blank = (kind: RandomTableResult['kind']): RandomTableResult => {
  switch (kind) {
    case 'text': return { kind, text: '' };
    case 'creature': return { kind, name: '', count: '1' };
    case 'item': return { kind, name: '', count: '1' };
    case 'coins': return { kind, coin: 'gp', amount: '1d6' };
    case 'table': return { kind, tableId: '', count: '1' };
  }
};

/** Um resultado de uma faixa. `label` ("Linha 3, resultado 1") distingue os campos para leitores de tela. */
export function ResultFields({ value, label, lookups, onChange, onRemove }: {
  value: RandomTableResult; label: string; lookups: TableLookups; onChange: (next: RandomTableResult) => void; onRemove: (() => void) | undefined;
}) {
  const count = (raw: string, change: (count: string) => void, name = 'quantidade') =>
    <input className="roll-table-count" value={raw} maxLength={40} aria-label={`${label}: ${name}`} title="Um número ou dados, como 2d4+1" onChange={(e) => { change(e.target.value); }} />;
  return <div className="roll-table-result">
    <select aria-label={`${label}: tipo`} value={value.kind} onChange={(e) => { onChange(blank(e.target.value as RandomTableResult['kind'])); }}>
      {(Object.keys(KIND_LABEL) as RandomTableResult['kind'][]).map((kind) => <option key={kind} value={kind} disabled={kind === 'table' && value.kind !== 'table' && lookups.tables.length === 0}>{KIND_LABEL[kind]}</option>)}
    </select>
    {value.kind === 'text' && <textarea rows={1} value={value.text} maxLength={1000} aria-label={`${label}: texto`} onChange={(e) => { onChange({ ...value, text: e.target.value }); }} />}
    {value.kind === 'creature' && <>
      {count(value.count, (next) => { onChange({ ...value, count: next }); })}
      <input className="roll-table-name" list={CREATURE_LIST} value={value.name} maxLength={100} aria-label={`${label}: criatura`} placeholder="Buscar criatura…" onChange={(e) => {
        const found = lookups.creatures.get(nameKey(e.target.value));
        onChange({ kind: 'creature', name: e.target.value, count: value.count, ...(found ? { monsterId: found.id } : {}) });
      }} />
    </>}
    {value.kind === 'item' && <>
      {count(value.count, (next) => { onChange({ ...value, count: next }); })}
      <input className="roll-table-name" list={ITEM_LIST} value={value.name} maxLength={100} aria-label={`${label}: item`} placeholder="Buscar item…" onChange={(e) => {
        const found = lookups.items.get(nameKey(e.target.value));
        onChange({ kind: 'item', name: e.target.value, count: value.count, ...(found ? { itemId: found.id } : {}) });
      }} />
      {value.itemId && <Variant key={value.itemId} item={{ id: value.itemId, name: value.name }} value={value.variantId} label={`${label}: versão`} onChange={(variantId) => {
        onChange({ kind: 'item', name: value.name, count: value.count, ...(value.itemId ? { itemId: value.itemId } : {}), ...(variantId ? { variantId } : {}) });
      }} />}
    </>}
    {value.kind === 'coins' && <>
      {count(value.amount, (amount) => { onChange({ ...value, amount }); })}
      <span aria-hidden="true">×</span>
      <input type="number" className="roll-table-times" min={1} max={10000} value={value.times ?? 1} aria-label={`${label}: multiplicador`} onChange={(e) => {
        const times = Math.trunc(Number(e.target.value));
        onChange({ kind: 'coins', coin: value.coin, amount: value.amount, ...(times > 1 ? { times } : {}) });
      }} />
      <select aria-label={`${label}: moeda`} value={value.coin} onChange={(e) => { onChange({ ...value, coin: e.target.value as Coin }); }}>
        {COINS.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
      </select>
    </>}
    {value.kind === 'table' && <>
      {count(value.count, (next) => { onChange({ ...value, count: next }); }, 'quantas vezes')}
      <select className="roll-table-name" aria-label={`${label}: tabela`} value={value.tableId} onChange={(e) => { onChange({ ...value, tableId: e.target.value }); }}>
        <option value="">Escolha…</option>
        {lookups.tables.map((each) => <option key={each.id} value={each.id}>{each.table.name}</option>)}
      </select>
    </>}
    {onRemove && <button type="button" className="secondary small" aria-label={`Remover ${label}`} onClick={onRemove}><Icon name="xmark" /></button>}
    {(value.kind === 'creature' || value.kind === 'item') && value.name.trim() && !(value.kind === 'creature' ? value.monsterId : value.itemId)
      && <span className="hint roll-table-missing">Não está no compêndio da campanha: sai como texto.</span>}
  </div>;
}

/** Itens com versões ("Potion of Healing"): sem escolher, sai o nome genérico. */
function Variant({ item, value, label, onChange }: { item: { id: string; name: string }; value: string | undefined; label: string; onChange: (id: string) => void }) {
  const [variants, setVariants] = useState<{ id: string; name: string }[]>([]);
  useEffect(() => {
    let live = true;
    void window.vtt.searchItems(item.name).then((result) => {
      if (live && result.ok) setVariants(result.value.find((each) => each.id === item.id)?.variants ?? []);
    });
    return () => { live = false; };
  }, [item.id, item.name]);
  if (variants.length === 0) return null;
  return <select aria-label={label} value={value ?? ''} onChange={(e) => { onChange(e.target.value); }}>
    <option value="">Qualquer versão</option>
    {variants.map((each) => <option key={each.id} value={each.id}>{each.name}</option>)}
  </select>;
}
