import { ItemSchema, consumableTypeOf, lootTypeOf } from 'rules-engine/schemas';
import { CONSUMABLE_SUBTYPE_LABEL, CONSUMABLE_TYPE_LABEL } from '../../../../../shared/consumable-presentation';
import { LOOT_TYPE_LABEL } from '../../../../../shared/loot-presentation';
import type { CharacterSheetView, InventoryLine } from '../host-api';
import { favoriteCharges } from './favorite-item-context';
import { inventoryReferenceDescription } from '../tooltips/item-reference';

export const INVENTORY_GROUPS = [
  { key: 'weapon', label: 'Armas' },
  { key: 'armor', label: 'Armaduras & Escudos' },
  { key: 'gear', label: 'Equipamentos' },
  { key: 'consumable', label: 'Consumíveis' },
  { key: 'tool', label: 'Ferramentas' },
  { key: 'magic_item', label: 'Itens Mágicos' },
  { key: 'loot', label: 'Saque' },
  { key: 'other', label: 'Outros itens' },
] as const;
type Group = typeof INVENTORY_GROUPS[number]['key'];
const rarityLabels = { common: 'Comum', uncommon: 'Incomum', rare: 'Raro', very_rare: 'Muito raro', legendary: 'Lendário', artifact: 'Artefato' } as const;
const magicLabels = { armor: 'Armadura mágica', weapon: 'Arma mágica', wondrous: 'Item maravilhoso', potion: 'Poção', ring: 'Anel', rod: 'Bastão', scroll: 'Pergaminho', staff: 'Cajado', wand: 'Varinha' } as const;
const armorLabels = { light: 'Armadura leve', medium: 'Armadura média', heavy: 'Armadura pesada', shield: 'Escudo' } as const;
const toolLabels = { artisan: 'Ferramenta de artesão', gaming_set: 'Jogo', musical_instrument: 'Instrumento musical', other: 'Ferramenta' } as const;

interface RowPresentation {
  group: Group;
  icon: string;
  subtitle: string;
  description?: string;
  rarityClass: string;
}

/** Read only the exact visible instance projection. Neither appearance nor
 * missing metadata permits guessing rarity, subtype or a hidden description. */
export function inventoryRowPresentation(line: InventoryLine, details: CharacterSheetView['inventoryDetails']): RowPresentation {
  if (line.unidentifiedDescription !== undefined) return {
    group: 'other', icon: 'other', subtitle: 'Não identificado', description: line.unidentifiedDescription, rarityClass: 'diminished',
  };
  const entry = details && Object.hasOwn(details, line.instanceId) ? details[line.instanceId] : undefined;
  const parsed = ItemSchema.safeParse(entry?.definition);
  const item = parsed.success ? parsed.data : undefined;
  const parsedBase = ItemSchema.safeParse(entry?.base);
  const base = parsedBase.success ? parsedBase.data : item;
  const magic = item?.kind === 'magic_item' ? item : undefined;
  const variant = magic?.variants.find(candidate => candidate.id === entry?.variantId);
  const loot = lootTypeOf(item);
  const consumable = consumableTypeOf(item);
  const isConsumable = !!line.scroll || ((item?.kind === 'gear' || item?.kind === 'magic_item') && item.consumable);
  const group: Group = loot ? 'loot' : isConsumable ? 'consumable' : magic?.category==='weapon'?'weapon':magic?.category==='armor'?'armor':line.kind ?? 'other';
  const rarity = variant?.rarity ?? magic?.rarity ?? (item?.kind === 'gear' ? item.rarity : undefined);
  const category = loot ? LOOT_TYPE_LABEL[loot] : consumable ? CONSUMABLE_TYPE_LABEL[consumable] : line.scroll ? 'Pergaminho'
    : base?.kind === 'weapon' ? 'Arma ' + (base.category === 'martial' ? 'marcial' : 'simples') + (base.attackKind === 'ranged' ? ' à distância' : ' corpo a corpo')
    : base?.kind === 'armor' ? armorLabels[base.category] : base?.kind === 'tool' ? toolLabels[base.category] : magic ? magicLabels[magic.category] : undefined;
  const subtype = item?.kind === 'gear' || item?.kind === 'magic_item'
    ? loot ? item.lootSubtype : item.consumableSubtype && CONSUMABLE_SUBTYPE_LABEL[item.consumableSubtype] : undefined;
  const description = inventoryReferenceDescription(details, line.instanceId);
  return {
    group,
    icon: line.kind ?? 'other',
    subtitle: [category, subtype, rarity && rarityLabels[rarity], line.scroll?.problem, line.scroll?.checkDc === undefined ? undefined : 'Teste CD ' + line.scroll.checkDc].filter(Boolean).join(' · '),
    ...(description === undefined ? {} : { description }),
    rarityClass: rarity ? 'rarity ' + rarity.replace('_', '') : '',
  };
}

export function inventoryUses(line: InventoryLine): { label: string; summary: string }[] {
  if (line.unidentifiedDescription !== undefined) return [];
  const rows: { label: string; summary: string }[] = [];
  const charges = favoriteCharges(line.charges);
  if (charges) rows.push({ label: 'Cargas', summary: charges.available + '/' + charges.max });
  for (const activity of line.activities ?? []) {
    const uses = favoriteCharges(activity.uses);
    if (uses) rows.push({ label: activity.name ?? 'Atividade', summary: uses.available + '/' + uses.max });
  }
  return rows;
}
