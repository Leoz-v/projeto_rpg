import { Fragment, type ReactNode, useId, useState } from 'react';
import { CONDITION_SUMMARIES } from '../../../shared/condition-summaries';
import { CONDITION_LABEL, DAMAGE_LABEL } from './sheet-labels';
import { compileReferences } from '../tidy/quadrone/features/description-references';

const findConditions = compileReferences(Object.entries(CONDITION_LABEL).map(([id, name]) => ({
  id, name, terms: name.endsWith('o') && id !== 'exhaustion' ? [id, name.slice(0, -1) + 'a', name + 's', name.slice(0, -1) + 'as'] : [id],
  summary: CONDITION_SUMMARIES[id as keyof typeof CONDITION_SUMMARIES],
})));

const damage = new Map(Object.entries(DAMAGE_LABEL).flatMap(([id, label]) =>
  [id, label.toLowerCase()].map(term => [term, id] as const)));
const symbols: Record<string, string> = {
  acid: 'flask', bludgeoning: 'hammer', cold: 'snowflake', fire: 'fire', force: 'burst',
  lightning: 'bolt', necrotic: 'skull', piercing: 'crosshairs', poison: 'flask-vial',
  psychic: 'brain', radiant: 'sun', slashing: 'khanda', thunder: 'cloud-bolt',
};

function Condition({ label, summary }: { label: string; summary: string }) {
  const id = useId();
  const [open, setOpen] = useState(false);
  return <>
    <button type="button" className="rule-condition" aria-expanded={open} aria-controls={open ? id : undefined} title="Consultar condição"
      onKeyDown={event => { if (event.key === 'Escape') setOpen(false); }}
      onClick={() => { setOpen(!open); }}>{label}</button>
    {open && <span id={id} className="rule-definition">{summary}</span>}
  </>;
}

const values = /(?<![\p{L}\p{N}_])(?:\d{0,3}d(?:100|20|12|10|8|6|4|3)(?:[ \t]*[+−-][ \t]*\d+)?|(?:CD|DC) \d{1,2}|(?:[+−-]?\d+ (?:CA|AC|PV|HP))|(?:CA|AC) \d+|desvantagem|vantagem|advantage|disadvantage|concentração|concentration|ação bônus|bonus action|reação|reaction)(?![\p{L}\p{N}_])/giu;
const damageWords = new RegExp('(?<![\\p{L}\\p{N}_])(?:' + [...damage.keys()].join('|') + ')(?![\\p{L}\\p{N}_])', 'giu');

export function damageTerm(word: string) {
  const id = damage.get(word.toLowerCase());
  if (!id) return;
  return <span data-damage={id}>
    <i aria-hidden="true" className={'fa-solid fa-' + (symbols[id] ?? 'burst')} /> {word}
  </span>;
}

function mechanics(text: string, sheet: boolean) {
  const nodes: ReactNode[] = [];
  let start = 0;
  for (const match of text.matchAll(values)) {
    const raw = match[0];
    const dice = /^\d*d\d/i.test(raw);
    const dc = /^(CD|DC) /i.test(raw);
    const tone = dice ? 'dice' : dc ? 'dc' : /\b(CA|AC)\b/i.test(raw) ? 'armor'
      : /^(desvantagem|disadvantage)/i.test(raw) ? 'negative'
      : /(?:PV|HP|vantagem|advantage)$/i.test(raw) ? 'positive' : 'action';
    nodes.push(text.slice(start, match.index));
    nodes.push(sheet ? <strong key={match.index}>{raw}</strong> :
      <span key={match.index} data-rule={tone} className={dice || dc ? 'rule-value' : 'rule-term'}>{raw}</span>);
    start = match.index + raw.length;
  }
  nodes.push(text.slice(start));
  return nodes;
}

/** Sheet references keep their own condition links and authorized roll controls. */
export function ruleText(text: string, mode: 'chat' | 'sheet') {
  const sheet = mode === 'sheet';
  if (sheet && text.includes('[[')) return text;
  const parts = sheet ? [{ text, reference: undefined }] : findConditions(text);
  return parts.map(({ text: part, reference }, index) => {
    if (reference) return <Condition key={index} label={part} summary={reference.summary} />;
    const nodes: ReactNode[] = [];
    let start = 0;
    for (const match of part.matchAll(damageWords)) {
      const word = match[0];
      if (!/(?:dano(?: de)?|\d+d\d+)\s*$/iu.test(part.slice(Math.max(0, match.index - 22), match.index))
        && !/^\s+damage\b/i.test(part.slice(match.index + word.length))) continue;
      nodes.push(<Fragment key={match.index}>{mechanics(part.slice(start, match.index), sheet)}</Fragment>);
      nodes.push(<Fragment key={'damage' + String(match.index)}>{damageTerm(word)}</Fragment>);
      start = match.index + word.length;
    }
    return <Fragment key={index}>{nodes}{mechanics(part.slice(start), sheet)}</Fragment>;
  });
}
