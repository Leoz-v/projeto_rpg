import { Body, ContactMaterial, ConvexPolyhedron, GSSolver, Material, Plane, Quaternion, Vec3 as Vector, World } from 'cannon-es'
import { bevelDie, createDieGeometry, type DieGeometry, type DieKind, type DieQuaternion, type Vec3 } from './geometry'

export interface PhysicsDie { id: string; kind: DieKind; value: number }
export interface PhysicsPose { id: string; position: Vec3; quaternion: DieQuaternion; value: number; kind: DieKind }
export interface PhysicsImpact {
  dieId: string
  surface: 'floor' | 'wall' | 'die'
  /** Seconds from launch, independent of frame chunking. */
  time: number
  impulse: number
  pan: number
}
export interface PhysicsFrame { poses: readonly PhysicsPose[]; done: boolean; collisions: number; impacts: readonly PhysicsImpact[] }
export interface PhysicsOptions {
  seed?: number; width?: number; depth?: number; force?: number; maxSeconds?: number
  throwStyle?: 'scatter' | 'roll' | 'arc' | 'drop'
  launch?: { position: { x: number; y: number }; direction: { x: number; y: number } }
  /** Local camera projection of the release point, in tray units. */
  releasePoint?: Vec3
  /** Local-only state at grip release, never part of a Host request. */
  hand?: readonly HandBody[]
}

export const MAX_PHYSICS_DICE = 16
const STEP = 1 / 120
const MAX_FLICK_SPEED = 48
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
  const geometry = bevelDie(createDieGeometry(kind))
  geometries.set(kind, geometry)
  return geometry
}

function support(vertices: readonly Vector[], orientation: Quaternion): number {
  const scratch = new Vector()
  return -vertices.reduce((lowest, vertex) => Math.min(lowest, orientation.vmult(vertex, scratch).y), Infinity)
}

