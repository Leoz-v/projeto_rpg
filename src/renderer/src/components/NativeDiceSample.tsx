import { useEffect, useRef, useState } from 'react';
import type { DieKind } from '../dice/native/geometry';
import { createNativeDicePreview, type NativeDiceAppearance } from '../dice/native/preview';

export function NativeDiceSample({ kind, value, label, name, appearance }: {
  kind: DieKind; value: number; label: string; name: string; appearance: NativeDiceAppearance;
}) {
  const [available, setAvailable] = useState(false);
  const canvas = useRef<HTMLCanvasElement>(null);
  const preview = useRef<ReturnType<typeof createNativeDicePreview> | null>(null);

  useEffect(() => {
    const element = canvas.current;
    if (!element) return;
    let renderer: ReturnType<typeof createNativeDicePreview>;
    try { renderer = createNativeDicePreview(element); }
    catch { return; }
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
    const frame = requestAnimationFrame(() => {
      try {
        renderer.show(kind, value, appearance);
        setAvailable(true);
      } catch { setAvailable(false); }
    });
    return () => { cancelAnimationFrame(frame); };
  }, [kind, value, appearance]);

  return <div className="vtt-native-dice-preview">
    <canvas ref={canvas} aria-label={'Prévia ' + name + ': ' + label} data-testid="native-dice-preview"
      data-ready={String(available)} data-kind={kind} data-value={value} data-label={label}
      data-material={appearance.material} data-texture={appearance.texture} />
    {!available && <p role="status">Prévia gráfica indisponível. As rolagens de texto continuam disponíveis.</p>}
  </div>;
}
