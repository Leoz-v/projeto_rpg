import { type Point, WORLD_UNITS_PER_CELL } from '../../../shared/protocol';
import type { AreaFxEvent, CombatFxEvent, HpFxEvent, TokenFxEvent } from './combat-fx-events';
import { AREA_MS, drawArea, drawFall, FALL_MS, outline } from './fx-area';
import { clamp01, easeOut, FxBrush, type FxLens, type FxSink3d, noise, swell } from './fx-brush';
import { burst, BURST_MS, castFlare, shot } from './fx-elements';
import { areaPlace, drawLayer, type LayerPlace, layersEnd, layerSpan } from './fx-layers';
import type { FxCue } from './fx-sound';
import { prefersReducedMistMotion } from './teleport-mist';

/** Map-space footprint and vertical heights (in meters) of a token on a 3D map. */
export interface FxAnchor3d {
  /** Center X in map world units (`100 = 1 cell`). */
  x: number;
  /** Center Y in map world units (`100 = 1 cell`). */
  y: number;
  /** Radius in map world units. */
  radius: number;
  /** Ground height under the token in meters. */
  groundY: number;
  /** Mid-body / portrait height of the token in meters. */
  bodyY: number;
}

/** Center and radius of a token, in the units of the layer that holds the effects. */
export interface FxAnchor extends Point {
  radius: number;
  /** The length of a map square there, when it is not the one of the flat map. */
  square?: number;
  /** Map-space position and heights, when drawing on a 3D map. */
  map?: FxAnchor3d;
}

const MAX_ACTIVE = 48;
const STAGGER_MS = 130;
const MAX_STAGGER_MS = 1500;
const SWING_MS = 420;
/** When a swing touches the target. */
const CONTACT_MS = 120;
const STILL_MS = 700;
/** Long enough to read a number, short enough not to pile up. */
const LABEL_MS = 1250;

/** Longer shots take longer, within limits that never hold the table back. */
export function flightMs(distance: number, radius: number): number {
  return Math.min(700, 240 + (distance / Math.max(1, radius)) * 24);
}

/** Start of each effect of the same moment: one after another, compressed when there are many. */
export function staggerMs({ index, count }: Pick<CombatFxEvent, 'index' | 'count'>): number {
  return index * Math.min(STAGGER_MS, MAX_STAGGER_MS / Math.max(1, count));
}

const travels = (event: TokenFxEvent) => event.sourceTokenId !== undefined && ['arrow', 'bolt', 'dart'].includes(event.style);
const swings = (event: TokenFxEvent) => event.style === 'slash' || event.style === 'pierce' || event.style === 'impact';

/** Where a shot ends: on the target, or past its side when it misses. */
export function shotEnd(from: Point, to: FxAnchor, event: Pick<TokenFxEvent, 'hit' | 'index'>): Point {
  if (event.hit) return { x: to.x, y: to.y };
  const angle = Math.atan2(to.y - from.y, to.x - from.x);
  const side = event.index % 2 ? -1 : 1;
  return {
    x: to.x + Math.cos(angle) * to.radius * 1.5 - Math.sin(angle) * to.radius * 1.25 * side,
    y: to.y + Math.sin(angle) * to.radius * 1.5 + Math.cos(angle) * to.radius * 1.25 * side,
  };
}

/** Quadratic path; darts fan out to alternate sides, straight shots have no bend. */
function along(from: Point, to: Point, bend: number, t: number): Point {
  const cx = (from.x + to.x) / 2 - (to.y - from.y) * bend;
  const cy = (from.y + to.y) / 2 + (to.x - from.x) * bend;
  const u = 1 - t;
  return { x: u * u * from.x + 2 * u * t * cx + t * t * to.x, y: u * u * from.y + 2 * u * t * cy + t * t * to.y };
}

const forward = (at: Point, angle: number, ahead: number, aside = 0): Point => ({
  x: at.x + Math.cos(angle) * ahead - Math.sin(angle) * aside, y: at.y + Math.sin(angle) * ahead + Math.cos(angle) * aside,
});

const GROUND_OFFSET = 0.07;

function lerpHeight(from: Point, fromY: number, to: Point, toY: number): (x: number, y: number) => number {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const lenSq = dx * dx + dy * dy || 1;
  return (x, y) => fromY + (toY - fromY) * clamp01(((x - from.x) * dx + (y - from.y) * dy) / lenSq);
}

const isGroundLayer = (kind: string): boolean => kind === 'sigil' || kind === 'ring';

/** Converts a 3D anchor into map-space coordinates for 3D geometry drawing. */
const mapSpaceAnchor = (anchor: FxAnchor): FxAnchor =>
  anchor.map ? { x: anchor.map.x, y: anchor.map.y, radius: anchor.map.radius, map: anchor.map } : anchor;

