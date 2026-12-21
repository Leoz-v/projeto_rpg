import { useEffect, useRef, useState } from 'react';
import type { DieKind } from '../dice/native/geometry';
import { createNativeDicePreview, type NativeDiceAppearance } from '../dice/native/preview';

export function NativeDiceSample({ kind, value, label, name, appearance }: {
  kind: DieKind; value: number; label: string; name: string; appearance: NativeDiceAppearance;
}) {
  const [available, setAvailable] = useState(false);
  const canvas = useRef<HTMLCanvasElement>(null);
  const drag = useRef<{ id: number; x: number; y: number } | null>(null);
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
    <canvas ref={canvas} aria-label={'Prévia ' + name + ': ' + label} aria-description="Use as setas para girar e Home para voltar."
      tabIndex={available ? 0 : -1} data-testid="native-dice-preview"
      onPointerDown={event => {
        if (!available || !event.isPrimary || event.button !== 0) return;
        event.currentTarget.setPointerCapture(event.pointerId);
        drag.current = { id: event.pointerId, x: event.clientX, y: event.clientY };
      }}
      onPointerMove={event => {
        const point = drag.current;
        if (!point || point.id !== event.pointerId) return;
        const scale = Math.PI / Math.max(1, event.currentTarget.clientHeight);
        preview.current?.rotate((event.clientX - point.x) * scale, (event.clientY - point.y) * scale);
        point.x = event.clientX;
        point.y = event.clientY;
      }}
      onLostPointerCapture={() => { drag.current = null; }}
      onKeyDown={event => {
        const step = Math.PI / 12;
        switch (event.key) {
          case 'ArrowUp': preview.current?.rotate(0, -step); break;
          case 'ArrowDown': preview.current?.rotate(0, step); break;
          case 'ArrowLeft': preview.current?.rotate(-step, 0); break;
          case 'ArrowRight': preview.current?.rotate(step, 0); break;
          case 'Home': preview.current?.resetView(); break;
          default: return;
        }
        event.preventDefault();
        event.stopPropagation();
      }}
      data-ready={String(available)} data-kind={kind} data-value={value} data-label={label}
      data-material={appearance.material} data-texture={appearance.texture} />
    {available && <div className="vtt-preview-tools">
      <span>Arraste para girar</span>
      <button type="button" className="secondary" onClick={() => { preview.current?.resetView(); }}>Voltar à face {label}</button>
    </div>}
    {!available && <p role="status">Prévia gráfica indisponível. As rolagens de texto continuam disponíveis.</p>}
  </div>;
}
