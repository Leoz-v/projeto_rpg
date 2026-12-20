import { Body, ConvexPolyhedron, GSSolver, Plane, Quaternion, Vec3 as Vector, World } from 'cannon-es'
import { createDieGeometry, type DieGeometry, type DieKind, type DieQuaternion, type Vec3 } from './geometry'

export interface PhysicsDie { id: string; kind: DieKind; value: number }
export interface PhysicsPose { id: string; position: Vec3; quaternion: DieQuaternion; value: number; kind: DieKind }
export interface PhysicsFrame { poses: readonly PhysicsPose[]; done: boolean; collisions: number }
export interface PhysicsOptions { seed?: number; width?: number; depth?: number; force?: number; maxSeconds?: number }

export const MAX_PHYSICS_DICE = 16
const STEP = 1 / 120
const SPACE = 2.03
const MARGIN = 1.01
const MIN_TRAY = 2 * MARGIN + 3 * SPACE
const UP = new Vector(0, 1, 0)
const FORWARD = new Vector(0, 0, 1)
const kinds: readonly DieKind[] = ['d2', 'd3', 'd4', 'd6', 'd8', 'd10', 'd10ones', 'd12', 'd20', 'd100']
const geometries = new Map<DieKind, DieGeometry>()
const clamp = (n: number, low: number, high: number): number => Math.max(low, Math.min(high, n))

function option(value: number | undefined, fallback: number, low: number, high: number): number {
  if (value === undefined) return fallback
  if (!Number.isFinite(value) || value < low || value > high) throw new RangeError('Invalid dice physics option')
  return value
}

function geometryFor(kind: DieKind): DieGeometry {
  if (!kinds.includes(kind)) throw new RangeError('Invalid die shape')
  const cached = geometries.get(kind)
  if (cached) return cached
  const geometry = createDieGeometry(kind)
  geometries.set(kind, geometry)
  return geometry
}

function support(vertices: readonly Vector[], orientation: Quaternion): number {
  const scratch = new Vector()
  return -vertices.reduce((lowest, vertex) => Math.min(lowest, orientation.vmult(vertex, scratch).y), Infinity)
}

interface Point { x: number; z: number }
const distance = (a: Point, b: Point): number => Math.hypot(a.x - b.x, a.z - b.z)

/** Separate conservatively using the unit bounding circle, independent of the final tilt. */
function parking(points: readonly Point[], mx: number, mz: number): Point[] {
  const spaces = points.map(({ x, z }) => ({ x: clamp(x, -mx, mx), z: clamp(z, -mz, mz) }))
  for (let pass = 0; pass < 40; pass++) {
    let stable = true
    for (const [i, a] of spaces.entries()) {
      for (const [j, b] of spaces.entries()) {
        if (j <= i) continue
        const length = distance(a, b)
        if (length >= SPACE - 0.001) continue
        stable = false
        const x = length < 1e-8 ? 1 : (a.x - b.x) / length
        const z = length < 1e-8 ? 0 : (a.z - b.z) / length
        const amount = (SPACE - length) / 2
        a.x = clamp(a.x + x * amount, -mx, mx)
        a.z = clamp(a.z + z * amount, -mz, mz)
        b.x = clamp(b.x - x * amount, -mx, mx)
        b.z = clamp(b.z - z * amount, -mz, mz)
      }
    }
    if (stable) return spaces
  }
  // Minimum tray dimensions always accommodate at least sixteen cells.
  const cols = Math.floor((2 * mx + 1e-9) / SPACE) + 1
  const rows = Math.floor((2 * mz + 1e-9) / SPACE) + 1
  const cells = Array.from({ length: cols * rows }, (_, i) => ({
    x: (2 * (i % cols) / (cols - 1) - 1) * mx,
    z: (2 * Math.floor(i / cols) / (rows - 1) - 1) * mz
  }))
  return points.map((point) => {
    cells.sort((a, b) => distance(a, point) - distance(b, point))
    const cell = cells.shift()
    if (!cell) throw new Error('Missing dice parking cell')
    return cell
  })
}