/** The path of a blade: a bright edge at the head and light that thins out behind it. */
function blade(brush: FxBrush, center: Point, radius: number, facing: number, p: number, color: number, alpha: number, way: 1 | -1): void {
  const span = 2.5;
  const head = easeOut(p / 0.5);
  const tail = clamp01((p - 0.22) / 0.78) ** 1.4;
  if (p <= 0 || head - tail < 0.01) return;
  const steps = 30;
  const arcAt = (offset: number): Point[] => Array.from({ length: steps + 1 }, (_, i) => {
    const angle = facing + way * (tail + (head - tail) * (i / steps) - 0.5) * span;
    return forward(center, angle, radius + offset);
  });
  const fade = alpha * (1 - clamp01((p - 0.42) / 0.45));
  // Widest near the head, pointed at both ends.
  const body = (u: number) => Math.sin(Math.PI * u ** 1.7);
  // A dark edge keeps the steel readable on a bright map.
  brush.ribbon(brush.ink, arcAt(-radius * 0.045), 0x0f141b, (u) => radius * 0.29 * body(u), (u) => 0.4 * u * fade);
  brush.ribbon(brush.shine, arcAt(-radius * 0.05), color, (u) => radius * 0.36 * body(u), (u) => 0.16 * u * fade);
  brush.ribbon(brush.ink, arcAt(-radius * 0.05), color, (u) => radius * 0.23 * body(u), (u) => 0.75 * u ** 1.3 * fade);
  brush.ribbon(brush.shine, arcAt(-radius * 0.015), 0xffffff, (u) => radius * 0.075 * body(u), (u) => u * fade);
  const tip = forward(center, facing + way * (head - 0.5) * span, radius * 0.97);
  const shine = fade * (1 - clamp01((p - 0.35) / 0.3));
  brush.glow({ ...tip, width: radius * 0.55, color, alpha: 0.7 * shine });
  brush.glint(tip.x, tip.y, radius * 0.75, 0xffffff, shine, facing + way * head * span);
}

function drawSwing(brush: FxBrush, event: TokenFxEvent, target: FxAnchor, angle: number, age: number): void {
  const r = target.radius;
  const p = age / SWING_MS;
  const alpha = event.hit ? 1 : 0.6;
  const seed = event.index * 17 + 5;
  // A miss swings short and to the side, and never lands.
  const at = event.hit ? target : forward(target, angle, -r * 0.95, r * 0.57);
  const landed = age - CONTACT_MS;

  if (event.style === 'slash') {
    blade(brush, forward(at, angle, -r * 1.1), r * 1.75, angle, p, event.color, alpha, 1);
    if (event.critical) blade(brush, forward(at, angle, -r * 1.1), r * 1.75, angle, (age - 110) / SWING_MS, event.color, alpha, -1);
    if (event.hit) {
      // The cut itself stays on the target a moment longer than the blade.
      const cut = landed / 420;
      if (cut > 0 && cut < 1) {
        brush.streak({ ...target, width: r * 2.5 * easeOut(cut * 3), height: r * 0.5 * (1 - cut), angle: angle + Math.PI / 2 + 0.28, color: event.color, alpha: (1 - cut) ** 1.5 });
        brush.streak({ ...target, width: r * 2 * easeOut(cut * 3), height: r * 0.2 * (1 - cut), angle: angle + Math.PI / 2 + 0.28, color: 0xffffff, alpha: 1 - cut });
      }
      burst(brush, target, r * 0.8, landed, { ...event, seed }, angle + 0.9);
    }
    return;
  }

  if (event.style === 'pierce') {
    const reach = easeOut(age / 150);
    const fade = alpha * (1 - clamp01((age - 150) / 200));
    const tip = -r * 1.7 + r * 2.1 * reach;
    const long = r * (0.6 + 1.5 * reach);
    const points = Array.from({ length: 13 }, (_, i) => forward(at, angle, tip - long * (1 - i / 12)));
    brush.ribbon(brush.shine, points, event.color, (u) => r * 0.4 * u * (1 - u * 0.6), (u) => 0.5 * u * fade);
    brush.ribbon(brush.ink, points, event.color, (u) => r * 0.2 * Math.min(u * 1.4, (1 - u) * 6), (u) => u * fade);
    brush.ribbon(brush.shine, points, 0xffffff, (u) => r * 0.08 * Math.min(u * 1.4, (1 - u) * 6), (u) => u * fade);
    // Air parted by the thrust.
    for (const side of [-1, 1]) {
      brush.streak({ ...forward(at, angle, tip - long * 0.55, side * r * 0.3), width: long * 0.8, height: r * 0.14, angle, color: event.color, alpha: 0.55 * fade });
    }
    const point = forward(at, angle, tip);
    brush.glint(point.x, point.y, r * 0.9, 0xffffff, fade * swell(age / 240, 0.5), angle);
    if (event.hit) burst(brush, target, r * 0.8, landed, { ...event, seed }, angle);
    return;
  }

  // A blow: weight coming down, then dust and a wave through the ground.
  const fall = clamp01(age / CONTACT_MS) ** 2;
  if (fall < 1) {
    const from = forward(at, angle, -r * 1.7 * (1 - fall));
    const trail = Array.from({ length: 11 }, (_, i) => forward(from, angle, -r * 1.5 * (1 - i / 10)));
    brush.ribbon(brush.ink, trail, event.color, (u) => r * 0.85 * u ** 0.7, (u) => 0.5 * u * u * alpha);
    brush.glow({ ...from, width: r * 1.7, color: event.color, alpha: 0.8 * alpha });
    brush.glow({ ...from, width: r * 1.1, color: 0xffffff, alpha });
    brush.streak({ ...from, width: r * 0.7, height: r * 1.9, angle, color: 0xffffff, alpha: 0.9 * alpha });
  } else if (event.hit) {
    const wave = landed / 460;
    if (wave < 1) {
      const prevPlane = brush.plane;
      brush.plane = 'ground';
      if (brush.sink3d && target.map) brush.sink3d.setHeightSampler(() => (target.map?.groundY ?? 0) + GROUND_OFFSET);
      brush.ring({ ...target, width: r * 2 * (0.6 + 1.15 * easeOut(wave)), color: 0xe9dcc0, alpha: 0.4 * (1 - wave) ** 2.5 });
      if (brush.sink3d && target.map) brush.sink3d.setHeightSampler(() => target.map?.bodyY ?? 0);
      brush.plane = prevPlane;
      // The blow bursts outwards in uneven spikes, thicker on the far side.
      const spikes = 11;
      for (let i = 0; i < spikes; i++) {
        const way = angle + ((i + 0.6 * noise(seed + i * 3)) / spikes) * Math.PI * 2;
        const far = 0.75 + 0.35 * Math.cos(way - angle) + 0.45 * noise(seed + i * 5);
        const inner = r * (0.25 + 0.75 * easeOut(wave * 1.3));
        const outer = inner + r * 0.95 * far * (1 - wave) ** 1.5;
        const half = r * 0.13 * (1 - wave);
        const base = forward(target, way, inner);
        const tip = forward(target, way, outer);
        const wide = forward(target, way, inner + (outer - inner) * 0.28);
        brush.patch([
          base,
          { x: wide.x - Math.sin(way) * half, y: wide.y + Math.cos(way) * half },
          tip,
          { x: wide.x + Math.sin(way) * half, y: wide.y - Math.cos(way) * half },
        ], i % 3 ? 0xffffff : 0xffdf9e, 0.95 * (1 - wave));
      }
    }
    for (let i = 0; i < 8; i++) {
      const way = (i / 8) * Math.PI * 2 + noise(seed + i);
      const dust = landed / (420 + 160 * noise(seed + i * 2));
      brush.puff({ ...forward(target, way, r * (0.6 + 0.75 * easeOut(dust))), width: r * (0.5 + 0.6 * dust), angle: way, color: 0xc9bda8, alpha: 0.55 * swell(dust, 0.15) });
    }
    burst(brush, target, r * 0.95, landed, { ...event, seed }, angle);
  } else {
    const miss = landed / 300;
    brush.puff({ ...forward(at, angle, r * 0.2), width: r * (0.8 + miss), angle: miss, color: 0xc9bda8, alpha: 0.4 * swell(miss, 0.2) });
  }
}

