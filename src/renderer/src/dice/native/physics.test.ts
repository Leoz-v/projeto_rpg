import { describe, expect, it } from 'vitest'
import { createDieGeometry, type DieKind, type DieQuaternion, type Vec3 } from './geometry'
import { createDicePhysics, MAX_PHYSICS_DICE, type PhysicsDie, type PhysicsPose } from './physics'

const kinds: readonly DieKind[] = ['d2', 'd3', 'd4', 'd6', 'd8', 'd10', 'd10ones', 'd12', 'd20', 'd100']
const dice: readonly PhysicsDie[] = [
  { id: 'first', kind: 'd6', value: 6 },
  { id: 'second', kind: 'd4', value: 3 },
  { id: 'third', kind: 'd100', value: 0 }
]

function rotated([x, y, z, w]: DieQuaternion, [a, b, c]: Vec3): Vec3 {
  return [
    (1 - 2 * (y * y + z * z)) * a + 2 * (x * y - z * w) * b + 2 * (x * z + y * w) * c,
    2 * (y * x + z * w) * a + (1 - 2 * (x * x + z * z)) * b + 2 * (y * z - x * w) * c,
    2 * (z * x - y * w) * a + 2 * (z * y + x * w) * b + (1 - 2 * (x * x + y * y)) * c
  ]
}

function expectSupported(pose: PhysicsPose, width = 16, depth = 11): void {
  const geometry = createDieGeometry(pose.kind)
  const face = geometry.faces.find(({ value }) => value === pose.value)
  if (!face) throw new Error('Missing result face')
  expect(Math.hypot(...pose.quaternion)).toBeCloseTo(1, 8)
  expect(rotated(pose.quaternion, face.normal)[1]).toBeCloseTo(pose.kind === 'd4' ? -1 : 1, 8)
  const hull = geometry.vertices.map((vertex) => rotated(pose.quaternion, vertex))
  expect(Math.min(...hull.map(([, y]) => y + pose.position[1]))).toBeCloseTo(0, 8)
  expect(Math.max(...hull.map(([x]) => Math.abs(x + pose.position[0])))).toBeLessThanOrEqual(width / 2)
  expect(Math.max(...hull.map(([, , z]) => Math.abs(z + pose.position[2])))).toBeLessThanOrEqual(depth / 2)
}

