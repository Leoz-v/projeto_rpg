import { createContext, Fragment, useContext, useState, type ReactNode } from 'react';
import { inlineRolls, type InlineDescriptionRoll } from '../../../shared/protocol/inline-rolls';
import { createNativeDicePreferences } from '../dice/native/table-preferences';
import { sendIntent } from '../store/table';
import { findCodeSpans, maskRanges, ProseMarkdown, type ProtectedToken } from './ProseMarkdown';
import { damageTerm, ruleText } from './RuleText';

export const ChatReader = createContext<{ campaignId: string; playerId: string } | null>(null);

function Roll({ action, compact = false }: { action: InlineDescriptionRoll; compact?: boolean }) {
  const reader = useContext(ChatReader);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { formula, visibility, label } = action;
  const secret = visibility === 'gm';
  const submit = async () => {
    if (busy || !reader) return;
    setBusy(true);
    try {
      // A manual roll by the reader. Shared text cannot invoke actor actions.
      const data = {
        formula, visibility,
        ...(label !== formula ? { label } : {}),
        ...(secret ? {} : {
          interactive: createNativeDicePreferences(reader.campaignId, reader.playerId, localStorage).getInteractive(),
        }),
      };
      setError(await sendIntent({ kind: 'dice.roll', data }));
    } catch {
      setError('Não foi possível rolar os dados.');
    } finally {
      setBusy(false);
    }
  };
  return <>
    <button type="button" className="chat-inline-roll" disabled={busy || !reader} onClick={() => void submit()}
      aria-label={(secret ? 'Rolagem secreta' : 'Rolagem pública') + ' · ' + (label === formula ? '' : label + ' · ') + formula}
      title={(secret ? 'Rolar em segredo para o mestre' : 'Rolar em público') + ' · ' + formula}>
      <i aria-hidden="true" className={secret ? 'fa-solid fa-lock' : 'fa-solid fa-dice-d20'} />
      {secret && 'Secreta · '}{!compact && label !== formula && label + ' · '}{formula}
    </button>
    {error && <span role="alert" className="error">{error}</span>}
  </>;
}

function Spoiler({ text }: { text: string }) {
  const [visible, setVisible] = useState(false);
  return <button type="button" className="chat-spoiler" aria-expanded={visible}
    title={visible ? 'Ocultar trecho' : 'Revelar trecho'} onClick={() => { setVisible(!visible); }}>
    {visible ? text : 'Revelar spoiler'}
  </button>;
}

const spoilerPattern = /\|\|(.+?)\|\|/gu;
const emphasisBoundary = /\*\*\*(?!\s)([^*\n]+)(?<!\s)\*\*\*|\*\*([^*\n]+)\*\*|\*([^*\n]+)\*|~~([^~\n]+)~~|(?<![\p{L}\p{N}_])(?:___(?!\s)([^_\n]+)(?<!\s)___|__([^_\n]+)__|_([^_\n]+)_)(?![\p{L}\p{N}_])/gu;

export function chatRuleText(text: string): ReactNode {
  return ruleText(text, 'chat');
}

/** Collect chat spoilers and inline rolls outside code spans. Spoilers stay opaque to rolls. */
export function collectChatTokens(masked: string, original: string): ProtectedToken[] {
  const spoilers: ProtectedToken[] = [];
  for (const match of masked.matchAll(spoilerPattern)) {
    const start = match.index;
    const end = start + match[0].length;
    const inner = original.slice(start + 2, end - 2);
    spoilers.push({ start, end, node: <Spoiler key={inner} text={inner} /> });
  }
  const withoutSpoilers = maskRanges(masked, spoilers);
  const rolls: ProtectedToken[] = inlineRolls(withoutSpoilers)
    .filter(action => !action.label.includes('||'))
    .map(action => ({
      start: action.offset,
      end: action.offset + action.marker.length,
      node: <Roll action={action} />,
    }));
  return [...spoilers, ...rolls];
}

export function formatField(label: string, value: string, title: string) {
  if (label === 'Cargas') {
    const charges = /^(\d+)\s*\/\s*(\d+)$/u.exec(value);
    const total = Number(charges?.[2]);
    const available = Number(charges?.[1]);
    if (total > 0 && total <= 10 && available <= total) {
      return <span className="rule-charges">{value}<span aria-hidden="true">
        {Array.from({ length: total }, (_, i) => <i key={i} data-filled={i < available} />)}
      </span></span>;
    }
  }
  if (label === 'Tipo de dano' && !value.includes('||')) {
    return value.split(', ').map((word, index) => <Fragment key={index}>
      {index > 0 && ', '}{damageTerm(word) ?? word}
    </Fragment>);
  }
  if (label === 'Fórmula' || label === 'Versátil' || label === 'Dano') {
    if (label === 'Fórmula' && value.includes(' / ') && !value.includes('||')) {
      return value.split(' / ').map((formula, i) => <Fragment key={i}>
        {i > 0 && ' / '}{rollField(label, formula, title)}
      </Fragment>);
    }
    return rollField(label, value, title);
  }
  return formatLine(value);
}

function rollField(label: string, value: string, title: string) {
  // Only strip a known damage type. Never silently discard an unknown modifier.
  const last = value.lastIndexOf(' ');
  const type = last > 0 ? damageTerm(value.slice(last + 1)) : undefined;
  const formula = (type ? value.slice(0, last) : value).replace(/−/gu, '-').replace(/(?<!\d)d(?=\d)/giu, '1d');
  if (/^[\d+\-d \t]+$/iu.test(formula)) {
    const [action] = inlineRolls('[[/r ' + formula + ']]');
    if (action) {
      const caption = title.includes('||') ? label : title + ' · ' + label;
      return <><Roll compact action={{ ...action, label: caption.length <= 100 ? caption : label }} />{type && <> {type}</>}</>;
    }
  }
  return formatLine(value);
}

// Keep whole spoilers, inline rolls, code spans and emphasis intact when shortening a card.
export function lineExcerpt(line: string, limit: number) {
  const codeSpans = findCodeSpans(line);
  const masked = maskRanges(line, codeSpans);
  const opaque = [...codeSpans, ...collectChatTokens(masked, line)].sort((a, b) => a.start - b.start);
  const boundary = line.lastIndexOf(' ', limit);
  let cut = boundary > limit / 2 ? boundary : limit;
  for (const span of opaque) {
    if (span.start < cut && span.end > cut) cut = span.start;
  }
  for (const match of maskRanges(line, opaque).matchAll(emphasisBoundary)) {
    if (match.index >= cut) break;
    if (match.index + match[0].length > cut) cut = match.index;
  }
  return line.slice(0, cut).replace(/[\uD800-\uDBFF]$/u, '');
}

export function formatLine(line: string) {
  if (!/[*_~`[\]|\\]/u.test(line)) return ruleText(line, 'chat');
  return <ProseMarkdown inline value={line} collectTokens={collectChatTokens} renderText={chatRuleText} />;
}