function drawArrow(
  brush: FxBrush, event: TokenFxEvent, size: number, t: number, alpha: number, place: (t: number) => Point,
  restoreHeight?: (x: number, y: number) => number,
): void {
  const head = place(t);
  const near = place(t + 0.02);
  const angle = Math.atan2(near.y - head.y, near.x - head.x);
  const at = (ahead: number, aside: number): Point => forward(head, angle, ahead, aside);
  const tail = Math.min(t, 0.3);
  const points = Array.from({ length: 13 }, (_, i) => place(t - tail * (1 - i / 12)));
  brush.ribbon(brush.ink, points, 0xffffff, (u) => size * 0.13 * u, (u) => 0.4 * u * u * alpha);
  // A shadow a little below gives the arrow height over the map.
  const drop = size * 0.22;
  const shadowAt = at(-size * 0.4, 0);
  if (brush.sink3d) {
    // On a 3D map, drop the shadow directly onto the terrain beneath the flying arrow.
    brush.sink3d.setHeightSampler(undefined);
    const prevPlane = brush.plane;
    brush.plane = 'ground';
    brush.veil({ x: shadowAt.x, y: shadowAt.y, width: size * 1.5, height: size * 0.28, angle, color: 0x000000, alpha: 0.6 * alpha });
    brush.plane = prevPlane;
    brush.sink3d.setHeightSampler(restoreHeight);
  } else {
    brush.veil({ x: shadowAt.x + drop * 0.5, y: shadowAt.y + drop, width: size * 1.5, height: size * 0.28, angle, color: 0x000000, alpha: 0.7 * alpha });
  }

  const thin = Math.max(1.5, size * 0.055);
  brush.strokeSegment(at(-size, 0), at(size * 0.08, 0), thin * 2, 0x2a1a0d, alpha, 'round');
  brush.strokeSegment(at(-size, 0), at(size * 0.08, 0), thin, 0xc08a4e, alpha);
  for (const side of [1, -1]) {
    const fletch = [at(-size * 0.68, 0), at(-size * 0.8, side * size * 0.15), at(-size * 1.08, side * size * 0.15), at(-size * 0.98, 0)];
    brush.patch(fletch, side > 0 ? 0xf6f1e6 : 0xd3c8b4, alpha);
    brush.polygonOutline(fletch, Math.max(0.75, thin * 0.35), 0x2a1a0d, 0.7 * alpha);
    brush.patch([at(size * 0.42, 0), at(-size * 0.02, side * size * 0.13), at(size * 0.07, 0)], side > 0 ? 0xffffff : 0x9aa7b8, alpha);
  }
  brush.polygonOutline([at(size * 0.42, 0), at(-size * 0.02, size * 0.13), at(size * 0.07, 0), at(-size * 0.02, -size * 0.13)], Math.max(0.75, thin * 0.4), 0x1c222b, 0.8 * alpha);
  const glintAt = at(size * 0.3, 0);
  brush.glint(glintAt.x, glintAt.y, size * 0.6, 0xffffff, 0.7 * alpha * swell((t * 2.2) % 1, 0.5), angle);
}

