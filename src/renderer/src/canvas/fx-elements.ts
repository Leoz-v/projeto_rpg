import type { EffectMatter, MapEffect } from '../../../shared/map-effect';
import type { Point } from '../../../shared/protocol';
import type { TokenFxEvent } from './combat-fx-events';
import { clamp01, easeOut, type FxBrush, noise, swell } from './fx-brush';

/** What the effect is made of. It changes the particles, never the timing. */
export type FxElement = EffectMatter;

/** How long an impact takes to fade. */
export const BURST_MS = 620;
const TAU = Math.PI * 2;

interface Matter {
  /** The hot middle, the particles and the smoke, around the color of the damage. */
  core: number;
  spark: number;
  smoke?: number;
}
/** Exported for the studio, which starts from these. */
export const MATTER: Record<FxElement, Matter> = {
  steel: { core: 0xffffff, spark: 0xffd08a, smoke: 0xb9ad9a },
  fire: { core: 0xfff0b8, spark: 0xffb347, smoke: 0x2b2320 },
  frost: { core: 0xf4fdff, spark: 0xd6f4ff, smoke: 0xcdeeff },
  storm: { core: 0xffffff, spark: 0xcfe0ff },
  sonic: { core: 0xffffff, spark: 0xdde6f5, smoke: 0xaeb9cc },
  ooze: { core: 0xf2ffc4, spark: 0xc9f26a, smoke: 0x4d6b2a },
  holy: { core: 0xffffff, spark: 0xfff2b8 },
  shadow: { core: 0xb878f0, spark: 0xa468dc, smoke: 0x1d1028 },
  arcane: { core: 0xffffff, spark: 0xe0d0ff },
};

type Blast = Pick<TokenFxEvent, 'color' | 'element' | 'critical' | 'design'> & { seed: number };

/** What the effect is made of: the element's own, unless a design says otherwise. */
export function matterOf({ element, design }: { element: FxElement; design?: MapEffect }): Matter & Pick<MapEffect, 'particles' | 'trail' | 'weight'> & { haze: number } {
  if (!design) return { ...MATTER[element], particles: 1, trail: 1, weight: 1, haze: 1 };
  const { core, spark, smoke } = design.colors;
  return { core: hex(core), spark: hex(spark), ...(smoke === null ? {} : { smoke: hex(smoke) }), particles: design.particles, trail: design.trail, weight: design.weight, haze: design.smoke };
}
export const hex = (color: string): number => Number.parseInt(color.slice(1), 16);
/** How far the weight of an impact carries: even at zero something arrives. */
export const reachOf = (weight: number): number => 0.5 + 0.5 * weight;

/** One particle, by element. `life` runs from 0 to 1; `angle` is where it is heading. */
export function particle(brush: FxBrush, blast: Blast, at: Point, angle: number, size: number, life: number, index: number): void {
  const { color, element, seed } = blast;
  const { core, spark, smoke, haze } = matterOf(blast);
  const alpha = swell(life, 0.08);
  if (alpha <= 0) return;
  switch (element) {
    case 'steel':
      brush.streak({ ...at, width: size * 2.8 * (1 - life * 0.6), height: size * 0.75, angle, color: index % 3 ? spark : core, alpha: alpha * 1.4 });
      return;
    case 'fire': {
      const flicker = 0.75 + 0.25 * Math.sin(life * 30 + index);
      brush.glow({ ...at, width: size * 2.1 * (1 - life * 0.6), color: life < 0.35 ? spark : color, alpha: alpha * flicker });
      brush.glow({ ...at, width: size * 0.8 * (1 - life), color: core, alpha });
      return;
    }
    case 'frost': {
      // A splinter of ice turning as it flies.
      const turn = angle + life * (noise(seed + index) - 0.5) * 3;
      const long = size * 0.75 * (1 - life * 0.4);
      const wide = long * 0.3;
      const cos = Math.cos(turn);
      const sin = Math.sin(turn);
      brush.patch([
        { x: at.x + cos * long, y: at.y + sin * long }, { x: at.x - sin * wide, y: at.y + cos * wide },
        { x: at.x - cos * long * 0.7, y: at.y - sin * long * 0.7 }, { x: at.x + sin * wide, y: at.y - cos * wide },
      ], index % 2 ? core : color, Math.min(1, alpha * 1.3));
      brush.glow({ ...at, width: size * 1.5, color, alpha: alpha * 0.45 });
      return;
    }
    case 'ooze': {
      const r = size * 0.32 * (1 - life * 0.55);
      brush.dot(at.x, at.y, r, color, Math.min(1, alpha * 1.4));
      brush.dot(at.x - r * 0.3, at.y - r * 0.35, r * 0.35, core, alpha);
      return;
    }
    case 'shadow':
      brush.puff({ ...at, width: size * 2.6 * (0.6 + life), angle: angle + life * 2, color: smoke ?? color, alpha: alpha * 0.8 * haze });
      brush.glow({ ...at, width: size * 1.1, color: spark, alpha: alpha * 0.6 });
      return;
    case 'storm':
    case 'sonic':
      brush.streak({ ...at, width: size * 2, height: size * 0.6, angle, color: spark, alpha });
      return;
    case 'holy':
    case 'arcane':
      brush.glint(at.x, at.y, size * 1.9 * (1 - life * 0.4), index % 2 ? spark : color, alpha, element === 'holy' ? 0 : life * 1.5 + index);
  }
}

