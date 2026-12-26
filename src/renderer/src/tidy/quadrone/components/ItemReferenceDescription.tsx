import { InlineSheetProse, SheetProse } from './SheetProse';
import { Fragment, useEffect, useId, useRef, useState, type MouseEvent } from 'react';
import type { TidyConditionReference } from '../host-api';
import { descriptionReferences } from '../features/description-references';
import { inlineRolls, type InlineDescriptionRoll } from '../../../../../shared/protocol/inline-rolls';

function InlineRollButton({ action, request }: { action: InlineDescriptionRoll; request: (marker: string) => Promise<string | null> }) {
  const pending = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submit = async () => {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    setError(null);
    try {
      setError(await request(action.marker));
    } catch {
      setError('Não foi possível rolar os dados. Tente novamente.');
    } finally {
      pending.current = false;
      setBusy(false);
    }
  };
  const secret = action.visibility === 'gm';
  const hint = (secret ? 'Rolar em segredo: ' : 'Rolar: ') + action.label + ' (' + action.formula + ')';
  return <>
    <button type="button" className="content-link tidy-inline-roll" title={hint} aria-label={hint} aria-disabled={busy}
      onClick={() => { void submit(); }}>
      <i aria-hidden="true" className={secret ? 'fas fa-lock' : 'fas fa-dice'} /> {action.label}
    </button>
    {error && <span role="alert" className="error"> {error}</span>}
  </>;
}

/** Host dictionaries replace Foundry enrichers; description content stays React text. */
export function ItemReferenceDescription({ text, conditions, rollDescription, rollMarkers, lineParagraphs = false }: {
  text: string;
  lineParagraphs?: boolean;
  conditions?: readonly TidyConditionReference[];
  rollMarkers?: ReadonlySet<string> | undefined;
  rollDescription?: ((marker: string) => Promise<string | null>) | undefined;
}) {
  const targetId = useId();
  const [openId, setOpenId] = useState<string | null>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const selected = conditions?.find(condition => condition.id === openId);
  useEffect(() => {
    if (selected) headingRef.current?.focus();
  }, [selected]);

  const seen = new Set<string>();
  const show = (event: MouseEvent<HTMLButtonElement>, reference: TidyConditionReference) => {
    triggerRef.current = event.currentTarget;
    setOpenId(reference.id);
    if (openId === reference.id) headingRef.current?.focus();
  };
  const close = () => {
    setOpenId(null);
    triggerRef.current?.focus();
  };
  const button = (reference: TidyConditionReference, label: string, key: number | string) =>
    <button key={key} type="button" className="content-link tidy-condition-reference" title={reference.name}
      aria-label={`${label} · Consultar condição`} aria-expanded={openId === reference.id} aria-controls={openId === reference.id ? targetId : undefined}
      onClick={event => show(event, reference)}>
      <i className="fas fa-book" aria-hidden="true" /> {label}
    </button>;
  const prose = (value: string) => descriptionReferences(value, conditions ?? []).map((part, i) => {
    if (!part.reference) return part.text;
    seen.add(part.reference.id);
    return button(part.reference, part.text, i);
  });
  const richText = (paragraph: string) => {
    let offset = 0;
    const actions = inlineRolls(paragraph).filter(action => !rollMarkers || rollMarkers.has(action.marker)).map(action => {
      const before = paragraph.slice(offset, action.offset);
      offset = action.offset + action.marker.length;
      return <Fragment key={action.offset}>{prose(before)}
        {rollDescription ? <InlineRollButton key={action.marker} action={action} request={rollDescription} /> : action.label}
      </Fragment>;
    });
    return <>{actions}{prose(paragraph.slice(offset))}</>;
  };
  const renderLine = (paragraph: string) => <InlineSheetProse value={paragraph} renderText={richText}
    protectedRanges={inlineRolls(paragraph).map(action => ({ start: action.offset, end: action.offset + action.marker.length }))}/>;
  for (const part of descriptionReferences(text, conditions ?? [])) if (part.reference) seen.add(part.reference.id);
  const remaining = conditions?.filter(condition => !seen.has(condition.id)) ?? [];

  return <>
    {text.trim() ? <SheetProse value={text} renderLine={renderLine} lineParagraphs={lineParagraphs}/> : 'Sem descrição cadastrada.'}
    {remaining.length > 0 && <div className="tidy-condition-references"><span>Condições: </span>
      {remaining.map(reference => button(reference, reference.name, reference.id))}
    </div>}
    {selected && <aside id={targetId} className="tidy-condition-preview" aria-label={selected.name}>
      <div className="flexrow">
        <h5 ref={headingRef} tabIndex={-1} className="flex1">{selected.name}</h5>
        <button type="button" className="button button-borderless button-icon-only" aria-label="Fechar referência de condição" onClick={close}>
          <i className="fas fa-times" aria-hidden="true" />
        </button>
      </div>
      <p>{selected.summary}</p>
      <small>Glossário de Regras · SRD 5.2.1</small>
    </aside>}
  </>;
}
