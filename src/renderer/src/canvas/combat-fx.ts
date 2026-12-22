import { Graphics } from 'pixi.js';
import type { Point } from '../../../shared/protocol';
import type { CombatFxEvent } from './combat-fx-events';
import { prefersReducedMistMotion } from './teleport-mist';

/** Center and radius of a token, in the units of the layer that holds the graphics. */
export interface FxAnchor extends Point { radius: number }

const MAX_ACTIVE = 48;
const STAGGER_MS = 130;
const MAX_STAGGER_MS = 1500;
const MELEE_MS = 420;
const IMPACT_MS = 380;
const STILL_MS = 700;

const clamp01 = (n: number) => Math.min(1, Math.max(0, n));
const easeOut = (t: number) => 1 - (1 - t) ** 3;

/** Longer shots take longer, within limits that never hold the table back. */
export function flightMs(distance: number, radius: number): number {
  return Math.min(700, 240 + (distance / Math.max(1, radius)) * 24);
}

/** Start of each effect of the same moment: one after another, compressed when there are many. */
export function staggerMs({ index, count }: Pick<CombatFxEvent, 'index' | 'count'>): number {
  return index * Math.min(STAGGER_MS, MAX_STAGGER_MS / Math.max(1, count));
}

const travels = (event: CombatFxEvent) => event.sourceTokenId !== undefined && ['arrow', 'bolt', 'dart'].includes(event.style);

