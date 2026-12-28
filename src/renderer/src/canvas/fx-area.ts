import type { AreaTemplate as AreaShape } from 'rules-engine/areas';
import { CONE_HALF_ANGLE } from 'rules-engine/areas';
import { FEET_PER_SQUARE, spaceSquares } from 'rules-engine/space';
import { type Point, WORLD_UNITS_PER_CELL } from '../../../shared/protocol';
import type { AreaFxEvent } from './combat-fx-events';
import { clamp01, easeOut, type FxBrush, noise, swell } from './fx-brush';
import { arc, matterOf, particle } from './fx-elements';

/** How long an area takes to break out and fade. */
export const AREA_MS = 1050;
/** The gathering light before something falls from above. */
export const FALL_MS = 260;
/** How long the front takes to reach the edge. */
const SPREAD_MS = 280;
const TAU = Math.PI * 2;
const MAX_SPOTS = 110;

const units = (feet: number): number => (feet / FEET_PER_SQUARE) * WORLD_UNITS_PER_CELL;

/** One piece of the matter that fills the area: it leaves `from` and settles on `to`. */
interface Spot { from: Point; to: Point; angle: number; delay: number }
interface Filling { spots: readonly Spot[]; size: number; center: Point; reach: number }

const fillings = new WeakMap<AreaShape, Filling>();

/** Spreads the matter evenly over the exact shape. The same shape always gives the same picture. */
export function fillingOf(shape: AreaShape): Filling {
  const known = fillings.get(shape);
  if (known) return known;
  const made = fill(shape);
  fillings.set(shape, made);
  return made;
}

function fill(shape: AreaShape): Filling {
  const u = WORLD_UNITS_PER_CELL;
  const plan = (surface: number) => {
    const count = Math.round(Math.min(MAX_SPOTS, Math.max(14, (surface / (u * u)) * 1.9)));
    // Pieces overlap generously: they must read as one body, not as dots.
    return { count, size: Math.sqrt(surface / count) * 1.55 };
  };
  const spot = (from: Point, to: Point, i: number, stagger: number): Spot =>
    ({ from, to, angle: Math.atan2(to.y - from.y, to.x - from.x), delay: noise(i + 0.5) * stagger });
  // Even over a disc: equal areas, golden angle.
  const disc = (i: number, count: number, inner: number, outer: number) => ({
    angle: i * 2.39996 + noise(i) * 0.5,
    distance: Math.sqrt(inner * inner + (outer * outer - inner * inner) * ((i + 0.5) / count)),
  });

  switch (shape.shape) {
    case 'circle': {
      const reach = units(shape.radius);
      const center = { x: shape.center.x * u, y: shape.center.y * u };
      const { count, size } = plan(Math.PI * reach * reach);
      const spots = Array.from({ length: count }, (_, i) => {
        const { angle, distance } = disc(i, count, 0, Math.max(reach * 0.5, reach - size * 0.5));
        return spot(center, { x: center.x + Math.cos(angle) * distance, y: center.y + Math.sin(angle) * distance }, i, 90);
      });
      return { spots, size, center, reach };
    }
    case 'cone': {
      const reach = units(shape.length);
      const origin = { x: shape.origin.x * u, y: shape.origin.y * u };
      const { count, size } = plan(CONE_HALF_ANGLE * reach * reach);
      const spots = Array.from({ length: count }, (_, i) => {
        const distance = reach * Math.sqrt((i + 0.5) / count) * 0.94;
        // Keep the matter clear of the sides, where the cone is narrow.
        const margin = Math.min(0.9, (size * 0.35) / Math.max(1, distance * CONE_HALF_ANGLE));
        const angle = shape.angle + (noise(i * 3.7) * 2 - 1) * CONE_HALF_ANGLE * (1 - margin);
        return spot(origin, { x: origin.x + Math.cos(angle) * distance, y: origin.y + Math.sin(angle) * distance }, i, 300);
      });
      return { spots, size, center: origin, reach };
    }
    case 'line': {
      const reach = units(shape.length);
      const width = units(shape.width);
      const origin = { x: shape.origin.x * u, y: shape.origin.y * u };
      const count = Math.round(Math.min(MAX_SPOTS, Math.max(12, (reach / u) * 1.8)));
      const spots = Array.from({ length: count }, (_, i) => {
        const along = reach * ((i + noise(i)) / count);
        const across = (noise(i * 5.3) - 0.5) * width * 0.6;
        const to = { x: origin.x + Math.cos(shape.angle) * along - Math.sin(shape.angle) * across, y: origin.y + Math.sin(shape.angle) * along + Math.cos(shape.angle) * across };
        return { from: to, to, angle: shape.angle + (noise(i * 2.1) - 0.5) * 2.4, delay: (along / reach) * 160 };
      });
      return { spots, size: width * 0.8, center: origin, reach };
    }
    case 'square': {
      const side = units(shape.size);
      const center = { x: shape.corner.x * u + side / 2, y: shape.corner.y * u + side / 2 };
      const { size } = plan(side * side);
      const rows = Math.max(3, Math.round((side / size) * 1.55));
      const step = side / rows;
      const spots = Array.from({ length: rows * rows }, (_, i) => {
        const jitter = (k: number) => (noise(i * 2.3 + k) - 0.5) * step * 0.6;
        return spot(center, { x: center.x - side / 2 + (i % rows + 0.5) * step + jitter(1), y: center.y - side / 2 + (Math.floor(i / rows) + 0.5) * step + jitter(2) }, i, 90);
      });
      return { spots, size: step * 1.4, center, reach: side / 2 };
    }
    case 'emanation': {
      const half = (spaceSquares(shape.around.size) * u) / 2;
      const reach = half + units(shape.radius);
      const center = { x: shape.around.x * u + half, y: shape.around.y * u + half };
      const { count, size } = plan(Math.PI * (reach * reach - half * half));
      const spots = Array.from({ length: count }, (_, i) => {
        const { angle, distance } = disc(i, count, half * 1.2, reach - size * 0.4);
        const edge = { x: center.x + Math.cos(angle) * half, y: center.y + Math.sin(angle) * half };
        return spot(edge, { x: center.x + Math.cos(angle) * distance, y: center.y + Math.sin(angle) * distance }, i, 120);
      });
      return { spots, size, center, reach };
    }
  }
}

