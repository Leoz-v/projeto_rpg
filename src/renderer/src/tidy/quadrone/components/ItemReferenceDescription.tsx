import { useEffect, useId, useRef, useState, type MouseEvent } from 'react';
import type { TidyConditionReference } from '../host-api';
import { descriptionReferences } from '../features/description-references';

/** Host dictionaries replace Foundry enrichers; description content stays React text. */
export function ItemReferenceDescription({ text, conditions }: { text: string; conditions?: readonly TidyConditionReference[] }) {
  const targetId = useId();
  const [openId, setOpenId] = useState<string | null>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const selected = conditions?.find(condition => condition.id === openId);
  useEffect(() => {
    if (selected) headingRef.current?.focus();
  }, [selected]);

  const seen = new Set<string>();
  const paragraphs = text.trim().split(/\n+/).filter(paragraph => paragraph.trim()).map(paragraph =>
    descriptionReferences(paragraph.trim(), conditions ?? []));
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
  const content = paragraphs.map((parts, index) => <p key={index}>{parts.map((part, i) => {
    if (!part.reference) return part.text;
    seen.add(part.reference.id);
    return button(part.reference, part.text, i);
  })}</p>);
  const remaining = conditions?.filter(condition => !seen.has(condition.id)) ?? [];

  return <>
    {content.length ? content : 'Sem descrição cadastrada.'}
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
