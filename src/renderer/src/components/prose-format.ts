export type ProseFormat =
  | 'bold'
  | 'italic'
  | 'strike'
  | 'code'
  | 'spoiler'
  | 'heading'
  | 'subheading'
  | 'paragraph'
  | 'bullet'
  | 'numbered'
  | 'quote'
  | 'divider'
  | 'table'
  | 'roll'
  | 'secret-roll';

export interface ProseEditResult {
  value: string;
  start: number;
  end: number;
}

const tableTemplate = '| d6 | Efeito |\n| --- | --- |\n| 1–3 | Texto |\n| 4–6 | Texto |';

export function insertProseBlock(value: string, first: number, last: number, format: 'divider' | 'table'): ProseEditResult {
  const start = first === 0 || value[first - 1] === '\n' ? first : value.indexOf('\n', last);
  const position = start < 0 ? value.length : start;
  const insertion = (position && value[position - 1] !== '\n' ? '\n' : '') + (format === 'table' ? tableTemplate : '---') + '\n';
  const caret = position + insertion.length;
  return { value: value.slice(0, position) + insertion + value.slice(position), start: caret, end: caret };
}

const INLINE_MARK: Partial<Record<ProseFormat, string>> = {
  bold: '**',
  italic: '*',
  strike: '~~',
  code: '`',
  spoiler: '||',
};

const BLOCK_PREFIX: Partial<Record<ProseFormat, string>> = {
  heading: '# ',
  subheading: '## ',
  paragraph: '',
  bullet: '- ',
  numbered: '1. ',
  quote: '> ',
};

export function applyProseFormat(value: string, first: number, last: number, format: ProseFormat): ProseEditResult {
  if (format === 'divider' || format === 'table') {
    return insertProseBlock(value, first, last, format);
  }
  if (format === 'roll' || format === 'secret-roll') {
    const formula = value.slice(first, last).trim() || '1d20';
    const prefix = format === 'secret-roll' ? '[[/gr ' : '[[/r ';
    const inserted = prefix + formula + ']]';
    const start = first + prefix.length;
    return {
      value: value.slice(0, first) + inserted + value.slice(last),
      start,
      end: start + formula.length,
    };
  }

  const inlineMark = INLINE_MARK[format];
  if (inlineMark !== undefined) {
    const selection = value.slice(first, last);
    const lines = selection.split('\n');
    const before = value.slice(0, first);
    const after = value.slice(last);
    const boldOnly = inlineMark === '*' && before.endsWith('**') && !before.endsWith('***');
    const undo = !boldOnly && before.endsWith(inlineMark) && after.startsWith(inlineMark);
    const replacement = undo
      ? selection.replaceAll(inlineMark + '\n' + inlineMark, '\n')
      : inlineMark + lines.join(inlineMark + '\n' + inlineMark) + inlineMark;
    const trim = undo ? inlineMark.length : 0;
    const inset = undo ? 0 : inlineMark.length;
    const replaceStart = first - trim;
    const replaceEnd = last + trim;
    return {
      value: value.slice(0, replaceStart) + replacement + value.slice(replaceEnd),
      start: replaceStart + inset,
      end: replaceStart + replacement.length - inset,
    };
  }

  const prefix = BLOCK_PREFIX[format] ?? '';
  const start = first <= 0 ? 0 : value.lastIndexOf('\n', first - 1) + 1;
  const following = value.indexOf('\n', last > first && value[last - 1] === '\n' ? last - 1 : last);
  const end = following < 0 ? value.length : following;
  const selection = value.slice(start, end);
  const lines = selection.split('\n');
  const undo = prefix !== '' && selection.length > 0 && lines.every(line =>
    !line || (prefix === '1. ' ? /^\d+\. /u.test(line) : line.startsWith(prefix)),
  );
  let ordinal = 0;
  const replacement = lines.map(line => {
    if (!line && lines.length > 1) return '';
    const body = line.replace(/^(?:#{1,3} |[-+*] |\d+\. |> )/u, '');
    return undo || !prefix ? body : (prefix === '1. ' ? String(++ordinal) + '. ' : prefix) + body;
  }).join('\n');
  const nextValue = value.slice(0, start) + replacement + value.slice(end);
  if (first === last) {
    const caret = Math.max(start, first + replacement.length - selection.length);
    return { value: nextValue, start: caret, end: caret };
  }
  return { value: nextValue, start, end: start + replacement.length };
}

export function proseShortcut(event: { key: string; code: string; ctrlKey: boolean; metaKey: boolean; altKey: boolean; shiftKey: boolean }): ProseFormat | undefined {
  if (!(event.ctrlKey || event.metaKey)) return undefined;
  if (event.altKey) return event.code === 'Digit1' ? 'heading' : undefined;
  if (event.shiftKey) {
    if (event.code === 'KeyX') return 'strike';
    if (event.code === 'Digit7') return 'numbered';
    if (event.code === 'Digit8') return 'bullet';
    return undefined;
  }
  const key = event.key.toLowerCase();
  if (key === 'b') return 'bold';
  if (key === 'i') return 'italic';
  if (key === 'e') return 'code';
  return undefined;
}
