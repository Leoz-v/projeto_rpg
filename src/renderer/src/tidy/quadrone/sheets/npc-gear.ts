import type { CreatureData } from '../host-api';

type Gear = NonNullable<CreatureData['gear']>[number];
export type NpcGearSort = 'name' | 'quantity' | 'original';

/** Statblock equipment is not an inventory instance; never mutate or deduplicate it. */
export function npcGearRows(gear: readonly Gear[], search: string, sort: NpcGearSort) {
  const query = search.trim().toLocaleLowerCase('pt-BR');
  const byName = (a: Gear, b: Gear) => a.name.localeCompare(b.name, 'pt-BR');
  return gear.map((item, index) => ({ item, index }))
    .filter(({ item }) => !query || item.name.toLocaleLowerCase('pt-BR').includes(query))
    .sort((a, b) => sort === 'original' ? a.index - b.index : (sort === 'quantity' ? (b.item.quantity ?? 1) - (a.item.quantity ?? 1) : 0)
      || byName(a.item, b.item) || a.index - b.index);
}
