/** The Host accepts 2,000 UTF-16 code units of ordinary table chat. */
export function itemDescriptionChatMessage(title: string, context?: string, description?: string): string {
  const trimmedContext = context?.trim();
  const metadata = trimmedContext
    ? (title.startsWith('Característica: ') && !trimmedContext.startsWith('Origem: ') ? 'Origem: ' + trimmedContext : trimmedContext)
    : undefined;
  const text = [title, metadata, description?.trim()].filter(Boolean).join('\n\n');
  if (text.length <= 2000) return text;
  return text.slice(0, 1999).replace(/[\uD800-\uDBFF]$/, '').trimEnd() + '…';
}

/** Never share an unidentified item's real name, alternative chat prose or
 * mechanics from the GM's full view. The caller supplies the visible alias. */
export function itemSheetChatMessage(
  item: { name: string; subtype?: string | undefined; description?: string | undefined; chatDescription?: string | undefined },
  identification?: { identified: boolean; name: string; description: string } | undefined,
): string {
  if (identification?.identified === false) return itemDescriptionChatMessage('Item: ' + identification.name, undefined, identification.description);
  const label = item.subtype === 'spell' ? 'Magia' : item.subtype === 'feat' ? 'Característica' : 'Item';
  return itemDescriptionChatMessage(label + ': ' + item.name, undefined, item.chatDescription?.trim() || item.description);
}
