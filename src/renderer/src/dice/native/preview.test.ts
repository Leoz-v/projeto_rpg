import { Vector3, Quaternion } from 'three'
import { describe, expect, it, vi } from 'vitest'
import { createDieGeometry, type DieKind } from './geometry'
import { createDieMesh } from './mesh'
import { createDiceBufferGeometry, previewFaceLabels, previewOrientation } from './preview'

function required<T>(value: T | undefined | null): T {
  if (value === undefined || value === null) throw new Error('Expected preview geometry element is missing')
  return value
}

describe.each<DieKind>(['d2', 'd3', 'd4', 'd6', 'd8', 'd10', 'd10ones', 'd12', 'd20', 'd100'])('%s preview data', (kind) => {
  it('adapts indexed mesh attributes and all draw groups, with disposable geometry', () => {
    const data = createDieMesh(createDieGeometry(kind))
    const geometry = createDiceBufferGeometry(data)
    expect(geometry.attributes.position?.array).toBe(data.positions)
    expect(geometry.attributes.normal?.array).toBe(data.normals)
    expect(geometry.attributes.uv?.array).toBe(data.uvs)
    expect(geometry.index?.array).toBe(data.indices)
    expect(geometry.groups).toEqual(data.groups.map(({ start, count, materialIndex }) => ({ start, count, materialIndex })))
    expect(geometry.boundingSphere?.radius).toBeCloseTo(1, 6)
    const disposed = vi.fn()
    geometry.addEventListener('dispose', disposed)
    geometry.dispose()
    expect(disposed).toHaveBeenCalledTimes(1)
  })

  it('makes readable labels and never changes the authoritative aimed face or tip', () => {
    const geometry = createDieGeometry(kind)
    const labels = previewFaceLabels(geometry, createDieMesh(geometry))
    for (const [index, face] of geometry.faces.entries()) {
      const art = required(labels[index])
      if (face.value === null) {
        expect(art).toEqual([])
        continue
      }
      const pose = new Quaternion(...previewOrientation(geometry, face.value))
      // Repeated d3 numbers settle using the first member of their opposite pair.
      const aimed = required(geometry.faces.find((candidate) => candidate.value === face.value))
      const normal = new Vector3(...aimed.normal).applyQuaternion(pose)
      expect(normal.x).toBeCloseTo(0)
      expect(normal.y).toBeCloseTo(kind === 'd4' ? -1 : 1)
      expect(normal.z).toBeCloseTo(0)

      if (kind === 'd4') {
        // A single result is printed near the same upward tip on all three visible faces.
        expect(art.map(({ text }) => Number(text)).sort()).toEqual([1, 2, 3, 4].filter((value) => value !== face.value))
        const tip = required(geometry.vertices.find((_, vertex) => !face.indices.includes(vertex)))
        const aim = new Vector3(...tip).applyQuaternion(pose)
        expect(aim.y).toBeCloseTo(1)
      } else {
        expect(art).toHaveLength(1)
        expect(art[0]?.text).toBe(kind === 'd100' ? String(face.value).padStart(2, '0') : String(face.value))
        const [a, b] = aimed.indices
        const uvRight = new Vector3(...required(geometry.vertices[required(b)])).sub(new Vector3(...required(geometry.vertices[required(a)])))
        const uvUp = new Vector3(...aimed.normal).cross(uvRight).normalize().applyQuaternion(pose)
        expect(uvUp.x).toBeCloseTo(0)
        expect(uvUp.y).toBeCloseTo(0)
        expect(uvUp.z).toBeCloseTo(-1)
      }

      for (const { u, v, angle } of art) {
        expect(u).toBeGreaterThan(0)
        expect(u).toBeLessThan(1)
        expect(v).toBeGreaterThan(0)
        expect(v).toBeLessThan(1)
        expect(Number.isFinite(angle)).toBe(true)
      }
    }
  })
})