/** A jagged discharge between two points, thinning out unless `even`. It changes shape a few times, always fading, and never blinks. */
export function arc(brush: FxBrush, from: Point, to: Point, color: number, alpha: number, width: number, seed: number, even = false): void {
  const length = Math.hypot(to.x - from.x, to.y - from.y);
  const nx = -(to.y - from.y) / (length || 1);
  const ny = (to.x - from.x) / (length || 1);
  const steps = 7;
  const points: Point[] = [];
  for (let i = 0; i <= steps; i++) {
    const u = i / steps;
    const off = i === 0 || i === steps ? 0 : (noise(seed + i * 7.3) - 0.5) * length * 0.3;
    points.push({ x: from.x + (to.x - from.x) * u + nx * off, y: from.y + (to.y - from.y) * u + ny * off });
  }
  brush.ribbon(brush.shine, points, color, (u) => width * 2.6 * (even ? 1 : 1 - u * 0.7), () => alpha * 0.4);
  brush.ribbon(brush.shine, points, 0xffffff, (u) => width * (even ? 1 : 1 - u * 0.7), () => alpha);
}

/**
 * An impact: a short flash, a soft wave, and matter thrown outwards. With a
 * `heading` most of it follows the blow, as cuts and arrows do.
 */
export function burst(brush: FxBrush, at: Point, r: number, age: number, blast: Blast, heading?: number): void {
  const p = age / BURST_MS;
  if (p < 0 || p >= 1) return;
  const { element, color, seed } = blast;
  const { core, smoke, particles, weight, haze } = matterOf(blast);
  const power = (blast.critical ? 1.3 : 1) * reachOf(weight);
  const out = easeOut(p);

  if (smoke !== undefined) {
    const puffs = element === 'steel' ? 4 : 6;
    for (let i = 0; i < puffs; i++) {
      const angle = heading === undefined ? (i / puffs) * TAU + noise(seed + i) : heading + (noise(seed + i) - 0.5) * 2.4;
      const reach = r * power * (0.25 + (0.45 + 0.4 * noise(seed + i + 9)) * out);
      brush.puff({
        x: at.x + Math.cos(angle) * reach, y: at.y + Math.sin(angle) * reach,
        width: r * (0.8 + 0.9 * out) * power, angle: angle + p, color: smoke,
        alpha: haze * swell(p, 0.25) * (element === 'steel' ? 0.4 : element === 'frost' ? 0.45 : 0.75),
      });
    }
  }

  const flash = (1 - clamp01(p / 0.45)) ** 2;
  brush.veil({ ...at, width: r * 2.6 * power, color, alpha: (heading === undefined ? 0.55 : 0.3) * (1 - p) ** 2 });
  brush.glow({ ...at, width: r * (3 + 1.2 * out) * power, color, alpha: (heading === undefined ? 0.85 : 0.5) * (1 - p) ** 2 });
  // A blow that cuts through leaves its light along the way, not in a ball.
  if (heading !== undefined) brush.streak({ ...at, width: r * 2.6 * power, height: r * 1.1, angle: heading, color: core, alpha: 0.8 * flash });
  else brush.glow({ ...at, width: r * 1.9 * power, color: core, alpha: element === 'shadow' ? flash * 0.5 : flash });
  if (element !== 'steel' || blast.critical || heading === undefined) {
    brush.ring({ ...at, width: r * 2 * (0.55 + 0.95 * out) * power, color, alpha: 0.75 * (1 - p) ** 1.8 });
  }

  const count = Math.round((element === 'shadow' ? 9 : element === 'steel' ? 13 : 16) * power * particles);
  for (let i = 0; i < count; i++) {
    const a = noise(seed + i * 3.1);
    const b = noise(seed + i * 5.7 + 2);
    const c = noise(seed + i * 9.1 + 4);
    const spread = heading === undefined ? (i + a * 1.6) / count * TAU : heading + (a - 0.5) * (i % 4 ? 1.5 : 4.5);
    // Each one is born with its own reach and lifetime, so the edge is never a circle.
    const life = p / (0.5 + 0.5 * b);
    const reach = r * power * (0.05 + 0.4 * c + (0.4 + 1.25 * b) * easeOut(life));
    const drop = element === 'fire' ? -r * 0.35 * life * life : element === 'ooze' ? r * 0.4 * life * life : 0;
    particle(brush, blast, { x: at.x + Math.cos(spread) * reach, y: at.y + Math.sin(spread) * reach + drop }, spread, r * (0.14 + 0.3 * c), life, i);
  }

  if (element === 'storm') {
    const beat = Math.floor(age / 90);
    for (let i = 0; i < 5; i++) {
      const angle = (i / 5) * TAU + noise(seed + i + beat * 11);
      const reach = r * (0.9 + 0.6 * noise(seed + i * 2 + beat)) * power;
      arc(brush, at, { x: at.x + Math.cos(angle) * reach, y: at.y + Math.sin(angle) * reach }, color, (1 - p) ** 1.5, r * 0.05, seed + i * 13 + beat * 31);
    }
  }
  if (element === 'holy') {
    for (let i = 0; i < 8; i++) {
      const angle = (i / 8) * TAU + 0.2 + p * 0.25;
      const reach = r * (0.55 + 0.6 * out) * (i % 2 ? 0.8 : 1.15);
      brush.streak({ x: at.x + Math.cos(angle) * reach, y: at.y + Math.sin(angle) * reach, width: r * 1.7, height: r * 0.35, angle, color, alpha: 0.8 * (1 - p) ** 1.6 });
    }
  }
}

