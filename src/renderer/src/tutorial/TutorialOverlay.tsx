import { type SyntheticEvent, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { type Box, placeCard, visibleBox } from './placement';
import type { TutorialStep, TutorialTopic } from './topic';

/** A mesa atrás não recebe as teclas nem os cliques do tutorial. */
const contain = (event: SyntheticEvent) => { event.stopPropagation(); };

/** Folga do destaque em volta do elemento. */
const PADDING = 6;
/** Quanto esperar um painel abrir antes de dizer que o elemento não está na tela. */
const MISSING_AFTER_MS = 500;

interface Layout {
  step: TutorialStep;
  box: Box | null;
  left: number;
  top: number;
  missing: boolean;
}

function findVisible(selector: string): Element | undefined {
  return [...document.querySelectorAll(selector)].find((element) => {
    const { width, height } = element.getBoundingClientRect();
    return width > 0 && height > 0;
  });
}

/** Rola só o painel. O `scrollIntoView` rolaria também a janela, que não tem barra para voltar. */
function reveal(element: Element, scroller: Element): void {
  const target = element.getBoundingClientRect();
  const frame = scroller.getBoundingClientRect();
  if (target.top < frame.top || target.height > frame.height) scroller.scrollTop += target.top - frame.top - PADDING;
  else if (target.bottom > frame.bottom) scroller.scrollTop += target.bottom - frame.bottom + PADDING;
}

const view = (): Box => ({ left: 0, top: 0, width: window.innerWidth, height: window.innerHeight });

/** Acompanha o elemento a cada quadro: o painel abre, a janela muda de tamanho, o combate começa. */
function useLayout(step: TutorialStep, card: { readonly current: HTMLElement | null }): Layout | null {
  const [layout, setLayout] = useState<Layout | null>(null);
  useLayoutEffect(() => {
    const started = performance.now();
    let frame = 0;
    let found = false;
    let last = '';
    const measure = () => {
      frame = requestAnimationFrame(measure);
      if (!card.current) return;
      const element = step.target === undefined ? undefined : findVisible(step.target);
      if (step.target !== undefined && !element && !found && performance.now() - started < MISSING_AFTER_MS) return;
      let box: Box | null = null;
      if (element) {
        const scroller = element.closest('.tool-content, .lobby-panel');
        if (!found && scroller) reveal(element, scroller);
        found = true;
        const { left, top, width, height } = element.getBoundingClientRect();
        const padded = { left: left - PADDING, top: top - PADDING, width: width + PADDING * 2, height: height + PADDING * 2 };
        box = visibleBox(padded, [view(), ...(scroller && scroller !== element ? [scroller.getBoundingClientRect()] : [])]);
      }
      const missing = step.target !== undefined && !element;
      const next = { box, missing, ...placeCard(box, { width: card.current.offsetWidth, height: card.current.offsetHeight }, view()) };
      const key = JSON.stringify(next);
      if (key === last) return;
      last = key;
      setLayout({ step, ...next });
    };
    frame = requestAnimationFrame(measure);
    return () => { cancelAnimationFrame(frame); };
  }, [step, card]);
  return layout;
}

export interface TutorialOverlayProps {
  topic: TutorialTopic;
  step: TutorialStep;
  /** Posição no percurso, a partir de 0. */
  index: number;
  total: number;
  /** O tutorial inteiro, e não um tópico só. */
  full: boolean;
  onGo: (index: number) => void;
  onTopics: () => void;
  /** O primeiro passo do assunto seguinte, se houver. */
  nextTopic: number | undefined;
  onClose: (reason: 'done' | 'skip') => void;
}

/** O destaque e o cartão. Um `<dialog>` modal nativo, para ficar acima das janelas e prender o foco. */
export function TutorialOverlay({ topic, step, index, total, full, nextTopic, onGo, onTopics, onClose }: TutorialOverlayProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const card = useRef<HTMLDivElement>(null);
  const next = useRef<HTMLButtonElement>(null);
  const id = useId();
  const layout = useLayout(step, card);
  const settled = layout?.step === step;
  const missing = settled && layout.missing;
  const last = index === total - 1;

  useLayoutEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => { element?.close(); };
  }, []);
  // "Voltar" some no primeiro passo; o foco não pode sumir com ele.
  useEffect(() => {
    if (!card.current?.contains(document.activeElement)) next.current?.focus();
  }, [index]);

  const advance = () => { if (last) onClose('done'); else onGo(index + 1); };
  const back = () => { if (index > 0) onGo(index - 1); };

  return createPortal(
    <dialog
      ref={dialog}
      className="tutorial"
      aria-labelledby={`${id}-title`}
      aria-describedby={`${id}-text`}
      data-react-aria-top-layer="true"
      onPointerDown={contain}
      onKeyDown={(event) => {
        event.stopPropagation();
        if (event.key === 'ArrowRight') advance();
        else if (event.key === 'ArrowLeft') back();
        else if (event.key === 'Escape') onClose('skip');
        else return;
        event.preventDefault();
      }}
      onCancel={(event) => { event.preventDefault(); onClose('skip'); }}
    >
      {layout?.box
        ? <div className="tutorial-spotlight" style={layout.box} aria-hidden />
        : <div className="tutorial-dim" aria-hidden />}
      <div ref={card} className="tutorial-card" aria-busy={!settled} style={layout ? { left: layout.left, top: layout.top } : { visibility: 'hidden' }}>
        <div aria-live="polite">
          <p className="tutorial-topic">{topic.title}</p>
          <h2 id={`${id}-title`}>{step.title}</h2>
          <div id={`${id}-text`}>
            <p>{step.text}</p>
            {step.tips && <ul className="tutorial-tips">{step.tips.map((tip) => <li key={tip}>{tip}</li>)}</ul>}
            {step.keys && <dl className="tutorial-keys">{step.keys.map(([key, does]) => <div key={key}><dt><kbd>{key}</kbd></dt><dd>{does}</dd></div>)}</dl>}
          </div>
          {missing && step.missing && <p className="tutorial-missing">{step.missing}</p>}
        </div>
        <progress max={total} value={index + 1} aria-label="Progresso do tutorial" />
        <div className="tutorial-actions">
          <span className="tutorial-count">{index + 1} de {total}</span>
          {index > 0 && <button type="button" className="secondary" onClick={back}>Voltar</button>}
          <button ref={next} type="button" onClick={advance}>{last ? 'Concluir' : 'Avançar'}</button>
        </div>
        <div className="tutorial-links">
          <button type="button" className="link" onClick={onTopics}>Ver tópicos</button>
          {nextTopic !== undefined && <button type="button" className="link" onClick={() => { onGo(nextTopic); }}>Próximo tópico</button>}
          {!last && <button type="button" className="link" onClick={() => { onClose('skip'); }}>{full ? 'Pular tutorial' : 'Fechar'}</button>}
        </div>
      </div>
    </dialog>,
    document.body,
  );
}
