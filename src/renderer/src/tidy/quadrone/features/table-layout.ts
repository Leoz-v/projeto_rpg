import { useTidySettingsStore } from '../settings/store';
import { scopedStorageKey } from '../persistence-scope';
import { useDocumentState } from './sections-and-columns';

export type TableDomain = 'attack' | 'inventory' | 'spell' | 'feature' | 'container' | 'member' | 'combat';
export interface LayoutList { order: string[]; hidden: string[] }
export interface TableLayout {
  sections: LayoutList;
  columns: Partial<Record<TableDomain, LayoutList>>;
  actions: Partial<Record<TableDomain, LayoutList>>;
}
export interface LayoutEntry { key: string; label: string }
export const emptyList = (): LayoutList => ({ order: [], hidden: [] });
export const emptyTableLayout = (): TableLayout => ({ sections: emptyList(), columns: {}, actions: {} });
const domains: readonly TableDomain[] = ['attack', 'inventory', 'spell', 'feature', 'container', 'member', 'combat'];
function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}
function strings(value: unknown): string[] {
  return Array.isArray(value) ? [...new Set(value.filter((key): key is string => typeof key === 'string'))] : [];
}
function readList(value: unknown): LayoutList {
  return record(value) ? { order: strings(value.order), hidden: strings(value.hidden) } : emptyList();
}
export function parseTableLayout(value: unknown): TableLayout {
  if (!record(value)) return emptyTableLayout();
  const readDomains = (input: unknown): TableLayout['columns'] => Object.fromEntries(
    record(input) ? domains.filter(domain => Object.hasOwn(input, domain)).map(domain => [domain, readList(input[domain])]) : [],
  );
  return { sections: readList(value.sections), columns: readDomains(value.columns), actions: readDomains(value.actions) };
}
function readLayout(key: string): TableLayout {
  try { return parseTableLayout(JSON.parse(globalThis.localStorage?.getItem(key) ?? 'null')); }
  catch { return emptyTableLayout(); }
}
export function useTableLayout(documentId: string, tab: string) {
  const { scope } = useTidySettingsStore();
  const namespace = 'tidy5e:projeto-rpg:table-layout';
  const id = JSON.stringify([documentId, tab]);
  return useDocumentState(scope ? scopedStorageKey(namespace, scope, id) : namespace + ':' + id, readLayout);
}
export function orderedEntries<T extends {key: string}>(entries: readonly T[], list: LayoutList | undefined, includeHidden = false): T[] {
  if (!list) return [...entries];
  const rank = new Map(list.order.map((key, index) => [key, index]));
  return entries.filter(entry => includeHidden || !list.hidden.includes(entry.key))
    .sort((a, b) => (rank.get(a.key) ?? Infinity) - (rank.get(b.key) ?? Infinity));
}
export function actionPartition(keys: readonly string[], list: LayoutList | undefined): string[] {
  // Reordering does not remove functionality. Unknown keys are ignored.
  return orderedEntries(keys.map(key => ({key})), list, true).map(entry => entry.key);
}
export function sectionDomain(key: string): TableDomain {
  if (key.startsWith('combat:')) return 'combat';
  if (key.startsWith('member:') || key.startsWith('custom:member:')) return 'member';
  if (key.startsWith('custom:attack:')) return 'attack';
  if (key.startsWith('custom:spell:')) return 'spell';
  if (key.startsWith('custom:feature:')) return 'feature';
  if (key === 'attacks') return 'attack';
  if (key.startsWith('spell:')) return 'spell';
  if (key.startsWith('feature:')) return 'feature';
  if (key.startsWith('containers:') || key.startsWith('container-items:')) return 'container';
  return 'inventory';
}
export const DOMAIN_LABELS: Record<TableDomain, string> = {attack:'Ataques',inventory:'Inventário',spell:'Magias',feature:'Características',container:'Recipientes',member:'Criaturas',combat:'Combate'};
export const COLUMN_OPTIONS: Record<TableDomain, LayoutEntry[]> = {
  attack: [{key:'roll',label:'Acerto'},{key:'formula',label:'Dano'},{key:'range',label:'Alcance'}],
  inventory: [{key:'quantity',label:'Quantidade'},{key:'weight',label:'Peso'},{key:'uses',label:'Usos'}],
  container: [{key:'quantity',label:'Quantidade'},{key:'weight',label:'Peso'}],
  combat: [{key:'cr',label:'ND'},{key:'quantity',label:'Quantidade'},{key:'include',label:'Incluir'},{key:'surprised',label:'Surpresa'},{key:'hidden',label:'Ocultar no carrossel'},{key:'initiative',label:'Iniciativa'},{key:'duration',label:'Duração'}],
  member: [{key:'quantity',label:'Quantidade'},{key:'cr',label:'ND'},{key:'vitals',label:'CA / PV'},{key:'xp',label:'XP'},{key:'qtyFormulaColumn',label:'Fórmula'}],
  spell: [{key:'components',label:'Componentes'},{key:'school',label:'Escola'},{key:'castingTime',label:'Tempo'},{key:'target',label:'Alvo'},{key:'range',label:'Alcance'},{key:'roll',label:'Rolagem'}],
  feature: [{key:'roll',label:'Acerto / CD'},{key:'uses',label:'Usos'},{key:'damage',label:'Dano'},{key:'range',label:'Alcance'},{key:'activation',label:'Ativação / Tempo'},{key:'recovery',label:'Recuperação'},{key:'cost',label:'Custo'}],
};
export const ACTION_LABELS: Record<string, string> = {
  section:'Escolher seção', favorite:'Favorito', inspect:'Inspecionar', read:'Ler pergaminho', use:'Usar', equip:'Equipar', attune:'Sintonizar', remove:'Remover',
  attack:'Atacar', damage:'Rolar dano', critical:'Rolar dano crítico', prepare:'Preparação da magia', menu:'Menu da magia',
};

/** Keep unavailable layout preferences when reordering the currently supplied rows. */
export function mergeLayoutOrder(visibleOrder: readonly string[], previousOrder: readonly string[]): string[] {
  return [...new Set([...visibleOrder,...previousOrder])];
}