// Find a rotation of the solid, not just a rotation of one normal. In particular
// a d10's kite faces cannot be twisted freely around their normals.
function faceSymmetry(kind: DieKind, value: number, rest: Quaternion): Quaternion {
  const hull = createDieGeometry(kind)
  const faces = hull.faces.filter(face => face.value !== null)
  const source = faces.find(face => face.value === value)
  if (!source) throw new Error('Missing recorded face')
  const height = (face: typeof source) => rest.vmult(new Vector(...face.normal)).y * (kind === 'd4' ? -1 : 1)
  const top = faces.reduce((best, face) => height(face) > height(best) ? face : best, source)
  if (source === top) return new Quaternion()
  const vertices = hull.vertices.map(point => new Vector(...point))
  const axis = new Vector(...top.normal)
  const align = new Quaternion().setFromVectors(new Vector(...source.normal), axis)
  const corner = vertices[source.indices[0] ?? -1]
  if (!corner) throw new Error('Missing face corner')
  const from = axis.cross(align.vmult(corner))
  for (const index of top.indices) {
    const vertex = vertices[index]
    if (!vertex) continue
    const to = axis.cross(vertex)
    const angle = Math.atan2(axis.dot(from.cross(to)), from.dot(to))
    const rotation = new Quaternion().setFromAxisAngle(axis, angle).mult(align).normalize()
    if (vertices.every(point => {
      const mapped = rotation.vmult(point)
      return vertices.some(other => other.distanceSquared(mapped) < 1e-12)
    })) return rotation
  }
  throw new Error('No matching die symmetry')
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

export interface HandBody {
  kind: DieKind
  position: Vec3
  quaternion: DieQuaternion
  velocity: Vec3
  angularVelocity: Vec3
}

// Use identical hulls, contacts and integration during pickup and worker playback.
function createTrayWorld(hw: number, hd: number, aimed: boolean) {
  const solver = new GSSolver()
  solver.iterations = 16
  const world = new World({ gravity: new Vector(0, -18, 0), solver })
  world.defaultContactMaterial.friction = aimed ? 0.29 : 0.34
  world.defaultContactMaterial.restitution = aimed ? 0.44 : 0.38
  const rail = new Material()
  const shell = new Material()
  // A flick released near the edge should rebound and keep rolling along it.
  if (aimed) world.addContactMaterial(new ContactMaterial(shell, rail, { friction: 0.12, restitution: 0.68 }))
  function wall(position: Vector, normal: Vector, material = rail): Body {
    const body = new Body({ position, material, shape: new Plane(), quaternion: new Quaternion().setFromVectors(FORWARD, normal) })
    world.addBody(body)
    return body
  }
  const floor = wall(new Vector(), UP, world.defaultMaterial)
  wall(new Vector(-hw, 0, 0), new Vector(1, 0, 0))
  wall(new Vector(hw, 0, 0), new Vector(-1, 0, 0))
  wall(new Vector(0, 0, -hd), FORWARD)
  wall(new Vector(0, 0, hd), new Vector(0, 0, -1))

  const incoming = new Map<Body, Vector>()
  function add(geometry: DieGeometry, state: Omit<HandBody, 'kind'>) {
    const vertices = geometry.vertices.map((vertex) => new Vector(...vertex))
    const shape = new ConvexPolyhedron({ vertices, faces: geometry.faces.map((face) => [...face.indices]) })
    const body = new Body({
      shape, material: shell, mass: 1, linearDamping: aimed ? 0.17 : 0.32, angularDamping: 0.44,
      quaternion: new Quaternion(...state.quaternion),
      position: new Vector(...state.position),
      velocity: new Vector(...state.velocity),
      angularVelocity: new Vector(...state.angularVelocity)
    })
    world.addBody(body)
    incoming.set(body, new Vector())
    return { body, vertices }
  }


  // Several facets can strike a rail in one tick, converting nearly all
  // translation into spin. Give fast glancing and corner hits a bounded
  // normal rebound, without changing the solver's tangential direction.
  const resolved = new Set<number>()
  function rebound() {
    resolved.clear()
    for (const { bi, bj } of world.contacts) {
      const wall = bi.material === rail ? bi : bj.material === rail ? bj : undefined
      if (!wall) continue
      const die = wall === bi ? bj : bi
      const before = incoming.get(die)
      if (!before) continue
      const axis = wall.position.x === 0 ? 'z' : 'x'
      const key = die.id * 2 + (axis === 'x' ? 0 : 1)
      if (resolved.has(key)) continue
      resolved.add(key)
      const outward = Math.sign(wall.position[axis])
      const speed = before[axis] * outward
      if (speed <= 1) continue
      // A near-vertical wall redirects travel across the tray. Don't let
      // an oblique facet launch the die above the camera on a fast hit.
      die.velocity.y = Math.min(die.velocity.y, Math.max(3, before.y + 0.5))
      die.velocity[axis] = -outward * Math.max(speed * 0.62, -die.velocity[axis] * outward)
      const limit = before.length()
      const current = die.velocity.length()
      if (current > limit) die.velocity.scale(limit / current, die.velocity)
    }
  }

  // Leave headroom for lift and lateral motion at maximum forward speed.
  const maxSpeed = aimed ? 52 : 12
  const maxSpin = aimed ? 40 : 14
  function advance(tick: number) {
    for (const [body, before] of incoming) {
      const speed = body.velocity.length()
      const spin = body.angularVelocity.length()
      if (speed > maxSpeed) body.velocity.scale(maxSpeed / speed, body.velocity)
      if (spin > maxSpin) body.angularVelocity.scale(maxSpin / spin, body.angularVelocity)
      // Rolling resistance bleeds off long spins while the solver can still
      // respond to gravity and collisions, especially on the rounded d20.
      if (body.position.y < 1.05 && tick > 90) {
        const drag = clamp((tick - 90) / 120, 0, 1)
        body.angularVelocity.scale(1 - drag * 0.022, body.angularVelocity)
        body.velocity.x *= 1 - drag * 0.012
        body.velocity.z *= 1 - drag * 0.012
      }
      if (aimed) before.copy(body.velocity)
    }
    world.step(STEP)
    if (aimed) rebound()
  }
  return { world, floor, add, advance }
}

// Local grips and recorded gestures use the same impulse curve. Add carry
// above a soft release without increasing the height or time in the air.
function flickMotion(strength: number, force: number) {
  const drive = clamp(strength, 0.15, 1) * (0.72 + 0.28 * force)
  const boost = Math.max(0, (drive - 0.16) / 0.84)
  return {
    speed: Math.min(MAX_FLICK_SPEED, 1.6 + 18 * drive + 20 * boost),
    lift: 0.55 + 5.5 * drive,
    tumble: 2.5 + 15 * drive + 12 * boost
  }
}

/** A pointer supplies a moving spring target. The bodies know nothing about roll values. */
export function createPhysicalGrip(
  pieces: readonly Pick<HandBody, 'kind' | 'position' | 'quaternion'>[],
  { width, depth }: { width: number; depth: number }
) {
  const { world, add, advance } = createTrayWorld(width / 2, depth / 2, true)
  const cols = Math.ceil(Math.sqrt(pieces.length))
  const rows = Math.ceil(pieces.length / cols)
  // Parked miniatures (especially percentile pairs) can overlap at full size.
  // Separate them before enabling contacts to avoid a spurious launch impulse.
  const starts = parking(pieces.map(({ position }) => ({ x: position[0], z: position[2] })),
    width / 2 - MARGIN, depth / 2 - MARGIN)
  const bodies = pieces.map(({ kind, position, quaternion }, i) => {
    const start = starts[i]
    if (!start) throw new Error('Missing grip position')
    const { body } = add(geometryFor(kind), {
      position: [start.x, Math.max(MARGIN, position[1]), start.z],
      quaternion, velocity: [0, 0, 0], angularVelocity: [0, 0, 0]
    })
    return { kind, body, x: (i % cols - (cols - 1) / 2) * SPACE,
      z: (Math.floor(i / cols) - (rows - 1) / 2) * SPACE }
  })
  const mx = (width - (cols - 1) * SPACE) / 2 - MARGIN
  const mz = (depth - (rows - 1) * SPACE) / 2 - MARGIN
  let remainder = 0
  let ticks = 0

  function snapshot(): HandBody[] {
    return bodies.map(({ kind, body }) => ({
      kind, position: body.position.toArray(), quaternion: body.quaternion.toArray(),
      velocity: body.velocity.toArray(), angularVelocity: body.angularVelocity.toArray()
    }))
  }

  return {
    snapshot,
    pull(target: Vec3, seconds: number) {
      remainder += clamp(seconds, 0, 0.05)
      while (remainder >= STEP) {
        remainder -= STEP
        for (const { body, x, z } of bodies) {
          const v = body.velocity
          const w = body.angularVelocity
          const dx = clamp(target[0], -mx, mx) + x - body.position.x
          const dz = clamp(target[2], -mz, mz) + z - body.position.z
          // Damped spring in table space. Let the grip roll the die under
          // the pointer, retaining some spin when the wrist changes course.
          v.x += (dx * 44 - v.x) * 0.79
          v.z += (dz * 44 - v.z) * 0.79
          v.y += ((target[1] - body.position.y) * 22 - v.y) * 0.52 + 18 * STEP
          const rate = Math.min(0.66, 18 / Math.max(1, Math.hypot(v.x, v.z)))
          w.x += (v.z * rate - w.x) * 0.23
          w.z += (-v.x * rate - w.z) * 0.23
          w.y *= 0.96
        }
        world.step(STEP)
      }
    },
    release(direction: { x: number; y: number }, force: number) {
      const magnitude = Math.hypot(direction.x, direction.y)
      const motion = flickMotion(magnitude, force)
      const x = direction.x / (magnitude || 1)
      const z = -direction.y / (magnitude || 1)
      for (const { body } of bodies) {
        const v = body.velocity
        const w = body.angularVelocity
        // Carry real forward speed, with a flick impulse for very short
        // gestures and releases against a rail where the grip cannot travel.
        const carry = clamp(v.x * x + v.z * z, 0, MAX_FLICK_SPEED)
        const speed = Math.max(motion.speed, carry)
        const lateral = clamp((v.z * x - v.x * z) * 0.3, -speed * 0.18, speed * 0.18)
        const lift = motion.lift + clamp(v.y * 0.24, -0.5, 1.2)
        v.set(x * speed - z * lateral, lift, z * speed + x * lateral)
        const tumble = Math.max(0, motion.tumble - (z * w.x - x * w.z))
        w.x += z * tumble
        w.z -= x * tumble
      }
      return snapshot()
    },
    // Predict only the short window before the Host and worker respond.
    fly(elapsed: number) {
      const goal = Math.floor(clamp(elapsed, 0, 0.5) / STEP)
      while (ticks < goal) advance(++ticks)
      return ticks * STEP
    }
  }
}

/**
 * Unit-radius dice, Y-up. Step takes a delta in seconds; collisions counts
 * newly contacting body pairs in that call, not individual facet contacts.
 * The worker records one bounded throw before showing its first frame.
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
  const { world, floor, add, advance } = createTrayWorld(hw, hd, !!options.launch)
  const cols = Math.ceil(Math.sqrt(dice.length))
  const rows = Math.ceil(dice.length / cols)
  // Keep a whole launch formation inside the walls. Screen-up is negative Z.
  // A recorded gesture always owns its original trajectory, including power.
  const style = options.launch ? 'scatter' : options.throwStyle ?? 'scatter'
  const side = style === 'roll' && random() < 0.5 ? -1 : 1
  const launch = options.launch ?? (style === 'roll' ? {
    position: { x: side === 1 ? 0 : 1, y: 0.35 + random() * 0.3 },
    direction: { x: side, y: 0 }
  } : style === 'arc' ? {
    position: { x: 0.25 + random() * 0.5, y: 0 },
    direction: { x: 0, y: 1 }
  } : undefined)
  const reachX = hw - MARGIN - (cols - 1) * SPACE / 2
  const reachZ = hd - MARGIN - (rows - 1) * SPACE / 2
  const release = options.launch && options.releasePoint
  const centerX = release ? clamp(release[0], -reachX, reachX)
    : launch ? (2 * option(launch.position.x, 0.5, 0, 1) - 1) * reachX : 0
  const centerZ = release ? clamp(release[2], -reachZ, reachZ)
    : launch ? (1 - 2 * option(launch.position.y, 0.5, 0, 1)) * reachZ : 0
  const heading = launch ? Math.atan2(-option(launch.direction.y, 0, -1, 1), option(launch.direction.x, 0, -1, 1)) : 0
  const strength = launch ? clamp(Math.hypot(launch.direction.x, launch.direction.y), 0.15, 1) : 1
  const bodies = specs.map(({ geometry, ...spec }, i) => {
    const held = options.hand?.[i]
    if (held?.kind === spec.kind) return { ...spec, ...add(geometry, held) }
    const x = centerX + (i % cols - (cols - 1) / 2) * SPACE
    const z = centerZ + (Math.floor(i / cols) - (rows - 1) / 2) * SPACE
    const angle = launch ? heading + (random() - 0.5) * (options.launch && dice.length === 1 ? 0 : 0.35) : 2 * Math.PI * random()
    let speed = (2 + 3 * force + random()) * (0.3 + 0.7 * strength)
    const twist = (5 + 3 * force) * (0.55 + 0.45 * strength)
    const r = random()
    const a = 2 * Math.PI * random()
    const b = 2 * Math.PI * random()
    let height = 1.3 + random() * 0.5
    if (release && dice.length === 1) height = option(release[1], 1.55, 1, 2)
    let lift = (2 + random() * force) * Math.sqrt(strength)
    const spin = new Vector((random() * 2 - 1) * twist, (random() * 2 - 1) * twist, (random() * 2 - 1) * twist)
    if (options.launch) {
      // The gesture sets the horizontal impulse. Couple forward tumble to
      // travel and leave a little off-axis spin so odd shapes can catch an edge.
      const motion = flickMotion(strength, force)
      speed = motion.speed
      lift = motion.lift
      const tumble = motion.tumble
      spin.set(Math.sin(angle) * tumble + spin.x * 0.28, spin.y * 0.55,
        -Math.cos(angle) * tumble + spin.z * 0.28)
    } else if (style === 'roll') {
      height = 1.04 + random() * 0.14
      lift = 0.35 + random() * 0.6
      speed += 2.4
      // Forward rotation around the horizontal axis perpendicular to travel.
      spin.set(Math.sin(angle) * speed, spin.y * 0.35, -Math.cos(angle) * speed)
    } else if (style === 'arc') {
      lift += 4.8
      spin.x = -twist
    } else if (style === 'drop') {
      // Vary impact times without delaying admission or queuing individual dice.
      height = 3.2 + random() * 2
      lift = -force
      speed *= 0.24
      spin.scale(0.65, spin)
    }
    const die = add(geometry, {
      quaternion: [Math.sqrt(1 - r) * Math.sin(a), Math.sqrt(1 - r) * Math.cos(a),
        Math.sqrt(r) * Math.sin(b), Math.sqrt(r) * Math.cos(b)],
      position: [x, height, z],
      velocity: [Math.cos(angle) * speed, lift, Math.sin(angle) * speed],
      angularVelocity: spin.toArray()
    })
    return { ...spec, ...die }
  })

  let tick = 0
  let accumulator = 0
  let still = 0
  let activeContacts = new Set<string>()

  const dieIds = new Map(bodies.map(({ body, id }) => [body, id]))
  function collectImpacts(impacts: PhysicsImpact[]): void {
    const current = new Set<string>()
    const fresh = new Map<string, PhysicsImpact>()
    for (const { bi, bj, multiplier } of world.contacts) {
      const key = bi.id < bj.id ? String(bi.id) + ':' + String(bj.id) : String(bj.id) + ':' + String(bi.id)
      current.add(key)
      if (activeContacts.has(key)) continue
      let hit = fresh.get(key)
      if (!hit) {
        const die = dieIds.has(bi) ? bi : bj
        const other = die === bi ? bj : bi
        const dieId = dieIds.get(die)
        if (dieId === undefined) continue
        const surface = other === floor ? 'floor' : dieIds.has(other) ? 'die' : 'wall'
        const x = surface === 'die' ? (bi.position.x + bj.position.x) / 2 : die.position.x
        hit = { dieId, surface, time: tick * STEP, impulse: 0, pan: clamp(x / hw, -1, 1) }
        fresh.set(key, hit)
        impacts.push(hit)
      }
      // Sum normal impulses across the facets of this pair only on contact onset.
      hit.impulse += Math.max(0, multiplier) * STEP
    }
    activeContacts = current
  }

  // Record contact times alongside the poses. Playback never runs a second
  // simulation, so sounds and bounces cannot diverge between passes.
  const impacts: PhysicsImpact[] = []
  const tracks = bodies.map(spec => ({ ...spec, samples: [{
    position: spec.body.position.clone(), rotation: spec.body.quaternion.clone()
  }] }))
  while (tracks.length && tick < maxTicks) {
    tick++
    advance(tick)
    collectImpacts(impacts)
    let quiet = true
    for (const { body, samples, kind } of tracks) {
      samples.push({ position: body.position.clone(), rotation: body.quaternion.clone() })
      if (body.velocity.lengthSquared() > 0.015 || body.angularVelocity.lengthSquared() > 0.035) {
        quiet = false
      } else if (kind === 'd3' || kind === 'd2') {
        // A prism on its blank end or a coin balanced on its rim needs to
        // tumble again while contacts and gravity are still being simulated.
        const axis = body.quaternion.vmult(UP)
        if (kind === 'd3' ? Math.abs(axis.y) > 0.9 : Math.abs(axis.y) < 0.2) {
          body.angularVelocity.copy(kind === 'd3' ? new Vector(4, 0, 0) : UP.cross(axis).scale(3))
          quiet = false
        }
      }
    }
    still = quiet ? still + 1 : 0
    if (tick >= 84 && still >= 18) break
  }
  const duration = tick
  const stacked = tracks.some(({ body, vertices }) => body.position.y - support(vertices, body.quaternion) > 0.12)
  const positions = tracks.map(({ body }) => body.position)
  const rests = stacked || seconds < 1 ? parking(positions, hw - MARGIN, hd - MARGIN) : positions
  const playback = tracks.map(({ id, kind, value, vertices, body, readAxis, samples }, i) => {
    const end = rests[i]
    if (!end) throw new Error('Missing rest position')
    const symmetry = faceSymmetry(kind, value, body.quaternion)
    // Remove residual solver tilt in world space. Both rotations are constant
    // for the whole track, preserving every angular step including the last.
    const finalAxis = body.quaternion.mult(symmetry).vmult(readAxis)
    const level = new Quaternion().setFromVectors(finalAxis, UP)
    const dx = end.x - body.position.x
    const dz = end.z - body.position.z
    const gap = Math.max(0, body.position.y - support(vertices, body.quaternion))
    return { id, kind, value, vertices, samples, symmetry, level, dx, dz, gap }
  })
  for (const body of [...world.bodies]) world.removeBody(body)
  let cursor = 0
  let contact = 0
  let done = !playback.length

  function frame(hits: PhysicsImpact[] = []): PhysicsFrame {
    const t = duration ? cursor / duration : 1
    const progress = t * t * (3 - 2 * t)
    const poses = playback.map(({ id, kind, value, vertices, samples, symmetry, level, dx, dz, gap }): PhysicsPose => {
      const sample = samples[cursor]
      if (!sample) throw new Error('Missing physics sample')
      const { position, rotation } = sample
      const pose = level.mult(rotation).mult(symmetry).normalize()
      // Bound the actual silhouette so a flat side can reach a wall.
      let floor = 0, minX = 0, maxX = 0, minZ = 0, maxZ = 0
      const point = new Vector()
      for (const vertex of vertices) {
        pose.vmult(vertex, point)
        floor = Math.max(floor, -point.y)
        minX = Math.min(minX, point.x)
        maxX = Math.max(maxX, point.x)
        minZ = Math.min(minZ, point.z)
        maxZ = Math.max(maxZ, point.z)
      }
      const clearance = Math.max(0, position.y - support(vertices, rotation) - gap * progress)
      return {
        id, kind, value, quaternion: pose.toArray(),
        position: [clamp(position.x + dx * progress, -hw - minX, hw - maxX), floor + clearance,
          clamp(position.z + dz * progress, -hd - minZ, hd - maxZ)]
      }
    })
    return { poses, done, collisions: hits.length, impacts: hits }
  }

  return {
    step(elapsedSeconds) {
      if (done || !Number.isFinite(elapsedSeconds) || elapsedSeconds <= 0) return frame()
      accumulator += Math.min(seconds, elapsedSeconds)
      cursor = Math.min(duration, Math.floor(accumulator / STEP + 1e-9))
      done = cursor === duration
      const start = contact
      while (contact < impacts.length && (impacts[contact]?.time ?? Infinity) <= cursor * STEP) contact++
      return frame(impacts.slice(start, contact))
    },
    snapshot: () => frame(),
    dispose() {
      done = true
      playback.length = tracks.length = bodies.length = impacts.length = 0
    }
  }
}