/** The way from who acts to where the attack ends, from 0 to 1. */
function pathOf(event: TokenFxEvent, from: FxAnchor, target: FxAnchor): { end: Point; place: (t: number) => Point } {
  const end = shotEnd(from, target, event);
  const distance = Math.hypot(end.x - from.x, end.y - from.y);
  const bend = event.style === 'dart' ? (event.index % 2 ? -1 : 1) * (0.12 + 0.07 * (Math.floor(event.index / 2) % 3)) : 0;
  // Leaves the edge of the attacker, not its middle.
  const start = Math.min(0.4, (from.radius * 0.8) / Math.max(1, distance));
  return { end, place: (t) => along(from, end, bend, start + (1 - start) * Math.max(0, t)) };
}

function drawShot(brush: FxBrush, event: TokenFxEvent, from: FxAnchor, target: FxAnchor, age: number, flight: number): void {
  const { end, place } = pathOf(event, from, target);
  const t = age / flight;
  const alpha = event.hit ? 1 : 1 - clamp01((t - 0.75) / 0.25);
  const size = Math.min(from.radius, target.radius) * (event.design?.size ?? 1);
  const seed = event.index * 29 + 3;
  const flightHeight = brush.sink3d && from.map && target.map
    ? lerpHeight(from, from.map.bodyY, end, target.map.bodyY)
    : undefined;
  if (brush.sink3d) brush.sink3d.setHeightSampler(flightHeight);
  if (event.style === 'arrow') {
    if (t < 1) drawArrow(brush, event, size * 1.4, t, alpha, place, flightHeight);
  } else {
    castFlare(brush, place(0), size, age, { ...event, seed });
    shot(brush, { ...event, seed }, size, event.style === 'dart', age, flight, alpha, place);
  }
  if (event.hit && t >= 1) {
    if (brush.sink3d && target.map) brush.sink3d.setHeightSampler(() => target.map?.bodyY ?? 0);
    const last = place(0.97);
    burst(brush, target, target.radius * (event.style === 'dart' ? 0.75 : event.style === 'arrow' ? 0.8 : 1), age - flight, { ...event, seed },
      event.style === 'arrow' ? Math.atan2(end.y - last.y, end.x - last.x) : undefined);
  }
}

interface Wording { text: string; color: number; size: number }

/** What an attack did, for whoever is not reading the chat. */
export function verdictOf(event: TokenFxEvent): Wording | undefined {
  if (!event.hit) return { text: 'Errou', color: 0xc9d0db, size: 0.62 };
  return event.critical ? { text: 'Crítico!', color: 0xffd257, size: 0.8 } : undefined;
}

export function wordingOf({ change, amount, color }: HpFxEvent): Wording | undefined {
  if (amount === undefined) return undefined;
  if (change === 'damage') return amount === 0 ? { text: 'Sem dano', color: 0xc9d0db, size: 0.62 } : { text: '\u2212' + String(amount), color, size: 0.95 };
  return { text: '+' + String(amount) + (change === 'temporary' ? ' temp.' : ''), color, size: change === 'temporary' ? 0.72 : 0.95 };
}

/** Words that pop over the token, rise and fade. `slot` keeps several apart. Returns whether they still show. */
function drawWords(brush: FxBrush, target: FxAnchor, { text, color, size }: Wording, age: number, slot: number, reduced: boolean): boolean {
  if (age >= LABEL_MS) return false;
  if (age < 0) return true;
  const p = age / LABEL_MS;
  // One size for every creature: a number on a dragon is not a bigger number.
  const line = brush.lineHeight((target.square ?? WORLD_UNITS_PER_CELL) * 0.5 * size);
  const pop = reduced ? 1 : p < 0.09 ? 0.55 + 0.65 * (p / 0.09) : 1 + 0.2 * (1 - clamp01((p - 0.09) / 0.1));
  const rise = reduced ? 0.5 : easeOut(p * 1.2);
  brush.label({
    x: target.x, y: target.y - target.radius * 0.55 - line * (0.25 + 0.85 * rise + slot * 1.05),
    text, size: line * pop, color, alpha: 1 - clamp01((p - 0.7) / 0.3),
  });
  return true;
}

