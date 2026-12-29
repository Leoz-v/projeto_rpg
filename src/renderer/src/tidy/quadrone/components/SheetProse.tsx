import { memo, useCallback, type ReactNode } from 'react';
import { ProseMarkdown, type ProtectedToken, type TextRange } from '../../../components/ProseMarkdown';

/** Safe reusable sheet prose. No HTML, external URLs or executable document commands. */
const BLOCK_MARKER = /^(?:#{1,6} |[-*+•] |\d+\. |> )/u;
const INLINE_MARKUP = /!\[([^\]]*)\]\([^)\n]+\)|\[([^\]]+)\]\([^)\n]+\)|\*\*\*([^*\n]+)\*\*\*|\*\*([^*\n]+)\*\*|\*([^*\n]+)\*|~~([^~\n]+)~~|`([^`\n]+)`|(?<![\p{L}\p{N}_])(?:___([^_\n]+)___|__([^_\n]+)__|_([^_\n]+)_)(?![\p{L}\p{N}_])/gu;
const TABLE_DIVIDER = /^[\t ]*\|?[\t ]*:?-{1,}:?[\t ]*(?:\|[\t ]*:?-{1,}:?[\t ]*)+\|?[\t ]*$|^[\t ]*\|[\t ]*:?-{1,}:?[\t ]*\|[\t ]*$/u;
const FENCE_LINE = /^[\t ]*`{3,}[^`]*$/u;
const divider = (line: string) => /^---[ \t]*$/.test(line);

function stripInline(line: string): string {
  return line.replace(INLINE_MARKUP, (_, ...groups: (string | undefined)[]) =>
    groups.slice(0, 10).find((part): part is string => part !== undefined) ?? '');
}

function tableCellsToPlain(line: string): string {
  const trimmed = line.trim().replace(/^\|(?!\|)|(?<![\\|])\|$/gu, '');
  return trimmed.split(/(?<!\\)\|/gu).map(cell => stripInline(cell.trim().replace(/\\\|/gu, '|'))).join('\t');
}

export function plainSheetProse(value: string): string {
  const lines = value.split(/\r?\n/u);
  const out: string[] = [];
  let inFence = false;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? '';
    if (FENCE_LINE.test(line)) {
      inFence = !inFence;
      continue;
    }
    if (inFence) {
      out.push(line);
      continue;
    }
    if (i + 1 < lines.length && line.includes('|') && TABLE_DIVIDER.test(lines[i + 1] ?? '')) {
      out.push(tableCellsToPlain(line));
      i++;
      while (i + 1 < lines.length && (lines[i + 1] ?? '').trim() && (lines[i + 1] ?? '').includes('|')) {
        i++;
        out.push(tableCellsToPlain(lines[i] ?? ''));
      }
      continue;
    }
    out.push(divider(line) ? '' : stripInline(line.replace(BLOCK_MARKER, '')));
  }
  return out.join('\n');
}

function protectTokens(ranges: readonly TextRange[], original: string, renderText: (text: string) => ReactNode): ProtectedToken[] {
  return ranges.map(range => ({
    start: range.start,
    end: range.end,
    node: renderText(original.slice(range.start, range.end)),
  }));
}

export function InlineSheetProse({ value, renderText = text => text, protectedRanges }: {
  value: string; renderText?: (text: string) => ReactNode; protectedRanges?: readonly TextRange[]
}) {
  return (
    <ProseMarkdown
      inline
      variant="sheet"
      value={value}
      renderText={renderText}
      {...(protectedRanges?.length ? { collectTokens: (_masked, original) => protectTokens(protectedRanges, original, renderText) } : {})}
    />
  );
}

const identity = (text: string): ReactNode => text;

export const SheetProse = memo(function SheetProse({ value, renderText, protectRanges, lineParagraphs = false }: {
  value: string;
  renderText?: (text: string) => ReactNode;
  protectRanges?: (text: string) => readonly TextRange[];
  /** Native spell source text uses newline-separated paragraphs. */
  lineParagraphs?: boolean;
}) {
  const leaf = renderText ?? identity;
  const collectTokens = useCallback(
    (masked: string, original: string) => protectTokens(protectRanges ? protectRanges(masked) : [], original, leaf),
    [protectRanges, leaf],
  );
  return (
    <div className="user-select-text font-default-longform tidy-sheet-prose">
      <ProseMarkdown
        variant="sheet"
        value={value}
        lineParagraphs={lineParagraphs}
        {...(renderText ? { renderText } : {})}
        {...(protectRanges ? { collectTokens } : {})}
      />
    </div>
  );
});
