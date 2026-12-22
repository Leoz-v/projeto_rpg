import { Container, Graphics, Sprite, Text, Texture } from 'pixi.js';
import type { Point } from '../../../shared/protocol';

export const clamp01 = (n: number): number => Math.min(1, Math.max(0, n));
export const easeOut = (t: number): number => 1 - (1 - clamp01(t)) ** 3;
/** Rises quickly and leaves slowly: the usual life of a spark. */
export const swell = (t: number, peak = 0.2): number => (t <= 0 || t >= 1 ? 0 : t < peak ? t / peak : ((1 - t) / (1 - peak)) ** 1.6);
/** A stable pseudo-random number in 0..1, so every frame redraws the same particle. */
export const noise = (n: number): number => {
  let h = Math.imul(Math.round(n * 1000) ^ 0x5bd1e995, 0x9e3779b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  return ((h ^ (h >>> 13)) >>> 0) / 4294967296;
};

type Shape = 'glow' | 'streak' | 'puff' | 'ring';
type Layer = 'haze' | 'light';
const SIZE = 128;

/** Soft shapes painted once in white and tinted on use. */
function paint(shape: Shape): Texture {
  // Tests run without a screen: the geometry is what they check.
  if (typeof document === 'undefined') return Texture.WHITE;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = SIZE;
  const g = canvas.getContext('2d');
  if (!g) return Texture.WHITE;
  const half = SIZE / 2;
  const radial = (x: number, y: number, r: number, stops: readonly (readonly [number, number])[]) => {
    const fill = g.createRadialGradient(x, y, 0, x, y, r);
    for (const [at, alpha] of stops) fill.addColorStop(at, `rgba(255,255,255,${String(alpha)})`);
    g.fillStyle = fill;
    g.fillRect(0, 0, SIZE, SIZE);
  };
  if (shape === 'glow') radial(half, half, half, [[0, 1], [0.12, 0.72], [0.3, 0.32], [0.55, 0.1], [0.8, 0.02], [1, 0]]);
  if (shape === 'ring') radial(half, half, half, [[0, 0], [0.62, 0], [0.8, 0.28], [0.88, 1], [0.93, 0.35], [1, 0]]);
  if (shape === 'streak') {
    g.setTransform(1, 0, 0, 0.3, 0, half * 0.7);
    radial(half, half, half, [[0, 1], [0.25, 0.75], [0.6, 0.22], [1, 0]]);
  }
  if (shape === 'puff') {
    for (let i = 0; i < 9; i++) {
      const angle = i * 2.4;
      const reach = half * 0.42 * noise(i + 3);
      radial(half + Math.cos(angle) * reach, half + Math.sin(angle) * reach, half * (0.32 + 0.24 * noise(i + 20)), [[0, 0.5], [0.5, 0.26], [1, 0]]);
    }
  }
  return Texture.from(canvas);
}

/**
 * Where a point of the map, in its own units, falls on a tilted view, and how
 * long a unit is there. Nothing when it is behind the camera.
 */
export type FxLens = (x: number, y: number, rise: number) => (Point & { scale: number }) | undefined;

interface Mark {
  x: number;
  y: number;
  /** Height over the ground. Seen from above, it moves up the screen. */
  rise?: number;
  /** Stands up instead of lying on the map: `angle` is then the one on the screen. */
  upright?: boolean;
  width: number;
  height?: number;
  angle?: number;
  color: number;
  alpha: number;
}

const LETTER_PX = 48;
/** Letters never get smaller than this on the screen, however far the map is. */
const MIN_SCREEN_PX = 20;

/**
 * The canvas of the map effects, redrawn on every frame from nothing but time.
 * `haze` and `ink` cover the map (smoke, blades, arrows); `light` and `shine`
 * add to it. Sprites are pooled, so a busy frame allocates none.
 */
export class FxBrush {
  readonly view = new Container();
  readonly ink = new Graphics();
  readonly shine = new Graphics();
  /** Words and numbers, apart from the rest: they belong above fog and dim light. */
  readonly labels = new Container();
  private written = 0;
  /** Set while drawing something that lies on a tilted map. */
  lens: FxLens | undefined;
  /** How bright the light of the current effect is. */
  brightness = 1;
  /** Extra height that only a tilted view can show. */
  altitude = 0;
  private readonly layers: Record<Layer, Container> = { haze: new Container(), light: new Container() };
  private readonly used: Record<Layer, number> = { haze: 0, light: 0 };
  private readonly textures = new Map<Shape, Texture>();

  constructor() {
    this.view.eventMode = 'none';
    this.view.interactiveChildren = false;
    this.labels.eventMode = 'none';
    this.labels.interactiveChildren = false;
    this.shine.blendMode = 'add';
    this.view.addChild(this.layers.haze, this.ink, this.layers.light, this.shine);
  }

  begin(): void {
    this.ink.clear();
    this.shine.clear();
    this.used.haze = this.used.light = this.written = 0;
  }

  end(): void {
    for (const child of this.labels.children.slice(this.written)) child.visible = false;
    for (const layer of ['haze', 'light'] as const) {
      const { children } = this.layers[layer];
      for (let i = this.used[layer]; i < children.length; i++) {
        const child = children[i];
        if (child) child.visible = false;
      }
    }
  }

  /** Whether the last frame left anything on the map. */
  get drawing(): boolean {
    return this.written + this.used.haze + this.used.light + this.ink.context.instructions.length + this.shine.context.instructions.length > 0;
  }

  private stamp(layer: Layer, shape: Shape, mark: Mark): void {
    const { color, rise = 0 } = mark;
    const alpha = layer === 'light' ? mark.alpha * this.brightness : mark.alpha;
    let { x, y, width, height = mark.width, angle = 0 } = mark;
    if (alpha <= 0.004 || width <= 0 || height <= 0) return;
    if (this.lens) {
      const at = this.lens(x, y, rise + this.altitude);
      if (!at) return;
      if (angle !== 0 && !mark.upright) {
        const ahead = this.lens(x + Math.cos(angle) * 10, y + Math.sin(angle) * 10, rise + this.altitude);
        if (ahead) angle = Math.atan2(ahead.y - at.y, ahead.x - at.x);
      }
      ({ x, y } = at);
      width *= at.scale;
      height *= at.scale;
    } else y -= rise;
    let texture = this.textures.get(shape);
    if (!texture) this.textures.set(shape, texture = paint(shape));
    const pool = this.layers[layer];
    let sprite = pool.children[this.used[layer]++] as Sprite | undefined;
    if (!sprite) {
      sprite = new Sprite();
      sprite.anchor.set(0.5);
      if (layer === 'light') sprite.blendMode = 'add';
      pool.addChild(sprite);
    }
    sprite.texture = texture;
    sprite.visible = true;
    sprite.position.set(x, y);
    sprite.setSize(width, height);
    sprite.rotation = angle;
    sprite.tint = color;
    sprite.alpha = Math.min(1, alpha);
  }

  glow(mark: Mark): void { this.stamp('light', 'glow', mark); }
  /** A thin light, brightest in the middle, along `angle`. */
  streak(mark: Mark): void { this.stamp('light', 'streak', mark); }
  ring(mark: Mark): void { this.stamp('light', 'ring', mark); }
  /** Color that still reads on a bright map, where added light disappears. */
  veil(mark: Mark): void { this.stamp('haze', 'glow', mark); }
  puff(mark: Mark): void { this.stamp('haze', 'puff', mark); }

  /** The height a line of `size` really takes, after the minimum for a distant map. */
  lineHeight(size: number): number {
    const zoom = Math.abs(this.labels.worldTransform.a) || 1;
    return Math.max(size, MIN_SCREEN_PX / zoom);
  }

  label({ x, y, text, size, color, alpha }: { x: number; y: number; text: string; size: number; color: number; alpha: number }): void {
    if (alpha <= 0.004 || size <= 0) return;
    let label = this.labels.children[this.written++] as Text | undefined;
    if (!label) {
      label = new Text({
        text,
        style: { fontFamily: 'Girassol, Georgia, serif', fontWeight: '700', fontSize: LETTER_PX, fill: 0xffffff, stroke: { color: 0x12141a, width: 9, join: 'round' } },
        resolution: 2,
      });
      label.anchor.set(0.5);
      this.labels.addChild(label);
    }
    if (label.text !== text) label.text = text;
    label.visible = true;
    label.position.set(x, y);
    label.scale.set(size / LETTER_PX);
    label.tint = color;
    label.alpha = Math.min(1, alpha);
  }

  /** A four-pointed glint. */
  glint(x: number, y: number, size: number, color: number, alpha: number, angle = 0, rise = 0): void {
    this.streak({ x, y, rise, upright: true, width: size, height: size * 0.5, angle, color, alpha });
    this.streak({ x, y, rise, upright: true, width: size * 0.7, height: size * 0.4, angle: angle + Math.PI / 2, color, alpha });
  }

  dot(x: number, y: number, radius: number, color: number, alpha: number): void {
    const at = this.lens ? this.lens(x, y, this.altitude) : { x, y, scale: 1 };
    if (at && radius > 0) this.ink.circle(at.x, at.y, radius * at.scale).fill({ color, alpha });
  }

  /** A filled polygon that follows the map when it is tilted. */
  patch(points: readonly Point[], color: number, alpha: number): void {
    const flat: number[] = [];
    for (const point of points) {
      const at = this.lens ? this.lens(point.x, point.y, this.altitude) : point;
      if (!at) return;
      flat.push(at.x, at.y);
    }
    if (flat.length >= 6) this.ink.poly(flat).fill({ color, alpha });
  }

  /** A band through the points whose width and opacity vary along it, without visible joints. */
  ribbon(target: Graphics, path: readonly Point[], color: number, width: (u: number) => number, alpha: (u: number) => number): void {
    const last = path.length - 1;
    if (last < 1) return;
    const { lens } = this;
    const points: (Point & { scale?: number })[] = [];
    for (const point of path) {
      const at = lens ? lens(point.x, point.y, this.altitude) : point;
      if (!at) return;
      points.push(at);
    }
    const first = points[0];
    const end = points[last];
    const closed = first !== undefined && end !== undefined && Math.hypot(first.x - end.x, first.y - end.y) < 0.01;
    const sides = points.map((point, i) => {
      const a = points[i > 0 ? i - 1 : closed ? last - 1 : 0] ?? point;
      const b = points[i < last ? i + 1 : closed ? 1 : last] ?? point;
      const length = Math.hypot(b.x - a.x, b.y - a.y) || 1;
      const half = (width(i / last) * (point.scale ?? 1)) / 2;
      const nx = (-(b.y - a.y) / length) * half;
      const ny = ((b.x - a.x) / length) * half;
      return [point.x + nx, point.y + ny, point.x - nx, point.y - ny] as const;
    });
    for (let i = 0; i < last; i++) {
      const a = sides[i];
      const b = sides[i + 1];
      const opacity = Math.min(1, alpha((i + 0.5) / last) * (target === this.shine ? this.brightness : 1));
      if (a && b && opacity > 0.004) target.poly([a[0], a[1], b[0], b[1], b[2], b[3], a[2], a[3]]).fill({ color, alpha: opacity });
    }
  }

  /** A band of light with no hard edge: thin layers piled up towards the middle. */
  softBand(points: readonly Point[], color: number, width: number, alpha: number, ends: (u: number) => number = () => 1): void {
    for (const [wide, strength] of [[1, 0.09], [0.78, 0.11], [0.58, 0.14], [0.4, 0.18], [0.24, 0.24]] as const) {
      this.ribbon(this.shine, points, color, (u) => width * wide * ends(u), () => strength * alpha);
    }
  }

  destroy(): void {
    this.view.destroy({ children: true });
    this.labels.destroy({ children: true });
    for (const texture of this.textures.values()) if (texture !== Texture.WHITE) texture.destroy(true);
    this.textures.clear();
  }
}
