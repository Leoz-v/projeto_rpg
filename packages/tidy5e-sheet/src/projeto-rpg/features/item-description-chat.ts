/** The Host accepts 2,000 UTF-16 code units of ordinary table chat. */
export function itemDescriptionChatMessage(title: string, context?: string, description?: string): string {
  const text = [title, context, description?.trim()].filter(Boolean).join('\n\n');
  if (text.length <= 2000) return text;
  return text.slice(0, 1999).replace(/[\uD800-\uDBFF]$/, '').trimEnd() + '…';
}
