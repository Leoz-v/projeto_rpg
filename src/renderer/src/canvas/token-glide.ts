import { type Point, WORLD_UNITS_PER_CELL } from '../../../shared/protocol';

const BASE_MS = 120;
const MS_PER_CELL = 45;
const MAX_MS = 480;
/** Mais longe que isto é reposicionamento, não caminhada: o token aparece direto no destino. */
const MAX_CELLS = 12;
/** O aviso de teletransporte pode chegar antes ou depois da posição nova. */
const JUMP_WINDOW_MS = 500;

interface Glide { from: Point; to: Point; start: number; duration: number; next?: Point; remaining?: Point[] }
const same = (a: Point, b: Point) => a.x === b.x && a.y === b.y;
const cellsBetween = (a: Point, b: Point) => Math.hypot(b.x - a.x, b.y - a.y) / WORLD_UNITS_PER_CELL;
interface GlideTiming {
  duration: (cells: number) => number;
  ease: (t: number) => number;
  finishStep?: boolean;
}

const slide: GlideTiming = {
  duration: cells => Math.min(MAX_MS, BASE_MS + MS_PER_CELL * cells),
  ease: t => 1 - (1 - t) ** 3,
};

/**
 * Deslize dos tokens entre duas posições confirmadas pelo Host (nota 0395). Só
 * aparência: o estado, a visão e as regras já usam a posição final.
 */
export class TokenGlide {
  private readonly active = new Map<string, Glide>();
  private readonly planned = new Map<string, { from: Point; points: Point[] }>();
  private readonly jumps = new Map<string, number>();

  constructor(private readonly reducedMotion: () => boolean, private readonly timing = slide) {}

  get playing(): boolean {
    return this.active.size > 0;
  }

  /** O estado pode chegar antes da resposta. Um circuito fechado só tem a resposta. */
  prepareRoute(id: string, from: Point, points: Point[]) {
    const plan = { from, points };
    this.planned.set(id, plan);
    return (error: string | null) => {
      if (this.planned.get(id) !== plan) return;
      const end = points.at(-1);
      if (error !== null || !end) this.planned.delete(id);
      else if (same(from, end)) {
        this.planned.delete(id);
        if (!this.reducedMotion()) this.startLeg(id, from, points, performance.now());
      }
    };
  }

  private startLeg(id: string, from: Point, points: Point[], start: number): void {
    const to = points[0];
    if (!to) return;
    const duration = this.timing.duration(cellsBetween(from, to));
    this.active.set(id, { from, to, start, duration, remaining: points.slice(1) });
  }

  /** Leva o token de onde ele está na tela até `to`. Devolve onde desenhá-lo agora. */
  moveTo(id: string, shown: Point, to: Point, now: number, logical = to): Point {
    const plan = this.planned.get(id);
    if (plan && !same(plan.from, logical)) {
      this.planned.delete(id);
      const end = plan.points.at(-1);
      if (end && same(end, logical) && !this.reducedMotion()) {
        this.startLeg(id, plan.from, [...plan.points.slice(0, -1), to], now);
        return plan.from;
      }
    }
    const current = this.active.get(id);
    if (current?.remaining) {
      if (same(current.remaining.at(-1) ?? current.to, to)) return this.at(id, now) ?? to;
      this.active.delete(id);
    } else if (current && same(current.to, to)) {
      delete current.next;
      return this.at(id, now) ?? to;
    }
    const cells = cellsBetween(shown, to);
    const jumped = now - (this.jumps.get(id) ?? -Infinity) < JUMP_WINDOW_MS;
    if (cells > MAX_CELLS || jumped || this.reducedMotion()) {
      this.active.delete(id);
      return to;
    }
    // Key repeat can be faster than pickup. Keep just the latest destination.
    if (current && !current.remaining && this.timing.finishStep) {
      current.next = to;
      return this.at(id, now) ?? to;
    }
    this.active.delete(id);
    if (cells === 0) return to;
    this.active.set(id, { from: shown, to, start: now, duration: this.timing.duration(cells) });
    return shown;
  }

  /** Posição neste instante, ou `undefined` se o token está parado. O último quadro devolve o destino. */
  at(id: string, now: number): Point | undefined {
    const glide = this.active.get(id);
    if (!glide) return undefined;
    const t = Math.min(1, Math.max(0, (now - glide.start) / glide.duration));
    if (t === 1) {
      this.active.delete(id);
      if (glide.remaining?.length) {
        this.startLeg(id, glide.to, glide.remaining, now + 45);
        return glide.to;
      }
      return glide.next ? this.moveTo(id, glide.to, glide.next, now) : glide.to;
    }
    const eased = this.timing.ease(t);
    return { x: glide.from.x + (glide.to.x - glide.from.x) * eased, y: glide.from.y + (glide.to.y - glide.from.y) * eased };
  }

  /** A altura e a inclinação da peça 3D seguem o mesmo relógio do deslocamento. */
  motion(id: string, now: number) {
    const glide = this.active.get(id);
    if (!glide) return undefined;
    return { from: glide.from, to: glide.to, t: Math.min(1, Math.max(0, (now - glide.start) / glide.duration)) };
  }

  /** Destino de um deslize em andamento. */
  targetOf(id: string): Point | undefined {
    const glide = this.active.get(id);
    return glide?.remaining?.at(-1) ?? glide?.next ?? glide?.to;
  }

  ids(): string[] {
    return [...this.active.keys()];
  }

  /** Parado onde quem chama o puser (arrasto, recusa do Host, token que saiu). */
  stop(id: string): void {
    this.planned.delete(id);
    this.active.delete(id);
  }

  /** Teletransporte: some de um lugar e aparece no outro. */
  jump(id: string, now: number): void {
    this.stop(id);
    this.jumps.set(id, now);
  }

  clear(): void {
    this.planned.clear();
    this.active.clear();
    this.jumps.clear();
  }
}
