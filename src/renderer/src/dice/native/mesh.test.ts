import { describe, expect, it } from 'vitest'
import { createDieGeometry, type DieKind, type Vec3 } from './geometry'
import { createDieMesh } from './mesh'

const meshSizes = [
  ['d2', 72, 44],
  ['d3', 36, 20],
  ['d4', 12, 4],
  ['d6', 24, 12],
  ['d8', 24, 8],
  ['d10', 40, 20],
  ['d10ones', 40, 20],
  ['d12', 60, 36],
  ['d20', 60, 20],
  ['d100', 40, 20]
] as const satisfies readonly (readonly [DieKind, number, number])[]

function at<T>(array: ArrayLike<T>, index: number): T {
  const value = array[index]
  if (value === undefined) throw new Error('Mesh index is out of range')
  return value
}

function vector(array: Float32Array, index: number): Vec3 {
  return [at(array, 3 * index), at(array, 3 * index + 1), at(array, 3 * index + 2)]
}

const subtract = ([x, y, z]: Vec3, [a, b, c]: Vec3): Vec3 => [x - a, y - b, z - c]
const cross = ([x, y, z]: Vec3, [a, b, c]: Vec3): Vec3 => [y * c - z * b, z * a - x * c, x * b - y * a]
const dot = ([x, y, z]: Vec3, [a, b, c]: Vec3): number => x * a + y * b + z * c

describe.each(meshSizes)('%s native mesh', (kind, vertexCount, triangleCount) => {
  it('emits indexed face groups with outward triangles, flat normals and square UVs', () => {
    const geometry = createDieGeometry(kind)
    const mesh = createDieMesh(geometry)
    expect(mesh.positions).toBeInstanceOf(Float32Array)
    expect(mesh.normals).toBeInstanceOf(Float32Array)
    expect(mesh.uvs).toBeInstanceOf(Float32Array)
    expect(mesh.indices).toBeInstanceOf(Uint16Array)
    expect(mesh.positions).toHaveLength(3 * vertexCount)
    expect(mesh.normals).toHaveLength(3 * vertexCount)
    expect(mesh.uvs).toHaveLength(2 * vertexCount)
    expect(mesh.indices).toHaveLength(3 * triangleCount)
    expect(mesh.groups).toHaveLength(geometry.faces.length)
    let firstVertex = 0
    let firstIndex = 0

    for (const [i, group] of mesh.groups.entries()) {
      const face = at(geometry.faces, i)
      const sideCount = face.indices.length
      expect(group).toEqual({ start: firstIndex, count: 3 * (sideCount - 2), materialIndex: i, value: face.value })
      const used = new Set<number>()
      const end = group.start + group.count
      for (let offset = group.start; offset < end; offset += 3) {
        const a = at(mesh.indices, offset)
        const b = at(mesh.indices, offset + 1)
        const c = at(mesh.indices, offset + 2)
        for (const vertexIndex of [a, b, c]) {
          expect(vertexIndex).toBeGreaterThanOrEqual(firstVertex)
          expect(vertexIndex).toBeLessThan(firstVertex + sideCount)
          used.add(vertexIndex)
        }
        const edgeAB = subtract(vector(mesh.positions, b), vector(mesh.positions, a))
        const edgeAC = subtract(vector(mesh.positions, c), vector(mesh.positions, a))
        expect(dot(cross(edgeAB, edgeAC), face.normal)).toBeGreaterThan(1e-6)
      }
      expect(used.size).toBe(sideCount)
      const us: number[] = []
      const vs: number[] = []
      for (const [n, source] of face.indices.entries()) {
        const vertex = firstVertex + n
        const normal = vector(mesh.normals, vertex)
        const position = vector(mesh.positions, vertex)
        for (const axis of [0, 1, 2] as const) {
          expect(normal[axis]).toBeCloseTo(face.normal[axis], 6)
          expect(position[axis]).toBeCloseTo(at(geometry.vertices, source)[axis], 6)
        }
        us.push(at(mesh.uvs, 2 * vertex))
        vs.push(at(mesh.uvs, 2 * vertex + 1))
      }
      for (const axis of [us, vs]) {
        const min = Math.min(...axis)
        const max = Math.max(...axis)
        expect(min).toBeGreaterThan(0)
        expect(max).toBeLessThan(1)
        expect(min + max).toBeCloseTo(1, 6)
        expect(max - min).toBeGreaterThan(0)
      }
      expect(Math.max(Math.max(...us) - Math.min(...us), Math.max(...vs) - Math.min(...vs))).toBeCloseTo(0.9, 6)
      firstIndex = end
      firstVertex += sideCount
    }

    expect(firstIndex).toBe(mesh.indices.length)
    expect(firstVertex).toBe(vertexCount)
  })
})

it('leaves d2 rim groups unnumbered and retains d4 opposite-tip labels', () => {
  const coinGroups = createDieMesh(createDieGeometry('d2')).groups
  expect(coinGroups.filter((group) => group.value === null)).toHaveLength(12)
  const tetrahedron = createDieGeometry('d4')
  const tetrahedronGroups = createDieMesh(tetrahedron).groups
  expect(tetrahedronGroups.map((group) => group.value)).toEqual(tetrahedron.faces.map((face) => face.value))
})

it('gives each build independent CPU buffers with no renderer to dispose', () => {
  const cube = createDieGeometry('d6')
  const a = createDieMesh(cube)
  const b = createDieMesh(cube)
  a.positions[0] = 100
  a.normals[0] = 100
  a.uvs[0] = 100
  a.indices[0] = 100
  expect(b.positions[0]).not.toBe(100)
  expect(b.normals[0]).not.toBe(100)
  expect(b.uvs[0]).not.toBe(100)
  expect(b.indices[0]).not.toBe(100)
})