/** The outline of the area, grown to `grown` (0 to 1) of its size from where it breaks out. */
export function outline(shape: AreaShape, grown = 1): Point[] {
  const u = WORLD_UNITS_PER_CELL;
  const round = (center: Point, radius: number, from: number, to: number, steps: number): Point[] =>
    Array.from({ length: steps + 1 }, (_, i) => {
      const angle = from + (to - from) * (i / steps);
      return { x: center.x + Math.cos(angle) * radius, y: center.y + Math.sin(angle) * radius };
    });
  switch (shape.shape) {
    case 'circle':
      return round({ x: shape.center.x * u, y: shape.center.y * u }, units(shape.radius) * grown, 0, TAU, 56);
    case 'cone': {
      const origin = { x: shape.origin.x * u, y: shape.origin.y * u };
      return [origin, ...round(origin, units(shape.length) * grown, shape.angle - CONE_HALF_ANGLE, shape.angle + CONE_HALF_ANGLE, 20), origin];
    }
    case 'line': {
      const cos = Math.cos(shape.angle);
      const sin = Math.sin(shape.angle);
      const long = units(shape.length) * grown;
      const half = units(shape.width) / 2;
      const at = (along: number, across: number): Point => ({ x: shape.origin.x * u + cos * along - sin * across, y: shape.origin.y * u + sin * along + cos * across });
      return [at(0, half), at(long, half), at(long, -half), at(0, -half), at(0, half)];
    }
    case 'square': {
      const half = (units(shape.size) / 2) * grown;
      const x = shape.corner.x * u + units(shape.size) / 2;
      const y = shape.corner.y * u + units(shape.size) / 2;
      return [{ x: x - half, y: y - half }, { x: x + half, y: y - half }, { x: x + half, y: y + half }, { x: x - half, y: y + half }, { x: x - half, y: y - half }];
    }
    case 'emanation': {
      const half = (spaceSquares(shape.around.size) * u) / 2;
      const x = shape.around.x * u + half;
      const y = shape.around.y * u + half;
      const radius = units(shape.radius) * grown;
      // A square space with every side pushed out: straight sides, round corners.
      return [[1, 1, 0], [-1, 1, 1], [-1, -1, 2], [1, -1, 3], [1, 1, 4]].flatMap(([sx = 1, sy = 1, turn = 0], i) =>
        round({ x: x + sx * half, y: y + sy * half }, radius, turn * (Math.PI / 2), (turn + (i < 4 ? 1 : 0)) * (Math.PI / 2), i < 4 ? 10 : 1));
    }
  }
}

