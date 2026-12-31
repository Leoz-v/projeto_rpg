import { type Point, WORLD_UNITS_PER_CELL } from '../../../shared/protocol';

const BASE_MS = 120;
const MS_PER_CELL = 45;
const MAX_MS = 480;
/** Mais longe que isto é reposicionamento, não caminhada: o token aparece direto no destino. */
const MAX_CELLS = 12;
/** O aviso de teletransporte pode chegar antes ou depois da posição nova. */
const JUMP_WINDOW_MS = 500;

interface Glide { from: Point; to: Point; start: number; duration: number }

/**
 * Deslize dos tokens entre duas posições confirmadas pelo Host (nota 0395). Só
 * aparência: o estado, a visão e as regras já usam a posição final.
 */
export class TokenGlide {
  private readonly active = new Map<string, Glide>();
  private readonly jumps = new Map<string, number>();

  constructor(private readonly reducedMotion: () => boolean) {}

  get playing(): boolean {
    return this.active.size > 0;
  }

  /** Leva o token de onde ele está na tela até `to`. Devolve onde desenhá-lo agora. */
  moveTo(id: string, shown: Point, to: Point, now: number): Point {
    const current = this.active.get(id);
    if (current && current.to.x === to.x && current.to.y === to.y) return this.at(id, now) ?? to;
    this.active.delete(id);
    const cells = Math.hypot(to.x - shown.x, to.y - shown.y) / WORLD_UNITS_PER_CELL;
    const jumped = now - (this.jumps.get(id) ?? -Infinity) < JUMP_WINDOW_MS;
    if (cells === 0 || cells > MAX_CELLS || jumped || this.reducedMotion()) return to;
    this.active.set(id, { from: shown, to, start: now, duration: Math.min(MAX_MS, BASE_MS + MS_PER_CELL * cells) });
    return shown;
  }

  /** Posição neste instante, ou `undefined` se o token está parado. O último quadro devolve o destino. */
  at(id: string, now: number): Point | undefined {
    const glide = this.active.get(id);
    if (!glide) return undefined;
    const t = Math.min(1, Math.max(0, (now - glide.start) / glide.duration));
    if (t === 1) {
      this.active.delete(id);
      return glide.to;
    }
    const eased = 1 - (1 - t) ** 3;
    return { x: glide.from.x + (glide.to.x - glide.from.x) * eased, y: glide.from.y + (glide.to.y - glide.from.y) * eased };
  }

  /** Destino de um deslize em andamento. */
  targetOf(id: string): Point | undefined {
    return this.active.get(id)?.to;
  }

  ids(): string[] {
    return [...this.active.keys()];
  }

  /** Parado onde quem chama o puser (arrasto, recusa do Host, token que saiu). */
  stop(id: string): void {
    this.active.delete(id);
  }

  /** Teletransporte: some de um lugar e aparece no outro. */
  jump(id: string, now: number): void {
    this.active.delete(id);
    this.jumps.set(id, now);
  }

  clear(): void {
    this.active.clear();
    this.jumps.clear();
  }
}