/**
 * A magic shot at `head`, with what it has shed since leaving. `place` and
 * `arrival` are in the shot's own time, so the trail outlives the shot.
 */
export function shot(
  brush: FxBrush, blast: Blast, size: number, slim: boolean, age: number, flight: number, alpha: number, place: (t: number) => Point,
): void {
  const { element, color, seed } = blast;
  const { core, smoke, particles, trail, haze } = matterOf(blast);
  const orb = size * (slim ? 0.21 : 0.31);
  const flying = age < flight;

  // Shed matter: each piece stays where it was dropped, drifts and fades.
  const life = 340;
  const every = (slim ? 26 : 20) / Math.max(0.001, particles);
  for (let i = Math.max(1, Math.ceil((age - life) / every)); particles > 0 && i * every < Math.min(age, flight); i++) {
    const born = i * every;
    const t = (age - born) / life;
    const at = place(born / flight);
    const next = place(born / flight + 0.02);
    const heading = Math.atan2(next.y - at.y, next.x - at.x);
    const side = (noise(seed + i * 4.4) - 0.5) * 2;
    const drift = orb * side * (0.5 + 2.2 * t);
    const spot = { x: at.x - Math.sin(heading) * drift, y: at.y + Math.cos(heading) * drift - (element === 'fire' ? orb * t : 0) };
    if (smoke !== undefined && i % 2) brush.puff({ ...spot, width: orb * (2 + 3 * t), angle: i, color: smoke, alpha: swell(t, 0.3) * 0.5 * alpha * haze });
    if (!slim || i % 2) particle(brush, blast, spot, heading + side * 0.6, orb * (0.75 + 0.5 * noise(seed + i)), t, i);
  }
  if (!flying) return;

  const t = age / flight;
  const head = place(t);
  const ahead = place(t + 0.02);
  const heading = Math.atan2(ahead.y - head.y, ahead.x - head.x);
  // The tail grows out of the caster and never reaches behind it.
  const tail = Math.min(t, (slim ? 0.34 : 0.26) * trail);
  const points: Point[] = [];
  for (let i = 0; i <= 18; i++) points.push(place(t - tail * (1 - i / 18)));
  brush.ribbon(brush.ink, points, color, (u) => orb * 1.9 * u, (u) => 0.4 * u * u * alpha);
  brush.ribbon(brush.shine, points, color, (u) => orb * 1.5 * u, (u) => 0.6 * u * alpha);
  brush.ribbon(brush.shine, points, core, (u) => orb * 0.6 * u, (u) => 0.8 * u ** 3 * alpha);

  const pulse = 1 + 0.08 * Math.sin(age / 28);
  brush.veil({ ...head, width: orb * 4.2, color, alpha: 0.6 * alpha });
  brush.glow({ ...head, width: orb * 6.5 * pulse, color, alpha: 0.8 * alpha });
  brush.streak({ x: head.x - Math.cos(heading) * orb, y: head.y - Math.sin(heading) * orb, width: orb * 7, height: orb * 2.4, angle: heading, color, alpha: 0.7 * alpha });
  if (element === 'storm') {
    const beat = Math.floor(age / 70);
    for (let i = 0; i < 3; i++) {
      const angle = heading + Math.PI + (noise(seed + i + beat * 5) - 0.5) * 2.6;
      arc(brush, head, { x: head.x + Math.cos(angle) * orb * 3.6, y: head.y + Math.sin(angle) * orb * 3.6 }, color, 0.8 * alpha, orb * 0.16, seed + i + beat * 17);
    }
  }
  if (element === 'frost') {
    const cos = Math.cos(heading);
    const sin = Math.sin(heading);
    brush.ink.poly([head.x + cos * orb * 2, head.y + sin * orb * 2, head.x - sin * orb * 0.6, head.y + cos * orb * 0.6, head.x - cos * orb * 1.5, head.y - sin * orb * 1.5, head.x + sin * orb * 0.6, head.y - cos * orb * 0.6])
      .fill({ color: core, alpha: 0.95 * alpha });
    return;
  }
  if (element === 'shadow') {
    // A hole in the light, with a burning rim.
    brush.glow({ ...head, width: orb * 4, color: core, alpha });
    brush.shine.circle(head.x, head.y, orb * 0.95).stroke({ color: core, alpha: 0.9 * alpha, width: Math.max(1, orb * 0.28) });
    brush.ink.circle(head.x, head.y, orb).fill({ color: 0x12081c, alpha: 0.95 * alpha });
    return;
  }
  brush.ink.circle(head.x, head.y, orb * 0.75).fill({ color: core, alpha: 0.95 * alpha });
  brush.glow({ ...head, width: orb * 3.2, color: core, alpha });
}

/** The spark of magic at the caster's hand as a shot leaves. */
export function castFlare(brush: FxBrush, at: Point, r: number, age: number, blast: Blast): void {
  const { color } = blast;
  const p = age / 260;
  if (p >= 1) return;
  brush.glow({ ...at, width: r * (1.6 + p), color, alpha: 0.8 * (1 - p) ** 2 });
  brush.ring({ ...at, width: r * (0.5 + 1.1 * easeOut(p)), color, alpha: 0.6 * (1 - p) ** 2 });
  brush.glow({ ...at, width: r * 0.8, color: matterOf(blast).core, alpha: (1 - p) ** 3 });
}
