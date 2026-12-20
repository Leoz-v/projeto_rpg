import { useEffect, useRef, useState } from 'react';
import type { TableView } from '../../../shared/ipc';
import { onDiceTableEvent } from '../store/table';
import type { DiceChatReveal, DicePlaybackJob } from '../dice/chat-reveal';
import { createNativeRollCursor, prepareNativeBatches, type NativeRollBatch } from '../dice/native/roll-admission';
import { createNativePhysicsWorker } from '../dice/native/physics-worker-client';
import { createNativeDiceTrayRenderer } from '../dice/native/tray-renderer';
import { createNativeDiceLibrary } from '../dice/native/design-library';
import { createContactAudio } from '../dice/native/contact-audio';
import type { NativeDicePreferences } from '../dice/native/table-preferences';
import { NativeSharedTray } from './NativeSharedTray';
import { celebrate } from '../dice/native/settlement-effects';

type Job = { batch: NativeRollBatch; finish: () => void };
const tray = { width: 16, depth: 11 } as const;
const maxQueued = 2;

function createJob(batch: NativeRollBatch): Job & DicePlaybackJob {
  let finish = () => {};
  const done = new Promise<void>(resolve => { finish = resolve; });
  return { batch, finish, entryId: batch.entryId, done };
}

/** Layout stays independent of the map, and all outcomes originate in the Host. */
export function NativeDicePlayback({ view, reveal, preferences }: {
  view: TableView; reveal: DiceChatReveal; preferences: NativeDicePreferences;
}) {
  const surface = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const effects = useRef<HTMLDivElement>(null);
  const idleRenderer = useRef<ReturnType<typeof createNativeDiceTrayRenderer> | null>(null);
  const [playing, setPlaying] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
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
    idleRenderer.current = renderer;
    let media = preferences.getMedia();
    renderer.setMedia(media);
    let clearBurst: (() => void) | undefined;
    let burstEntry: string | undefined;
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
    let speed = 1;
    const audio = createContactAudio();

    const resize = () => {
      const bounds = element.getBoundingClientRect();
      if (bounds.width > 0 && bounds.height > 0) renderer.resize(bounds.width, bounds.height);
    };
    const observer = new ResizeObserver(resize);
    observer.observe(element);
    resize();

    function clearVisual(): void {
      clearBurst?.();
      clearBurst = undefined;
      burstEntry = undefined;
      setPlaying(false);
      try { renderer.clear(); } catch { /* A lost graphics context must not block the chat. */ }
      shown = undefined;
      stage.dataset.activeRoll = '';
      stage.dataset.lastFaces = '';
      stage.dataset.lastLabels = '';
      stage.dataset.lastMaterials = '';
      stage.dataset.lastTextures = '';
    }

    function cancelAll(): void {
      audio.stop();
      cancelAnimationFrame(frame);
      clearTimeout(hold);
      clearTimeout(deadline);
      simulation?.dispose();
      simulation = undefined;
      active?.finish();
      active = undefined;
      for (const job of queue.splice(0)) job.finish();
      if (shown !== undefined) clearVisual();
      reveal.clear();
    }

    const unsubscribeSettings = preferences.subscribePlayback(() => {
      const { enabled, volume } = preferences.getPlayback();
      const next = preferences.getMedia();
      if (media !== next) {
        media = next;
        renderer.setMedia(media);
      }
      if (!enabled) cancelAll();
      if (!enabled || !volume) audio.dispose();
      else if (!document.hidden && !motion.matches) audio.prepare(media, active?.batch.dice, active?.batch.appearances);
    });

    function startNext(): void {
      if (active) return;
      clearTimeout(hold);
      const next = queue.shift();
      if (!next) return;
      active = next;
      shown = next.batch.entryId;
      try {
        setPlaying(true);
        renderer.clear();
        // Seed affects only launch presentation, never the recorded values.
        const settings = preferences.getPlayback();
        speed = settings.speed;
        if (settings.volume) audio.prepare(media, next.batch.dice, next.batch.appearances);
        let seed = 2166136261;
        for (const character of next.batch.entryId) seed = Math.imul(seed ^ character.charCodeAt(0), 16777619);
        const physics = createNativePhysicsWorker();
        simulation = physics;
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
        void physics.start(next.batch.dice, { ...tray, seed, force: settings.force, launch: next.batch.launch, maxSeconds: 3.2 }).then(snapshot => {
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
      void physics.step(elapsed * speed).then(snapshot => {
        if (active !== job || simulation !== physics) return;
        if (document.hidden || motion.matches) { cancelAll(); return; }
        collisions += snapshot.collisions;
        renderer.render(snapshot.poses, job.batch.appearances);
        audio.play(snapshot.impacts, job.batch.appearances, preferences.getPlayback().volume, speed);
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
        // Let a previous burst finish while the next throw is in flight.
        clearBurst?.();
        clearBurst = undefined;
        burstEntry = undefined;
        const burst = job.batch.celebration;
        if (burst && effects.current) {
          const die = snapshot.poses.find(pose => pose.id === burst.id);
          if (die) {
            clearBurst = celebrate(effects.current, renderer.project(die.position), burst.effect);
            burstEntry = job.batch.entryId;
            renderer.flyby(die.position);
            audio.celebrate(preferences.getPlayback().volume);
          }
        }
        physics.dispose();
        simulation = undefined;
        active = undefined;
        if (queue.length) startNext();
        else hold = setTimeout(clearVisual, 900);
      }).catch(() => { if (active === job && simulation === physics) cancelAll(); });
    }

    const unsubscribe = onDiceTableEvent((event, previousCombat) => {
      const result = cursor.accept(event);
      if (result.reset) cancelAll();
      if (event.kind !== 'state') return;
      const visible = new Set(event.state.chat.filter(entry => entry.kind !== 'hidden_roll').map(entry => entry.id));
      if (burstEntry !== undefined && !visible.has(burstEntry)) {
        clearBurst?.();
        clearBurst = undefined;
        burstEntry = undefined;
      }
      if ((shown !== undefined && !visible.has(shown)) || queue.some(job => !visible.has(job.batch.entryId))) cancelAll();
      const jobs: DicePlaybackJob[] = [];
      if (!document.hidden && !motion.matches && preferences.getPlayback().enabled) {
        for (const entry of result.entries) {
          if (queue.length + (active ? 1 : 0) >= maxQueued) break;
          const batches = prepareNativeBatches(entry, event.state, local);
          if (!batches.length || batches.length + queue.length + (active ? 1 : 0) > maxQueued) continue;
          const admitted = batches.map(createJob);
          queue.push(...admitted);
          jobs.push(...admitted);
          startNext();
        }
      }
      // Observe companions before the new state reaches React. Unsupported/failure paths never hold text.
      const combat = event.state.combat;
      if (!combat) reveal.clearInitiative();
      const previousTurn = previousCombat && !previousCombat.preparing && !previousCombat.hiddenTurn
        ? previousCombat.combatants[previousCombat.turn]?.tokenId : undefined;
      const before = combat && result.entries.some(entry => entry.kind === 'initiative_roll') ? {
        order: previousCombat?.combatants.map(row => row.tokenId) ?? [],
        showCurrent: previousTurn !== undefined && previousTurn === combat.combatants[combat.turn]?.tokenId,
      } : undefined;
      reveal.observe(result.entries, jobs, before);
    });
    const onVisibility = () => { if (document.hidden || motion.matches) cancelAll(); };
    document.addEventListener('visibilitychange', onVisibility);
    motion.addEventListener('change', onVisibility);
    return () => {
      unsubscribe();
      idleRenderer.current = null;
      unsubscribeSettings();
      observer.disconnect();
      document.removeEventListener('visibilitychange', onVisibility);
      motion.removeEventListener('change', onVisibility);
      cancelAll();
      audio.dispose();
      renderer.dispose();
    };
  }, [cursor, reveal, local, preferences]);

  const shared = view.state.sharedDice;
  useEffect(() => {
    if (playing) return;
    try { idleRenderer.current?.park(collapsed ? [] : shared ?? []); }
    catch { /* The HTML controls still expose each Host face if WebGL is unavailable. */ }
  }, [playing, shared, collapsed, preferences, reveal]);

  return <div ref={surface} className="vtt-dsn-overlay" data-testid="dice-3d-stage">
    <div className="vtt-dsn-stage" aria-hidden="true"><canvas ref={canvas} /><div ref={effects} /></div>
    {!playing && !!shared?.length && <NativeSharedTray view={view} collapsed={collapsed} toggle={() => { setCollapsed(value => !value); }} />}
  </div>;
}
