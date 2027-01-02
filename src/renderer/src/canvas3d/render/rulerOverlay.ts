import { type Container3D, FlatMaterial } from '@pixi/3d';
import { METERS_PER_HEIGHT_UNIT, TILE_SIZE_METERS } from '../terrain/constants';
import type { TerrainGrid } from '../terrain/terrainGrid';
import { DynamicLineMesh } from './dynamicLineBuffer';

/** Shared by the editor and both kinds of tabletop, including flat image maps. */
export class RulerOverlay {
  private rulerLines: DynamicLineMesh | null = null;
  private readonly lineMaterial = new FlatMaterial({ baseColor: 0xffffff, vertexColors: true });

  constructor(private readonly grid: TerrainGrid, private readonly overlayRoot: Container3D) {}

  invalidate(): void {
    this.rulerLines?.mesh.invalidate();
  }

  destroy(): void {
    this.rulerLines?.destroy();
    this.lineMaterial.destroy();
  }

  /** Renders a multi-segment 3D measurement polyline (curves/waypoints) with drop ticks. */
  setRulerPath(points: readonly { x: number; y: number; z: number }[] | null): void {
    if (!points || points.length < 2) {
      this.rulerLines?.hide();
      return;
    }

    const lift = 0.25;
    const positions: number[] = [];
    const colors: number[] = [];

    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1]!;
      const b = points[i]!;
      positions.push(a.x, a.y + lift, a.z, b.x, b.y + lift, b.z);
      colors.push(1.0, 0.85, 0.15, 1, 1.0, 0.85, 0.15, 1);
    }

    for (let i = 0; i < points.length; i++) {
      const p = points[i]!;
      const isFirst = i === 0;
      const isLast = i === points.length - 1;
      const tickTop = isFirst || isLast ? lift * 2 : lift * 1.6;
      const r = isFirst ? 0.2 : 1.0;
      const g = isFirst ? 0.95 : isLast ? 0.45 : 0.85;
      const b = isFirst ? 1.0 : isLast ? 0.2 : 0.15;
      positions.push(p.x, p.y, p.z, p.x, p.y + tickTop, p.z);
      colors.push(r, g, b, 1, r, g, b, 1);
      // The vertical ticks alone disappear in the overhead camera.
      const radius = isFirst || isLast ? 0.16 : 0.12;
      for (let j = 0; j < 12; j++) {
        const a = j * Math.PI / 6, next = (j + 1) * Math.PI / 6;
        positions.push(p.x + radius * Math.cos(a), p.y + lift, p.z + radius * Math.sin(a),
          p.x + radius * Math.cos(next), p.y + lift, p.z + radius * Math.sin(next));
        colors.push(r, g, b, 1, r, g, b, 1);
      }
    }

    this.applyRulerGeometry(positions, colors);
  }

  /** Renders a terrain-hugging 3D impact radius circle + radius line from center to edge. */
  setRulerRadius(
    center: { x: number; y: number; z: number } | null,
    edge: { x: number; y: number; z: number } | null,
    radiusMeters: number
  ): void {
    if (!center || !edge || radiusMeters <= 0) {
      this.rulerLines?.hide();
      return;
    }

    const lift = 0.25;
    const segments = 48;
    const positions: number[] = [];
    const colors: number[] = [];

    const sampleY = (wx: number, wz: number): number => {
      const tx = Math.max(0, Math.min(this.grid.width, wx / TILE_SIZE_METERS));
      const tz = Math.max(0, Math.min(this.grid.length, wz / TILE_SIZE_METERS));
      return this.grid.sampleHeightAtTileCoord(tx, tz) * METERS_PER_HEIGHT_UNIT + lift;
    };

    for (let i = 0; i < segments; i++) {
      const a0 = (i / segments) * Math.PI * 2;
      const a1 = ((i + 1) / segments) * Math.PI * 2;
      const x0 = center.x + Math.cos(a0) * radiusMeters;
      const z0 = center.z + Math.sin(a0) * radiusMeters;
      const x1 = center.x + Math.cos(a1) * radiusMeters;
      const z1 = center.z + Math.sin(a1) * radiusMeters;
      positions.push(x0, sampleY(x0, z0), z0, x1, sampleY(x1, z1), z1);
      colors.push(1.0, 0.48, 0.22, 1, 1.0, 0.48, 0.22, 1);
    }

    // Radius line from center to edge + drop ticks
    positions.push(
      center.x, center.y + lift, center.z, edge.x, edge.y + lift, edge.z,
      center.x, center.y, center.z, center.x, center.y + lift * 2, center.z,
      edge.x, edge.y, edge.z, edge.x, edge.y + lift * 2, edge.z,
    );
    colors.push(
      1.0, 0.85, 0.15, 1, 1.0, 0.85, 0.15, 1,
      0.2, 0.95, 1.0, 1, 0.2, 0.95, 1.0, 1,
      1.0, 0.45, 0.2, 1, 1.0, 0.45, 0.2, 1,
    );

    this.applyRulerGeometry(positions, colors);
  }

  private applyRulerGeometry(positions: readonly number[], colors: readonly number[]): void {
    if (!this.rulerLines) {
      this.rulerLines = new DynamicLineMesh(this.lineMaterial, this.overlayRoot, 'dnd_ruler', 128);
    }
    this.rulerLines.update(positions, colors);
  }
}
