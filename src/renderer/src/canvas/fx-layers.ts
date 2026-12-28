import type { AreaTemplate as AreaShape } from 'rules-engine/areas';
import type { EffectLayer, MapEffect } from '../../../shared/map-effect';
import type { Point } from '../../../shared/protocol';
import { fillingOf, outline } from './fx-area';
import { clamp01, easeOut, type FxBrush, noise, swell } from './fx-brush';
import { arc, hex, particle } from './fx-elements';

const TAU = Math.PI * 2;

/** Where a layer is drawn: around a token or, with a `shape`, over an area. Size 1 is its edge. */
export interface LayerPlace extends Point { radius: number; shape?: AreaShape }

/** When a layer starts and ends, in the effect's own time. `contact` is when the effect lands. */
export function layerSpan({ moment, delay, duration }: Pick<EffectLayer, 'moment' | 'delay' | 'duration'>, contact: number): [start: number, end: number] {
  const start = (moment === 'land' ? contact : 0) + delay;
  return [start, start + duration];
}

/** When the last layer ends. A miss never gets to those that start on landing. */
export function layersEnd(design: MapEffect | undefined, contact: number, landed: boolean): number {
  return Math.max(0, ...(design?.advanced?.layers ?? []).filter((layer) => landed || layer.moment === 'leave').map((layer) => layerSpan(layer, contact)[1]));
}

const places = new WeakMap<AreaShape, LayerPlace>();
/** The middle of an area, and how far a circle can grow there without leaving it. */
export function areaPlace(shape: AreaShape): LayerPlace {
  const known = places.get(shape);
  if (known) return known;
  const { center, reach } = fillingOf(shape);
  const ahead = shape.shape === 'cone' ? reach * 0.66 : shape.shape === 'line' ? reach / 2 : 0;
  const angle = 'angle' in shape ? shape.angle : 0;
  const x = center.x + Math.cos(angle) * ahead;
  const y = center.y + Math.sin(angle) * ahead;
  const edge = outline(shape);
  const radius = Math.min(...edge.slice(1).map((b, i) => {
    const a = edge[i] ?? b;
    const [dx, dy] = [b.x - a.x, b.y - a.y];
    const t = clamp01(((x - a.x) * dx + (y - a.y) * dy) / (dx * dx + dy * dy || 1));
    return Math.hypot(a.x + dx * t - x, a.y + dy * t - y);
  }));
  const made = { x, y, radius, shape };
  places.set(shape, made);
  return made;
}

/** Closer to white, for the hot middle of a color. */
export function lighten(color: number, amount: number): number {
  const mix = (shift: number) => Math.round(((color >> shift) & 255) + (255 - ((color >> shift) & 255)) * amount) << shift;
  return mix(16) | mix(8) | mix(0);
}

function fadeOf(fade: EffectLayer['fade'], p: number): number {
  if (p <= 0 || p >= 1) return 0;
  if (fade === 'quick') return swell(p, 0.08);
  return fade === 'smooth' ? Math.sin(Math.PI * p) : Math.min(1, p / 0.12, (1 - p) / 0.2);
}

const circle = ({ x, y }: Point, radius: number, turn = 0): Point[] =>
  Array.from({ length: 49 }, (_, i) => ({ x: x + Math.cos(turn + (i / 48) * TAU) * radius, y: y + Math.sin(turn + (i / 48) * TAU) * radius }));

/**
 * One layer at `age`, from its own start. `share` (0 to 1) thins the pieces
 * when many effects play at once.
 */