/** What each damage type leaves over the ground, piece by piece. */
function matter(brush: FxBrush, event: AreaFxEvent, at: Point, size: number, angle: number, life: number, index: number): void {
  const { color, element } = event;
  const { core, spark, smoke, haze } = matterOf(event);
  const alpha = swell(life, 0.14);
  if (alpha <= 0) return;
  const turn = index * 1.7;
  switch (element) {
    case 'fire': {
      const heat = 1 - life;
      brush.puff({ ...at, width: size * (1.9 + 1.3 * life), angle: turn + life, color: smoke ?? color, alpha: haze * swell(life, 0.6) });
      brush.puff({ ...at, width: size * (1.9 + 0.9 * life), angle: turn - life, color: life < 0.3 ? spark : index % 3 ? color : 0xd8400f, alpha: 1.3 * alpha * heat });
      brush.glow({ ...at, width: size * 2, color: index % 3 ? color : 0xff4a12, alpha: 0.4 * alpha * heat ** 1.5 });
      brush.glow({ ...at, rise: size * 0.3 * life, width: size * 1.1 * heat, color: core, alpha: 0.6 * alpha * heat ** 4 });
      return;
    }
    case 'frost':
      brush.puff({ ...at, width: size * (1.7 + 1.1 * life), angle: turn + life * 0.4, color: smoke ?? color, alpha: 0.6 * alpha * haze });
      brush.glow({ ...at, width: size * 1.7, color, alpha: 0.3 * alpha });
      return;
    case 'ooze':
    case 'shadow':
      brush.puff({ ...at, width: size * (1.8 + 1.1 * life), angle: turn + life * (element === 'shadow' ? 2.4 : 0.8), color: smoke ?? color, alpha: 0.8 * alpha * haze });
      brush.puff({ ...at, width: size * (1.3 + life), angle: -turn - life, color, alpha: 0.65 * alpha });
      brush.glow({ ...at, width: size * 1.4, color, alpha: 0.25 * alpha });
      return;
    case 'steel':
    case 'sonic':
      brush.puff({ ...at, width: size * (1.5 + 1.3 * life), angle: turn + life * 0.6, color: smoke ?? color, alpha: (element === 'steel' ? 0.75 : 0.4) * alpha * haze });
      return;
    case 'holy':
      // Shafts of light standing over the ground.
      brush.glow({ ...at, width: size * 1.8, color, alpha: 0.35 * alpha });
      if (index % 2 === 0) brush.streak({ ...at, rise: size * 0.7, upright: true, width: size * 2.6, height: size * 0.6, angle: Math.PI / 2, color: spark, alpha: 0.7 * alpha });
      return;
    case 'storm':
      brush.glow({ ...at, width: size * 1.6, color, alpha: 0.3 * alpha });
      return;
    case 'arcane':
      brush.glow({ ...at, width: size * 1.9, color, alpha: 0.42 * alpha });
      brush.puff({ ...at, width: size * 1.7, angle: angle + life, color, alpha: 0.35 * alpha });
      brush.glint(at.x, at.y, size * 0.6, core, 0.8 * alpha, turn);
  }
}