/** The light on a token as its hit points change. */
function drawHpLight(brush: FxBrush, event: HpFxEvent, anchor: FxAnchor, age: number): boolean {
  const target = brush.sink3d && anchor.map ? mapSpaceAnchor(anchor) : anchor;
  const r = target.radius;
  if (brush.sink3d && anchor.map) brush.sink3d.setHeightSampler(() => anchor.map?.bodyY ?? 0);
  if (event.change === 'damage') {
    const p = age / 380;
    if (p >= 1 || event.amount === 0) return false;
    brush.veil({ ...target, width: r * 2.5, color: event.color, alpha: 0.75 * (1 - p) ** 2 });
    brush.glow({ ...target, width: r * 2.8, color: event.color, alpha: 0.6 * (1 - p) ** 2 });
    return true;
  }
  const p = age / 950;
  if (p >= 1) return false;
  const seed = event.index * 13 + 7;
  brush.veil({ ...target, width: r * 2.7, color: event.color, alpha: 0.4 * swell(p, 0.25) });
  brush.glow({ ...target, width: r * 3.1, color: event.color, alpha: 0.6 * swell(p, 0.25) });
  const prevPlane = brush.plane;
  brush.plane = 'ground';
  if (brush.sink3d && anchor.map) brush.sink3d.setHeightSampler(() => (anchor.map?.groundY ?? 0) + GROUND_OFFSET);
  brush.ring({ ...target, width: r * 2 * (0.7 + 0.5 * easeOut(p)), color: event.color, alpha: 0.7 * (1 - p) ** 1.6 });
  brush.plane = prevPlane;
  if (brush.sink3d && anchor.map) brush.sink3d.setHeightSampler(() => (anchor.map?.groundY ?? 0) + GROUND_OFFSET);
  for (let i = 0; i < 12; i++) {
    const life = (p - noise(seed + i) * 0.35) / 0.6;
    if (brush.sink3d && anchor.map) {
      const angle = (i / 12) * Math.PI * 2 + noise(seed + i * 3) * 0.8;
      const reach = r * (0.35 + 0.55 * noise(seed + i * 5));
      const rise = r * (0.2 + 1.6 * easeOut(life * 0.8));
      brush.glint(target.x + Math.cos(angle) * reach, target.y + Math.sin(angle) * reach, r * (0.28 + 0.24 * noise(seed + i * 7)), i % 3 ? event.color : 0xffffff, swell(life, 0.25), 0, rise);
    } else {
      const aside = (noise(seed + i * 3) - 0.5) * r * 1.7;
      const y = target.y + r * (0.75 - noise(seed + i * 5) * 0.6) - r * 1.5 * easeOut(life * 0.8);
      brush.glint(target.x + aside, y, r * (0.28 + 0.24 * noise(seed + i * 7)), i % 3 ? event.color : 0xffffff, swell(life, 0.25), 0);
    }
  }
  return true;
}

/** Draws the area. `lead` is how long something flies or falls before it breaks out. */
function drawAreaEvent(brush: FxBrush, event: AreaFxEvent, source: FxAnchor | undefined, age: number, reduced: boolean, lens: FxLens | undefined): { alive: boolean; lead: number } {
  const main = event.design?.advanced?.main ?? true;
  const onMap = (draw: () => void) => {
    const prevPlane = brush.plane;
    brush.plane = 'ground';
    if (brush.sink3d) {
      brush.sink3d.setHeightSampler(undefined);
      draw();
    } else {
      brush.lens = lens;
      draw();
      brush.lens = undefined;
    }
    brush.plane = prevPlane;
  };
  if (reduced) {
    if (age >= STILL_MS) return { alive: false, lead: 0 };
    onMap(() => {
      const edge = outline(event.shape);
      brush.patch(edge, event.color, 0.2);
      brush.ribbon(brush.ink, edge, event.color, () => 6, () => 0.9);
    });
    return { alive: true, lead: 0 };
  }
  let lead = event.arrival === 'fall' ? FALL_MS : 0;
  let way: ((t: number) => Point) | undefined;
  let wayHeight: ((x: number, y: number) => number) | undefined;
  if (source && event.arrival === 'shot' && event.shape.shape === 'circle') {
    const x = event.shape.center.x * WORLD_UNITS_PER_CELL;
    const y = event.shape.center.y * WORLD_UNITS_PER_CELL;
    if (brush.sink3d && source.map) {
      const from = mapSpaceAnchor(source);
      const to = { x, y };
      const distance = Math.hypot(to.x - from.x, to.y - from.y);
      const size = WORLD_UNITS_PER_CELL * 0.62 * (event.design?.size ?? 1);
      const start = Math.min(0.4, (from.radius * 0.8) / Math.max(1, distance));
      const place = (t: number) => along(from, to, 0, start + (1 - start) * Math.max(0, t));
      const blast = { ...event, critical: false, seed: event.index * 29 + 3 };
      lead = flightMs(distance, WORLD_UNITS_PER_CELL / 2);
      way = place;
      wayHeight = lerpHeight(from, source.map.bodyY, to, brush.sink3d.sampleGroundY(x, y) + 0.35);
      if (main) {
        brush.plane = 'air';
        brush.sink3d.setHeightSampler(wayHeight);
        castFlare(brush, place(0), size, age, blast);
        shot(brush, blast, size, false, age, lead, 1, place);
      }
    } else {
      // The shot crosses the air, not the ground: it is drawn straight on the view.
      const to = lens ? lens(x, y, 0) : { x, y, scale: 1 };
      if (!to) return { alive: false, lead: 0 };
      const square = WORLD_UNITS_PER_CELL * to.scale;
      const distance = Math.hypot(to.x - source.x, to.y - source.y);
      const size = square * 0.62 * (event.design?.size ?? 1);
      const start = Math.min(0.4, (source.radius * 0.8) / Math.max(1, distance));
      const place = (t: number) => along(source, to, 0, start + (1 - start) * Math.max(0, t));
      const blast = { ...event, critical: false, seed: event.index * 29 + 3 };
      lead = flightMs(distance, square / 2);
      way = place;
      if (main) {
        castFlare(brush, place(0), size, age, blast);
        shot(brush, blast, size, false, age, lead, 1, place);
      }
    }
  } else if (main && age < lead) onMap(() => { drawFall(brush, event, age); });
  if (main) onMap(() => { drawArea(brush, event, age - lead); });
  const sourcePlace = source && (brush.sink3d && source.map ? mapSpaceAnchor(source) : source);
  drawLayers(brush, event, age, lead, (place, kind) => {
    if (place === 'target') return { place: areaPlace(event.shape), onGround: true };
    if (place === 'source') {
      if (!source) return undefined;
      const ground = isGroundLayer(kind);
      if (brush.sink3d && source.map) {
        const y = ground ? source.map.groundY + GROUND_OFFSET : source.map.bodyY;
        return { place: { ...mapSpaceAnchor(source), radius: source.map.radius * (event.design?.size ?? 1) }, height: () => y };
      }
      if (!brush.sink3d && lens && ground && source.map) {
        return { place: { x: source.map.x, y: source.map.y, radius: source.map.radius * (event.design?.size ?? 1) }, onGround: true };
      }
      return sourcePlace && { place: sourcePlace };
    }
    if (!way || !sourcePlace) return undefined;
    return { place: { ...way(Math.min(1, age / lead)), radius: sourcePlace.radius }, height: wayHeight };
  }, onMap);
  return { alive: age < Math.max(main ? lead + AREA_MS : lead, layersEnd(event.design, lead, true)), lead };
}

