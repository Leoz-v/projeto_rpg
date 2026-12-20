import { useEffect, useRef, useState } from 'react';
import type { TableView } from '../../../shared/ipc';
import { onDiceTableEvent } from '../store/table';
import type { DiceChatReveal, DicePlaybackJob } from '../dice/chat-reveal';
import { createNativeRollCursor, prepareNativeRoll, type NativeRollBatch } from '../dice/native/roll-admission';
import { createNativePhysicsWorker } from '../dice/native/physics-worker-client';
import { createNativeDiceTrayRenderer } from '../dice/native/tray-renderer';
import { createNativeDiceLibrary } from '../dice/native/design-library';

type Job = { batch: NativeRollBatch; finish: () => void };
const tray = { width: 16, depth: 11 } as const;
const maxQueued = 2;

function createJob(batch: NativeRollBatch): Job & DicePlaybackJob {
  let finish = () => {};
  const done = new Promise<void>(resolve => { finish = resolve; });
  return { batch, finish, entryId: batch.entryId, done };
}

/** Layout stays independent of the map, and all outcomes originate in the Host. */
export function NativeDicePlayback({ view, reveal }: { view: TableView; reveal: DiceChatReveal }) {
  const surface = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [cursor] = useState(() => createNativeRollCursor(view));
  const [local] = useState(() => ({ playerId: view.info.playerId, library: createNativeDiceLibrary(view.state.campaign.id, view.info.playerId, localStorage) }));

  useEffect(() => {
    const element = canvas.current;
    const surfaceElement = surface.current;
    if (!element || !surfaceElement) return;
    const stage = surfaceElement;
    const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
    let renderer: ReturnType<typeof createNativeDiceTrayRenderer>;
    try { renderer = createNativeDiceTrayRenderer(element, tray); }
    catch { stage.dataset.ready = 'false'; return; }
    stage.dataset.ready = 'true';
    stage.dataset.completedRolls = '0';
    let completed = 0;
    let collisions = 0;
    let frame = 0;
    let hold: ReturnType<typeof setTimeout> | undefined;
    let active: Job | undefined;
    let shown: string | undefined;
    let simulation: ReturnType<typeof createNativePhysicsWorker> | undefined;
    let deadline: ReturnType<typeof setTimeout> | undefined;
    const queue: Job[] = [];
    let last = 0;
    let started = 0;

    const resize = () => {
      const bounds = element.getBoundingClientRect();
      if (bounds.width > 0 && bounds.height > 0) renderer.resize(bounds.width, bounds.height);
    };
    const observer = new ResizeObserver(resize);
    observer.observe(element);
    resize();

    function clearVisual(): void {
      try { renderer.clear(); } catch { /* A lost graphics context must not block the chat. */ }
      shown = undefined;
      stage.dataset.activeRoll = '';
      stage.dataset.lastFaces = '';
      stage.dataset.lastLabels = '';
      stage.dataset.lastMaterials = '';
      stage.dataset.lastTextures = '';
    }

    function cancelAll(): void {
      cancelAnimationFrame(frame);
      clearTimeout(hold);
      clearTimeout(deadline);
      simulation?.dispose();
      simulation = undefined;
      active?.finish();
      active = undefined;
      for (const job of queue.splice(0)) job.finish();
      clearVisual();
      reveal.clear();
    }

    function startNext(): void {
      if (active) return;
      clearTimeout(hold);
      const next = queue.shift();
      if (!next) return;
      active = next;
      try {
        // Seed affects only launch presentation, never the recorded values.
        let seed = 2166136261;
        for (const character of next.batch.entryId) seed = Math.imul(seed ^ character.charCodeAt(0), 16777619);
        const physics = createNativePhysicsWorker();
        simulation = physics;
        shown = next.batch.entryId;
        collisions = 0;
        stage.dataset.activeRoll = shown;
        stage.dataset.lastFaces = '';
        stage.dataset.lastLabels = '';
        stage.dataset.lastMaterials = '';
        stage.dataset.lastTextures = '';
        stage.dataset.collisions = '0';
        started = performance.now();
        last = started;
        // A stalled worker must not hold chat, even if it never replies.
        deadline = setTimeout(() => { if (active === next) cancelAll(); }, 4_500);
        void physics.start(next.batch.dice, { ...tray, seed, maxSeconds: 3.2 }).then(snapshot => {
          if (active !== next || simulation !== physics) return;
          if (document.hidden || motion.matches) { cancelAll(); return; }
          renderer.render(snapshot.poses, next.batch.appearances);
          stage.dataset.physicsWorker = 'true';
          last = performance.now();
          frame = requestAnimationFrame(tick);
        }).catch(() => { if (active === next && simulation === physics) cancelAll(); });
      } catch { cancelAll(); }
    }

    function tick(now: number): void {
      const job = active;
      const physics = simulation;
      if (!job || !physics) return;
      if (document.hidden || motion.matches || now - started > 4_500) { cancelAll(); return; }
      const elapsed = Math.min(0.1, Math.max(0, (now - last) / 1000));
      last = now;
      // Do not request another step until the worker has returned this frame.
      void physics.step(elapsed).then(snapshot => {
        if (active !== job || simulation !== physics) return;
        if (document.hidden || motion.matches) { cancelAll(); return; }
        collisions += snapshot.collisions;
        renderer.render(snapshot.poses, job.batch.appearances);
        stage.dataset.collisions = String(collisions);
        if (!snapshot.done) { frame = requestAnimationFrame(tick); return; }
        clearTimeout(deadline);
        stage.dataset.completedRolls = String(++completed);
        stage.dataset.lastFaces = snapshot.poses.map(pose => String(pose.value)).join(',');
        stage.dataset.lastLabels = snapshot.poses.map(pose =>
          job.batch.appearances[pose.id]?.faceLabels?.[pose.value - 1] ??
          (pose.kind === 'd100' ? String(pose.value).padStart(2, '0') : String(pose.value))).join(',');
        stage.dataset.lastMaterials = snapshot.poses.map(pose => job.batch.appearances[pose.id]?.material ?? 'plastic').join(',');
        stage.dataset.lastTextures = snapshot.poses.map(pose => job.batch.appearances[pose.id]?.texture ?? 'none').join(',');
        stage.dataset.activeRoll = '';
        job.finish();
        physics.dispose();
        simulation = undefined;
        active = undefined;
        if (queue.length) startNext();
        else hold = setTimeout(clearVisual, 900);
      }).catch(() => { if (active === job && simulation === physics) cancelAll(); });
    }

    const unsubscribe = onDiceTableEvent(event => {
      const result = cursor.accept(event);
      if (result.reset) cancelAll();
      if (event.kind !== 'state') return;
      const visible = new Set(event.state.chat.filter(entry => entry.kind !== 'hidden_roll').map(entry => entry.id));
      if ((shown !== undefined && !visible.has(shown)) || queue.some(job => !visible.has(job.batch.entryId))) cancelAll();
      const jobs: DicePlaybackJob[] = [];
      if (!document.hidden && !motion.matches) {
        for (const entry of result.entries) {
          if (queue.length + (active ? 1 : 0) >= maxQueued) break;
          const batch = prepareNativeRoll(entry, event.state, local);
          if (!batch) continue;
          const job = createJob(batch);
          queue.push(job);
          jobs.push(job);
          startNext();
        }
      }
      // Observe companions before the new state reaches React. Unsupported/failure paths never hold text.
      reveal.observe(result.entries, jobs);
    });
    const onVisibility = () => { if (document.hidden || motion.matches) cancelAll(); };
    document.addEventListener('visibilitychange', onVisibility);
    motion.addEventListener('change', onVisibility);
    return () => {
      unsubscribe();
      observer.disconnect();
      document.removeEventListener('visibilitychange', onVisibility);
      motion.removeEventListener('change', onVisibility);
      cancelAll();
      renderer.dispose();
    };
  }, [cursor, reveal, local]);

  return <div ref={surface} className="vtt-dsn-overlay" data-testid="dice-3d-stage" aria-hidden="true">
    <div className="vtt-dsn-stage"><canvas ref={canvas} /></div>
  </div>;
}
