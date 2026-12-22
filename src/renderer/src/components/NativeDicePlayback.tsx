import { useCallback, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties } from 'react';
import type { TableView } from '../../../shared/ipc';
import type { SharedDieFlick } from '../../../shared/protocol';
import { onDiceTableEvent } from '../store/table';
import type { DiceChatReveal, DicePlaybackJob } from '../dice/chat-reveal';
import { createNativeRollCursor, prepareNativeBatches, rollProjection, type NativeRollBatch } from '../dice/native/roll-admission';
import { createNativePhysicsWorker } from '../dice/native/physics-worker-client';
import { createNativeDiceTrayRenderer, trayCameraFrame, type TrayGrab } from '../dice/native/tray-renderer';
import { nativeAppearance } from '../dice/native/native-appearance';
import type { DieKind } from '../dice/native/geometry';
import { createNativeDiceLibrary } from '../dice/native/design-library';
import { createContactAudio } from '../dice/native/contact-audio';
import { areaStyle, rollingArea, defaultDismissal, defaultSize, type NativeDicePreferences } from '../dice/native/table-preferences';
import { createRollDismissal } from '../dice/native/roll-dismissal';
import { NativeSharedTray } from './NativeSharedTray';
import { NativeSettledRoll, type SettledRoll } from './NativeSettledRoll';
import { celebrate } from '../dice/native/settlement-effects';

type Source = { id: string; projection: string; local: boolean };
type Job = { batch: NativeRollBatch; finish: () => void; pickup: boolean; source: Source; part: number };
const tray = { width: 16, depth: 11 } as const;
const maxQueued = 2;

function createJob(batch: NativeRollBatch, pickup: boolean, source: Source, part: number): Job & DicePlaybackJob {
  let finish = () => {};
  const done = new Promise<void>(resolve => { finish = resolve; });
  return { batch, finish, pickup, source, part, entryId: batch.entryId, done };
}

