import type { DieGeometry, Vec3 } from './geometry'

export interface DieMeshGroup {
  /** Index-buffer offsets (not vertex offsets), for indexed triangle draws. */
  readonly start: number
  readonly count: number
  /** Stable face index; an adapter may reuse the same material for several groups. */
  readonly materialIndex: number
  /** For d4 this is the value of the opposite tip, not a base decal. */
  readonly value: number | null
}

export interface DieMesh {
  readonly positions: Float32Array
  readonly normals: Float32Array
  readonly uvs: Float32Array
  readonly indices: Uint16Array
  readonly groups: readonly DieMeshGroup[]
}

const dot = ([x, y, z]: Vec3, [a, b, c]: Vec3): number => x * a + y * b + z * c
const subtract = ([x, y, z]: Vec3, [a, b, c]: Vec3): Vec3 => [x - a, y - b, z - c]
const cross = ([x, y, z]: Vec3, [a, b, c]: Vec3): Vec3 => [y * c - z * b, z * a - x * c, x * b - y * a]

/**
 * Creates CPU-owned buffers (no disposable GPU resources). Each convex face
 * has separate vertices for crisp normals and a centered, aspect-preserving UV
 * projection into a square. Adapters can pass groups to indexed draw calls.
 */
export function createDieMesh(geometry: DieGeometry): DieMesh {
  const positions: number[] = []
  const normals: number[] = []
  const uvs: number[] = []
  const indices: number[] = []
  const groups: DieMeshGroup[] = []

  for (const [materialIndex, face] of geometry.faces.entries()) {
    const corners = face.indices.map((index) => {
      const position = geometry.vertices[index]
      if (!position) throw new RangeError('Die mesh face references an invalid vertex')
      return position
    })
    const [origin, second] = corners
    if (!origin || !second || corners.length < 3) throw new RangeError('Die mesh face has too few vertices')
    const edge = subtract(second, origin)
    const length = Math.hypot(...edge)
    if (length === 0) throw new RangeError('Die mesh face has a zero-length edge')
    const tangent: Vec3 = [edge[0] / length, edge[1] / length, edge[2] / length]
    const bitangent = cross(face.normal, tangent)
    const projected = corners.map((vertex) => {
      const delta = subtract(vertex, origin)
      return [dot(delta, tangent), dot(delta, bitangent)] as const
    })
    const us = projected.map(([u]) => u)
    const vs = projected.map(([, v]) => v)
    const minU = Math.min(...us)
    const maxU = Math.max(...us)
    const minV = Math.min(...vs)
    const maxV = Math.max(...vs)
    const extent = Math.max(maxU - minU, maxV - minV)
    const centerU = (minU + maxU) / 2
    const centerV = (minV + maxV) / 2

    const first = positions.length / 3
    const start = indices.length
    if (first + corners.length > 65536) throw new RangeError('Die mesh exceeds 16-bit vertex indices')
    for (const [i, vertex] of corners.entries()) {
      const uv = projected[i]
      if (!uv) throw new RangeError('Die mesh face is missing a projection')
      positions.push(...vertex)
      normals.push(...face.normal)
      uvs.push(0.5 + 0.9 * (uv[0] - centerU) / extent, 0.5 + 0.9 * (uv[1] - centerV) / extent)
    }
    // Convex polygons support fan triangulation without adding center vertices.
    for (let i = 1; i < corners.length - 1; i++) indices.push(first, first + i, first + i + 1)
    groups.push({ start, count: indices.length - start, materialIndex, value: face.value })
  }

  return {
    positions: new Float32Array(positions),
    normals: new Float32Array(normals),
    uvs: new Float32Array(uvs),
    indices: new Uint16Array(indices),
    groups
  }
}