export function drawLayer(brush: FxBrush, layer: EffectLayer, design: MapEffect, place: LayerPlace, age: number, seed: number, share = 1): void {
  const p = age / layer.duration;
  const alpha = layer.opacity * fadeOf(layer.fade, p);
  if (alpha <= 0) return;
  const { grain, spin, blend } = layer;
  const color = hex(layer.color);
  const core = lighten(color, 0.75);
  const r = place.radius;
  const grown = (at: number) => layer.from + (layer.to - layer.from) * easeOut(at);
  const size = grown(p);
  const turn = spin * TAU * (age / 1000);
  const count = Math.max(1, Math.round(layer.count * share));
  const target = blend === 'light' ? brush.shine : brush.ink;
  const at = { x: place.x, y: place.y };
  const prevLift = brush.lift;
  const prevPlane = brush.plane;
  const layerLift = layer.rise * r * easeOut(p);

  /** Where piece `i` is after `life`: outwards from the middle or, in an area, over its exact shape. */
  const piece = (i: number, life: number): Point & { angle: number; lift: number } => {
    const lift = layer.rise * r * life;
    const { shape } = place;
    if (shape) {
      const { spots, center } = fillingOf(shape);
      const spot = spots[Math.floor(((i + noise(seed + i) * 0.9) / count) * spots.length) % spots.length];
      if (spot) {
        const reach = grown(life);
        const from = { x: spot.to.x - center.x, y: spot.to.y - center.y };
        const [cos, sin] = [Math.cos(turn), Math.sin(turn)];
        return { x: center.x + (from.x * cos - from.y * sin) * reach, y: center.y + (from.x * sin + from.y * cos) * reach, angle: spot.angle + turn, lift };
      }
    }
    const angle = (i / count) * TAU + noise(seed + i * 3.1) * 1.2 + turn;
    const reach = r * grown(life) * (0.35 + 0.65 * noise(seed + i * 5.3));
    return { x: place.x + Math.cos(angle) * reach, y: place.y + Math.sin(angle) * reach, angle, lift };
  };
  /** Pieces are born one after another over the first third. */
  const lifeOf = (i: number) => (p - noise(seed + i * 7.7) * 0.35) / 0.65;

  try {
    switch (layer.kind) {
      case 'glow':
        brush.lift = prevLift + layerLift;
        if (blend === 'solid') brush.veil({ ...at, width: r * 3 * size, color, alpha });
        else {
          brush.glow({ ...at, width: r * 3.4 * size, color, alpha });
          brush.glow({ ...at, width: r * 1.5 * size, color: core, alpha: alpha * 0.8 });
        }
        return;
      case 'ring': {
        brush.plane = 'ground';
        brush.lift = prevLift + layerLift;
        const wide = r * 0.2 * grain;
        const points = place.shape ? outline(place.shape, size) : circle(at, r * size);
        if (blend === 'solid') brush.ribbon(brush.ink, points, color, () => wide * 0.6, () => alpha);
        else {
          brush.softBand(points, color, wide * 2.4, alpha);
          brush.ribbon(brush.shine, points, core, () => wide * 0.25, () => alpha);
        }
        return;
      }
      case 'smoke':
        for (let i = 0; i < count; i++) {
          const life = lifeOf(i);
          const spot = piece(i, life);
          brush.puff({ x: spot.x, y: spot.y, rise: spot.lift, width: r * grain * (0.7 + 0.7 * clamp01(life)), angle: spot.angle + life, color, alpha: alpha * swell(life, 0.3) });
        }
        return;
      case 'particles': {
        const own: MapEffect = { ...design, colors: { main: layer.color, core: css(core), spark: css(lighten(color, 0.35)), smoke: layer.color }, smoke: 1 };
        for (let i = 0; i < count; i++) {
          const life = lifeOf(i);
          if (life <= 0 || life >= 1) continue;
          const spot = piece(i, life);
          const heading = layer.to < layer.from ? spot.angle + Math.PI : spot.angle;
          brush.lift = prevLift + spot.lift;
          // `opacity` thins them out by size: each matter fades on its own.
          particle(brush, { color, element: layer.matter, critical: false, design: own, seed }, spot, heading, r * 0.32 * grain * (0.6 + 0.8 * noise(seed + i * 9.1)) * Math.sqrt(layer.opacity), life, i);
        }
        return;
      }
      case 'rays':
        brush.lift = prevLift + layerLift;
        for (let i = 0; i < count; i++) {
          const angle = (i / count) * TAU + turn;
          const long = r * size * (0.75 + 0.5 * noise(seed + i * 2.3));
          const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
          if (blend === 'light') brush.streak({ x: at.x + cos * long * 0.5, y: at.y + sin * long * 0.5, width: long * 1.3, height: r * 0.4 * grain, angle, color, alpha });
          else brush.ribbon(brush.ink, [at, { x: at.x + cos * long * 0.5, y: at.y + sin * long * 0.5 }, { x: at.x + cos * long, y: at.y + sin * long }], color, (u) => r * 0.16 * grain * (1 - u), () => alpha);
        }
        return;
      case 'lightning': {
        brush.lift = prevLift + layerLift;
        // It changes shape a few times and only ever fades: no blinking.
        const beat = Math.floor(age / 110);
        for (let i = 0; i < count; i++) {
          const angle = (i / count) * TAU + noise(seed + i + beat * 11) + turn;
          const reach = r * size * (0.7 + 0.45 * noise(seed + i * 2 + beat));
          arc(brush, at, { x: at.x + Math.cos(angle) * reach, y: at.y + Math.sin(angle) * reach }, color, alpha, r * 0.05 * grain, seed + i * 13 + beat * 31);
        }
        return;
      }
      case 'sigil': {
        brush.plane = 'ground';
        brush.lift = prevLift + layerLift;
        const line = r * 0.045 * grain;
        const draw = (points: readonly Point[], wide = 1) => {
          if (blend === 'light') brush.ribbon(target, points, color, () => line * 3 * wide, () => alpha * 0.3);
          brush.ribbon(target, points, blend === 'light' ? core : color, () => line * wide, () => alpha);
        };
        const spoke = (angle: number, distance: number): Point => ({ x: at.x + Math.cos(angle) * distance * r * size, y: at.y + Math.sin(angle) * distance * r * size });
        draw(circle(at, r * size), 1.4);
        draw(circle(at, r * size * 0.8));
        const points = Math.min(12, Math.max(3, layer.count));
        const step = points >= 5 ? 2 : 1;
        for (let i = 0; i < points; i++) draw([spoke(turn + (i / points) * TAU, 0.8), spoke(turn + ((i + step) / points) * TAU, 0.8)]);
        // The marks between the circles turn the other way.
        for (let i = 0; i < points * 2; i++) draw([spoke((i / points) * Math.PI - turn, 0.86), spoke((i / points) * Math.PI - turn, 0.94)]);
        if (blend === 'light') brush.ring({ ...at, width: (r * size * 2) / 0.88, color, alpha: alpha * 0.5 });
      }
    }
  } finally {
    brush.lift = prevLift;
    brush.plane = prevPlane;
  }
}

const css = (color: number): string => '#' + color.toString(16).padStart(6, '0');
