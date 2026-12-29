import { Children, Fragment, memo, useMemo, type ReactNode } from 'react';
import Markdown, { type Components, type Options } from 'react-markdown';
import remarkGfm from 'remark-gfm';

export interface TextRange {
  start: number;
  end: number;
}

export interface ProtectedToken extends TextRange {
  node: ReactNode;
}

/** Find CommonMark inline/fenced code spans so VTT tokens inside code stay literal. */
export function findCodeSpans(text: string): TextRange[] {
  const ranges: TextRange[] = [];
  let i = 0;
  while (i < text.length) {
    if (text[i] !== '`') {
      i++;
      continue;
    }
    const start = i;
    while (i < text.length && text[i] === '`') i++;
    const ticks = i - start;
    const fence = '`'.repeat(ticks);
    let close = -1;
    let search = i;
    while (search < text.length) {
      const idx = text.indexOf(fence, search);
      if (idx < 0) break;
      const before = idx > 0 ? text[idx - 1] : '';
      const after = text[idx + ticks] ?? '';
      if (before !== '`' && after !== '`') {
        close = idx + ticks;
        break;
      }
      search = idx + 1;
    }
    if (close >= 0) {
      ranges.push({ start, end: close });
      i = close;
    }
  }
  return ranges;
}

export function maskRanges(text: string, ranges: readonly TextRange[]): string {
  if (!ranges.length) return text;
  let result = '';
  let offset = 0;
  for (const range of ranges) {
    if (range.start < offset) continue;
    result += text.slice(offset, range.start) + '_'.repeat(range.end - range.start);
    offset = range.end;
  }
  return result + text.slice(offset);
}

const GFM_TABLE_DIVIDER = /^[\t ]*\|?[\t ]*:?-{1,}:?[\t ]*(?:\|[\t ]*:?-{1,}:?[\t ]*)+\|?[\t ]*$|^[\t ]*\|[\t ]*:?-{1,}:?[\t ]*\|[\t ]*$/u;

function escapeCodePipesInLine(line: string): string {
  const spans = findCodeSpans(line);
  if (!spans.length) return line;
  let result = '';
  let offset = 0;
  for (const span of spans) {
    result += line.slice(offset, span.start) + line.slice(span.start, span.end).replace(/(?<!\\)\|/gu, '\\|');
    offset = span.end;
  }
  return result + line.slice(offset);
}

/** GFM splits table cells on unescaped pipes even inside code spans unless escaped as `\|`. */
function escapeTableCodePipes(source: string): string {
  if (!source.includes('|') || !source.includes('`')) return source;
  const lines = source.split(/\r?\n/u);
  let changed = false;
  for (let i = 0; i + 1 < lines.length; i++) {
    const header = lines[i] ?? '';
    const divider = lines[i + 1] ?? '';
    if (!header.includes('|') || !GFM_TABLE_DIVIDER.test(divider)) continue;
    const escapedHeader = escapeCodePipesInLine(header);
    if (escapedHeader !== header) {
      lines[i] = escapedHeader;
      changed = true;
    }
    let row = i + 2;
    while (row < lines.length) {
      const current = lines[row] ?? '';
      if (!current.trim() || !current.includes('|')) break;
      const escaped = escapeCodePipesInLine(current);
      if (escaped !== current) {
        lines[row] = escaped;
        changed = true;
      }
      row++;
    }
    i = row - 1;
  }
  return changed ? lines.join('\n') : source;
}

function chooseSentinel(text: string): [string, string] {
  for (let code = 0xe000; code < 0xf8fe; code += 2) {
    const open = String.fromCharCode(code);
    const close = String.fromCharCode(code + 1);
    if (!text.includes(open) && !text.includes(close)) return [open, close];
  }
  let tag = 'VTTTOK';
  while (text.includes(tag)) tag += 'X';
  return ['\uE000' + tag + ':', ':' + tag + '\uE001'];
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');
}

interface MdNode {
  type: string;
  value?: string;
  ordered?: boolean;
  start?: number | null;
  children?: MdNode[];
  position?: { start?: { offset?: number } };
  data?: { hProperties?: Record<string, unknown> };
}

interface HastNode {
  type: string;
  tagName?: string;
  value?: string;
  children?: HastNode[];
}

interface ProcessorContext {
  data: () => unknown;
}

function visitMd(node: MdNode, visitor: (node: MdNode) => void) {
  visitor(node);
  if (!node.children) return;
  for (const child of node.children) visitMd(child, visitor);
}

function visitHast(node: HastNode, visitor: (node: HastNode) => void) {
  visitor(node);
  if (!node.children) return;
  for (const child of node.children) visitHast(child, visitor);
}