/** Light running down the whole line, the way a bolt or a sunbeam does. */
function beam(brush: FxBrush, event: AreaFxEvent, from: Point, to: Point, width: number, age: number, seed: number): void {
  const { color, element } = event;
  const { core } = matterOf(event);
  const length = easeOut(age / 150);
  const tip = { x: from.x + (to.x - from.x) * length, y: from.y + (to.y - from.y) * length };
  const fade = 1 - clamp01((age - 260) / 420);
  if (fade <= 0) return;
  const points = Array.from({ length: 25 }, (_, i) => ({ x: from.x + (tip.x - from.x) * (i / 24), y: from.y + (tip.y - from.y) * (i / 24) }));
  const ends = (u: number) => Math.min(1, u * 9, (1 - u) * 9);
  brush.softBand(points, color, width * (element === 'storm' ? 1.5 : 1.35), (element === 'storm' ? 0.75 : 1.3) * fade, ends);
  if (element === 'storm') {
    const beat = Math.floor(age / 75);
    const parts = Math.max(2, Math.round(Math.hypot(tip.x - from.x, tip.y - from.y) / (width * 3)));
    // Joined arcs: each keeps its own zigzag, all share the ends.
    const joint = (i: number): Point => {
      const u = i / parts;
      const off = i === 0 || i === parts ? 0 : (noise(seed + i * 3 + beat * 7) - 0.5) * width * 0.7;
      const angle = Math.atan2(to.y - from.y, to.x - from.x);
      return { x: from.x + (tip.x - from.x) * u - Math.sin(angle) * off, y: from.y + (tip.y - from.y) * u + Math.cos(angle) * off };
    };
    for (let i = 0; i < parts; i++) {
      const a = joint(i);
      const b = joint(i + 1);
      arc(brush, a, b, color, fade, width * 0.11, seed + i * 5 + beat * 13, true);
      const angle = Math.atan2(b.y - a.y, b.x - a.x) + (noise(seed + i + beat) > 0.5 ? 0.9 : -0.9);
      arc(brush, b, { x: b.x + Math.cos(angle) * width * 0.9, y: b.y + Math.sin(angle) * width * 0.9 }, color, 0.7 * fade, width * 0.06, seed + i * 9 + beat * 3);
    }
    return;
  }
  brush.softBand(points, core, width * 0.7 * (0.93 + 0.07 * Math.sin(age / 22)), 1.4 * fade, ends);
}