interface LayerPlacement {
  place: LayerPlace;
  onGround?: boolean;
  height?: ((x: number, y: number) => number) | undefined;
}

/** The GM's own layers, over the effect itself. `onMap` lays what covers an area or ground circle on a tilted map. */
function drawLayers(
  brush: FxBrush, event: TokenFxEvent | AreaFxEvent, age: number, contact: number,
  placeOf: (place: 'source' | 'path' | 'target', kind: string) => LayerPlacement | undefined, onMap?: (draw: () => void) => void,
): void {
  const { design } = event;
  if (!design?.advanced) return;
  const landed = event.style === 'area' || event.hit;
  // Many at once share the pieces of a few.
  const share = Math.min(1, 6 / Math.max(1, event.count));
  design.advanced.layers.forEach((layer, i) => {
    const [start, end] = layerSpan(layer, contact);
    if (age < start || age >= end || (!landed && layer.moment === 'land')) return;
    const resolved = placeOf(layer.place, layer.kind);
    if (!resolved) return;
    const draw = () => {
      if (brush.sink3d) brush.sink3d.setHeightSampler(resolved.height);
      drawLayer(brush, layer, design, resolved.place, age - start, event.index * 31 + i * 101 + 7, share);
    };
    if (onMap && (resolved.onGround || resolved.place.shape)) onMap(draw); else draw();
  });
}

/** When the attack reaches its target, or passes it. */
function contactMs(event: TokenFxEvent, source: FxAnchor | undefined, target: FxAnchor): number {
  if (source && travels(event)) return flightMs(Math.hypot(target.x - source.x, target.y - source.y), target.radius);
  return swings(event) ? CONTACT_MS : 0;
}

function drawStill(brush: FxBrush, event: TokenFxEvent, anchor: FxAnchor, age: number): boolean {
  if (event.style === 'words' || age >= STILL_MS) return false;
  const target = brush.sink3d && anchor.map ? mapSpaceAnchor(anchor) : anchor;
  const prevPlane = brush.plane;
  if (brush.sink3d && anchor.map) {
    brush.plane = 'ground';
    brush.sink3d.setHeightSampler(() => (anchor.map?.groundY ?? 0) + GROUND_OFFSET);
  }
  brush.ringStroke(brush.ink, target.x, target.y, target.radius * 1.05, Math.max(2, target.radius * 0.1), event.color, event.hit ? 0.9 : 0.4);
  brush.plane = prevPlane;
  return true;
}

/** Returns whether the effect still has something to show. */
function drawToken(brush: FxBrush, event: TokenFxEvent, sourceAnchor: FxAnchor | undefined, anchor: FxAnchor, age: number, lens?: FxLens): boolean {
  const use3d = Boolean(brush.sink3d && anchor.map);
  const baseTarget = use3d ? mapSpaceAnchor(anchor) : anchor;
  const baseSource = sourceAnchor && (use3d && sourceAnchor.map ? mapSpaceAnchor(sourceAnchor) : sourceAnchor);
  const target = event.design ? { ...baseTarget, radius: baseTarget.radius * event.design.size } : baseTarget;
  const contact = contactMs(event, baseSource, baseTarget);
  const onMap = lens ? (draw: () => void) => {
    const prevPlane = brush.plane;
    brush.plane = 'ground';
    brush.lens = lens;
    draw();
    brush.lens = undefined;
    brush.plane = prevPlane;
  } : undefined;
  const flightHeight = use3d && baseSource?.map && baseTarget.map
    ? lerpHeight(baseSource, baseSource.map.bodyY, shotEnd(baseSource, target, event), baseTarget.map.bodyY)
    : undefined;
  drawLayers(brush, event, age, contact, (place, kind) => {
    const ground = isGroundLayer(kind);
    if (place === 'target') {
      const targetMap = anchor.map;
      if (use3d && targetMap) {
        return { place: target, height: () => (ground ? targetMap.groundY + GROUND_OFFSET : targetMap.bodyY) };
      }
      if (!brush.sink3d && lens && ground && targetMap) {
        return { place: { x: targetMap.x, y: targetMap.y, radius: targetMap.radius * (event.design?.size ?? 1) }, onGround: true };
      }
      return { place: target };
    }
    if (!baseSource || place === 'source') {
      if (!baseSource) return undefined;
      const srcRadius = baseSource.radius * (event.design?.size ?? 1);
      const srcMap = baseSource.map;
      if (use3d && srcMap) {
        return { place: { ...baseSource, radius: srcRadius }, height: () => (ground ? srcMap.groundY + GROUND_OFFSET : srcMap.bodyY) };
      }
      if (!brush.sink3d && lens && ground && baseSource.map) {
        return { place: { x: baseSource.map.x, y: baseSource.map.y, radius: baseSource.map.radius * (event.design?.size ?? 1) }, onGround: true };
      }
      return { place: { ...baseSource, radius: srcRadius } };
    }
    return { place: { ...pathOf(event, baseSource, target).place(contact > 0 ? Math.min(1, age / contact) : 1), radius: target.radius }, height: flightHeight };
  }, onMap);
  const layered = age < layersEnd(event.design, contact, event.hit);
  if (event.design?.advanced?.main === false) return layered || age < contact;
  return drawMain(brush, event, baseSource, baseTarget, target, age) || layered;
}