function pushMicromarkDisable(ctx: ProcessorContext, constructs: readonly string[]) {
  const data = ctx.data() as { micromarkExtensions?: unknown[] };
  const list = data.micromarkExtensions ?? (data.micromarkExtensions = []);
  list.push({ disable: { null: constructs } });
}

function remarkDisableBlockSetext(this: ProcessorContext) {
  pushMicromarkDisable(this, ['setextUnderline', 'codeIndented']);
}

function remarkInlineOnly(this: ProcessorContext) {
  pushMicromarkDisable(this, ['headingAtx', 'setextUnderline', 'thematicBreak', 'list', 'blockQuote', 'codeIndented', 'codeFenced', 'table']);
}

function remarkNormalizeBoldItalic() {
  return (tree: MdNode) => {
    visitMd(tree, node => {
      if (node.type === 'emphasis' && node.children?.length === 1 && node.children[0]?.type === 'strong') {
        const inner = node.children[0];
        node.type = 'strong';
        node.children = [{ type: 'emphasis', children: inner.children ?? [] }];
      }
    });
  };
}

function remarkPreserveListOrdinals() {
  return (tree: MdNode, file: { value?: unknown }) => {
    const source = typeof file.value === 'string' ? file.value : '';
    if (!source) return;
    visitMd(tree, node => {
      if (node.type !== 'list' || !node.ordered || !node.children) return;
      let nextOrdinal = 1;
      let customStart = false;
      for (let i = 0; i < node.children.length; i++) {
        const item = node.children[i];
        if (item?.type !== 'listItem') continue;
        const offset = item.position?.start?.offset;
        if (offset === undefined) {
          nextOrdinal++;
          continue;
        }
        const match = /^(\d+)[.)]/u.exec(source.slice(offset));
        const ordinal = match ? Number(match[1]) : nextOrdinal;
        const valid = Number.isSafeInteger(ordinal) && ordinal >= 0 && ordinal <= 2147483647;
        if (valid && ordinal !== nextOrdinal) {
          if (i === 0) customStart = true;
          item.data = { ...item.data, hProperties: { ...item.data?.hProperties, value: ordinal } };
        }
        nextOrdinal = (valid ? ordinal : nextOrdinal) + 1;
      }
      if (customStart) node.start = 1;
    });
  };
}

function splitParagraphByLines(paragraph: MdNode): MdNode[] {
  const children = paragraph.children ?? [];
  const groups: MdNode[][] = [[]];
  for (const child of children) {
    if (child.type === 'text' && typeof child.value === 'string' && child.value.includes('\n')) {
      const parts = child.value.split(/\r?\n/u);
      for (let i = 0; i < parts.length; i++) {
        const segment = parts[i] ?? '';
        if (segment) groups[groups.length - 1]?.push({ type: 'text', value: segment });
        if (i < parts.length - 1) groups.push([]);
      }
    } else {
      groups[groups.length - 1]?.push(child);
    }
  }
  return groups.filter(group => group.length > 0).map(group => ({ type: 'paragraph', children: group }));
}

function remarkLineParagraphs() {
  return (tree: MdNode) => {
    visitMd(tree, node => {
      if (!node.children || node.type === 'blockquote') return;
      const next: MdNode[] = [];
      let changed = false;
      for (const child of node.children) {
        if (child.type === 'paragraph') {
          const split = splitParagraphByLines(child);
          if (split.length > 1) {
            next.push(...split);
            changed = true;
            continue;
          }
        }
        next.push(child);
      }
      if (changed) node.children = next;
    });
  };
}

// O SRD separa o título de cada opção com ponto, sem marcação.
const SRD_HEADING = /^((?:\p{Lu}[\p{L}’-]*|of|a|the|at|on|or|de|da|do|das|dos|em|e|ou)(?: (?:\p{Lu}[\p{L}’-]*|of|a|the|at|on|or|de|da|do|das|dos|em|e|ou)){0,6}[.:])([ \t]+)(.*)$/su;

function remarkSrdHeadings() {
  return (tree: MdNode) => {
    visitMd(tree, node => {
      if (node.type !== 'paragraph' || !node.children?.length) return;
      const first = node.children[0];
      if (first?.type !== 'text' || typeof first.value !== 'string') return;
      const match = SRD_HEADING.exec(first.value);
      if (!match?.[1] || !match[2]) return;
      const rest = match[3] ?? '';
      if (!rest && node.children.length <= 1) return;
      node.children.splice(0, 1,
        { type: 'strong', children: [{ type: 'text', value: match[1] }] },
        { type: 'text', value: match[2] + rest },
      );
    });
  };
}

