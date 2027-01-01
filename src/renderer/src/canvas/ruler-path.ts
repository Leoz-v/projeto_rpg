import { type GameMap, type Point, type Token, WORLD_UNITS_PER_CELL } from '../../../shared/protocol';
import { placeToken, tokenSide } from './geometry';
import { type RulerShape, worldToGridCell } from './ruler';

type Bounds = Pick<GameMap, 'width' | 'height'>;
type Origin = Pick<Token, 'id' | 'mapId' | 'position' | 'size'>;
const same = (a: Point, b: Point) => a.x === b.x && a.y === b.y;

interface Plan {
  token: Origin;
  waypoints: Point[];
}

/** Prefer the piece actually hit (including a raised 3D portrait), then its occupied square. */
export function rulerOrigin(
  world: Point, hit: Token | undefined, tokens: readonly Token[], canDrag: (token: Token) => boolean,
): Token | undefined {
  if (hit) return canDrag(hit) ? hit : undefined;
  return tokens.findLast(t => {
    const side = tokenSide(t.size);
    const dx = world.x - t.position.x, dy = world.y - t.position.y;
    return dx >= 0 && dx < side && dy >= 0 && dy < side && canDrag(t);
  });
}

function center(corner: Point, half: number): Point {
  return {
    x: (corner.x + half) / WORLD_UNITS_PER_CELL - 0.5,
    y: (corner.y + half) / WORLD_UNITS_PER_CELL - 0.5,
  };
}

/** One ruler gesture for both canvases. Only the final segment follows the pointer. */
export class RulerPath {
  private plan: Plan | null = null;
  private readonly listeners = new Set<() => void>();
  private fixed: Point[] = [];
  private previous: Point | undefined;
  points: Point[] = [];
  dragging = false;

  constructor(private readonly draw: (points: Point[]) => void) {}

  readonly snapshot = () => this.plan;
  readonly subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };

  private update(points: Point[], plan: Plan | null): void {
    this.points = points;
    this.plan = plan;
    this.draw(points);
    for (const listener of this.listeners) listener();
  }

  begin(world: Point, map: Bounds, shape: RulerShape, shift: boolean, hit?: Origin): void {
    this.dragging = true;
    this.previous = undefined;
    const extend = shape === 'line' && this.points.length > 0 &&
      (shift || this.plan?.waypoints.length === 0);
    if (!extend) {
      if (shape === 'line' && hit) {
        this.fixed = [];
        // Freeze the origin so an incoming move cannot silently rebase a draft.
        const token = { id: hit.id, mapId: hit.mapId, size: hit.size, position: { ...hit.position } };
        this.update([center(token.position, tokenSide(token.size) / 2)], { token, waypoints: [] });
        return;
      }
      const start = worldToGridCell(world, map);
      this.fixed = [start];
      this.update([start, start], null);
      return;
    }
    this.fixed = this.plan?.waypoints ?? this.points;
    this.move(world, map);
  }

  move(world: Point, map: Bounds): void {
    if (!this.dragging) return;
    if (!this.plan) {
      const cell = worldToGridCell(world, map);
      if (this.previous && same(cell, this.previous)) return;
      this.previous = cell;
      this.update([...this.fixed, cell], null);
      return;
    }
    const { token } = this.plan;
    const half = tokenSide(token.size) / 2;
    const to = placeToken({ x: world.x - half, y: world.y - half }, token.size, map);
    if (this.previous && same(this.previous, to)) return;
    this.previous = to;
    const waypoints = same(this.fixed.at(-1) ?? token.position, to) ? this.fixed : [...this.fixed, to];
    this.update([token.position, ...waypoints].map(p => center(p, half)), { token, waypoints });
  }

  undo(): void {
    if (!this.plan?.waypoints.length) return;
    this.dragging = false;
    this.update(this.points.slice(0, -1), { token: this.plan.token, waypoints: this.plan.waypoints.slice(0, -1) });
  }

  clear(): void {
    this.dragging = false;
    this.fixed = [];
    this.previous = undefined;
    this.update([], null);
  }
}
