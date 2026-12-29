import type { TidyItemSheetData } from '../host-api';
import { damageLabel } from '../labels';
import { itemProperty, itemRarityLabel } from '../sheets/item/item-presentation';

/** Keep the snapshot readable when copied as plain text. */
export function chatFields(values: Record<string, string | number | undefined>) {
  return Object.entries(values).filter(([, value]) => value !== undefined && value !== '')
    .map(([label, value]) => label + ': ' + String(value).replace(/[\r\n]+/g, ' ')).join('\n');
}

export function itemDescriptionChatMessage(title: string, context?: string, description?: string): string {
  const trimmedContext = context?.trim();
  const metadata = trimmedContext
    ? (title.startsWith('Característica: ') && !trimmedContext.startsWith('Origem: ') ? 'Origem: ' + trimmedContext : trimmedContext)
    : undefined;
  return [title, metadata, description?.trim()].filter(Boolean).join('\n\n');
}

/** Never share an unidentified item's real name, alternative chat prose or
 * mechanics from the GM's full view. The caller supplies the visible alias. */
export function itemSheetChatMessage(
  item: Pick<TidyItemSheetData, 'name' | 'description' | 'chatDescription' | 'rarity' | 'properties' | 'weight' | 'attunement' | 'details' | 'identified'> & { subtype?: string },
  identification?: { identified: boolean; name: string; description: string } | undefined,
): string {
  if (identification?.identified === false) return itemDescriptionChatMessage('Item: ' + identification.name, undefined, identification.description);
  const label = item.subtype === 'spell' ? 'Magia' : item.subtype === 'feat' ? 'Característica' : 'Item';
  const d = item.details;
  const fields = label === 'Item' && item.identified !== false ? chatFields({
    Raridade: item.rarity && itemRarityLabel(item.rarity),
    Dano: d?.damage ? [d.damage, typeof d.damageType === 'string' && damageLabel(d.damageType)].filter(Boolean).join(' ') : undefined,
    Versátil: typeof d?.versatile === 'string' ? d.versatile : undefined,
    CA: typeof d?.baseAc === 'number' ? d.baseAc : undefined,
    Peso: item.weight === undefined ? undefined : item.weight + ' lb',
    Propriedades: item.properties?.map(value => itemProperty(value).label).join(', '),
    Sintonia: item.attunement === 'required' || item.attunement === 'attuned' ? 'Necessária' : undefined,
    Cargas: typeof d?.usesValue === 'number' && typeof d.usesMax === 'number' ? d.usesValue + ' / ' + d.usesMax : undefined,
  }) : undefined;
  return itemDescriptionChatMessage(label + ': ' + item.name, fields, item.chatDescription?.trim() || item.description);
}
