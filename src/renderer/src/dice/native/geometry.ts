/** Original mathematical solids for the native dice renderer. All vertices lie on
 * a unit bounding sphere; coordinates are right-handed and +Y is table-up. */
export type DieKind = 'd2' | 'd3' | 'd4' | 'd6' | 'd8' | 'd10' | 'd10ones' | 'd12' | 'd20' | 'd100'
export type Vec3 = readonly [number, number, number]
export type DieQuaternion = readonly [number, number, number, number]

export interface DieFace {
  /** Counterclockwise when seen from outside the solid. */
  readonly indices: readonly number[]
  readonly normal: Vec3
  /** Null for non-result facets (d2 rim, d3 ends). */
  readonly value: number | null
}

export interface DieGeometry {
  readonly kind: DieKind
  readonly vertices: readonly Vec3[]
  readonly faces: readonly DieFace[]
}

type Face = Omit<DieFace, 'value'>
const EPSILON = 1e-9
const UP: Vec3 = [0, 1, 0]
const SIGNS = [-1, 1] as const
const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const minus = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
const cross = (a: Vec3, b: Vec3): Vec3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0]
]
const length = (a: Vec3): number => Math.hypot(...a)
const scale = (a: Vec3, k: number): Vec3 => [k * a[0], k * a[1], k * a[2]]
const unit = (a: Vec3): Vec3 => scale(a, 1 / length(a))

function cubeVertices(): Vec3[] {
  return SIGNS.flatMap((x) => SIGNS.flatMap((y) => SIGNS.map((z): Vec3 => [x, y, z])))
}

function cyclicVertices(a: number, b: number): Vec3[] {
  return SIGNS.flatMap((s) => SIGNS.flatMap((t): Vec3[] => [
    [0, s * a, t * b], [t * b, 0, s * a], [s * a, t * b, 0]
  ]))
}

function dieVertices(kind: DieKind): Vec3[] {
  switch (kind) {
    case 'd2': {
      // A shallow regular prism keeps the two readable sides parallel.
      const sides = 12
      return SIGNS.flatMap((y) => Array.from({ length: sides }, (_, i): Vec3 => {
        const angle = 2 * Math.PI * i / sides
        return [Math.cos(angle), y / 8, Math.sin(angle)]
      }))
    }
    case 'd3':
      // A long hexagonal prism with three repeated pairs of numbers.
      // Broad side faces support it stably and the narrow ends carry no result.
      return SIGNS.flatMap((y) => Array.from({ length: 6 }, (_, i): Vec3 => {
        const angle = Math.PI * i / 3
        return [Math.cos(angle), 1.2 * y, Math.sin(angle)]
      }))
    case 'd4':
      return cubeVertices().filter(([x, y, z]) => x * y * z === 1)
    case 'd6':
      return cubeVertices()
    case 'd8':
      return SIGNS.flatMap((s): Vec3[] => [[s, 0, 0], [0, s, 0], [0, 0, s]])
    case 'd10':
    case 'd10ones':
    case 'd100': {
      // Ten staggered equator vertices and two poles form a pentagonal
      // trapezohedron. Choose h so the two neighbors of a low equator
      // vertex and the north pole are coplanar with that vertex:
      // h = (1 - cos(step)) / (1 + cos(step)), for pole height 1.
      const step = Math.PI / 5
      const c = Math.cos(step)
      const h = (1 - c) / (1 + c)
      // Scale the equator radially so the pole and ring vertices share
      // the same radius. The face-plane relation is independent of it.
      const r = Math.sqrt(1 - h * h)
      const ring = Array.from({ length: 10 }, (_, i): Vec3 => [
        r * Math.cos(i * step), i % 2 === 0 ? -h : h, r * Math.sin(i * step)
      ])
      return [[0, 1, 0], [0, -1, 0], ...ring]
    }
    case 'd12': {
      const phi = (1 + Math.sqrt(5)) / 2
      return [...cubeVertices(), ...cyclicVertices(phi, 1 / phi)]
    }
    case 'd20':
      return cyclicVertices(1, (1 + Math.sqrt(5)) / 2)
  }
}

function canonicalFaces(vertices: readonly Vec3[]): Face[] {
  function vertexAt(index: number): Vec3 {
    const vertex = vertices[index]
    if (!vertex) throw new RangeError('Invalid vertex in die hull')
    return vertex
  }
  const result: Face[] = []
  const seen = new Set<string>()
  // A convex facet is the set of all vertices on one supporting plane.
  // Enumerating triples handles both triangular and polygonal facets.
  for (const [i, a] of vertices.entries()) {
    for (const [j, b] of vertices.entries()) {
      if (j <= i) continue
      for (const [k, c] of vertices.entries()) {
        if (k <= j) continue
        const area = cross(minus(b, a), minus(c, a))
        if (length(area) < EPSILON) continue
        let normal = unit(area)
        const signed = vertices.map((v) => dot(normal, minus(v, a)))
        const hasAbove = signed.some((d) => d > EPSILON)
        if (hasAbove && signed.some((d) => d < -EPSILON)) continue
        if (hasAbove) normal = scale(normal, -1)
        const indices = signed.flatMap((d, index) => Math.abs(d) < EPSILON ? [index] : [])
        const key = indices.join(',')
        if (seen.has(key)) continue
        seen.add(key)

        const average = (axis: 0 | 1 | 2): number =>
          indices.reduce((sum, index) => sum + vertexAt(index)[axis], 0) / indices.length
        const center: Vec3 = [average(0), average(1), average(2)]
        const u = unit(minus(a, center))
        const v = cross(normal, u)
        const angle = (index: number): number => {
          const radial = minus(vertexAt(index), center)
          return Math.atan2(dot(radial, v), dot(radial, u))
        }
        indices.sort((left, right) => angle(left) - angle(right))
        // Remove the arbitrary start of the angular sort while retaining winding.
        const start = indices.indexOf(Math.min(...indices))
        result.push({ indices: [...indices.slice(start), ...indices.slice(0, start)], normal })
      }
    }
  }

  const rank = (value: number): number => Math.round(value / EPSILON)
  return result.sort((a, b) =>
    rank(b.normal[1]) - rank(a.normal[1]) ||
    rank(b.normal[2]) - rank(a.normal[2]) ||
    rank(b.normal[0]) - rank(a.normal[0])
  )
}