/**
 * Unit-radius dice, Y-up. Step takes a delta in seconds; collisions counts
 * newly contacting body pairs in that call, not individual facet contacts.
 * The physics is cosmetic. A short ending motion presents the Host face.
 */
export function createDicePhysics(dice: readonly PhysicsDie[], options: PhysicsOptions = {}): {
  step(elapsedSeconds: number): PhysicsFrame
  snapshot(): PhysicsFrame
  dispose(): void
} {
  if (dice.length > MAX_PHYSICS_DICE) throw new RangeError('Too many dice in one physics tray')
  const hw = option(options.width, 16, MIN_TRAY, 64) / 2
  const hd = option(options.depth, 11, MIN_TRAY, 64) / 2
  const force = option(options.force, 1, 0, 2)
  const seconds = option(options.maxSeconds, 3.8, 0.5, 8)
  const maxTicks = Math.floor(seconds / STEP + 1e-9)
  const finishTicks = Math.min(54, Math.floor(maxTicks * 0.4))
  let rng = option(options.seed, 0x67af3d53, -Number.MAX_SAFE_INTEGER, Number.MAX_SAFE_INTEGER) >>> 0
  // Cosmetic only: supplied values are neither inputs nor outputs of this PRNG.
  function random(): number {
    rng = (Math.imul(rng, 1664525) + 1013904223) >>> 0
    return rng / 4294967296
  }
  const ids = new Set<string>()
  const specs = dice.map(({ id, kind, value }) => {
    if (typeof id !== 'string' || !id.trim() || ids.has(id)) throw new RangeError('Invalid or duplicate die ID')
    ids.add(id)
    const geometry = geometryFor(kind)
    const face = geometry.faces.find((candidate) => candidate.value !== null && candidate.value === value)
    if (!face) throw new RangeError('Invalid value for die shape')
    return { id, kind, value, geometry, readAxis: new Vector(...face.normal).scale(kind === 'd4' ? -1 : 1) }
  })
  const solver = new GSSolver()
  solver.iterations = 16
  const world = new World({ gravity: new Vector(0, -18, 0), solver })
  world.defaultContactMaterial.friction = 0.34
  world.defaultContactMaterial.restitution = 0.38
  function wall(position: Vector, normal: Vector): void {
    world.addBody(new Body({ position, shape: new Plane(), quaternion: new Quaternion().setFromVectors(FORWARD, normal) }))
  }
  wall(new Vector(), UP)
  wall(new Vector(-hw, 0, 0), new Vector(1, 0, 0))
  wall(new Vector(hw, 0, 0), new Vector(-1, 0, 0))
  wall(new Vector(0, 0, -hd), FORWARD)
  wall(new Vector(0, 0, hd), new Vector(0, 0, -1))

  const cols = Math.ceil(Math.sqrt(dice.length))
  const rows = Math.ceil(dice.length / cols)
  const bodies = specs.map(({ geometry, ...spec }, i) => {
    const vertices = geometry.vertices.map((vertex) => new Vector(...vertex))
    const shape = new ConvexPolyhedron({ vertices, faces: geometry.faces.map((face) => [...face.indices]) })
    const x = (i % cols - (cols - 1) / 2) * SPACE
    const z = (Math.floor(i / cols) - (rows - 1) / 2) * SPACE
    const angle = 2 * Math.PI * random()
    const speed = 2 + 3 * force + random()
    const twist = 5 + 3 * force
    const r = random()
    const a = 2 * Math.PI * random()
    const b = 2 * Math.PI * random()
    const body = new Body({
      shape, mass: 1, linearDamping: 0.32, angularDamping: 0.44,
      quaternion: new Quaternion(Math.sqrt(1 - r) * Math.sin(a), Math.sqrt(1 - r) * Math.cos(a),
        Math.sqrt(r) * Math.sin(b), Math.sqrt(r) * Math.cos(b)),
      position: new Vector(x, 1.3 + random() * 0.5, z),
      velocity: new Vector(Math.cos(angle) * speed, 2 + random() * force, Math.sin(angle) * speed),
      angularVelocity: new Vector((random() * 2 - 1) * twist, (random() * 2 - 1) * twist, (random() * 2 - 1) * twist)
    })
    world.addBody(body)
    return { ...spec, vertices, body }
  })

  let done = !bodies.length
  let disposed = false
  let tick = 0
  let accumulator = 0
  let still = 0
  let landingTick = 0
  let activeContacts = new Set<string>()

  function frame(collisions: number): PhysicsFrame {
    return {
      poses: bodies.map(({ id, kind, value, body }) => ({
        id, kind, value, position: body.position.toArray(), quaternion: body.quaternion.toArray()
      })),
      done, collisions
    }
  }

  function planLanding() {
    const rests = parking(bodies.map(({ body }) => body.position), hw - MARGIN, hd - MARGIN)
    return bodies.map(({ body, vertices, readAxis }, i) => {
      const end = rests[i]
      if (!end) throw new Error('Missing dice parking space')
      const rotation = body.quaternion.clone()
      const target = new Quaternion().setFromVectors(rotation.vmult(readAxis), UP).mult(rotation).normalize()
      return {
        start: body.position.clone(), rotation, target, end,
        gap: Math.max(0, body.position.y - support(vertices, rotation))
      }
    })
  }

  let landings: ReturnType<typeof planLanding> | undefined

  function updateLanding(): boolean {
    if (!landings) return false
    const fraction = clamp((tick - landingTick) / finishTicks, 0, 1)
    const progress = fraction * fraction * (3 - 2 * fraction)
    for (const [i, { body, vertices }] of bodies.entries()) {
      const landing = landings[i]
      if (!landing) continue
      // Give horizontal separation a lead before tipping the dice.
      const slide = Math.min(1, progress * 1.13)
      const tilt = clamp((progress - 0.13) / 0.87, 0, 1)
      landing.rotation.slerp(landing.target, tilt, body.quaternion)
      body.position.set(
        landing.start.x + (landing.end.x - landing.start.x) * slide,
        support(vertices, body.quaternion) + landing.gap * (1 - progress),
        landing.start.z + (landing.end.z - landing.start.z) * slide
      )
    }
    done = fraction === 1
    return done
  }

  return {
    step(elapsedSeconds) {
      if (done || disposed || !Number.isFinite(elapsedSeconds) || elapsedSeconds <= 0) return frame(0)
      accumulator = Math.min(seconds, accumulator + elapsedSeconds)
      let collisions = 0
      while (accumulator + 1e-9 >= STEP) {
        accumulator -= STEP
        tick++
        if (landings) {
          if (updateLanding()) break
          continue
        }
        for (const { body } of bodies) {
          // Fixed substeps, solid half-space walls and bounded surface travel.
          const speed = body.velocity.length()
          const spin = body.angularVelocity.length()
          if (speed > 12) body.velocity.scale(12 / speed, body.velocity)
          if (spin > 14) body.angularVelocity.scale(14 / spin, body.angularVelocity)
        }
        world.step(STEP)
        const current = new Set<string>()
        for (const { bi, bj } of world.contacts) {
          const key = bi.id < bj.id ? String(bi.id) + ':' + String(bj.id) : String(bj.id) + ':' + String(bi.id)
          if (!current.has(key) && !activeContacts.has(key)) collisions++
          current.add(key)
        }
        activeContacts = current
        still = bodies.every(({ body }) => body.velocity.lengthSquared() < 0.15
          && body.angularVelocity.lengthSquared() < 0.32) ? still + 1 : 0
        if (tick >= maxTicks - finishTicks || (tick >= 84 && still >= 18)) {
          landings = planLanding()
          landingTick = tick
        }
      }
      return frame(collisions)
    },
    snapshot: () => frame(0),
    dispose() {
      if (disposed) return
      disposed = done = true
      for (const body of [...world.bodies]) world.removeBody(body)
      bodies.length = 0
      activeContacts.clear()
      landings = undefined
    }
  }
}
