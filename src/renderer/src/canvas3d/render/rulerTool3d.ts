import { type Point, WORLD_UNITS_PER_CELL } from '../../../../shared/protocol';
import { pickGroundSurface, sampleGroundSurfaceY, type GroundSurfaceSampler } from './groundSurface3d';
import {
  DEFAULT_RULER_OPTIONS,
  formatRulerLabel,
  measureRulerPath,
  measureRulerRadius,
  type RulerOptions,
} from '../../canvas/ruler';
import { heightUnitsToFeet, METERS_PER_HEIGHT_UNIT, TILE_SIZE_METERS } from '../terrain/constants';
import { RulerPath } from '../../canvas/ruler-path';
import type { TokenRenderer3d } from './tokenRenderer3d';
import type { TerrainGrid } from '../terrain/terrainGrid';
import type { SceneManager } from './sceneManager';
import { RulerOverlay } from './rulerOverlay';

/**
 * Ferramenta local de régua para a visualização 3D da mesa (`Map3DView`).
 * Usa a mesma regra de distância do motor (`rules-engine/space`), suportando
 * trajetos com curvas (`Shift`), área circular de impacto (`Raio`) e unidades
 * em pés (`ft`) ou metros (`m`).
 */

interface RulerEndpoint3d {
  tx: number;
  tz: number;
  hUnits: number;
  x: number;
  y: number;
  z: number;
}

export class RulerTool3d {
  private readonly eventAbort = new AbortController();
  private readonly overlay: RulerOverlay;
  readonly rulerPath = new RulerPath(points => { this.drawPath(points); });
  private active = false;
  private options: RulerOptions = { ...DEFAULT_RULER_OPTIONS };
  private points: RulerEndpoint3d[] = [];
  private label = '';
  private destroyed = false;

  constructor(
    private readonly sceneMgr: SceneManager,
    private readonly grid: TerrainGrid,
    private readonly tokens: Pick<TokenRenderer3d, 'rulerTokenAt'>,
    private readonly ground?: GroundSurfaceSampler,
  ) {
    this.overlay = new RulerOverlay(grid, sceneMgr.overlayRoot);
    this.attachListeners();
  }

  setActive(active: boolean): void {
    if (this.destroyed) return;
    this.active = active;
    this.sceneMgr.app.canvas.style.cursor = active ? 'crosshair' : '';
    this.sceneMgr.setLeftButtonAction('none');
    if (!active) this.clear();
  }

  private drawPath(points: Point[]): void {
    const surfaces = this.ground?.getWalkableSurfaces() ?? [];
    this.points = points.map(({ x: tx, y: tz }) => {
      const x = (tx + 0.5) * TILE_SIZE_METERS, z = (tz + 0.5) * TILE_SIZE_METERS;
      const y = sampleGroundSurfaceY(this.grid, x, z, surfaces);
      return { tx, tz, x, y, z, hUnits: y / METERS_PER_HEIGHT_UNIT };
    });
    this.render();
  }

  setRulerOptions(options: RulerOptions): void {
    if (this.destroyed) return;
    const shapeChanged = this.options.shape !== options.shape;
    this.options = { ...options };
    if (shapeChanged) {
      this.clear();
    } else if (this.points.length >= 2) {
      this.render();
    }
  }

  clear(): void {
    this.rulerPath.clear();
  }

  /** Mantém o rótulo 2D alinhado ao ponto médio 3D enquanto a câmera orbita ou faz zoom. */
  tick(): void {
    if (this.points.length < 2 || !this.label) return;
    const prev = this.points[this.points.length - 2]!;
    const curr = this.points[this.points.length - 1]!;
    const mid = {
      x: (prev.x + curr.x) * 0.5,
      y: Math.max(prev.y, curr.y) + 0.75,
      z: (prev.z + curr.z) * 0.5,
    };
    this.sceneMgr.setRulerLabel(mid, this.label);
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    this.eventAbort.abort();
    this.clear();
    this.overlay.destroy();
  }

  private render(): void {
    if (this.points.length < 2) {
      this.label = '';
      this.overlay.setRulerPath(null);
      this.sceneMgr.setRulerLabel(null, '');
      return;
    }

    const first = this.points[0]!;
    const last = this.points[this.points.length - 1]!;
    const elevDeltaFeet = heightUnitsToFeet(last.hUnits - first.hUnits);

    if (this.options.shape === 'radius') {
      const measurement = measureRulerRadius(
        { x: first.tx, y: first.tz },
        { x: last.tx, y: last.tz },
        elevDeltaFeet,
      );
      const radiusMeters =
        measurement.squares > 0 ? measurement.squares * TILE_SIZE_METERS : TILE_SIZE_METERS * 0.5;
      this.overlay.setRulerRadius(first, last, radiusMeters);
      this.label = formatRulerLabel(measurement, this.options.unit);
    } else {
      const measurement = measureRulerPath(
        this.points.map((p) => ({ x: p.tx, y: p.tz })),
        elevDeltaFeet,
      );
      this.overlay.setRulerPath(this.points);
      this.label = formatRulerLabel(measurement, this.options.unit);
    }

    this.tick();
  }

  private attachListeners(): void {
    const canvas = this.sceneMgr.app.canvas;
    // Pointer capture prevents the browser from moving focus off the last toolbar button.
    if (!canvas.hasAttribute('tabindex')) canvas.tabIndex = -1;
    const { signal } = this.eventAbort;

    const map = { width: this.grid.width, height: this.grid.length };
    const pick = (e: PointerEvent): Point | null => {
      const ray = this.sceneMgr.clientPointToRay(e.clientX, e.clientY);
      const hit = pickGroundSurface(this.grid, ray, this.ground?.getWalkableSurfaces() ?? []);
      const units = WORLD_UNITS_PER_CELL / TILE_SIZE_METERS;
      return hit && { x: hit.worldX * units, y: hit.worldZ * units };
    };

    canvas.addEventListener('pointerdown', e => {
      if (!this.active || e.button !== 0) return;
      const world = pick(e);
      if (!world) return;
      e.stopImmediatePropagation();
      e.preventDefault();
      canvas.focus({ preventScroll: true });
      const origin = this.tokens.rulerTokenAt(e.clientX, e.clientY, world);
      this.rulerPath.begin(world, map, this.options.shape, e.shiftKey, origin);
    }, { capture: true, signal });

    canvas.addEventListener('pointermove', e => {
      if (!this.active || !this.rulerPath.dragging) return;
      e.stopImmediatePropagation();
      const world = pick(e);
      if (world) this.rulerPath.move(world, map);
    }, { capture: true, signal });

    const endDrag = (): void => { this.rulerPath.dragging = false; };
    window.addEventListener('pointerup', endDrag, { signal });
    window.addEventListener('pointercancel', () => { if (this.rulerPath.dragging) this.clear(); }, { signal });
  }
}