function drawMain(brush: FxBrush, event: TokenFxEvent, source: FxAnchor | undefined, anchor: FxAnchor, target: FxAnchor, age: number): boolean {
  if (source && travels(event)) {
    const flight = contactMs(event, source, anchor);
    if (age >= flight + BURST_MS) return false;
    drawShot(brush, event, source, target, age, flight);
    return true;
  }
  if (swings(event)) {
    if (age >= CONTACT_MS + BURST_MS) return false;
    if (brush.sink3d && target.map) brush.sink3d.setHeightSampler(() => target.map?.bodyY ?? 0);
    drawSwing(brush, event, target, source ? Math.atan2(target.y - source.y, target.x - source.x) : Math.PI / 4, age);
    return true;
  }
  // The origin is unknown to this viewer, or the spell has no path.
  if (event.style === 'words' || !event.hit || age >= BURST_MS) return false;
  if (brush.sink3d && target.map) brush.sink3d.setHeightSampler(() => target.map?.bodyY ?? 0);
  burst(brush, target, target.radius, age, { ...event, seed: event.index * 29 + 3 });
  return true;
}

/** The weapon behind an effect, for its sound; none when it is magic. */
function weaponOf({ style, element }: TokenFxEvent): FxCue['weapon'] {
  if (style === 'arrow') return 'arrow';
  if (element !== 'steel') return undefined;
  return style === 'slash' ? 'blade' : style === 'pierce' ? 'point' : style === 'impact' ? 'club' : undefined;
}

/** What an effect sounds like: as it leaves or swings, and as it lands. */
export function cuesOf(event: CombatFxEvent): { leave?: FxCue; land?: FxCue } {
  const { element, design } = event;
  if (design && event.style !== 'hp' && event.style !== 'words') {
    const { leave, land } = design.sounds;
    const area = event.style === 'area';
    const departs = area ? event.arrival !== 'none' : swings(event) || travels(event);
    return {
      ...(leave && departs ? { leave: { moment: !area && swings(event) ? 'swing' : 'launch', element, sound: leave, ...(area ? { strong: true } : {}) } } : {}),
      ...(land && (area || event.hit) ? { land: { moment: area ? 'area' : 'hit', element, sound: land, ...(!area && event.critical ? { strong: true } : {}) } } : {}),
    };
  }
  if (event.style === 'area') return { ...(event.arrival === 'none' ? {} : { leave: { moment: 'launch', element, strong: true } }), land: { moment: 'area', element } };
  if (event.style === 'hp') return event.plain || event.change === 'damage' ? {} : { land: { moment: event.change === 'healing' ? 'heal' : 'shield', element } };
  if (event.style === 'words') return {};
  const weapon = weaponOf(event);
  const base = { element, ...(weapon ? { weapon } : {}) };
  return {
    ...(swings(event) ? { leave: { moment: 'swing', ...base } } : travels(event) ? { leave: { moment: 'launch', ...base } } : {}),
    ...(event.hit ? { land: { moment: 'hit', ...base, ...(event.critical ? { strong: true } : {}) } } : {}),
  };
}

/** The sounds of the GM's own layers, each with when it starts. */
export function layerCues(event: CombatFxEvent, contact: number): { at: number; cue: FxCue }[] {
  if (event.style === 'hp' || event.style === 'words') return [];
  const landed = event.style === 'area' || event.hit;
  return (event.design?.advanced?.layers ?? []).flatMap((layer) => (layer.sound && (landed || layer.moment === 'leave')
    ? [{ at: layerSpan(layer, contact)[0], cue: { moment: layer.moment === 'leave' ? 'launch' as const : 'hit' as const, element: layer.matter, sound: layer.sound } }] : []));
}

/** When an effect lands and when it is over, without the words over the token. */
export function timingOf(event: TokenFxEvent | AreaFxEvent, source: FxAnchor, target: FxAnchor): { land: number; end: number } {
  const pace = event.design?.speed ?? 1;
  const contact = event.style === 'area' ? leadMs(event, source) : contactMs(event, source, target);
  const main = event.design?.advanced?.main === false ? 0 : event.style === 'area' ? AREA_MS : BURST_MS;
  const wait = event.style === 'area' ? 0 : staggerMs(event);
  return { land: wait + contact / pace, end: wait + Math.max(contact + main, layersEnd(event.design, contact, event.style === 'area' || event.hit)) / pace };
}
export const lengthMs = (event: TokenFxEvent | AreaFxEvent, source: FxAnchor, target: FxAnchor): number => timingOf(event, source, target).end;

