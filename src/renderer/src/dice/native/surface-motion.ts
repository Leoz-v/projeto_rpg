import { MirroredRepeatWrapping, type MeshPhysicalMaterial } from 'three';
import type { DieFinish } from './media';

/** One clock per canvas. Live physics draws already advance all shared materials.
 * Request extra draws only while an animated preview or a settled die needs one. */
export function createSurfaceClock(doc: Document, redraw: () => void) {
  const view = doc.defaultView;
  const reduced = view?.matchMedia('(prefers-reduced-motion: reduce)');
  const updates = new Set<(seconds: number) => void>();
  let frame = 0;
  let last = 0;
  let elapsed = 0;
  function schedule() {
    if (frame) view?.cancelAnimationFrame(frame);
    frame = 0;
    if (view && !doc.hidden && !reduced?.matches && updates.size) {
      last = view.performance.now();
      frame = view.requestAnimationFrame(tick);
    }
  }
  function tick() {
    frame = 0;
    if (!view || !updates.size || doc.hidden || reduced?.matches) return;
    if (view.performance.now() - last >= 32) redraw();
    frame = view.requestAnimationFrame(tick);
  }
  doc.addEventListener('visibilitychange', schedule);
  reduced?.addEventListener('change', schedule);
  return {
    add(update: (seconds: number) => void) {
      updates.add(update);
      if (updates.size === 1) schedule();
      return () => {
        updates.delete(update);
        if (!updates.size) schedule();
      };
    },
    advance() {
      if (!view || doc.hidden || reduced?.matches || !updates.size) return;
      const now = view.performance.now();
      elapsed += Math.min(100, now - last) / 1000;
      last = now;
      for (const update of updates) update(elapsed);
    },
    dispose() {
      updates.clear();
      schedule();
      doc.removeEventListener('visibilitychange', schedule);
      reduced?.removeEventListener('change', schedule);
    },
  };
}
export type SurfaceClock = ReturnType<typeof createSurfaceClock>;

export function animateSurface(clock: SurfaceClock, surface: MeshPhysicalMaterial, finish: DieFinish) {
  const { motion, speed } = finish;
  const glow = surface.emissiveIntensity;
  return clock.add(seconds => {
    const t = seconds * speed;
    if (motion === 'pulse') {
      surface.emissiveIntensity = glow * (0.58 + 0.42 * Math.sin(t * Math.PI));
      return;
    }
    for (const map of [surface.map, surface.bumpMap, surface.normalMap, surface.roughnessMap, surface.iridescenceThicknessMap]) {
      if (!map) continue;
      if (map.wrapS !== MirroredRepeatWrapping) {
        map.wrapS = map.wrapT = MirroredRepeatWrapping;
        map.center.set(0.5, 0.5);
        map.needsUpdate = true;
      }
      if (motion === 'flow') map.offset.set((t * 0.14) % 2, Math.sin(t * 1.4) * 0.04);
      if (motion === 'rise') map.offset.y = -(t * 0.2) % 2;
      if (motion === 'spin') map.rotation = t * 0.42;
    }
  });
}
