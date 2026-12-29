import { memo, useId, useState } from 'react';
import { Icon } from './Icon';
import { chatRuleText, collectChatTokens, formatField, formatLine, lineExcerpt } from './ChatInline';
import { ProseMarkdown } from './ProseMarkdown';

const PLAIN_CHAT_FAST_PATH = /[*_~`[\]|\\#><&\r\n]|^(?:[-+•] |\d+\. )/u;

export const ChatText = memo(function ChatText({ text, rules = false }: { text: string; rules?: boolean }) {
  if (!rules && !PLAIN_CHAT_FAST_PATH.test(text)) {
    return (
      <div className="chat-text">
        <p>{chatRuleText(text)}</p>
      </div>
    );
  }
  return (
    <div className={rules ? 'chat-text rules-text' : 'chat-text'}>
      <ProseMarkdown
        value={text}
        lineParagraphs={rules}
        srdHeadings={rules}
        collectTokens={collectChatTokens}
        renderText={chatRuleText}
      />
    </div>
  );
});

const field = /^(Nível|Escola|Conjuração|Alcance|Área|Duração|Componentes|Salvaguarda|Fórmula|Tipo de dano|Requisitos|Raridade|Dano|Versátil|CA|Peso|Propriedades|Sintonia|Cargas): (.+)$/u;

function cardFields(first: string) {
  const lines = first.split(/\r?\n/u);
  if (lines.length > 16) return [];
  const pairs = lines.map(line => field.exec(line));
  if (pairs.some(pair => !pair)) return [];
  return pairs.map(pair => ({ label: pair?.[1] ?? '', value: pair?.[2] ?? '' }));
}

// Keep whole lines when possible and never cut a marked-up fragment open.
function excerpt(text: string) {
  const lines = text.split('\n', 9);
  if (text.length <= 460 && lines.length <= 8) return text;
  let result = '';
  for (const line of lines.slice(0, 6)) {
    if (result.length + line.length > 300) {
      if (result) break;
      result = lineExcerpt(line, 300);
      break;
    }
    result += line + '\n';
  }
  return result.trimEnd() + '…';
}

function CardBody({ text }: { text: string }) {
  const [expanded, setExpanded] = useState(false);
  const id = useId();
  const preview = excerpt(text);
  return <>
    <div id={id}><ChatText text={expanded ? text : preview} rules /></div>
    {preview !== text && <button type="button" className="link rule-expand" aria-controls={id} aria-expanded={expanded}
      onClick={() => { setExpanded(!expanded); }}>
      {expanded ? 'Recolher descrição' : 'Ler descrição completa'}
    </button>}
  </>;
}

// Mesmo formato de itemDescriptionChatMessage e spellChatMessage, inclusive no histórico.
// Uma mensagem sempre mantém o autor real e nunca ganha o estado de uma rolagem.
export const ChatMessage = memo(function ChatMessage({ text }: { text: string }) {
  const [title, ...sections] = text.split(/\r?\n\r?\n/u);
  const reference = /^(Característica|Magia|Item): (.+)$/u.exec(title ?? '');
  if (!reference || !sections.length) return <ChatText text={text} />;

  const spell = reference[1] === 'Magia';
  const item = reference[1] === 'Item';
  const first = sections[0] ?? '';
  // Feature shares distinguish explicit "Origem: ..." metadata from prose while
  // keeping historical single-line source labels intact.
  const fields = spell || item ? cardFields(first) : [];
  if (fields.length) sections.shift();
  const explicitSource = !item && !spell && /^Origem:\s+\S/u.test(first);
  const legacyFeatureSource = !item && !spell && sections.length > 1 &&
    !first.includes('\n') &&
    first.length <= 80 &&
    !/[*~`#>]/u.test(first) &&
    !/^(?:[-+] |\d+\. )/u.test(first) &&
    !/[.!?](?:\s|$)/u.test(first);
  const rawMetadata = fields.length ? undefined : spell
    ? (first.includes(' · ') && !first.includes('\n') || /^(Truque|\d+º círculo)( · |$)/u.test(first) ? sections.shift() : undefined)
    : (explicitSource || legacyFeatureSource ? sections.shift() : undefined);
  const metadata = rawMetadata?.replace(/^Origem:\s+/u, '');
  const description = sections.join('\n\n');
  const badge = fields.find(pair => pair.label === (item ? 'Raridade' : 'Nível'));
  const rarity = item && badge && /^(Comum|Incomum|Raro|Muito raro|Lendário|Artefato)$/u.test(badge.value) ? badge.value : undefined;
  const school = fields.find(pair => pair.label === 'Escola');
  const facts = fields.filter(pair => pair !== badge && pair !== school);
  const name = reference[2] ?? '';
  const upgrade = spell ? /(?:^|\n)(?:#{1,3} )?(?:\*\*)?(Using a Higher-Level Spell Slot|At Higher Levels|Em [Cc]írculos [Ss]uperiores|Usando um [Ee]spaço de [Mm]agia de [Cc]írculo [Ss]uperior)[.:]?(?:\*\*)?(?: |\n)+/iu.exec(description) : null;
  const body = upgrade ? description.slice(0, upgrade.index).trimEnd() : description;
  return (
    <article className="shared-rule" data-rarity={rarity}>
      <div className="rule-header">
        <div className="rule-kind"><Icon name={spell ? 'book-open' : item ? 'cubes' : 'feather-pointed'} /> {reference[1]}</div>
        {badge && <span className="rule-badge">{formatLine(badge.value)}</span>}
      </div>
      <h3>{name.includes('||') ? formatLine(name) : name}</h3>
      {school && <div className="rule-school">{formatLine(school.value)}</div>}
      {facts.length > 0 && <dl className="rule-fields">
        {facts.map(({ label, value }, i) => <div key={i}><dt>{label}</dt><dd>{formatField(label, value, name)}</dd></div>)}
      </dl>}
      {metadata && <div className="rule-source">{metadata.includes('||') ? formatLine(metadata) : metadata}</div>}
      {body && <CardBody text={body} />}
      {upgrade && <details className="rule-upgrade">
        <summary>{upgrade[1]}</summary>
        <ChatText text={description.slice(upgrade.index + upgrade[0].length)} rules />
      </details>}
    </article>
  );
});