function faceValues(kind: DieKind, faces: readonly Face[]): (number | null)[] {
  if (kind === 'd2') return faces.map(({ normal }) => normal[1] > 0.99 ? 1 : normal[1] < -0.99 ? 2 : null)
  if (kind === 'd4') return faces.map((_, index) => index + 1)

  // Mark opposite faces with complementary values on all paired solids.
  // The canonical plane order supplies the low value within each pair.
  const first = kind === 'd100' || kind === 'd10ones' ? 0 : 1
  const interval = kind === 'd100' ? 10 : 1
  const values: (number | null)[] = faces.map(() => null)
  let next = 0
  for (const [i, face] of faces.entries()) {
    if (values[i] !== null || (kind === 'd3' && Math.abs(face.normal[1]) > 0.99)) continue
    const opposite = faces.findIndex((other) => dot(face.normal, other.normal) < -1 + EPSILON)
    if (opposite < 0) throw new Error('Die geometry has no opposite face')
    values[i] = first + next * interval
    values[opposite] = kind === 'd3' ? next + 1 : first + (faces.length - 1 - next) * interval
    next++
  }
  return values
}

export function createDieGeometry(kind: DieKind): DieGeometry {
  const vertices = dieVertices(kind).map(unit)
  const faces = canonicalFaces(vertices)
  const values = faceValues(kind, faces)
  return {
    kind,
    vertices,
    faces: faces.map((face, index) => ({ ...face, value: values[index] ?? null }))
  }
}

/** Preserve the original support planes and face order. Each incident face gets
 * its own copy of a corner, inset towards the projection of the solid's center.
 * Paired half-edges form the bevels and a ring closes each former vertex. */
export function bevelDie(geometry: DieGeometry, profile: 'standard' | 'wide' = 'standard'): DieGeometry {
  const width = (geometry.kind === 'd2' ? 0.035 : geometry.kind === 'd4' ? 0.065 : 0.09) * (profile === 'wide' ? 2 : 1)
  const vertices: Vec3[] = []
  const corners = geometry.vertices.map((): number[] => [])
  const bridges: number[][] = []
  const edges = new Map<string, [number, number]>()
  const faces: DieFace[] = geometry.faces.map(face => {
    const first = vertices.length
    const indices = face.indices.map((index, i) => {
      const point = geometry.vertices[index]
      const ring = corners[index]
      const next = face.indices[(i + 1) % face.indices.length]
      if (!point || !ring || next === undefined) throw new RangeError('Invalid die corner')
      const projection = scale(face.normal, dot(face.normal, point))
      const a = vertices.length
      const b = first + (i + 1) % face.indices.length
      ring.push(a)
      vertices.push(minus(point, scale(minus(point, projection), width)))
      const key = String(Math.min(index, next)) + ':' + String(Math.max(index, next))
      const opposite = edges.get(key)
      if (opposite) {
        bridges.push([b, a, opposite[1], opposite[0]])
        edges.delete(key)
      } else edges.set(key, [a, b])
      return a
    })
    return { ...face, indices }
  })
  if (edges.size) throw new RangeError('Open die hull')
  function at(index?: number): Vec3 {
    const vertex = index === undefined ? undefined : vertices[index]
    if (!vertex) throw new RangeError('Invalid bevel corner')
    return vertex
  }
  function close(indices: number[]) {
    const a = at(indices[0])
    const normal = unit(cross(minus(at(indices[1]), a), minus(at(indices[2]), a)))
    if (dot(a, normal) < 0) faces.push({ indices: indices.reverse(), normal: scale(normal, -1), value: null })
    else faces.push({ indices, normal, value: null })
  }
  for (const bridge of bridges) close(bridge)
  for (const [index, axis] of geometry.vertices.entries()) {
    const ring = corners[index]
    if (!ring || ring.length < 3) throw new RangeError('Open die corner')
    const tangent = unit(cross(axis, minus(at(ring[0]), axis)))
    const bitangent = cross(axis, tangent)
    const angle = (i: number) => Math.atan2(dot(at(i), bitangent), dot(at(i), tangent))
    close(ring.sort((a, b) => angle(a) - angle(b)))
  }
  return { kind: geometry.kind, vertices, faces }
}

/**
 * The shortest rotation (x, y, z, w) that presents an authoritative result.
 * For d4, a label belongs to the tip opposite the indexed face: the selected
 * face is the base and that tip points up. Draw its value on that tip, not on
 * the selected base polygon. All other dice present the selected face upward.
 */
export function orientationForValue(geometry: DieGeometry, value: number): DieQuaternion {
  const face = geometry.faces.find((candidate) => candidate.value === value)
  if (!face) throw new RangeError('Invalid value for die geometry')
  const from = geometry.kind === 'd4' ? scale(face.normal, -1) : face.normal
  const axis = cross(from, UP)
  const w = 1 + dot(from, UP)
  const magnitude = Math.hypot(...axis, w)
  // The opposite vector has no preferred rotation axis; X is perpendicular to UP.
  return magnitude < EPSILON ? [1, 0, 0, 0] : [axis[0] / magnitude, axis[1] / magnitude, axis[2] / magnitude, w / magnitude]
}
