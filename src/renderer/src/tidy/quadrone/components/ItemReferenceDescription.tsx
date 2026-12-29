import { SheetProse } from './SheetProse';
import { ruleText } from '../../../components/RuleText';
import { createContext, Fragment, useCallback, useContext, useEffect, useId, useMemo, useRef, useState, type MouseEvent } from 'react';
import type { TidyConditionReference } from '../host-api';
import { compileReferences } from '../features/description-references';
import { inlineRolls, type InlineDescriptionRoll } from '../../../../../shared/protocol/inline-rolls';

const ConditionPreviewState = createContext<{
  openId: string | null;
  targetId: string;
  onShow: (event: MouseEvent<HTMLButtonElement>, reference: TidyConditionReference) => void;
} | null>(null);

function ConditionReferenceButton({ reference, label }: { reference: TidyConditionReference; label: string }) {
  const state = useContext(ConditionPreviewState);
  const expanded = state?.openId === reference.id;
  return (
    <button
      type="button"
      className="content-link tidy-condition-reference"
      title={reference.name}
      aria-label={`${label} · Consultar condição`}
      aria-expanded={expanded}
      aria-controls={expanded ? state.targetId : undefined}
      onClick={event => state?.onShow(event, reference)}
    >
      <i className="fas fa-book" aria-hidden="true" /> {label}
    </button>
  );
}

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

const protectInlineRollRanges = (source: string) =>
  inlineRolls(source).map(action => ({ start: action.offset, end: action.offset + action.marker.length }));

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

  const onShow = useCallback((event: MouseEvent<HTMLButtonElement>, reference: TidyConditionReference) => {
    triggerRef.current = event.currentTarget;
    setOpenId(current => {
      if (current === reference.id) headingRef.current?.focus();
      return reference.id;
    });
  }, []);
  const close = () => {
    setOpenId(null);
    triggerRef.current?.focus();
  };

  const findConditions = useMemo(() => compileReferences(conditions ?? []), [conditions]);
  const richText = useCallback((paragraph: string) => {
    const prose = (value: string) => findConditions(value).map((part, i) =>
      part.reference
        ? <ConditionReferenceButton key={i} reference={part.reference} label={part.text} />
        : <Fragment key={i}>{ruleText(part.text, 'sheet')}</Fragment>,
    );
    let offset = 0;
    const actions = inlineRolls(paragraph).filter(action => !rollMarkers || rollMarkers.has(action.marker)).map(action => {
      const before = paragraph.slice(offset, action.offset);
      offset = action.offset + action.marker.length;
      return <Fragment key={action.offset}>{prose(before)}
        {rollDescription ? <InlineRollButton key={action.marker} action={action} request={rollDescription} /> : action.label}
      </Fragment>;
    });
    return <>{actions}{prose(paragraph.slice(offset))}</>;
  }, [findConditions, rollMarkers, rollDescription]);

  const remaining = useMemo(() => {
    if (!conditions?.length) return [];
    const seen = new Set<string>();
    for (const part of findConditions(text)) if (part.reference) seen.add(part.reference.id);
    return conditions.filter(condition => !seen.has(condition.id));
  }, [text, conditions, findConditions]);

  const previewState = useMemo(() => ({ openId, targetId, onShow }), [openId, targetId, onShow]);

  return <ConditionPreviewState.Provider value={previewState}>
    {text.trim() ? <SheetProse value={text} renderText={richText} protectRanges={protectInlineRollRanges} lineParagraphs={lineParagraphs}/> : 'Sem descrição cadastrada.'}
    {remaining.length > 0 && <div className="tidy-condition-references"><span>Condições: </span>
      {remaining.map(reference => <ConditionReferenceButton key={reference.id} reference={reference} label={reference.name} />)}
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
  </ConditionPreviewState.Provider>;
}
