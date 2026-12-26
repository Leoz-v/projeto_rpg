import { memo, useState, type ReactNode } from 'react';
import { Icon } from './Icon';

// O texto de outras pessoas nunca vira HTML ou links. Só criamos os nós abaixo.
const inline = /`([^`\n]+)`|\*\*\*(?!\s)([^*\n]+)(?<!\s)\*\*\*|\*\*([^*\n]+)\*\*|\*([^*\n]+)\*|~~([^~\n]+)~~|\b(?:\d{0,3}d(?:100|20|12|10|8|6|4|3)(?:\s*[+−-]\s*\d+)?|(?:CD|DC) \d{1,2})\b/giu;

function formatLine(line: string) {
  const nodes: ReactNode[] = [];
  let from = 0;
  for (const match of line.matchAll(inline)) {
    const [raw, code, both, bold, italic, strike] = match;
    if (match.index > from) nodes.push(line.slice(from, match.index));
    if (code) nodes.push(<code key={match.index}>{code}</code>);
    else if (both) nodes.push(<strong key={match.index}><em>{both}</em></strong>);
    else if (bold) nodes.push(<strong key={match.index}>{bold}</strong>);
    else if (italic) nodes.push(<em key={match.index}>{italic}</em>);
    else if (strike) nodes.push(<s key={match.index}>{strike}</s>);
    else nodes.push(<span key={match.index} className="rule-value">{raw}</span>);
    from = match.index + raw.length;
  }
  nodes.push(line.slice(from));
  return nodes;
}

function paragraph(line: string, rules: boolean) {
  // O SRD separa o título de cada opção com ponto, sem marcação.
  const heading = rules && /^((?:[A-Z][\w’-]*|of|a|the|at|on|or)(?: (?:[A-Z][\w’-]*|of|a|the|at|on|or)){0,6}[.:])\s+(.+)$/u.exec(line);
  if (heading) return <><strong>{heading[1]}</strong> {formatLine(heading[2] ?? '')}</>;
  return formatLine(line);
}

export const ChatText = memo(function ChatText({ text, rules = false }: { text: string; rules?: boolean }) {
  const blocks: ReactNode[] = [];
  let list: ReactNode[] = [];
  let numbered = false;
  let nextOrdinal = 1;
  const endList = () => {
    if (list.length) blocks.push(numbered ? <ol key={blocks.length}>{list}</ol> : <ul key={blocks.length}>{list}</ul>);
    list = [];
    nextOrdinal = 1;
  };
  for (const line of text.split(/\r?\n/u)) {
    // Numbered lists, headings and separators are the same small, inert
    // formatting vocabulary the sheet description editor writes.
    const row = /^ *(?:[-*+•]|(\d+)\.) +(.+)$/u.exec(line);
    if (row) {
      const isNumbered = row[1] !== undefined;
      if (list.length && numbered !== isNumbered) endList();
      numbered = isNumbered;
      const ordinal = Number(row[1]);
      const validOrdinal = isNumbered && Number.isSafeInteger(ordinal) && ordinal >= 0 && ordinal <= 2147483647;
      list.push(<li key={list.length} {...(validOrdinal && ordinal !== nextOrdinal ? { value: ordinal } : {})}>{paragraph(row[2] ?? '', rules)}</li>);
      nextOrdinal = (validOrdinal ? ordinal : nextOrdinal) + 1;
      continue;
    }
    endList();
    const key = blocks.length;
    if (!line.trim()) {
      if (!rules) blocks.push(<br key={key} />);
    } else if (rules && /^---[ \t]*$/u.test(line)) {
      blocks.push(<hr key={key} />);
    } else if (rules && /^#{1,3} +/u.test(line)) {
      const heading = /^(#{1,3}) +(.+)$/u.exec(line);
      if (heading?.[2]) {
        const Heading = heading[1]?.length === 1 ? 'h4' : heading[1]?.length === 2 ? 'h5' : 'h6';
        blocks.push(<Heading key={key}>{formatLine(heading[2])}</Heading>);
      } else blocks.push(<p key={key}>{formatLine(line)}</p>);
    } else if (line.startsWith('> ')) {
      blocks.push(<blockquote key={key}>{formatLine(line.slice(2))}</blockquote>);
    } else {
      blocks.push(<p key={key}>{paragraph(line, rules)}</p>);
    }
  }
  endList();
  return <div className={rules ? 'chat-text rules-text' : 'chat-text'}>{blocks}</div>;
});

// Mesmo formato de itemDescriptionChatMessage e spellChatMessage, inclusive no histórico.
// Uma mensagem sempre mantém o autor real e nunca ganha o estado de uma rolagem.
export const ChatMessage = memo(function ChatMessage({ text }: { text: string }) {
  const [expanded, setExpanded] = useState(false);
  const [title, ...sections] = text.split(/\r?\n\r?\n/u);
  const reference = /^(Característica|Magia|Item): (.+)$/u.exec(title ?? '');
  if (!reference || !sections.length) return <ChatText text={text} />;

  const spell = reference[1] === 'Magia';
  const item = reference[1] === 'Item';
  const first = sections[0] ?? '';
  // Physical item shares always begin with prose, not mechanical metadata.
  // Feature shares distinguish explicit "Origem: ..." metadata from prose while
  // keeping historical single-line source labels intact.
  const explicitSource = !item && !spell && /^Origem:\s+\S/u.test(first);
  const legacyFeatureSource = !item && !spell && sections.length > 1 &&
    !first.includes('\n') &&
    first.length <= 80 &&
    !/[*~`#>]/u.test(first) &&
    !/^(?:[-+] |\d+\. )/u.test(first) &&
    !/[.!?](?:\s|$)/u.test(first);
  const rawMetadata = spell
    ? (sections.length > 1 || /^(Truque|\d+º círculo)( · |$)/u.test(first) ? sections.shift() : undefined)
    : (explicitSource || legacyFeatureSource ? sections.shift() : undefined);
  const metadata = rawMetadata?.replace(/^Origem:\s+/u, '');
  const description = sections.join('\n\n');
  const long = description.length > 460 || description.split('\n').length > 8;
  return (
    <article className="shared-rule">
      <div className="rule-kind"><Icon name={spell ? 'book-open' : item ? 'cubes' : 'feather-pointed'} /> {reference[1]}</div>
      <h3>{reference[2]}</h3>
      {metadata && <div className="rule-source">{metadata}</div>}
      {description && (
        <>
          <div className={long && !expanded ? 'rule-preview' : undefined}>
            <ChatText text={description} rules />
          </div>
          {long && (
            <button type="button" className="link" aria-expanded={expanded} onClick={() => { setExpanded(!expanded); }}>
              {expanded ? 'Recolher descrição' : 'Ler descrição completa'}
            </button>
          )}
        </>
      )}
    </article>
  );
});
