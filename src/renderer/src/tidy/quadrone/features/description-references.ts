import type { TidyConditionReference } from '../host-api';

type TextPart = { text: string; reference?: TidyConditionReference };

/** Find whole, explicitly supplied terms without interpreting source text as HTML or UUIDs. */
export function compileReferences(references: readonly TidyConditionReference[]) {
  const terms = new Map<string, TidyConditionReference>();
  for (const reference of references) {
    for (const term of [reference.name, ...reference.terms]) {
      const key = term.trim().toLocaleLowerCase('pt-BR');
      if (key && !terms.has(key)) terms.set(key, reference);
    }
  }
  if (!terms.size) return (text: string): TextPart[] => [{ text }];
  const tokens = [...terms.keys()].sort((a, b) => b.length - a.length)
    .map(term => term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');
  const matcher = new RegExp(String.raw`@UUID\[[^\]\n]*\](?:\{[^}\n]*\})?|<[^>\n]*>|(?<![\p{L}\p{M}\p{N}_])(?:${tokens})(?![\p{L}\p{M}\p{N}_])`, 'giu');
  return (text: string): TextPart[] => {
    const parts: TextPart[] = [];
    let offset = 0;
    for (const match of text.matchAll(matcher)) {
      const matched = match[0];
      const reference = terms.get(matched.toLocaleLowerCase('pt-BR'));
      if (!reference) continue;
      if (match.index > offset) parts.push({ text: text.slice(offset, match.index) });
      parts.push({ text: matched, reference });
      offset = match.index + matched.length;
    }
    if (offset < text.length) parts.push({ text: text.slice(offset) });
    return parts;
  };
}

export function descriptionReferences(text: string, references: readonly TidyConditionReference[]): TextPart[] {
  return compileReferences(references)(text);
}