function leadMs(event: AreaFxEvent, source: FxAnchor): number {
  const { shape, arrival } = event;
  return arrival === 'fall' ? FALL_MS : arrival === 'shot' && shape.shape === 'circle'
    ? flightMs(Math.hypot(shape.center.x * WORLD_UNITS_PER_CELL - source.x, shape.center.y * WORLD_UNITS_PER_CELL - source.y), WORLD_UNITS_PER_CELL / 2) : 0;
}

/** Local attack and spell effects, drawn and voiced by code. No assets, network or state. */
export class CombatFx {
  private readonly brush = new FxBrush();
  readonly view = this.brush.view;
  /** Goes above the fog: a token this viewer sees keeps its number readable. */
  readonly labels = this.brush.labels;
  private active: { event: CombatFxEvent; started: number | null; slot: number; written?: number; cues?: number; heard?: Set<number> }[] = [];

  constructor(
    private readonly sound: (cue: FxCue) => void = () => {},
    private readonly still: () => boolean = prefersReducedMistMotion,
    sink3d?: FxSink3d,
  ) {
    this.brush.sink3d = sink3d;
  }

  /** Whether anything is on the map right now. */
  get drawing(): boolean { return this.brush.drawing; }

  /** Whether a frame is needed: something plays, or its last frame must be cleared. */
  get playing(): boolean { return this.active.length > 0; }

  play(events: readonly CombatFxEvent[]): void {
    this.active = [...this.active, ...events.map((event) => ({ event, started: null, slot: 0 }))].slice(-MAX_ACTIVE);
  }

  /**
   * `anchor` answers only for tokens this viewer sees right now; losing one
   * ends its effect at once. A tilted view answers in screen units and gives
   * the `lens` that lays areas on its ground.
   */
  tick(mapId: string | undefined, anchor: (tokenId: string) => FxAnchor | undefined, now = performance.now(), lens?: FxLens): void {
    if (!this.active.length) return;
    const { brush } = this;
    brush.begin();
    const reduced = this.still();
    this.active = this.active.filter((item) => {
      const { event } = item;
      const pace = event.design?.speed ?? 1;
      brush.brightness = event.design?.glow ?? 1;
      const source = event.sourceTokenId === undefined ? undefined : anchor(event.sourceTokenId);
      if (event.style === 'area') {
        if (mapId !== event.mapId || (event.sourceTokenId !== undefined && !source)) return false;
        item.started ??= now + (reduced ? 0 : staggerMs(event));
        if (now < item.started) return true;
        const { alive, lead } = drawAreaEvent(brush, event, source, (now - item.started) * pace, reduced, lens);
        if (!reduced) this.voice(item, (now - item.started) * pace, lead);
        return alive;
      }
      const target = mapId === event.mapId ? anchor(event.targetTokenId) : undefined;
      if (!target || (event.sourceTokenId !== undefined && !source)) return false;
      item.started ??= now + (reduced ? 0 : staggerMs(event));
      const age = (now - item.started) * pace;
      if (age < 0) return true;
      if (event.style === 'hp') {
        // The blow already made its sound when it landed.
        if (!reduced) this.voice(item, age, 0);
        const lit = !reduced && !event.plain && drawHpLight(brush, event, target, age);
        return this.write(item, target, wordingOf(event), age, reduced) || lit;
      }
      const timingContact = brush.sink3d && target.map
        ? contactMs(event, source?.map ? mapSpaceAnchor(source) : source, mapSpaceAnchor(target))
        : contactMs(event, source, target);
      if (!reduced) this.voice(item, age, timingContact);
      const drawn = reduced ? drawStill(brush, event, target, age) : drawToken(brush, event, source, target, age, lens);
      return this.write(item, target, verdictOf(event), reduced ? age : age - timingContact, reduced) || drawn;
    });
    brush.end();
  }

  /** Each moment of an effect sounds once. */
  private voice(item: { event: CombatFxEvent; cues?: number; heard?: Set<number> }, age: number, contact: number): void {
    const { leave, land } = cuesOf(item.event);
    const done = item.cues ?? 0;
    if (leave && (done & 1) === 0) this.sound(leave);
    const landed = age >= contact;
    if (land && landed && (done & 2) === 0) this.sound(land);
    item.cues = done | 1 | (landed ? 2 : 0);
    if (!item.event.design?.advanced) return;
    const heard = item.heard ??= new Set();
    layerCues(item.event, contact).forEach(({ at, cue }, i) => {
      if (age < at || heard.has(i)) return;
      heard.add(i);
      this.sound(cue);
    });
  }

  /** Words over a token. Those already there push the new ones up. */
  private write(item: { event: CombatFxEvent; slot: number; written?: number }, target: FxAnchor, wording: Wording | undefined, age: number, reduced: boolean): boolean {
    if (!wording) return false;
    if (age >= 0 && item.written === undefined) {
      const id = 'targetTokenId' in item.event ? item.event.targetTokenId : undefined;
      const taken = this.active.filter((other) => other !== item && other.written !== undefined && 'targetTokenId' in other.event && other.event.targetTokenId === id).map((other) => other.slot);
      while (taken.includes(item.slot)) item.slot++;
      item.written = 1;
    }
    return drawWords(this.brush, target, wording, age, item.slot, reduced);
  }

  /** Forgets everything, so another scene can start from nothing. */
  clear(): void {
    this.active = [];
    this.brush.begin();
    this.brush.end();
  }

  destroy(): void {
    this.active = [];
    this.brush.destroy();
  }
}
