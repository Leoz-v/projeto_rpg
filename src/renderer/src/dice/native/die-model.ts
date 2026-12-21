import { BufferAttribute, BufferGeometry, Triangle, Vector3 } from 'three';
import { z } from 'zod';
import { bevelDie, createDieGeometry, type DieGeometry, type DieKind } from './geometry';

export const cuts = { standard: 'Clássico', sharp: 'Arestas vivas', wide: 'Chanfro largo' } as const;
export type Cut = keyof typeof cuts;
export const MAX_TRIANGLES = 2048;
// Nine signed 16-bit coordinates per triangle, encoded as 24 base64 characters.
export const ModelSchema = z.union([
  z.enum(['sharp', 'wide']),
  z.strictObject({ triangles: z.string().min(24).max(MAX_TRIANGLES * 24).regex(/^[A-Za-z0-9+/]+$/u) }),
]);
export type DieModel = z.infer<typeof ModelSchema>;
type CustomModel = Exclude<DieModel, string>;

export function cutGeometry(geometry: DieGeometry, model?: DieModel): DieGeometry {
  return model === 'sharp' ? geometry : bevelDie(geometry, model === 'wide' ? 'wide' : 'standard');
}

function unpack(model: CustomModel): Float32Array {
  const bytes = Uint8Array.from(atob(model.triangles), c => c.charCodeAt(0));
  const view = new DataView(bytes.buffer);
  return Float32Array.from({ length: bytes.length / 2 }, (_, i) => view.getInt16(i * 2, true) / 32767);
}

// Require a skin inside the standard hull with outward, flat backing for each
// native decal. Only this mesh is customizable. Result orientation stays native.
export function fitsDie(kind: DieKind, model?: DieModel): boolean {
  if (!model || typeof model === 'string') return true;
  if (model.triangles.length % 24 || model.triangles.length > MAX_TRIANGLES * 24 || !/^[A-Za-z0-9+/]+$/u.test(model.triangles)) return false;
  const points = unpack(model);
  const hull = createDieGeometry(kind);
  const planes = hull.faces.map(face => {
    const normal = new Vector3(...face.normal);
    const corners = face.indices.map(i => {
      const vertex = hull.vertices[i];
      if (!vertex) return null;
      return new Vector3(...vertex);
    });
    if (corners.some(corner => corner === null)) return null;
    const valid = corners.filter((corner): corner is Vector3 => corner !== null);
    const center = valid.reduce((sum, v) => sum.add(v), new Vector3()).divideScalar(valid.length);
    const samples = face.value === null ? [] : [center, ...valid.map(p => center.clone().lerp(p, kind === 'd4' ? 0.66 : 0.46))];
    return { normal, distance: center.dot(normal), samples };
  });
  if (planes.some(plane => plane === null)) return false;
  const activePlanes = planes.filter((plane): plane is NonNullable<typeof plane> => plane !== null);
  const triangle = new Triangle();
  const direction = new Vector3();
  const nearest = new Vector3();
  for (let i = 0; i < points.length; i += 9) {
    triangle.a.fromArray(points, i);
    triangle.b.fromArray(points, i + 3);
    triangle.c.fromArray(points, i + 6);
    triangle.getNormal(direction);
    for (const plane of activePlanes) {
      const { normal, distance, samples } = plane;
      if (Math.max(triangle.a.dot(normal), triangle.b.dot(normal), triangle.c.dot(normal)) > distance + 0.00005) return false;
      if (!samples.length || normal.dot(direction) < 0.998) continue;
      for (let s = samples.length - 1; s >= 0; s--) {
        const sample = samples[s];
        if (sample && triangle.closestPointToPoint(sample, nearest).distanceToSquared(sample) < 0.000001) samples.splice(s, 1);
      }
    }
  }
  return activePlanes.every(plane => !plane.samples.length);
}

export function packModel(kind: DieKind, positions: Float32Array): CustomModel {
  const bytes = new Uint8Array(positions.length * 2);
  const view = new DataView(bytes.buffer);
  for (const [i, value] of positions.entries()) {
    if (!Number.isFinite(value) || Math.abs(value) > 1.00001) throw new Error('Dimensões incompatíveis com o molde.');
    view.setInt16(i * 2, Math.round(value * 32767), true);
  }
  const model = { triangles: btoa(String.fromCharCode(...bytes)) };
  if (!fitsDie(kind, model)) throw new Error('Mantenha as faces planas, o centro, a escala e os eixos do molde.');
  return model;
}

export function customBody(model: CustomModel): BufferGeometry {
  const positions = unpack(model);
  const body = new BufferGeometry();
  body.setAttribute('position', new BufferAttribute(positions, 3));
  body.computeVertexNormals();
  const normals = body.getAttribute('normal');
  const uv = new Float32Array(positions.length / 3 * 2);
  for (let v = 0; v < normals.count; v++) {
    const x = Math.abs(normals.getX(v)), y = Math.abs(normals.getY(v)), z = Math.abs(normals.getZ(v));
    uv[v * 2] = 0.5 + (positions[v * 3 + (x > Math.max(y, z) ? 2 : 0)] ?? 0) / 2;
    uv[v * 2 + 1] = 0.5 + (positions[v * 3 + (y >= Math.max(x, z) ? 2 : 1)] ?? 0) / 2;
  }
  body.setAttribute('uv', new BufferAttribute(uv, 2));
  // Leave room for quantization error below the native lettering.
  body.scale(0.9995, 0.9995, 0.9995);
  return body;
}
