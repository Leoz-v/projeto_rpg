import { Fragment, type ReactNode } from 'react';

/** Safe reusable sheet prose. No HTML, external URLs or executable document commands. */
const INLINE = /(\*\*[^*\n]+\*\*|\*[^*\n]+\*)/g;
export const plainSheetProse = (value: string): string => value.replace(/^(?:#{1,3} |[-+] |\d+\. )/gm, '').split(INLINE).map(part =>
  part.startsWith('**') && part.endsWith('**') && part.length > 4 ? part.slice(2, -2)
  : part.startsWith('*') && part.endsWith('*') && part.length > 2 ? part.slice(1, -1) : part).join('');

export function InlineSheetProse({ value, renderText = text => text }: { value: string; renderText?: (text: string) => ReactNode }) {
  return <>{value.split(INLINE).map((part, i) =>
    part.startsWith('**') && part.endsWith('**') && part.length > 4 ? <strong key={i}>{renderText(part.slice(2, -2))}</strong>
    : part.startsWith('*') && part.endsWith('*') && part.length > 2 ? <em key={i}>{renderText(part.slice(1, -1))}</em>
    : <Fragment key={i}>{renderText(part)}</Fragment>)}</>;
}

export function SheetProse({ value, renderLine }: { value: string; renderLine?: (text: string) => ReactNode }) {
  const lines = value.split(/\r?\n/);
  const blocks: ReactNode[] = [];
  const render = renderLine ?? (text => <InlineSheetProse value={text}/>);
  for (let i = 0; i < lines.length;) {
    const line = lines[i] ?? '';
    if (!line.trim()) { i++; continue; }
    const heading = /^(#{1,3}) (.+)$/.exec(line);
    if (heading?.[2]) { blocks.push(<h5 key={i} className="font-title-small color-text-gold">{render(heading[2])}</h5>); i++; continue; }
    const list = /^([-+] |\d+\. )(.+)$/.exec(line);
    if (list) {
      const numbered = /^\d/.test(list[1] ?? '');
      const items: ReactNode[] = [];
      const start = i;
      while (i < lines.length) {
        const row = /^([-+] |\d+\. )(.+)$/.exec(lines[i] ?? '');
        if (!row || /^\d/.test(row[1] ?? '') !== numbered) break;
        items.push(<li key={i}>{render(row[2] ?? '')}</li>); i++;
      }
      blocks.push(numbered ? <ol key={start}>{items}</ol> : <ul key={start}>{items}</ul>);
      continue;
    }
    const start = i;
    const paragraph: string[] = [];
    while (i < lines.length && (lines[i] ?? '').trim() && (i === start || !/^(#{1,3} |[-+] |\d+\. )/.test(lines[i] ?? ''))) {
      paragraph.push(lines[i] ?? ''); i++;
    }
    blocks.push(<p key={start} style={{ whiteSpace: 'pre-wrap' }}>{render(paragraph.join('\n'))}</p>);
  }
  return <div className="user-select-text font-default-longform tidy-sheet-prose">{blocks}</div>;
}
