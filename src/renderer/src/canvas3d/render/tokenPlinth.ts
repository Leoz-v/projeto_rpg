import { Geometry3D, Material3D } from '@pixi/3d';
import { ImageSource, Texture } from 'pixi.js';
import { DEFAULT_TOKEN_BASE_FINISH, type TokenBaseFinish } from '../../../../shared/protocol';
import { BASE_FINISHES, createBaseSurface } from '../../canvas/token-base-finish';
import { NATIVE_SURFACES } from '../../dice/native/materials';
import { visionLighting3dBit } from './visionShader3d';

// Radius, height (fraction of the plinth), stain. A flared foot, a dark
// recessed cut and a bevel catching the light just below the painted rim.
const PROFILE = [
  [0.46, 0, 0.32],
  [0.49, 0.16, 0.62],
  [0.49, 0.32, 0.86],
  [0.463, 0.48, 1.18],
  [0.451, 0.53, 0.28],
  [0.451, 0.64, 0.28],
  [0.464, 0.72, 0.92],
  [0.464, 0.84, 1.05],
  [0.436, 1, 1.32],
] as const;

/** One indexed mesh per shape, shared by all pieces. Hard edges between cuts. */
export function plinthGeometry(square: boolean): Geometry3D {
  const positions: number[] = [], normals: number[] = [], colors: number[] = [], uvs: number[] = [], indices: number[] = [];
  const outline = square
    ? [[1, 0.86], [0.86, 1], [-0.86, 1], [-1, 0.86], [-1, -0.86], [-0.86, -1], [0.86, -1], [1, -0.86]] as const
    : Array.from({ length: 28 }, (_, i) => {
      const angle = i * Math.PI / 14;
      const radius = 1 + 0.006 * Math.sin(5 * angle) + 0.004 * Math.sin(9 * angle);
      return [radius * Math.cos(angle), radius * Math.sin(angle)] as const;
    });
  function vertex(x: number, y: number, z: number, shade: number, u: number, v: number, cap = false): number {
    positions.push(x, y, z);
    // Pixi uses the vertex normal to orient the face normal even with flat shading.
    if (cap) normals.push(0, y ? 1 : -1, 0);
    else normals.push(x / Math.hypot(x, z), 0, z / Math.hypot(x, z));
    colors.push(shade, shade, shade, 1);
    uvs.push(u, v);
    return positions.length / 3 - 1;
  }
  const count = outline.length;
  for (let i = 0; i < PROFILE.length; i++) {
    const [radius, height, shade] = PROFILE[i]!;
    const first = positions.length / 3;
    for (let j = 0; j <= count; j++) {
      const [x, z] = outline[j % count]!;
      vertex(x * radius, height, z * radius, shade, j / count, 0.2 + 0.26 * height);
      if (j && i) {
        const top = first + j, below = top - count - 1;
        indices.push(below - 1, top - 1, top, below - 1, top, below);
      }
    }
  }
  for (const [radius, y] of [PROFILE[0], PROFILE[PROFILE.length - 1]!]) {
    const center = vertex(0, y, 0, 1, 0.5, 0.5, true);
    for (const [x, z] of outline) vertex(x * radius, y, z * radius, 1, 0.5 + x * radius, 0.5 + z * radius, true);
    for (let j = 0; j < count; j++) {
      const a = center + 1 + j, b = center + 1 + (j + 1) % count;
      if (y) indices.push(center, b, a);
      else indices.push(center, a, b);
    }
  }
  return new Geometry3D({
    positions: new Float32Array(positions), normals: new Float32Array(normals), colors: new Float32Array(colors),
    uvs: new Float32Array(uvs), indices: new Uint16Array(indices),
  });
}

/** One material per finish used in this scene. Vision masks belong to the scene. */
export class PlinthMaterials {
  private readonly finishes = new Map<TokenBaseFinish, { material: Material3D; texture: Texture }>();
  readonly socket = new Material3D({
    baseColor: 0xdba65e, roughness: 0.44, metallic: NATIVE_SURFACES.metal.metalness,
    vertexColors: true, flatShading: true, extraBits: [visionLighting3dBit],
  });

  get(id: TokenBaseFinish = DEFAULT_TOKEN_BASE_FINISH): Material3D {
    const existing = this.finishes.get(id);
    if (existing) return existing.material;
    const { canvas, ready } = createBaseSurface(id);
    const texture = new Texture({ source: new ImageSource({ resource: canvas, autoGenerateMipmaps: true }) });
    const surface = NATIVE_SURFACES[BASE_FINISHES[id][2]];
    const material = new Material3D({
      baseColorTexture: texture, vertexColors: true, flatShading: true,
      roughness: surface.roughness, metallic: surface.metalness, extraBits: [visionLighting3dBit],
    });
    this.finishes.set(id, { material, texture });
    void ready.then(() => { if (!texture.destroyed) texture.source.update(); });
    return material;
  }

  destroy(): void {
    for (const { material, texture } of this.finishes.values()) {
      material.destroy();
      texture.destroy(true);
    }
    this.finishes.clear();
    this.socket.destroy();
  }
}
