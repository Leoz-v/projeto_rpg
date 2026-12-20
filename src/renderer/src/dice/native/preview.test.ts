import { Vector3, Quaternion } from 'three'
import { describe, expect, it, vi } from 'vitest'
import { createDieGeometry, type DieKind } from './geometry'
import { createDieMesh } from './mesh'
import { createDiceBufferGeometry, nativeDiceAppearanceKey, previewFaceLabels, previewOrientation } from './preview'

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

describe('custom indexed face labels', () => {
  it.each<DieKind>(['d6', 'd8', 'd10', 'd12', 'd20'])('keeps %s text on its indexed physical face', (kind) => {
    const geometry = createDieGeometry(kind)
    const mesh = createDieMesh(geometry)
    const labels = Array.from({ length: geometry.faces.length }, (_, i) => ['0', '-42', '0'][i % 3] ?? '0')
    const custom = previewFaceLabels(geometry, mesh, labels)
    const defaults = previewFaceLabels(geometry, mesh)
    for (const [index, face] of geometry.faces.entries()) {
      const value = required(face.value)
      expect(custom[index]).toEqual([{ ...required(required(defaults[index])[0]), text: labels[value - 1] }])
      const normal = new Vector3(...face.normal).applyQuaternion(new Quaternion(...previewOrientation(geometry, value)))
      expect(normal.y).toBeCloseTo(1, 12)
    }
  })

  it('places d4 text on the three copies of its upward tip, not on the matching base', () => {
    const geometry = createDieGeometry('d4')
    const mesh = createDieMesh(geometry)
    const labels = ['-17', '0', '0', '12']
    const custom = previewFaceLabels(geometry, mesh, labels)
    const before = previewFaceLabels(geometry, mesh)
    const upward = required(geometry.faces.find((face) => face.value === 1))
    const tip = geometry.vertices.findIndex((_, index) => !upward.indices.includes(index))
    for (const [index, face] of geometry.faces.entries()) {
      const names = required(custom[index])
      const expected = required(before[index]).map((label) => ({ ...label, text: labels[Number(label.text) - 1] }))
      expect(names).toEqual(expected)
      expect(names.filter(({ text }) => text === '-17')).toHaveLength(face.indices.includes(tip) ? 1 : 0)
    }
  })

  it('falls back atomically for unsupported kinds, invalid length, sparse and unsafe labels', () => {
    const valid = ['-1', '0', '-1', '6', '9', '12']
    const geometry = createDieGeometry('d6')
    const mesh = createDieMesh(geometry)
    const standard = previewFaceLabels(geometry, mesh)
    const sparse = Array<string>(6)
    sparse[0] = '1'
    for (const invalid of [valid.slice(1), [...valid, '7'], sparse, [' '.repeat(2), ...valid.slice(1)], ['2\n1', ...valid.slice(1)], ['x'.repeat(25), ...valid.slice(1)]]) {
      expect(previewFaceLabels(geometry, mesh, invalid)).toEqual(standard)
      expect(nativeDiceAppearanceKey('d6', { faceLabels: invalid })).toBe(nativeDiceAppearanceKey('d6'))
    }
    const tens = createDieGeometry('d100')
    const tensMesh = createDieMesh(tens)
    const tensLabels = Array.from({ length: 10 }, () => '0')
    expect(previewFaceLabels(tens, tensMesh, tensLabels)).toEqual(previewFaceLabels(tens, tensMesh))
    expect(nativeDiceAppearanceKey('d100', { faceLabels: tensLabels })).toBe(nativeDiceAppearanceKey('d100'))
  })

  it('keys ordered labels without delimiter collisions', () => {
    const a = ['1:2', '3', '0', '-2', '5', '6']
    const b = ['1', '2:3', '0', '-2', '5', '6']
    expect(nativeDiceAppearanceKey('d6', { faceLabels: a })).not.toBe(nativeDiceAppearanceKey('d6', { faceLabels: b }))
    expect(nativeDiceAppearanceKey('d6', { faceLabels: a })).toBe(nativeDiceAppearanceKey('d6', { faceLabels: [...a] }))
    expect(nativeDiceAppearanceKey('d6', { faceLabels: a })).not.toBe(nativeDiceAppearanceKey('d6'))
  })
})
