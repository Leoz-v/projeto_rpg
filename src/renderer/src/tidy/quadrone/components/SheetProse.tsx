import { Fragment, type ReactNode } from 'react';

/** Safe reusable sheet prose. No HTML, external URLs or executable document commands. */
const INLINE = /(?:\*\*\*[^*\n]+\*\*\*|\*\*[^*\n]+\*\*|\*[^*\n]+\*|~~[^~\n]+~~)/g;
type InlineKind = 'text' | 'bold' | 'italic' | 'both' | 'strike';
interface TextRange { start: number; end: number }

function inlineSegments(value: string, protectedRanges: readonly TextRange[] = []): { kind: InlineKind; text: string }[] {
  // Explicit native roll actions are opaque to formatting, even when their label contains stars.
  // Mask their interiors for parsing only; all output comes from the original string.
  const mask = protectedRanges.reduce((text, range) => text.slice(0, range.start) + ' '.repeat(range.end - range.start) + text.slice(range.end), value);
  const result: { kind: InlineKind; text: string }[] = [];
  let offset = 0;
  for (const match of mask.matchAll(INLINE)) {
    const marker = match[0];
    const start = match.index;
    if (start > offset) result.push({ kind: 'text', text: value.slice(offset, start) });
    const kind = marker.startsWith('***') ? 'both' : marker.startsWith('**') ? 'bold' : marker.startsWith('~~') ? 'strike' : 'italic';
    const count = kind === 'both' ? 3 : kind === 'italic' ? 1 : 2;
    result.push({ kind, text: value.slice(start + count, start + marker.length - count) });
    offset = start + marker.length;
  }
  if (offset < value.length) result.push({ kind: 'text', text: value.slice(offset) });
  return result;
}

const BLOCK_MARKER = /^(?:#{1,3} |[-+] |\d+\. |> )/;
const divider = (line: string) => /^---[ \t]*$/.test(line);
export const plainSheetProse = (value: string): string => value.split(/\r?\n/).map(line =>
  divider(line) ? '' : inlineSegments(line.replace(BLOCK_MARKER, '')).map(part => part.text).join('')).join('\n');

export function InlineSheetProse({ value, renderText = text => text, protectedRanges }: {
  value: string; renderText?: (text: string) => ReactNode; protectedRanges?: readonly TextRange[]
}) {
  return <>{inlineSegments(value, protectedRanges).map(({kind, text}, i) =>
    kind === 'bold' ? <strong key={i}>{renderText(text)}</strong>
    : kind === 'italic' ? <em key={i}>{renderText(text)}</em>
    : kind === 'both' ? <strong key={i}><em>{renderText(text)}</em></strong>
    : kind === 'strike' ? <s key={i}>{renderText(text)}</s>
    : <Fragment key={i}>{renderText(text)}</Fragment>)}</>;
}

export function SheetProse({ value, renderLine, lineParagraphs = false }: {
  value: string; renderLine?: (text: string) => ReactNode;
  /** Native spell source text uses newline-separated paragraphs. */
  lineParagraphs?: boolean;
}) {
  const lines = value.split(/\r?\n/);
  const blocks: ReactNode[] = [];
  const render = renderLine ?? (text => <InlineSheetProse value={text}/>);
  for (let i = 0; i < lines.length;) {
    const line = lines[i] ?? '';
    if (!line.trim()) { i++; continue; }
    const heading = /^(#{1,3}) (.+)$/.exec(line);
    if (heading?.[1] && heading[2]) {
      const Heading = heading[1].length === 1 ? 'h4' : heading[1].length === 2 ? 'h5' : 'h6';
      blocks.push(<Heading key={i} className={heading[1].length === 1 ? 'font-title-medium color-text-gold' : 'font-title-small color-text-gold'}>{render(heading[2])}</Heading>); i++; continue;
    }
    if (divider(line)) { blocks.push(<hr key={i} className="golden-fade"/>); i++; continue; }
    if (line.startsWith('> ')) {
      const start = i;
      const quote: string[] = [];
      while (i < lines.length && lines[i]?.startsWith('> ')) { quote.push(lines[i]?.slice(2) ?? ''); i++; }
      blocks.push(<blockquote key={start}>{render(quote.join('\n'))}</blockquote>); continue;
    }
    const list = /^([-+] |(\d+)\. )(.+)$/.exec(line);
    if (list) {
      const numbered = list[2] !== undefined;
      const items: ReactNode[] = [];
      const start = i;
      let nextOrdinal = 1;
      while (i < lines.length) {
        const row = /^([-+] |(\d+)\. )(.+)$/.exec(lines[i] ?? '');
        if (!row || (row[2] !== undefined) !== numbered) break;
        const ordinal = Number(row[2]);
        const validOrdinal = numbered && Number.isSafeInteger(ordinal) && ordinal >= 0 && ordinal <= 2147483647;
        items.push(<li key={i} {...(validOrdinal && ordinal !== nextOrdinal ? { value: ordinal } : {})}>{render(row[3] ?? '')}</li>);
        nextOrdinal = (validOrdinal ? ordinal : nextOrdinal) + 1; i++;
      }
      blocks.push(numbered ? <ol key={start}>{items}</ol> : <ul key={start}>{items}</ul>);
      continue;
    }
    const start = i;
    const paragraph: string[] = [];
    while (i < lines.length && (lines[i] ?? '').trim() && (i === start || (!BLOCK_MARKER.test(lines[i] ?? '') && !divider(lines[i] ?? '')))) {
      paragraph.push(lines[i] ?? ''); i++;
      if (lineParagraphs) break;
    }
    blocks.push(<p key={start} style={{ whiteSpace: 'pre-wrap' }}>{render(paragraph.join('\n'))}</p>);
  }
  return <div className="user-select-text font-default-longform tidy-sheet-prose">{blocks}</div>;
}