/** Where a shot ends: on the target, or past its side when it misses. */
export function shotEnd(from: Point, to: FxAnchor, event: Pick<CombatFxEvent, 'hit' | 'index'>): Point {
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

/** A blade trail: a crescent whose head sweeps ahead of a fading tail. */
function crescent(g: Graphics, at: Point, radius: number, facing: number, p: number, color: number, alpha: number): void {
  const span = 2.5;
  const head = easeOut(clamp01(p / 0.55));
  const tail = clamp01((p - 0.3) / 0.7);
  if (head - tail < 0.02) return;
  const steps = 18;
  const outer: number[] = [];
  const inner: number[] = [];
  for (let i = 0; i <= steps; i++) {
    const u = i / steps;
    const angle = facing + (tail + (head - tail) * u - 0.5) * span;
    const width = radius * 0.24 * Math.sin(Math.PI * Math.min(1, u * 0.85 + 0.08));
    outer.push(at.x + Math.cos(angle) * radius, at.y + Math.sin(angle) * radius);
    inner.unshift(at.x + Math.cos(angle) * (radius - width), at.y + Math.sin(angle) * (radius - width));
  }
  g.poly([...outer, ...inner]).fill({ color, alpha: 0.85 * alpha });
  g.moveTo(outer[0] ?? 0, outer[1] ?? 0);
  for (let i = 2; i < outer.length; i += 2) g.lineTo(outer[i] ?? 0, outer[i + 1] ?? 0);
  g.stroke({ color: 0xffffff, alpha: 0.95 * alpha, width: Math.max(1.5, radius * 0.045) });
}

function impact(g: Graphics, at: Point, radius: number, p: number, color: number, strong: boolean): void {
  const fade = 1 - p;
  const reach = radius * (strong ? 1.5 : 1.1) * easeOut(p);
  g.circle(at.x, at.y, radius * (0.25 + 0.45 * easeOut(p))).fill({ color, alpha: 0.5 * fade });
  g.circle(at.x, at.y, radius * 0.24 * fade).fill({ color: 0xffffff, alpha: 0.9 * fade });
  g.circle(at.x, at.y, reach).stroke({ color, alpha: 0.8 * fade, width: Math.max(1.5, radius * 0.1 * fade) });
  const rays = strong ? 12 : 8;
  for (let i = 0; i < rays; i++) {
    const angle = i * (Math.PI * 2 / rays) + 0.35;
    const start = radius * (0.3 + 0.75 * easeOut(p));
    const end = start + radius * (i % 2 ? 0.2 : 0.38) * fade;
    g.moveTo(at.x + Math.cos(angle) * start, at.y + Math.sin(angle) * start)
      .lineTo(at.x + Math.cos(angle) * end, at.y + Math.sin(angle) * end)
      .stroke({ color: i % 2 ? color : 0xffffff, alpha: 0.9 * fade, width: Math.max(1.5, radius * 0.06), cap: 'round' });
  }
}

function drawMelee(g: Graphics, event: CombatFxEvent, target: FxAnchor, angle: number, p: number): void {
  const r = target.radius;
  const alpha = event.hit ? 1 : 0.55;
  // A miss swings short and to the side, and never lands.
  const off = event.hit ? 0 : r * 0.95;
  const at = { x: target.x - Math.cos(angle) * off - Math.sin(angle) * off * 0.6, y: target.y - Math.sin(angle) * off + Math.cos(angle) * off * 0.6 };
  const landed = clamp01((p - 0.35) / 0.65);
  if (event.style === 'slash') {
    const center = { x: at.x - Math.cos(angle) * r * 1.1, y: at.y - Math.sin(angle) * r * 1.1 };
    crescent(g, center, r * 1.75, angle, p, event.color, alpha);
    if (event.critical) crescent(g, { x: at.x + Math.cos(angle) * r * 1.1, y: at.y + Math.sin(angle) * r * 1.1 }, r * 1.75, angle + Math.PI, p, event.color, alpha);
  } else {
    // A thrust or a blow comes straight in from the attacker's side.
    const reach = easeOut(clamp01(p / 0.4));
    const fade = 1 - clamp01((p - 0.45) / 0.55);
    const wide = event.style === 'impact';
    const tip = r * (-1.5 + 1.75 * reach);
    const base = tip - r * (wide ? 0.55 : 1.25);
    const half = r * (wide ? 0.34 : 0.1);
    const place = (forward: number, sideways: number): [number, number] => [
      at.x + Math.cos(angle) * forward - Math.sin(angle) * sideways, at.y + Math.sin(angle) * forward + Math.cos(angle) * sideways];
    if (fade > 0) {
      g.poly([...place(tip, 0), ...place(tip - r * 0.3, half), ...place(base, half * 0.25), ...place(base, -half * 0.25), ...place(tip - r * 0.3, -half)])
        .fill({ color: event.color, alpha: 0.9 * alpha * fade });
    }
  }
  if (event.hit && landed > 0 && landed < 1) {
    impact(g, target, r * (event.style === 'impact' ? 0.95 : 0.7), landed, event.color, event.critical || event.style === 'impact');
  }
}

function drawShot(g: Graphics, event: CombatFxEvent, from: FxAnchor, target: FxAnchor, t: number): void {
  const end = shotEnd(from, target, event);
  const distance = Math.hypot(end.x - from.x, end.y - from.y);
  const bend = event.style === 'dart' ? (event.index % 2 ? -1 : 1) * (0.12 + 0.07 * (Math.floor(event.index / 2) % 3)) : 0;
  // Leaves the edge of the attacker, not its middle.
  const start = Math.min(0.4, (from.radius * 0.8) / Math.max(1, distance));
  const place = (u: number) => along(from, end, bend, start + (1 - start) * clamp01(u));
  const head = place(t);
  const alpha = event.hit ? 1 : 1 - clamp01((t - 0.75) / 0.25);
  const scale = Math.min(from.radius, target.radius);
  if (event.style === 'arrow') {
    const size = scale * 1.4;
    const near = place(t + 0.02);
    const last = place(t - 0.02);
    const angle = Math.atan2(near.y - last.y, near.x - last.x);
    const at = (forward: number, sideways: number): [number, number] => [
      head.x + Math.cos(angle) * forward - Math.sin(angle) * sideways, head.y + Math.sin(angle) * forward + Math.cos(angle) * sideways];
    g.moveTo(...at(-size * 1.9, 0)).lineTo(...at(-size * 0.7, 0)).stroke({ color: 0xffffff, alpha: 0.3 * alpha, width: size * 0.08, cap: 'round' });
    g.moveTo(...at(-size * 0.8, 0)).lineTo(...at(size * 0.05, 0)).stroke({ color: 0x8a5a2b, alpha, width: Math.max(2, size * 0.1), cap: 'round' });
    g.poly([...at(size * 0.35, 0), ...at(0, size * 0.15), ...at(0, -size * 0.15)]).fill({ color: event.color, alpha });
    for (const side of [1, -1]) {
      g.moveTo(...at(-size * 0.6, 0)).lineTo(...at(-size * 0.85, side * size * 0.17)).stroke({ color: 0xffffff, alpha: 0.9 * alpha, width: Math.max(1.5, size * 0.06) });
    }
    return;
  }
  const orb = scale * (event.style === 'dart' ? 0.2 : 0.3);
  const steps = 12;
  for (let i = steps; i > 0; i--) {
    const a = place(t - i * 0.024);
    const b = place(t - (i - 1) * 0.024);
    const near = 1 - (i - 1) / steps;
    // Butt ends: rounded ones would overlap into a dotted line.
    g.moveTo(a.x, a.y).lineTo(b.x, b.y).stroke({ color: event.color, alpha: 0.65 * near * alpha, width: Math.max(1, orb * 1.8 * near) });
  }
  g.circle(head.x, head.y, orb * 1.75).fill({ color: event.color, alpha: 0.28 * alpha });
  g.circle(head.x, head.y, orb).fill({ color: event.color, alpha });
  g.circle(head.x, head.y, orb * 0.55).fill({ color: 0xffffff, alpha: 0.95 * alpha });
}

/** Local attack and spell effects, drawn by code. No assets, sound, network or state. */
export class CombatFx {
  readonly graphics = new Graphics();
  private active: { event: CombatFxEvent; started: number | null }[] = [];

  constructor() { this.graphics.eventMode = 'none'; }

  play(events: readonly CombatFxEvent[]): void {
    this.active = [...this.active, ...events.map((event) => ({ event, started: null }))].slice(-MAX_ACTIVE);
  }

  /** `anchor` answers only for tokens this viewer sees right now; losing one ends its effect at once. */
  tick(mapId: string | undefined, anchor: (tokenId: string) => FxAnchor | undefined, now = performance.now()): void {
    if (!this.active.length) return;
    const g = this.graphics.clear();
    const reduced = prefersReducedMistMotion();
    this.active = this.active.filter((item) => {
      const { event } = item;
      const target = mapId === event.mapId ? anchor(event.targetTokenId) : undefined;
      const source = event.sourceTokenId === undefined ? undefined : anchor(event.sourceTokenId);
      if (!target || (event.sourceTokenId !== undefined && !source)) return false;
      item.started ??= now + (reduced ? 0 : staggerMs(event));
      const age = now - item.started;
      if (age < 0) return true;
      if (reduced) {
        g.circle(target.x, target.y, target.radius * 1.05).stroke({ color: event.color, alpha: event.hit ? 0.9 : 0.4, width: Math.max(2, target.radius * 0.1) });
        return age < STILL_MS;
      }
      if (source && travels(event)) {
        const flight = flightMs(Math.hypot(target.x - source.x, target.y - source.y), target.radius);
        if (age < flight) { drawShot(g, event, source, target, age / flight); return true; }
        if (!event.hit || age >= flight + IMPACT_MS) return false;
        impact(g, target, target.radius, (age - flight) / IMPACT_MS, event.color, event.critical);
        return true;
      }
      if (event.style === 'slash' || event.style === 'pierce' || event.style === 'impact') {
        if (age >= MELEE_MS) return false;
        const angle = source ? Math.atan2(target.y - source.y, target.x - source.x) : Math.PI / 4;
        drawMelee(g, event, target, angle, age / MELEE_MS);
        return true;
      }
      // The origin is unknown to this viewer, or the spell has no path.
      if (!event.hit || age >= IMPACT_MS) return false;
      impact(g, target, target.radius, age / IMPACT_MS, event.color, event.critical);
      return true;
    });
  }

  clear(): void {
    this.active = [];
    this.graphics.clear();
  }
}
