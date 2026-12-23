/**
 * Reusable dynamic line-list Geometry3D wrapper for @pixi/3d overlays
 * (brush markers, ruler, selection rings, rotation gizmo, liquid handles, hole markers).
 *
 * Pre-allocates grow-only dynamic vertex + color + sequential index buffers and updates
 * vertices in-place via `buffer.update()` + `geometry.indexCount`, avoiding per-frame
 * Geometry3D destruction and WebGL/WebGPU buffer reallocation.
 */

import { type BaseMaterial3D, type Container3D, Geometry3D, Mesh3D } from '@pixi/3d';

function buildSequentialIndices(capacityVerts: number): Uint16Array | Uint32Array {
  const indices = capacityVerts > 65535 ? new Uint32Array(capacityVerts) : new Uint16Array(capacityVerts);
  for (let i = 0; i < capacityVerts; i++) {
    indices[i] = i;
  }
  return indices;
}

export class DynamicLineMesh {
  readonly mesh: Mesh3D;
  private readonly parent: Container3D;
  private capacityVerts: number;
  private activeVerts = 0;

  constructor(
    material: BaseMaterial3D,
    parent: Container3D,
    label: string,
    initialCapacityVerts = 256
  ) {
    this.parent = parent;
    this.capacityVerts = Math.max(2, initialCapacityVerts);
    const geometry = this.allocateGeometry(this.capacityVerts, 2);
    this.mesh = new Mesh3D({
      geometry,
      material,
      castShadow: false,
      receiveShadow: false,
      visible: false,
      label,
    });
    parent.addChild(this.mesh);
  }

  private allocateGeometry(capacityVerts: number, activeVerts: number): Geometry3D {
    return new Geometry3D({
      positions: new Float32Array(capacityVerts * 3),
      colors: new Float32Array(capacityVerts * 4),
      indices: buildSequentialIndices(capacityVerts),
      indexCount: Math.max(2, activeVerts),
      topology: 'line-list',
      dynamic: true,
    });
  }

  get capacity(): number {
    return this.capacityVerts;
  }

  get vertexCount(): number {
    return this.activeVerts;
  }

  update(positions: readonly number[] | Float32Array, colors: readonly number[] | Float32Array): void {
    const vertCount = Math.floor(positions.length / 3);
    if (vertCount < 2) {
      this.mesh.visible = false;
      this.activeVerts = 0;
      return;
    }

    if (vertCount > this.capacityVerts) {
      let nextCap = this.capacityVerts;
      while (nextCap < vertCount) {
        nextCap *= 2;
      }
      const nextGeo = this.allocateGeometry(nextCap, vertCount);
      const posAttr = nextGeo.attributes.aPosition;
      const colAttr = nextGeo.attributes.aColor;
      if (posAttr && colAttr) {
        (posAttr.buffer.data as Float32Array).set(positions);
        (colAttr.buffer.data as Float32Array).set(colors);
        posAttr.buffer.update();
        colAttr.buffer.update();
      }

      const oldGeo = this.mesh.geometry;
      this.mesh.geometry = nextGeo;
      this.capacityVerts = nextCap;
      this.activeVerts = vertCount;
      this.mesh.invalidate();
      this.mesh.visible = true;
      oldGeo.destroy(true);
      return;
    }

    const geo = this.mesh.geometry;
    const posAttr = geo.attributes.aPosition;
    const colAttr = geo.attributes.aColor;
    if (posAttr && colAttr) {
      (posAttr.buffer.data as Float32Array).set(positions);
      (colAttr.buffer.data as Float32Array).set(colors);
      posAttr.buffer.update();
      colAttr.buffer.update();
    }

    if (vertCount !== this.activeVerts) {
      geo.indexCount = vertCount;
      this.activeVerts = vertCount;
      this.mesh.invalidate();
    }
    this.mesh.visible = true;
  }

  hide(): void {
    this.mesh.visible = false;
  }

  destroy(): void {
    this.parent.removeChild(this.mesh);
    this.mesh.geometry.destroy(true);
    this.mesh.destroy();
  }
}