describe('native dice physics', () => {
  it('reports each new contact once at its simulation time, without replaying it in later snapshots', () => {
    const options = { seed: 42, force: 2, width: 8.2, depth: 8.2 }
    const batch = Array.from({ length: 12 }, (_, i) => ({ id: String(i), kind: 'd6' as const, value: 3 }))
    const app = createDicePhysics(batch, options)
    const full = app.step(4)
    expect(full.impacts).toHaveLength(full.collisions)
    for (const surface of ['floor', 'wall', 'die']) {
      expect(full.impacts.some(hit => hit.surface === surface && hit.impulse > 0.5)).toBe(true)
    }
    for (const hit of full.impacts) {
      expect(batch.some(die => die.id === hit.dieId)).toBe(true)
      expect(hit.time).toBeGreaterThan(0)
      expect(hit.time).toBeLessThanOrEqual(3.8 - 0.45)
      expect(hit.impulse).toBeGreaterThanOrEqual(0)
      expect(Math.abs(hit.pan)).toBeLessThanOrEqual(1)
    }
    const split = createDicePhysics(batch, options)
    expect(Array.from({ length: 240 }, () => split.step(1 / 60).impacts).flat()).toEqual(full.impacts)
    expect(app.step(1).impacts).toEqual([])
    expect(app.snapshot().impacts).toEqual([])
  })

  it('preserves supplied faces, order and IDs and puts every supported value flat on the tray', () => {
    for (const kind of kinds) {
      const entries = createDieGeometry(kind).faces.flatMap(({ value }, index) => value === null ? [] : [{ id: String(value) + ":" + String(index), kind, value }])
      for (let i = 0; i < entries.length; i += MAX_PHYSICS_DICE) {
        const batch = entries.slice(i, i + MAX_PHYSICS_DICE)
        const app = createDicePhysics(batch, { seed: i + 7, maxSeconds: 0.6 })
        const frame = app.step(0.6)
        expect(frame.done).toBe(true)
        expect(frame.poses.map(({ id, kind, value }) => ({ id, kind, value }))).toEqual(batch)
        frame.poses.forEach((pose) => { expectSupported(pose) })
        app.dispose()
      }
    }
  })

  it('uses a deterministic fixed step independent of frame chunking', () => {
    const a = createDicePhysics(dice, { seed: 87 })
    const b = createDicePhysics(dice, { seed: 87 })
    const c = createDicePhysics(dice, { seed: 88 })
    const valuesChanged = createDicePhysics(dice.map((d) => ({ ...d, value: d.value === 0 ? 90 : 1 })), { seed: 87 })
    const first = a.step(0.5)
    let collisionTotal = 0
    for (let i = 0; i < 30; i++) collisionTotal += b.step(1 / 60).collisions
    expect(b.snapshot().poses).toEqual(first.poses)
    expect(collisionTotal).toBe(first.collisions)
    expect(c.step(0.5).poses).not.toEqual(first.poses)
    // Different numbers are oriented from launch. The physical hull and
    // trajectory must still coincide, including after the final bounce.
    const compare = (original: readonly PhysicsPose[], changed: readonly PhysicsPose[]) => {
      for (const [i, pose] of original.entries()) {
        const other = changed[i]
        if (!other) throw new Error('Missing die')
        pose.position.forEach((n, axis) => { expect(n).toBeCloseTo(other.position[axis] ?? NaN, 8) })
        const vertices = createDieGeometry(pose.kind).vertices
        const hull = vertices.map(vertex => rotated(other.quaternion, vertex))
        for (const vertex of vertices) {
          const [x, y, z] = rotated(pose.quaternion, vertex)
          expect(hull.some(([u, v, w]) => Math.hypot(u - x, v - y, w - z) < 1e-8)).toBe(true)
        }
      }
    }
    compare(first.poses, valuesChanged.step(0.5).poses)
    compare(a.step(4).poses, valuesChanged.step(4).poses)
  })

  it('changes the launch with force and keeps the same recorded faces at every playback rate', () => {
    const launch = (force: number) => createDicePhysics(dice, { force, seed: 7, maxSeconds: 3.2 })
    const gentle = launch(0.5)
    const strong = launch(2)
    expect(gentle.step(0.1).poses[0]?.position).not.toEqual(strong.step(0.1).poses[0]?.position)
    for (const app of [gentle, strong]) {
      const final = app.step(3.1)
      expect(final.done).toBe(true)
      expect(final.poses.map(({ id, kind, value }) => ({ id, kind, value }))).toEqual(dice)
      final.poses.forEach(pose => { expectSupported(pose) })
    }
    for (const speed of [1, 1.5, 2]) {
      const app = launch(2)
      for (let i = 0; i < 192 / speed; i++) app.step(speed / 60)
      expect(app.snapshot()).toEqual(strong.snapshot())
    }
  })

  it('reports impacts and keeps the physical phase within wall and floor bounds with normal solver slop', () => {
    const app = createDicePhysics(dice, { seed: 7, width: 8.2, depth: 8.2, maxSeconds: 3 })
    const start = app.snapshot()
    expect(app.step(1 / 60).poses).not.toEqual(start.poses)
    let impacts = 0
    for (let i = 0; i < 180; i++) {
      const frame = app.step(1 / 60)
      impacts += frame.collisions
      for (const pose of frame.poses) {
        const hull = createDieGeometry(pose.kind).vertices.map((vertex) => rotated(pose.quaternion, vertex))
        expect(Math.min(...hull.map(([, y]) => y + pose.position[1]))).toBeGreaterThan(-0.16)
        expect(Math.max(...hull.map(([x]) => Math.abs(x + pose.position[0])))).toBeLessThan(4.26)
        expect(Math.max(...hull.map(([, , z]) => Math.abs(z + pose.position[2])))).toBeLessThan(4.26)
      }
    }
    expect(impacts).toBeGreaterThanOrEqual(dice.length)
    expect(app.snapshot().done).toBe(true)
  })

  it('resolves die-to-die contacts in the air before any body can reach a wall or floor', () => {
    const crowded = Array.from({ length: MAX_PHYSICS_DICE }, (_, i) => ({ id: String(i), kind: 'd6' as const, value: 3 }))
    const app = createDicePhysics(crowded, { width: 16, depth: 16, seed: 42, force: 2 })
    const midair = app.step(0.18)
    expect(midair.collisions).toBeGreaterThan(0)
    expect(midair.done).toBe(false)
  })

  it('separates a full tray of dice even at the minimum settling budget', () => {
    const crowd = Array.from({ length: MAX_PHYSICS_DICE }, (_, i) => ({ id: String(i), kind: 'd2' as const, value: 1 + i % 2 }))
    const app = createDicePhysics(crowd, { seed: 42, width: 8.11, depth: 8.11, force: 2, maxSeconds: 0.5 })
    expect(app.step(0.49).done).toBe(false)
    const frame = app.step(0.01)
    expect(frame.done).toBe(true)
    for (const [i, pose] of frame.poses.entries()) {
      expectSupported(pose, 8.11, 8.11)
      for (const other of frame.poses.slice(i + 1)) {
        expect(Math.hypot(pose.position[0] - other.position[0], pose.position[2] - other.position[2])).toBeGreaterThan(2)
      }
    }
    expect(app.step(300)).toEqual(app.snapshot())
  })

  it('rejects invalid data and treats invalid step deltas and disposal safely', () => {
    expect(() => createDicePhysics([{ id: 'x', kind: 'd6', value: 7 }])).toThrow(RangeError)
    expect(() => createDicePhysics([{ id: 'x', kind: 'd100', value: 100 }])).toThrow(RangeError)
    expect(() => createDicePhysics([{ id: 'x', kind: 'unsupported' as DieKind, value: 1 }])).toThrow(RangeError)
    expect(() => createDicePhysics([...dice, ...dice])).toThrow(RangeError)
    expect(() => createDicePhysics([{ id: ' ', kind: 'd2', value: 1 }])).toThrow(RangeError)
    expect(() => createDicePhysics(Array<PhysicsDie>(MAX_PHYSICS_DICE + 1).fill({ id: 'too-many', kind: 'd6', value: 6 }))).toThrow(RangeError)
    expect(() => createDicePhysics(dice, { width: Infinity })).toThrow(RangeError)
    expect(() => createDicePhysics(dice, { maxSeconds: NaN })).toThrow(RangeError)
    expect(createDicePhysics([]).snapshot()).toEqual({ poses: [], done: true, collisions: 0, impacts: [] })
    const app = createDicePhysics(dice)
    const original = app.snapshot()
    expect(app.step(NaN)).toEqual(original)
    expect(app.step(-1)).toEqual(original)
    app.dispose()
    app.dispose()
    expect(app.step(2)).toEqual({ poses: [], done: true, collisions: 0, impacts: [] })
  })
})