/** Layout stays independent of the map, and all outcomes originate in the Host. */
export function NativeDicePlayback({ view, reveal, preferences }: {
  view: TableView; reveal: DiceChatReveal; preferences: NativeDicePreferences;
}) {
  const surface = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const effects = useRef<HTMLDivElement>(null);
  const idleRenderer = useRef<ReturnType<typeof createNativeDiceTrayRenderer> | null>(null);
  const display = useSyncExternalStore(preferences.subscribePlayback, preferences.getPlayback);
  const scale = (display.size ?? defaultSize) / 100;
  const area = rollingArea(display);
  const [spacing, setSpacing] = useState({ x: 0.12, y: 0.2 });
  const [playing, setPlaying] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [throwMode, setThrowMode] = useState(false);
  const [grab, setGrab] = useState<TrayGrab>();
  const warmWorker = useRef<ReturnType<typeof createNativePhysicsWorker> | undefined>(undefined);
  const onGrab = useCallback((next?: TrayGrab) => {
    const settings = preferences.getPlayback();
    if (!next || !settings.enabled || document.hidden || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      setGrab(next && { ...next, throwIds: undefined });
      return;
    }
    setGrab(next);
    try {
      // Start loading Cannon during the gesture. No roll data goes to the
      // worker until the Host confirms the throw.
      warmWorker.current ??= createNativePhysicsWorker();
      if (next.flick) idleRenderer.current?.release(next, next.flick, settings.force, settings.speed);
    } catch { /* The normal playback path can still start independently. */ }
  }, [preferences]);
  // Ends one release only: the player may already be holding another die.
  const endRelease = useCallback((flick: SharedDieFlick) => {
    setGrab(current => current?.flick === flick ? undefined : current);
  }, []);
  const [settled, setSettled] = useState<{ dismiss: () => void; pickup?: SettledRoll }>();
  const [cursor] = useState(() => createNativeRollCursor(view));
  const [local] = useState(() => ({ playerId: view.info.playerId, library: createNativeDiceLibrary(view.state.campaign.id, view.info.playerId, localStorage) }));

  useLayoutEffect(() => {
    const element = canvas.current;
    const surfaceElement = surface.current;
    if (!element || !surfaceElement) return;
    const stage = surfaceElement;
    const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
    let renderer: ReturnType<typeof createNativeDiceTrayRenderer>;
    try { renderer = createNativeDiceTrayRenderer(element, { ...tray, overscan: true }); }
    catch { stage.dataset.ready = 'false'; return; }
    idleRenderer.current = renderer;
    let media = preferences.getMedia();
    renderer.setMedia(media);
    let clearBurst: (() => void) | undefined;
    let burstEntry: Source | undefined;
    stage.dataset.ready = 'true';
    stage.dataset.completedRolls = '0';
    let completed = 0;
    let collisions = 0;
    let frame = 0;
    let dismissal: ReturnType<typeof createRollDismissal> | undefined;
    let active: Job | undefined;
    let shown: Source | undefined;
    let simulation: ReturnType<typeof createNativePhysicsWorker> | undefined;
    let deadline: ReturnType<typeof setTimeout> | undefined;
    const queue: Job[] = [];
    let last = 0;
    let started = 0;
    let speed = 1;
    const audio = createContactAudio();


    function endSettlement(): void {
      dismissal?.dispose();
      dismissal = undefined;
      setSettled(undefined);
    }

    function clearVisual(): void {
      endSettlement();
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
      warmWorker.current?.dispose();
      warmWorker.current = undefined;
      audio.stop();
      cancelAnimationFrame(frame);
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
      const { enabled, volume, dismissal: timing } = preferences.getPlayback();
      const next = preferences.getMedia();
      if (media !== next) {
        media = next;
        renderer.setMedia(media);
      }
      if (!enabled) cancelAll();
      else dismissal?.configure(timing ?? defaultDismissal);
      if (!enabled || !volume) audio.dispose();
      else if (!document.hidden && !motion.matches) audio.prepare(media, active?.batch.dice, active?.batch.appearances);
    });

    function startNext(): void {
      if (active) return;
      const next = queue.shift();
      if (!next) return;
      endSettlement();
      active = next;
      shown = next.source;
      try {
        setGrab(undefined);
        setPlaying(true);
        const flight = renderer.beginThrow(next.batch.dice.map(die => die.kind), next.source.local ? next.batch.launch : undefined);
        stage.dataset.continuedThrow = String(flight !== undefined);
        // Seed affects only launch presentation, never the recorded values.
        const settings = preferences.getPlayback();
        speed = settings.speed;
        if (settings.volume) audio.prepare(media, next.batch.dice, next.batch.appearances);
        let seed = 2166136261 + next.part;
        for (const character of next.batch.entryId) seed = Math.imul(seed ^ character.charCodeAt(0), 16777619);
        const physics = warmWorker.current ?? createNativePhysicsWorker();
        warmWorker.current = undefined;
        simulation = physics;
        collisions = 0;
        stage.dataset.activeRoll = shown.id;
        stage.dataset.lastFaces = '';
        stage.dataset.lastLabels = '';
        stage.dataset.lastMaterials = '';
        stage.dataset.lastTextures = '';
        stage.dataset.collisions = '0';
        started = performance.now();
        last = started;
        // A stalled worker must not hold chat, even if it never replies.
        deadline = setTimeout(() => { if (active === next) cancelAll(); }, 7_500);
        const launch = next.batch.launch;
        void physics.start(next.batch.dice, {
          ...renderer.bounds(), seed, force: settings.force, throwStyle: settings.throwStyle, launch, maxSeconds: 3.2,
          hand: flight?.hand,
          ...(launch && {
            releasePoint: renderer.atScreen(launch.position.x, 1 - launch.position.y, 1.55),
          }),
        }).then(async initial => {
          if (active !== next || simulation !== physics) return;
          // Consume the exact ticks already displayed locally, including early rail impacts.
          const elapsed = flight?.elapsed() ?? 0;
          const snapshot = elapsed ? await physics.step(elapsed) : initial;
          if (active !== next || simulation !== physics) return;
          if (document.hidden || motion.matches) { cancelAll(); return; }
          collisions += snapshot.collisions;
          audio.play(snapshot.impacts, next.batch.appearances, preferences.getPlayback().volume, speed);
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
      if (document.hidden || motion.matches || now - started > 7_500) { cancelAll(); return; }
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
        const settings = preferences.getPlayback();
        if (burst && effects.current && settings.celebrations !== false) {
          const die = snapshot.poses.find(pose => pose.id === burst.id);
          if (die) {
            clearBurst = celebrate(effects.current, renderer.project(die.position), burst.effect);
            burstEntry = job.source;
            renderer.flyby(die.position);
            audio.celebrate(settings.volume * (settings.effectVolume ?? 100) / 100);
          }
        }
        physics.dispose();
        simulation = undefined;
        active = undefined;
        if (queue.length) { startNext(); return; }
        const timing = preferences.getPlayback().dismissal ?? defaultDismissal;
        const controls = createRollDismissal(stage, job.pickup, timing, clearVisual);
        dismissal = controls;
        const pickup: SettledRoll | undefined = job.pickup ? {
          entryId: job.batch.entryId, renderer, poses: snapshot.poses,
          pin: () => controls.pin(),
          draw(poses) {
            if (dismissal !== controls) return;
            try { renderer.render(poses, job.batch.appearances); } catch { clearVisual(); }
          },
          dismiss: controls.dismiss,
        } : undefined;
        setSettled({ dismiss: controls.dismiss, pickup });
      }).catch(() => { if (active === job && simulation === physics) cancelAll(); });
    }

    const unsubscribe = onDiceTableEvent((event, previousCombat) => {
      const result = cursor.accept(event);
      if (result.reset) cancelAll();
      if (event.kind !== 'state') return;
      const visible = new Map(event.state.chat.map(entry => [entry.id, entry]));
      function stillVisible(source: Source) {
        const entry = visible.get(source.id);
        return entry && entry.kind !== 'hidden_roll' && rollProjection(entry) === source.projection;
      }
      if (burstEntry && !stillVisible(burstEntry)) {
        clearBurst?.();
        clearBurst = undefined;
        burstEntry = undefined;
      }
      if ((shown && !stillVisible(shown)) || queue.some(job => !stillVisible(job.source))) cancelAll();
      const jobs: DicePlaybackJob[] = [];
      if (!document.hidden && !motion.matches && preferences.getPlayback().enabled) {
        for (const entry of result.entries) {
          if (queue.length + (active ? 1 : 0) >= maxQueued) break;
          const batches = prepareNativeBatches(entry, event.state, local);
          if (!batches.length || batches.length + queue.length + (active ? 1 : 0) > maxQueued) continue;
          // Only the author's ordinary public dice can request another free roll.
          // Never turn a sheet action, private result or campaign die into a chat formula.
          const pickup = entry.kind === 'roll' && entry.authorId === local.playerId && entry.visibility === 'public'
            && !entry.sharedThrow && !entry.sharedGroup && !entry.trayPresented
            && entry.rolls.every(die => !die.custom && !die.worldStyle);
          const source = { id: entry.id, projection: rollProjection(entry), local: entry.authorId === local.playerId };
          const admitted = batches.map((batch, index) => createJob(batch, pickup, source, index));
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
      document.removeEventListener('visibilitychange', onVisibility);
      motion.removeEventListener('change', onVisibility);
      cancelAll();
      audio.dispose();
      renderer.dispose();
    };
  }, [cursor, reveal, local, preferences]);

  useLayoutEffect(() => {
    const element = surface.current;
    const renderer = idleRenderer.current;
    if (!element || !renderer) return;
    const resize = () => {
      const { width, height } = element.getBoundingClientRect();
      if (!width || !height) return;
      const rem = parseFloat(getComputedStyle(document.documentElement).fontSize);
      const baseline = Math.min(46 * rem, innerHeight * 0.93, width * 100 / area.width);
      const frame = trayCameraFrame(tray.width, tray.depth, width / height);
      const pixels = Math.min(baseline * scale / 22.66, width / 8.5, height / 8.5);
      const factor = pixels * frame.halfWidth * 2 / width;
      setSpacing({ x: pixels * 2.5 / width, y: pixels * 2.5 / height });
      if (surface.current) surface.current.dataset.low = String(height * (100 / area.height - 1) * (1 - area.y / 100) < 52);
      renderer.resize(width, height, factor);
    };
    const observer = new ResizeObserver(resize);
    observer.observe(element);
    resize();
    return () => { observer.disconnect(); };
  }, [scale, area.width, area.height, area.y, cursor, reveal, local, preferences]);

  const shared = view.state.sharedDice;
  const pending = view.state.pendingTrayRolls?.find(roll => roll.authorId === view.info.playerId);
  const freeFinish = view.state.diceRollFinishes?.free;
  const playerFinish = view.state.players[local.playerId]?.sharedRollFinish;
  const freeStyles = view.state.diceRoleStyles?.free;
  const slots = useMemo(() => {
    if (!pending) return [];
    const waiting = pending.slots.flatMap(({ sides, thrown }, slot) => thrown ? [] : [{ sides, slot }]);
    return waiting.map(({ sides, slot }, index) => {
      const kind = ('d' + String(sides)) as Exclude<DieKind, 'd10ones'>;
      const design = freeFinish ? undefined : local.library.styleFor(kind, undefined, true);
      const style = { ...freeStyles?.global, ...(kind !== 'd2' && kind !== 'd3' && freeStyles?.[kind]) };
      const appearance = { ...nativeAppearance({ ...design, ...style }, freeFinish ?? playerFinish),
        ...(design?.faces && { faces: design.faces }), ...(design?.model && { model: design.model }),
        ...(design?.finish && !style.material && !style.texture && { finish: design.finish }) };
      const columns = Math.max(1, Math.floor(1 / spacing.x));
      const row = Math.floor(index / columns);
      const count = Math.min(columns, waiting.length - row * columns);
      const position = { x: 0.5 + (index % columns - (count - 1) / 2) * spacing.x, y: (0.6 + row) * spacing.y };
      return { id: pending.id + ':' + String(slot), revision: 0, face: null, slot, position, sides, appearance };
    });
  }, [pending, freeFinish, freeStyles, playerFinish, local, spacing]);
  useLayoutEffect(() => {
    if (pending && settled?.pickup) settled.dismiss();
  }, [pending, settled]);
  useLayoutEffect(() => {
    if (playing) return;
    const renderer = idleRenderer.current;
    if (!renderer || !surface.current) return;
    try {
      renderer.park(collapsed ? [] : [...shared ?? [], ...slots], grab);
      surface.current.dataset.ready = 'true';
    } catch { surface.current.dataset.ready = 'false'; }
  }, [playing, shared, slots, collapsed, preferences, reveal, grab]);

  return <div ref={surface} className="vtt-dsn-overlay" data-testid="dice-3d-stage"
    data-dice-layer={display.layer ?? 'normal'}
    style={{ ...areaStyle(area), '--dice-zoom': spacing.x / 0.12 } as CSSProperties}>
    <div className="vtt-dsn-stage" aria-hidden="true"><canvas ref={canvas} /><div ref={effects} /></div>
    {settled?.pickup ? <NativeSettledRoll key={settled.pickup.entryId} roll={settled.pickup} />
      : settled && <div className="vtt-parked">
        <div className="vtt-dsn-tray-tools">
          <button className="secondary" type="button" onClick={settled.dismiss}
            onKeyDown={event => { if (event.key === 'Escape') { event.stopPropagation(); settled.dismiss(); } }}>Dispensar</button>
        </div>
      </div>}
    {!playing && (!!shared?.length || pending) && <NativeSharedTray view={view} slots={slots} collapsed={collapsed} grab={grab} onGrab={onGrab} endRelease={endRelease}
      throwMode={throwMode} setThrowMode={setThrowMode}
      toggle={() => { setCollapsed(value => !value); }} />}
  </div>;
}