const STRIP_WS_TAGS = new Set(['ul', 'ol', 'table', 'thead', 'tbody', 'tr', 'blockquote']);
const NESTED_BLOCK_TAGS = new Set(['ul', 'ol', 'p', 'blockquote', 'pre', 'table']);

function isNestedBlock(node: HastNode | undefined): boolean {
  return node?.type === 'element' && typeof node.tagName === 'string' && NESTED_BLOCK_TAGS.has(node.tagName);
}

function rehypeCleanWhitespace() {
  return (tree: HastNode) => {
    visitHast(tree, node => {
      if (!node.children) return;
      if (node.type === 'root' || (node.type === 'element' && node.tagName && STRIP_WS_TAGS.has(node.tagName))) {
        node.children = node.children.filter(child => !(child.type === 'text' && /^[\r\n\t ]+$/u.test(child.value ?? '')));
      }
      if (node.type === 'element' && node.tagName === 'li') {
        const list = node.children;
        node.children = list.filter((child, index) => {
          if (child.type !== 'text' || !/^[\r\n\t ]+$/u.test(child.value ?? '')) return true;
          return !isNestedBlock(list[index - 1]) && !isNestedBlock(list[index + 1]);
        });
      }
      if (node.type === 'element' && node.tagName === 'blockquote' && node.children.length === 1 && node.children[0]?.type === 'element' && node.children[0].tagName === 'p') {
        node.children = node.children[0].children ?? [];
      }
    });
  };
}

const GFM_PLUGIN: NonNullable<Options['remarkPlugins']>[number] = [remarkGfm, { singleTilde: false }];
const BLOCK_REMARK_PLUGINS: NonNullable<Options['remarkPlugins']> = [
  remarkDisableBlockSetext, GFM_PLUGIN, remarkPreserveListOrdinals, remarkNormalizeBoldItalic,
];
const LINE_PARAGRAPHS_REMARK_PLUGINS: NonNullable<Options['remarkPlugins']> = [
  remarkDisableBlockSetext, GFM_PLUGIN, remarkPreserveListOrdinals, remarkLineParagraphs, remarkNormalizeBoldItalic,
];
const RULES_REMARK_PLUGINS: NonNullable<Options['remarkPlugins']> = [
  remarkDisableBlockSetext, GFM_PLUGIN, remarkPreserveListOrdinals, remarkLineParagraphs, remarkSrdHeadings, remarkNormalizeBoldItalic,
];
const INLINE_REMARK_PLUGINS: NonNullable<Options['remarkPlugins']> = [
  remarkInlineOnly, GFM_PLUGIN, remarkNormalizeBoldItalic,
];
const REHYPE_PLUGINS: NonNullable<Options['rehypePlugins']> = [rehypeCleanWhitespace];

/** Only safe presentation elements. Never render links, images, HTML, or form controls. */
const BLOCK_ALLOWED = [
  'p', 'strong', 'em', 'del', 'code', 'pre', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
  'ul', 'ol', 'li', 'blockquote', 'hr', 'table', 'thead', 'tbody', 'tr', 'th', 'td', 'br',
] as const;
const INLINE_ALLOWED = ['p', 'strong', 'em', 'del', 'code', 'br'] as const;

export interface ProseMarkdownProps {
  value: string;
  inline?: boolean;
  lineParagraphs?: boolean;
  srdHeadings?: boolean;
  variant?: 'chat' | 'sheet';
  collectTokens?: (masked: string, original: string) => readonly ProtectedToken[];
  renderText?: (text: string) => ReactNode;
}

