import { LineSegments, Mesh, MeshPhysicalMaterial, Vector3, Quaternion } from 'three'
import { describe, expect, it, vi } from 'vitest'
import { createDieGeometry, type DieKind } from './geometry'
import { createDieMesh } from './mesh'
import { createDiceBufferGeometry, createNativeDiceVisual, nativeDiceAppearanceKey, previewFaceLabels, previewOrientation } from './preview'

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

describe('native dice finishes', () => {
  it('separates each visual property in cache keys and normalizes defaults and colors', () => {
    const defaultKey = nativeDiceAppearanceKey('d6')
    expect(nativeDiceAppearanceKey('d6', { material: 'plastic', texture: 'none', outlineColor: '' })).toBe(defaultKey)
    const keys = [
      defaultKey,
      nativeDiceAppearanceKey('d6', { edgeColor: '' }),
      nativeDiceAppearanceKey('d6', { outlineColor: '#ac0994' }),
      nativeDiceAppearanceKey('d6', { material: 'metal' }),
      nativeDiceAppearanceKey('d6', { texture: 'marble' })
    ]
    expect(new Set(keys).size).toBe(keys.length)
    expect(nativeDiceAppearanceKey('d6', { outlineColor: '#AC0994' })).toBe(required(keys[2]))
  })

  it('builds transmissive glass, genuine outlined decals and optionally omits edge geometry', () => {
    const context = {
      createImageData: vi.fn((w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) })),
      putImageData: vi.fn(), fillText: vi.fn(), strokeText: vi.fn(), fillRect: vi.fn(),
      save: vi.fn(), restore: vi.fn(), translate: vi.fn(), rotate: vi.fn()
    }
    const document = {
      createElement: () => ({ width: 0, height: 0, getContext: () => context })
    } as unknown as Document
    const visual = createNativeDiceVisual(document, 'd6', { material: 'glass', texture: 'cloudy', outlineColor: '#000000', edgeColor: '' })
    const body = visual.group.children[0]
    const material: unknown = body instanceof Mesh ? body.material : undefined
    if (!(material instanceof MeshPhysicalMaterial)) throw new Error('Missing dice physical material')
    expect(material.transmission).toBeGreaterThan(0.6)
    expect(material.roughness).toBeLessThan(0.2)
    expect(body?.castShadow).toBe(false)
    expect(context.putImageData).toHaveBeenCalledTimes(1)
    expect(context.strokeText).toHaveBeenCalledTimes(6)
    expect(context.fillText).toHaveBeenCalledTimes(6)
    expect(visual.group.children.some((child) => child instanceof LineSegments)).toBe(false)
    const disposeTexture = vi.fn()
    const disposeMaterial = vi.fn()
    material.map?.addEventListener('dispose', disposeTexture)
    material.addEventListener('dispose', disposeMaterial)
    visual.dispose()
    expect(disposeTexture).toHaveBeenCalledTimes(1)
    expect(disposeMaterial).toHaveBeenCalledTimes(1)

    context.strokeText.mockClear()
    const withEdges = createNativeDiceVisual(document, 'd6', { outlineColor: '' })
    expect(withEdges.group.children.some((child) => child instanceof LineSegments)).toBe(true)
    expect(context.strokeText).not.toHaveBeenCalled()
    withEdges.dispose()
  })
})
