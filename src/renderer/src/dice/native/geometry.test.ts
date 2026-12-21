import { describe, expect, it } from 'vitest'
import { createDieGeometry, orientationForValue, type DieKind, type DieQuaternion, type Vec3 } from './geometry'

const shapes = [
  ['d2', 24, 14, 36, 2],
  ['d3', 12, 8, 18, 6],
  ['d4', 4, 4, 6, 4],
  ['d6', 8, 6, 12, 6],
  ['d8', 6, 8, 12, 8],
  ['d10', 12, 10, 20, 10],
  ['d10ones', 12, 10, 20, 10],
  ['d12', 20, 12, 30, 12],
  ['d20', 12, 20, 30, 20],
  ['d100', 12, 10, 20, 10]
] as const satisfies readonly (readonly [DieKind, number, number, number, number])[]

const dot = ([x, y, z]: Vec3, [a, b, c]: Vec3): number => x * a + y * b + z * c
const sub = ([x, y, z]: Vec3, [a, b, c]: Vec3): Vec3 => [x - a, y - b, z - c]
const cross = ([x, y, z]: Vec3, [a, b, c]: Vec3): Vec3 => [y * c - z * b, z * a - x * c, x * b - y * a]

function applyRotation([x, y, z, w]: DieQuaternion, [a, b, c]: Vec3): Vec3 {
  // Rotation-matrix expansion; does not depend on the implementation's axis choice.
  return [
    (1 - 2 * (y * y + z * z)) * a + 2 * (x * y - z * w) * b + 2 * (x * z + y * w) * c,
    2 * (y * x + z * w) * a + (1 - 2 * (x * x + z * z)) * b + 2 * (y * z - x * w) * c,
    2 * (z * x - y * w) * a + 2 * (z * y + x * w) * b + (1 - 2 * (x * x + y * y)) * c
  ]
}

function requireDefined<T>(value: T | null | undefined): T {
  if (value === null || value === undefined) throw new Error('Expected geometry element is missing')
  return value
}

describe.each(shapes)('%s native geometry', (kind, vertexCount, faceCount, edgeCount, valueCount) => {
  it('is a closed, convex solid with normalized vertices and outward polygon winding', () => {
    const { vertices, faces } = createDieGeometry(kind)
    expect(vertices).toHaveLength(vertexCount)
    expect(faces).toHaveLength(faceCount)
    for (const vertex of vertices) expect(Math.hypot(...vertex)).toBeCloseTo(1, 12)
    const edges = new Map<string, number>()
    for (const { indices, normal } of faces) {
      const expectedSides = kind === 'd2' ? (Math.abs(normal[1]) > 0.99 ? 12 : 4)
        : kind === 'd3' ? (Math.abs(normal[1]) > 0.99 ? 6 : 4)
          : kind === 'd12' ? 5 : ['d6', 'd10', 'd10ones', 'd100'].includes(kind) ? 4 : 3
      expect(indices).toHaveLength(expectedSides)
      expect(new Set(indices).size).toBe(indices.length)
      expect(Math.hypot(...normal)).toBeCloseTo(1, 12)
      const base = requireDefined(vertices[requireDefined(indices[0])])
      expect(dot(normal, base)).toBeGreaterThan(0)
      for (const [i, vertex] of vertices.entries()) {
        const distance = dot(normal, sub(vertex, base))
        if (indices.includes(i)) expect(distance).toBeCloseTo(0, 8)
        else expect(distance).toBeLessThan(-1e-8)
      }
      for (const [i, a] of indices.entries()) {
        const b = requireDefined(indices[(i + 1) % indices.length])
        const c = requireDefined(indices[(i + 2) % indices.length])
        expect(dot(normal, cross(sub(requireDefined(vertices[b]), requireDefined(vertices[a])), sub(requireDefined(vertices[c]), requireDefined(vertices[b]))))).toBeGreaterThan(0)
        const key = [a, b].sort((x, y) => x - y).join(',')
        edges.set(key, (edges.get(key) ?? 0) + 1)
      }
    }
    expect(edges.size).toBe(edgeCount)
    expect([...edges.values()].every((n) => n === 2)).toBe(true)
  })

  it('assigns deterministic labels and presents every result', () => {
    const geometry = createDieGeometry(kind)
    expect(geometry).toEqual(createDieGeometry(kind))
    const values = geometry.faces.flatMap(({ value }) => value === null ? [] : [value]).sort((a, b) => a - b)
    expect(values).toEqual(Array.from({ length: valueCount }, (_, i) => kind === 'd100' ? 10 * i : kind === 'd10ones' ? i : kind === 'd3' ? 1 + Math.floor(i / 2) : i + 1))
    for (const { value, normal, indices } of geometry.faces) {
      if (value === null) continue
      const rotation = orientationForValue(geometry, value)
      expect(Math.hypot(...rotation)).toBeCloseTo(1, 12)
      const [x, y, z] = applyRotation(rotation, normal)
      expect(x).toBeCloseTo(0, 12)
      expect(kind === 'd3' ? Math.abs(y) : y).toBeCloseTo(kind === 'd4' ? -1 : 1, 12)
      expect(z).toBeCloseTo(0, 12)
      if (kind === 'd4') {
        const tip = requireDefined(geometry.vertices.find((_, i) => !indices.includes(i)))
        const [tipX, tipY, tipZ] = applyRotation(rotation, tip)
        expect(tipX).toBeCloseTo(0, 12)
        expect(tipY).toBeCloseTo(1, 12)
        expect(tipZ).toBeCloseTo(0, 12)
      } else {
        const opposite = requireDefined(geometry.faces.find((face) => dot(face.normal, normal) < -0.99999))
        if (kind === 'd3') expect(opposite.value).toBe(value)
        else expect(value + requireDefined(opposite.value)).toBe(kind === 'd100' ? 90 : kind === 'd10ones' ? 9 : valueCount + 1)
      }
    }
    expect(() => orientationForValue(geometry, -1)).toThrow(RangeError)
  })
})