/** An area breaking out: a flash, a front that stops exactly at its edge, and matter that fills it and fades. */
export function drawArea(brush: FxBrush, event: AreaFxEvent, age: number): void {
  const { shape, color, element } = event;
  const { core, spark, particles, weight } = matterOf(event);
  const scale = event.design?.size ?? 1;
  const p = age / AREA_MS;
  if (p < 0 || p >= 1) return;
  const { spots, size, center, reach } = fillingOf(shape);
  const seed = event.index * 37 + 11;
  const grown = easeOut(age / (shape.shape === 'cone' ? SPREAD_MS * 1.3 : SPREAD_MS));
  const front = 1 - clamp01((age - 90) / 520);

  // The true shape, always readable under the matter.
  const edge = outline(shape, grown);
  brush.patch(edge, color, 0.2 * (1 - p) ** 1.2);

  for (const [i, { from, to, angle, delay }] of spots.entries()) {
    const life = (age - delay) / (620 + 330 * noise(seed + i));
    if (life <= 0 || life >= 1) continue;
    const u = easeOut((age - delay) / (SPREAD_MS * 1.15));
    const at = { x: from.x + (to.x - from.x) * u, y: from.y + (to.y - from.y) * u };
    // On a tilted map the matter has body: it billows up from the ground.
    brush.altitude = size * (0.2 + 0.75 * noise(seed + i * 11) * (0.35 + life));
    matter(brush, event, at, size * scale * (0.8 + 0.4 * noise(seed + i * 2)), angle, life, i);
  }

  brush.altitude = 0;

  // Loose sparks ride ahead of the matter and settle inside the edge.
  for (let i = 0; i < Math.round(spots.length * particles); i++) {
    const spot = spots[i % spots.length];
    if (!spot) break;
    const { from, to, angle, delay } = spot;
    const life = (age - delay * 0.6) / (420 + 380 * noise(seed + i * 4));
    if (life <= 0 || life >= 1 || element === 'shadow') continue;
    const u = easeOut(life * 1.4) * (0.75 + 0.25 * noise(seed + i * 6));
    const swirl = (noise(seed + i * 8) - 0.5) * size * 0.9;
    const at = { x: from.x + (to.x - from.x) * u - Math.sin(angle) * swirl, y: from.y + (to.y - from.y) * u + Math.cos(angle) * swirl };
    brush.altitude = size * 0.5 * u;
    // From above, embers drift up the screen.
    if (element === 'fire' && !brush.lens && !brush.sink3d) at.y -= size * 0.5 * life * life;
    else if (element === 'fire') brush.altitude += size * 0.5 * life * life;
    particle(brush, { ...event, critical: false, seed }, at, angle, scale * WORLD_UNITS_PER_CELL * (0.12 + 0.16 * noise(seed + i * 5)), life, i);
  }

  brush.altitude = 0;

  if (element === 'storm' && shape.shape !== 'line') {
    const beat = Math.floor(age / 95);
    for (let i = 0; i < 7; i++) {
      const spot = spots[Math.floor(noise(seed + i * 3 + beat * 17) * spots.length)];
      if (spot) arc(brush, spot.from, spot.to, color, front, WORLD_UNITS_PER_CELL * 0.045, seed + i * 7 + beat * 29);
    }
  }
  if (shape.shape === 'line') {
    const to = { x: center.x + Math.cos(shape.angle) * reach, y: center.y + Math.sin(shape.angle) * reach };
    beam(brush, event, center, to, units(shape.width), age, seed);
  }

  // The front. Thunder sends three, one behind the other.
  const width = Math.min(WORLD_UNITS_PER_CELL * 0.5, reach * 0.16) * weight;
  for (let i = 0; i < (element === 'sonic' ? 3 : 1); i++) {
    const wave = age - i * 130;
    if (wave <= 0 || shape.shape === 'line') continue;
    const line = i === 0 ? edge : outline(shape, easeOut(wave / SPREAD_MS));
    const alpha = 1 - clamp01((wave - 90) / 480);
    // A cone has no front along its sides.
    const moving = shape.shape === 'cone' ? line.slice(1, -1) : line;
    // It fades towards both ends of an open front.
    const ends = shape.shape === 'cone' ? (u: number) => Math.sin(Math.PI * u) ** 0.5 : undefined;
    brush.softBand(moving, color, width * 2.2 * (0.4 + 0.6 * alpha), 0.8 * alpha, ends);
    brush.softBand(moving, core, width * 0.4 * alpha, 0.7 * alpha ** 2, ends);
  }

  if (shape.shape !== 'line') {
    const flash = (1 - clamp01(age / 330)) ** 2;
    const wide = shape.shape === 'cone' ? Math.min(reach, WORLD_UNITS_PER_CELL * 2) : reach * 2.3;
    brush.glow({ ...center, width: wide * (0.6 + 0.4 * grown), color, alpha: 0.9 * flash * weight });
    brush.glow({ ...center, width: wide * 0.6, color: element === 'shadow' ? spark : core, alpha: flash * weight });
  }
}

/** Light gathering on the ground before a strike from above. */
export function drawFall(brush: FxBrush, event: AreaFxEvent, age: number): void {
  const p = clamp01(age / FALL_MS);
  const { center, reach } = fillingOf(event.shape);
  const { core } = matterOf(event);
  const closing = reach * (1 - 0.8 * easeOut(p));
  const ring = Array.from({ length: 49 }, (_, i) => ({ x: center.x + Math.cos((i / 48) * TAU) * closing, y: center.y + Math.sin((i / 48) * TAU) * closing }));
  brush.softBand(ring, event.color, reach * 0.2, 1.3 * p);
  brush.glow({ ...center, width: reach * (0.4 + p), color: event.color, alpha: 0.7 * p });
  for (let i = 0; i < 9; i++) {
    const angle = (i / 9) * TAU + noise(i);
    const far = reach * 0.75 * noise(i * 3 + 1);
    // Strikes seen from above come in from the top of the screen.
    const rise = reach * 1.3 * (1 - clamp01(p * 1.4 - noise(i * 7) * 0.4));
    brush.streak({ x: center.x + Math.cos(angle) * far, y: center.y + Math.sin(angle) * far, rise, upright: true, width: reach * 0.9, height: reach * 0.14, angle: Math.PI / 2, color: i % 2 ? core : event.color, alpha: 0.9 * p });
  }
}
