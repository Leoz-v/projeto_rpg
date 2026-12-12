import { memo, useState, type ReactNode } from 'react';
import { Icon } from './Icon';

// O texto de outras pessoas nunca vira HTML ou links. Só criamos os nós abaixo.
const inline = /`([^`\n]+)`|\*\*\*(?!\s)([^*\n]+)(?<!\s)\*\*\*|\*\*([^*\n]+)\*\*|\*([^*\n]+)\*|\b(?:\d{0,3}d(?:100|20|12|10|8|6|4|3)(?:\s*[+−-]\s*\d+)?|(?:CD|DC) \d{1,2})\b/giu;

function formatLine(line: string) {
  const nodes: ReactNode[] = [];
  let from = 0;
  for (const match of line.matchAll(inline)) {
    const [raw, code, both, bold, italic] = match;
    if (match.index > from) nodes.push(line.slice(from, match.index));
    if (code) nodes.push(<code key={match.index}>{code}</code>);
    else if (both) nodes.push(<strong key={match.index}><em>{both}</em></strong>);
    else if (bold) nodes.push(<strong key={match.index}>{bold}</strong>);
    else if (italic) nodes.push(<em key={match.index}>{italic}</em>);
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
  const endList = () => {
    if (list.length) blocks.push(<ul key={blocks.length}>{list}</ul>);
    list = [];
  };
  for (const line of text.split(/\r?\n/u)) {
    const bullet = /^ *[-*•] +(.+)$/u.exec(line);
    if (bullet) {
      list.push(<li key={list.length}>{paragraph(bullet[1] ?? '', rules)}</li>);
      continue;
    }
    endList();
    const key = blocks.length;
    if (!line.trim()) {
      if (!rules) blocks.push(<br key={key} />);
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
  const reference = /^(Característica|Magia): (.+)$/u.exec(title ?? '');
  if (!reference || !sections.length) return <ChatText text={text} />;

  const spell = reference[1] === 'Magia';
  const first = sections[0] ?? '';
  const metadata = sections.length > 1 || (spell && /^(Truque|\d+º círculo)( · |$)/u.test(first)) ? sections.shift() : undefined;
  const description = sections.join('\n\n');
  const long = description.length > 460 || description.split('\n').length > 8;
  return (
    <article className="shared-rule">
      <div className="rule-kind"><Icon name={spell ? 'book-open' : 'feather-pointed'} /> {reference[1]}</div>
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
