import { useEffect, useRef, useState } from 'react';
import { SHARED_DIE_FINISHES, type SharedDieFinish } from '../../../shared/protocol';
import type { DieKind } from '../dice/native/geometry';
import { createNativeDicePreview } from '../dice/native/preview';

const kinds: readonly DieKind[] = ['d2', 'd3', 'd4', 'd6', 'd8', 'd10', 'd12', 'd20', 'd100', 'd10ones'];

function sampleValue(kind: DieKind): number {
  return kind === 'd100' ? 90 : kind === 'd10ones' ? 0 : Number(kind.slice(1));
}

export function NativeDiceAppearancePanel() {
  const [kind, setKind] = useState<DieKind>('d20');
  const [finish, setFinish] = useState<SharedDieFinish>('midnight');
  const [available, setAvailable] = useState(false);
  const canvas = useRef<HTMLCanvasElement>(null);
  const preview = useRef<ReturnType<typeof createNativeDicePreview> | null>(null);
  const value = sampleValue(kind);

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
        renderer.show(kind, value, { bodyColor: colors.diceColor, labelColor: colors.labelColor, edgeColor: colors.edgeColor });
        setAvailable(true);
      } catch {
        setAvailable(false);
      }
    });
    return () => { cancelAnimationFrame(frame); };
  }, [finish, kind, value]);

  return <section className="vtt-dsn-shared" aria-label="Prévia de aparência">
    <label>Tipo de dado{' '}
      <select value={kind} onChange={event => {
        const chosen = kinds.find(option => option === event.currentTarget.value);
        if (chosen) setKind(chosen);
      }}>
        {kinds.map(option => <option key={option} value={option}>{option === 'd100' ? 'd100 (dezenas)' : option === 'd10ones' ? 'd100 (unidades)' : option}</option>)}
      </select>
    </label>{' '}
    <label>Acabamento da prévia{' '}
      <select value={finish} onChange={event => {
        const chosen = Object.keys(SHARED_DIE_FINISHES).find(option => option === event.currentTarget.value) as SharedDieFinish | undefined;
        if (chosen) setFinish(chosen);
      }}>
        {Object.entries(SHARED_DIE_FINISHES).map(([id, colors]) => <option key={id} value={id}>{colors.label}</option>)}
      </select>
    </label>
    <div className="vtt-native-dice-preview">
      <canvas ref={canvas} aria-label={'Prévia ' + kind + ': ' + String(value)} data-testid="native-dice-preview"
        data-ready={String(available)} data-kind={kind} data-value={value} />
      {!available && <p role="status">Prévia gráfica indisponível. As rolagens de texto continuam disponíveis.</p>}
    </div>
    <p className="hint">Prévia local; não gera rolagens nem altera a aparência da mesa.</p>
  </section>;
}