export const ProseMarkdown = memo(function ProseMarkdown({
  value,
  inline = false,
  lineParagraphs = false,
  srdHeadings = false,
  variant = 'chat',
  collectTokens,
  renderText,
}: ProseMarkdownProps) {
  const { markdown, tokens, sentinelPattern } = useMemo(() => {
    let next = value;
    const map = new Map<string, ReactNode>();
    let pattern: RegExp | null = null;

    if (collectTokens) {
      const codeSpans = findCodeSpans(value);
      const masked = maskRanges(value, codeSpans);
      const collected = [...collectTokens(masked, value)].sort((a, b) => a.start - b.start);
      if (collected.length) {
        const [open, close] = chooseSentinel(value);
        let rebuilt = '';
        let offset = 0;
        let id = 0;
        for (const token of collected) {
          if (token.start < offset || token.end <= token.start) continue;
          const key = String(id++);
          map.set(key, token.node);
          rebuilt += value.slice(offset, token.start) + open + key + close;
          offset = token.end;
        }
        rebuilt += value.slice(offset);
        next = rebuilt;
        if (map.size) {
          pattern = new RegExp(escapeRegExp(open) + '(\\d+)' + escapeRegExp(close), 'gu');
        }
      }
    }

    if (!inline) {
      next = escapeTableCodePipes(next).replace(/^( *)• +/gmu, '$1- ');
    }
    return { markdown: next, tokens: map, sentinelPattern: pattern };
  }, [value, inline, collectTokens]);

  const components = useMemo<Components>(() => {
    const renderLeaf = (text: string): ReactNode => {
      if (!sentinelPattern) return renderText ? renderText(text) : text;
      const nodes: ReactNode[] = [];
      let offset = 0;
      sentinelPattern.lastIndex = 0;
      for (const match of text.matchAll(sentinelPattern)) {
        if (match.index > offset) {
          const segment = text.slice(offset, match.index);
          nodes.push(<Fragment key={'t' + String(offset)}>{renderText ? renderText(segment) : segment}</Fragment>);
        }
        const key = match[1] ?? '';
        nodes.push(<Fragment key={'k' + String(match.index)}>{tokens.get(key)}</Fragment>);
        offset = match.index + match[0].length;
      }
      if (offset === 0) return renderText ? renderText(text) : text;
      if (offset < text.length) {
        const tail = text.slice(offset);
        nodes.push(<Fragment key="tail">{renderText ? renderText(tail) : tail}</Fragment>);
      }
      return nodes;
    };

    const mapChildren = (children: ReactNode): ReactNode => {
      if (!sentinelPattern && !renderText) return children;
      return Children.map(children, child => (typeof child === 'string' ? renderLeaf(child) : child));
    };

    const sheet = variant === 'sheet';
    const headingClass = (level: 1 | 2 | 3) =>
      sheet ? (level === 1 ? 'font-title-medium color-text-gold' : 'font-title-small color-text-gold') : undefined;

    return {
      p: ({ children }) => inline
        ? <>{mapChildren(children)}</>
        : <p style={sheet ? { whiteSpace: 'pre-wrap' } : undefined}>{mapChildren(children)}</p>,
      strong: ({ children }) => <strong>{mapChildren(children)}</strong>,
      em: ({ children }) => <em>{mapChildren(children)}</em>,
      del: ({ children }) => <s>{mapChildren(children)}</s>,
      code: ({ children }) => <code>{children}</code>,
      pre: ({ children }) => <pre>{children}</pre>,
      h1: ({ children }) => <h4 className={headingClass(1)}>{mapChildren(children)}</h4>,
      h2: ({ children }) => <h5 className={headingClass(2)}>{mapChildren(children)}</h5>,
      h3: ({ children }) => <h6 className={headingClass(3)}>{mapChildren(children)}</h6>,
      h4: ({ children }) => <h6 className={headingClass(3)}>{mapChildren(children)}</h6>,
      h5: ({ children }) => <h6 className={headingClass(3)}>{mapChildren(children)}</h6>,
      h6: ({ children }) => <h6 className={headingClass(3)}>{mapChildren(children)}</h6>,
      li: ({ children, value: itemValue }) => (
        <li {...(typeof itemValue === 'number' ? { value: itemValue } : {})}>{mapChildren(children)}</li>
      ),
      blockquote: ({ children }) => <blockquote>{mapChildren(children)}</blockquote>,
      hr: () => <hr className={sheet ? 'golden-fade' : undefined} />,
      table: ({ children }) => (
        <div className="prose-table" role="region" aria-label="Tabela" tabIndex={0}>
          <table>{children}</table>
        </div>
      ),
      th: ({ children, style }) => <th scope="col" style={style}>{mapChildren(children)}</th>,
      td: ({ children, style }) => <td style={style}>{mapChildren(children)}</td>,
    };
  }, [inline, variant, sentinelPattern, tokens, renderText]);

  const remarkPlugins = inline
    ? INLINE_REMARK_PLUGINS
    : srdHeadings
      ? RULES_REMARK_PLUGINS
      : lineParagraphs
        ? LINE_PARAGRAPHS_REMARK_PLUGINS
        : BLOCK_REMARK_PLUGINS;

  return (
    <Markdown
      remarkPlugins={remarkPlugins}
      rehypePlugins={REHYPE_PLUGINS}
      allowedElements={inline ? INLINE_ALLOWED : BLOCK_ALLOWED}
      unwrapDisallowed
      components={components}
    >
      {markdown}
    </Markdown>
  );
});
