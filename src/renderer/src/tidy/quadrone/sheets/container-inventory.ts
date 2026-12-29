import { formatWeight } from '../../../store/measurements';
import type { TidyContainerItem } from '../host-api';
import { humanizeId } from '../labels';
import { validDragIdentity, type TidyDragPayload } from '../features/drag-and-drop';

const kinds = [
  ['weapon','Armas','weapon'], ['equipment','Equipamentos','armor'],
  ['consumable','Consumíveis','gear'], ['tool','Ferramentas','tool'],
  ['loot','Tesouro','coin'], ['container','Recipientes','gear'],
  ['spell','Magias','spell'], ['feat','Características','feature'],
] as const;
const other = ['other','Outros itens','other'] as const;
function matchesContainerItem(item: TidyContainerItem, query: string): boolean {
  const kind = item.kind?.toLocaleLowerCase('pt-BR');
  const section = kinds.find(row => row[0] === kind) ?? other;
  return !query || [item.name,item.kind ?? '',humanizeId(item.kind ?? ''),section[1],item.rarity ?? ''].some(value=>value.toLocaleLowerCase('pt-BR').includes(query));
}
export function containerHasMatchingDescendant(item: TidyContainerItem, search: string, ancestors: readonly string[], siblings: readonly TidyContainerItem[]): boolean {
  const query = search.trim().toLocaleLowerCase('pt-BR');
  if (!query || inlineContainerStatus(item, ancestors, siblings) !== 'available') return false;
  const children = item.containerContents?.items ?? [];
  const path = [...ancestors,item.id];
  return children.some(child => matchesContainerItem(child,query) || containerHasMatchingDescendant(child,query,path,children));
}
export function containerInventorySections(items: readonly TidyContainerItem[], search = '', sort: 'original' | 'name' = 'original', ancestors: readonly string[] = []) {
  const query = search.trim().toLocaleLowerCase('pt-BR');
  const sections = [...kinds, other].map(([kind,label,icon]) => ({ key:'container-items:' + kind, kind, label, icon, rows:[] as TidyContainerItem[] }));
  for (const item of items) {
    const kind = item.kind?.toLocaleLowerCase('pt-BR');
    const section = sections.find(row => row.kind === kind) ?? sections[sections.length-1];
    if (!section || (query && !matchesContainerItem(item,query) && !containerHasMatchingDescendant(item,query,ancestors,items))) continue;
    section.rows.push(item);
  }
  return sections.filter(section=>section.rows.length>0).map(section=>({
    ...section, rows:sort==='name' ? [...section.rows].sort((a,b)=>a.name.localeCompare(b.name,'pt-BR')) : section.rows,
  }));
}
export function containerInventoryColumns(kind: string) {
  if (kind === 'container') return [
    {key:'capacityTracker', label:'Capacidade', widthRems:7, priority:200},
    {key:'capacityBar', label:'', widthRems:7, priority:100},
  ];
  return [
    {key:'quantity', label:'Qtd', widthRems:5, priority:kind==='consumable'?400:300},
    {key:'weight', label:'Peso', widthRems:5, priority:kind==='loot'||kind==='consumable'?100:200},
  ];
}
export function containerItemValue(item: TidyContainerItem, key: string): string {
  const value = key==='quantity' ? item.quantity : key==='weight' ? item.weight : undefined;
  if (value===undefined || !Number.isFinite(value) || value<0) return '—';
  if (key === 'weight') return formatWeight(value);
  return value.toLocaleString('pt-BR', {maximumFractionDigits:2});
}

/** Bounded path-local traversal: imported cycles or ambiguous sibling IDs
 * must not create navigable projections. */
export const MAX_INLINE_CONTAINER_DEPTH = 8;
export function inlineContainerStatus(item: TidyContainerItem, ancestors: readonly string[], siblings: readonly TidyContainerItem[]): 'available' | 'unknown' | 'invalid' {
  if (!item.id || ancestors.includes(item.id) || siblings.filter(row=>row.id===item.id).length !== 1 || ancestors.length > MAX_INLINE_CONTAINER_DEPTH) return 'invalid';
  return item.kind?.toLowerCase() === 'container' && item.containerContents?.items !== undefined ? 'available' : 'unknown';
}

/** Root callbacks cannot target a nested recipient. The host validates all
 * cross-document containment, capacity and ownership rules. */
export function canDropIntoContainer(payload: TidyDragPayload, containerId: string, _items: readonly TidyContainerItem[]): boolean {
  if (!validDragIdentity(containerId)) return false;
  if (payload.kind === 'compendium-item') return validDragIdentity(payload.itemId);
  if (payload.kind !== 'item' || !validDragIdentity(payload.docId) || !validDragIdentity(payload.itemId) || payload.itemId === containerId) return false;
  // Moving from this recipient back into itself is never a transfer, even if
  // the source disappeared since the drag began.
  if (payload.docId === containerId) return false;
  return true;
}
