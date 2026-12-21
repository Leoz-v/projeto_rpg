import { useEffect, useRef, useState } from 'react';
import { createNativePhysicsWorker } from '../dice/native/physics-worker-client';
import { createNativeDiceTrayRenderer } from '../dice/native/tray-renderer';
import { defaultSize, type DicePlaybackSettings } from '../dice/native/table-preferences';
import type { DiceMedia } from '../dice/native/media';
import type { NativeDiceLibrary } from '../dice/native/design-library';
import { nativeAppearance } from '../dice/native/native-appearance';

// A fixed sample and seed make it possible to compare settings without a table intent.
export function NativeThrowPreview({ settings, media, library }: { settings: DicePlaybackSettings; media: DiceMedia; library: NativeDiceLibrary }) {
  const { enabled, throwStyle, force, speed } = settings;
  const scale = (settings.size ?? defaultSize) / 100;
  const canvas = useRef<HTMLCanvasElement>(null);
  const renderer = useRef<ReturnType<typeof createNativeDiceTrayRenderer> | null>(null);
  const [run, setRun] = useState(0);
  const [failed, setFailed] = useState(false);
  const [reduced, setReduced] = useState(() => window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  useEffect(() => {
    const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
    function stop() {
      setReduced(motion.matches);
      if (document.hidden || motion.matches) setRun(0);
    }
    motion.addEventListener('change', stop);
    document.addEventListener('visibilitychange', stop);
    return () => {
      motion.removeEventListener('change', stop);
      document.removeEventListener('visibilitychange', stop);
    };
  }, []);

  const visible = !!run && enabled && !reduced;
  useEffect(() => {
    const element = canvas.current;
    if (!element || !visible) return;
    try {
      const tray = createNativeDiceTrayRenderer(element);
      renderer.current = tray;
      const resize = () => { tray.resize(element.clientWidth, element.clientHeight); };
      const observer = new ResizeObserver(resize);
      observer.observe(element);
      resize();
      return () => {
        observer.disconnect();
        renderer.current = null;
        tray.dispose();
      };
    } catch { queueMicrotask(() => { setFailed(true); setRun(0); }); return; }
  }, [visible]);
  useEffect(() => {
    renderer.current?.setMedia({ ...media, thormund: false });
  }, [visible, media]);
  useEffect(() => {
    const tray = renderer.current;
    if (!tray || !visible) return;
    let closed = false;
    let frame = 0;
    let worker: ReturnType<typeof createNativePhysicsWorker> | undefined;
    function close() {
      closed = true;
      cancelAnimationFrame(frame);
      worker?.dispose();
    }
    function fail() {
      if (closed) return;
      setFailed(true);
      setRun(0);
    }
    try {
      const appearance = (kind: 'd20' | 'd6' | 'd12') => {
        const style = library.styleFor(kind, undefined, true);
        return { ...nativeAppearance(style), faces: style?.faces, finish: style?.finish, model: style?.model };
      };
      const designs = { a: appearance('d20'), b: appearance('d6'), c: appearance('d12') };
      const physics = createNativePhysicsWorker();
      worker = physics;
      let last = 0;
      const tick = (now: number) => {
        const dt = Math.min(0.1, Math.max(0, (now - last) / 1000));
        last = now;
        void physics.step(dt * speed).then(snapshot => {
          if (closed) return;
          tray.render(snapshot.poses, designs);
          if (snapshot.done) physics.dispose();
          else frame = requestAnimationFrame(tick);
        }).catch(fail);
      };
      void physics.start([
        { id: 'a', kind: 'd20', value: 17 }, { id: 'b', kind: 'd6', value: 4 }, { id: 'c', kind: 'd12', value: 9 },
      ], { ...tray.bounds(), seed: 421, force, throwStyle, maxSeconds: 3.2 }).then(snapshot => {
        if (closed) return;
        tray.render(snapshot.poses, designs);
        last = performance.now();
        frame = requestAnimationFrame(tick);
      }).catch(fail);
    } catch { fail(); }
    return close;
  }, [run, visible, throwStyle, force, speed, library]);

  return <>
    <div className="vtt-dice-art-options">
      <button type="button" className="secondary" disabled={!enabled || reduced}
        onClick={() => { setFailed(false); setRun(n => n + 1); }}>
        {run ? 'Repetir prévia' : 'Testar lançamento'}
      </button>
      {!!run && <button type="button" className="secondary" onClick={() => { setRun(0); }}>Fechar prévia</button>}
    </div>
    {visible && <canvas ref={canvas} style={{ width: String(scale * 50) + '%' }} className="vtt-throw-preview" aria-label="Prévia local do lançamento de três dados" />}
    {failed && <p role="status">Não foi possível mostrar a prévia do lançamento.</p>}
  </>;
}
