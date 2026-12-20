import { useEffect, useRef, useState } from 'react';
import { SHARED_DIE_FINISHES, type SharedDieFinish, type CustomDiceTerm } from '../../../shared/protocol';
import type { DieKind } from '../dice/native/geometry';
import { createNativeDicePreview } from '../dice/native/preview';

const kinds: readonly DieKind[] = ['d2', 'd3', 'd4', 'd6', 'd8', 'd10', 'd12', 'd20', 'd100', 'd10ones'];

function sampleValue(kind: DieKind): number {
  return kind === 'd100' ? 90 : kind === 'd10ones' ? 0 : Number(kind.slice(1));
}

export function NativeDiceAppearancePanel({ terms }: { terms: readonly CustomDiceTerm[] }) {
  const [selection, setSelection] = useState('d20');
  const [faceIndex, setFaceIndex] = useState(1);
  const [finish, setFinish] = useState<SharedDieFinish>('midnight');
  const [available, setAvailable] = useState(false);
  const canvas = useRef<HTMLCanvasElement>(null);
  const preview = useRef<ReturnType<typeof createNativeDicePreview> | null>(null);
  const term = terms.find(item => 'custom:' + item.denomination === selection);
  const kind = kinds.find(option => option === (term ? 'd' + String(term.values.length) : selection)) ?? 'd20';
  const value = term ? Math.min(faceIndex, term.values.length) : sampleValue(kind);
  const label = term ? String(term.values[value - 1]) : String(value);

  useEffect(() => {
    const element = canvas.current;
    if (!element) return;
    let renderer: ReturnType<typeof createNativeDicePreview>;
    try {
      renderer = createNativeDicePreview(element);
    } catch {
      return;
    }
    preview.current = renderer;
    const resize = () => {
      const bounds = element.getBoundingClientRect();
      if (bounds.width > 0 && bounds.height > 0) renderer.resize(bounds.width, bounds.height);
    };
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(element);
    return () => {
      observer.disconnect();
      preview.current = null;
      renderer.dispose();
    };
  }, []);

  useEffect(() => {
    const renderer = preview.current;
    if (!renderer) return;
    const colors = SHARED_DIE_FINISHES[finish];
    const frame = requestAnimationFrame(() => {
      try {
        renderer.show(kind, value, { bodyColor: colors.diceColor, labelColor: colors.labelColor, edgeColor: colors.edgeColor, ...(term ? { faceLabels: term.values.map(String) } : {}) });
        setAvailable(true);
      } catch {
        setAvailable(false);
      }
    });
    return () => { cancelAnimationFrame(frame); };
  }, [finish, kind, value, term]);

  return <section className="vtt-dsn-shared" aria-label="Prévia de aparência">
    <label>Tipo de dado{' '}
      <select value={term ? selection : kind} onChange={event => {
        setSelection(event.currentTarget.value);
        setFaceIndex(1);
      }}>
        {kinds.map(option => <option key={option} value={option}>{option === 'd100' ? 'd100 (dezenas)' : option === 'd10ones' ? 'd100 (unidades)' : option}</option>)}
        {terms.map(item => <option key={item.denomination} value={'custom:' + item.denomination}>{item.label} (d{item.denomination})</option>)}
      </select>
    </label>{' '}
    {term && <label>Face da prévia{' '}
      <select value={value} onChange={event => { setFaceIndex(Number(event.currentTarget.value)); }}>
        {term.values.map((score, index) => <option key={index} value={index + 1}>{index + 1}: {score}</option>)}
      </select>
    </label>}{' '}
    <label>Acabamento da prévia{' '}
      <select value={finish} onChange={event => {
        const chosen = Object.keys(SHARED_DIE_FINISHES).find(option => option === event.currentTarget.value) as SharedDieFinish | undefined;
        if (chosen) setFinish(chosen);
      }}>
        {Object.entries(SHARED_DIE_FINISHES).map(([id, colors]) => <option key={id} value={id}>{colors.label}</option>)}
      </select>
    </label>
    <div className="vtt-native-dice-preview">
      <canvas ref={canvas} aria-label={'Prévia ' + (term?.label ?? kind) + ': ' + label} data-testid="native-dice-preview"
        data-ready={String(available)} data-kind={kind} data-value={value} data-label={label} />
      {!available && <p role="status">Prévia gráfica indisponível. As rolagens de texto continuam disponíveis.</p>}
    </div>
    <p className="hint">Prévia local; não gera rolagens nem altera a aparência da mesa.</p>
  </section>;
}
