import { installDiceStudioLighting } from './studio-lighting'
import { defaultMedia, drawScaleFor, qualityLevels, type DiceMedia } from './media'
import { createPhysicalGrip, type HandBody } from './physics'
import { createThormund } from './thormund'
import { createSurfaceClock } from './surface-motion'
import {
  DirectionalLight, Group, HemisphereLight, Mesh, OrthographicCamera, PCFShadowMap,
  PlaneGeometry, Quaternion, Scene, ShadowMaterial, WebGLRenderer
} from 'three'
import type { DieKind, DieQuaternion, Vec3 } from './geometry'
import { createDieGeometry, orientationForValue } from './geometry'
import type { SharedDie, SharedDieFlick } from '../../../../shared/protocol'
import { nativeAppearance } from './native-appearance'
import { createNativeDiceVisual, nativeDiceAppearanceKey, previewOrientation, type NativeDiceAppearance } from './preview'

export interface TrayVisualPose {
  readonly id: string
  readonly kind: DieKind
  /** Authoritative display metadata; the render transform uses the supplied pose. */
  readonly value: number | null
  readonly position: Vec3
  readonly quaternion: DieQuaternion
  readonly scale?: number
}

export interface NativeDiceTrayOptions {
  readonly width?: number
  readonly depth?: number
  readonly overscan?: boolean
}

export type TrayGrab = { id: string; revision: number; position: SharedDie['position']; flick?: SharedDieFlick; throwIds?: readonly string[] }
export type TrayPiece = Pick<SharedDie, 'id' | 'revision' | 'position' | 'face' | 'finish'> & {
  sides: number
  appearance?: NativeDiceAppearance
}

export interface NativeDiceTrayRenderer {
  setMedia(media: DiceMedia): void
  flyby(position: Vec3): void
  park(dice: readonly TrayPiece[], grab?: TrayGrab): void
  release(grab: TrayGrab, flick: SharedDieFlick, force: number, speed: number): void
  beginThrow(kinds: readonly DieKind[], localFlick?: SharedDieFlick): {
    hand: readonly HandBody[]
    elapsed(): number
  } | undefined
  atScreen(x: number, y: number, elevation: number): Vec3
  project(position: Vec3): { x: number; y: number }
  render(poses: readonly TrayVisualPose[], appearances?: Readonly<Record<string, NativeDiceAppearance>>, media?: DiceMedia): void
  resize(width: number, height: number, zoom?: number): void
  bounds(aimed: boolean): { width: number; depth: number }
  clear(): void
  dispose(): void
}

interface VisualAsset {
  readonly group: Group
  dispose(): void
}

interface SharedVisual {
  readonly asset: VisualAsset
  references: number
}

interface TrayInstance {
  readonly key: string
  readonly group: Group
}

const DEFAULT_WIDTH = 16
const DEFAULT_DEPTH = 11

function validSize(size: number | undefined, fallback: number): number {
  return size !== undefined && Number.isFinite(size) && size > 0 ? size : fallback
}

export function trayCameraFrame(width: number, depth: number, aspect: number): { halfWidth: number; halfHeight: number } {
  const safeAspect = validSize(aspect, 1)
  const horizontal = validSize(width, DEFAULT_WIDTH) / 2 + 1.15
  const vertical = validSize(depth, DEFAULT_DEPTH) / 2 + 1.15
  return { halfWidth: Math.max(horizontal, vertical * safeAspect), halfHeight: Math.max(vertical, horizontal / safeAspect) }
}

/** Reconciles visible instances. The last die to use an asset releases its GPU resources. */
export function createTrayVisualRegistry(
  scene: Group,
  createAsset: (kind: DieKind, appearance?: NativeDiceAppearance) => VisualAsset
): Pick<NativeDiceTrayRenderer, 'render' | 'clear'> {
  const assets = new Map<string, SharedVisual>()
  const dice = new Map<string, TrayInstance>()
  const seen = new Set<string>()

  function remove(id: string, die: TrayInstance): void {
    scene.remove(die.group)
    dice.delete(id)
    const shared = assets.get(die.key)
    if (!shared) return
    shared.references--
    if (shared.references === 0) {
      shared.asset.dispose()
      assets.delete(die.key)
    }
  }

  return {
    render(poses, appearances, media) {
      seen.clear()
      for (const pose of poses) {
        if (!pose.position.every(Number.isFinite) || !pose.quaternion.every(Number.isFinite) || Math.hypot(...pose.quaternion) < 1e-9) continue
        seen.add(pose.id)
        const base = appearances && Object.hasOwn(appearances, pose.id) ? appearances[pose.id] : undefined
        const appearance = media ? { ...base, media } : base
        const key = nativeDiceAppearanceKey(pose.kind, appearance)
        let die = dice.get(pose.id)
        if (die?.key !== key) {
          let shared = assets.get(key)
          if (!shared) {
            shared = { asset: createAsset(pose.kind, appearance), references: 0 }
            assets.set(key, shared)
          }
          const group = shared.asset.group.clone(true)
          shared.references++
          if (die) remove(pose.id, die)
          die = { key, group }
          dice.set(pose.id, die)
          scene.add(group)
        }
        die.group.position.set(...pose.position)
        die.group.quaternion.set(...pose.quaternion).normalize()
        die.group.scale.setScalar(pose.scale ?? 1)
      }
      for (const [id, die] of dice) {
        if (!seen.has(id)) remove(id, die)
      }
    },
    clear() {
      for (const [id, die] of dice) remove(id, die)
    }
  }
}

// The worker uses a symmetry of the hull to place the Host result on the
// eventual resting face. Ease only that rotation into the early tumble.
// Position, scale and collision timing always come from the physical track.
function joinThrow(held: readonly TrayVisualPose[], initial: readonly TrayVisualPose[]) {
  const offsets = initial.map((pose, i) => new Quaternion(...pose.quaternion).invert()
    .multiply(new Quaternion(...(held[i]?.quaternion ?? pose.quaternion))))
  const started = performance.now()
  return (poses: readonly TrayVisualPose[]) => {
    const t = (performance.now() - started) / 260
    if (t >= 1) return undefined
    const weight = 1 - t * t * (3 - 2 * t)
    return poses.map((pose, i): TrayVisualPose => {
      const offset = offsets[i]
      if (!offset) return pose
      const twist = new Quaternion().slerp(offset, weight)
      return { ...pose, quaternion: new Quaternion(...pose.quaternion).multiply(twist).toArray() }
    })
  }
}

export function createNativeDiceTrayRenderer(canvas: HTMLCanvasElement, options?: NativeDiceTrayOptions): NativeDiceTrayRenderer {
  const width = validSize(options?.width, DEFAULT_WIDTH)
  const depth = validSize(options?.depth, DEFAULT_DEPTH)
  const renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true })
  const originalPointerEvents = canvas.style.pointerEvents
  const originalBleed = canvas.style.getPropertyValue('--tray-bleed')
  canvas.style.pointerEvents = 'none'
  renderer.setClearColor(0x000000, 0)
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = PCFShadowMap
  const scene = new Scene()
  let media = defaultMedia
  const lighting = installDiceStudioLighting(renderer, scene, redraw)
  const dice = new Group()
  scene.add(dice)
  const clock = createSurfaceClock(canvas.ownerDocument, redraw)
  const registry = createTrayVisualRegistry(dice, (kind, appearance) => createNativeDiceVisual(canvas.ownerDocument, kind, appearance, redraw, clock))

  const camera = new OrthographicCamera(-1, 1, 1, -1, 0.1, 160)
  const cameraScale = Math.max(width, depth) / DEFAULT_WIDTH
  // Look along the same axis that determines the physical result. Screen-up
  // is -Z even at the poles, so lifting a die never changes the pointer offset.
  camera.up.set(0, 0, -1)
  camera.position.set(0, 16 * cameraScale, 0)
  camera.lookAt(0, 0, 0)
  scene.add(new HemisphereLight(0xf5f9ff, 0x485873, 2))
  const key = new DirectionalLight(0xffe4c1, 2.1)
  key.position.set(-width * 0.3, Math.max(width, depth), depth * 0.26)
  key.castShadow = true
  key.shadow.mapSize.set(1024, 1024)
  key.shadow.camera.left = -width / 2 - 2
  key.shadow.camera.right = width / 2 + 2
  key.shadow.camera.top = depth / 2 + 2
  key.shadow.camera.bottom = -depth / 2 - 2
  key.shadow.camera.far = Math.max(width, depth) * 2.5
  key.shadow.normalBias = 0.035
  key.shadow.camera.updateProjectionMatrix()
  scene.add(key)
  const fill = new DirectionalLight(0x86baff, 1)
  fill.position.set(4, 3, -6)
  scene.add(fill)

  // The floor contributes only soft contact shadows; the underlying VTT stays visible.
  const floorGeometry = new PlaneGeometry(width + 3, depth + 3)
  const floorMaterial = new ShadowMaterial({ opacity: 0.24, depthWrite: false })
  const floor = new Mesh(floorGeometry, floorMaterial)
  floor.rotation.x = -Math.PI / 2
  floor.position.y = -0.01
  floor.receiveShadow = true
  scene.add(floor)

  let disposed = false
  function redraw() {
    if (disposed) return
    clock.advance()
    renderer.render(scene, camera)
  }
  const thormund = createThormund(scene, camera, redraw)
  let parked: readonly TrayPiece[] = []
  let grab: TrayGrab | undefined
  const orientations = new Map<string, DieQuaternion>()
  let hand: {
    id: string; revision: number; grip: ReturnType<typeof createPhysicalGrip>
    pieces: TrayVisualPose[]; others: TrayVisualPose[]; appearances: Record<string, NativeDiceAppearance>
    last: number; frame: number
    flight?: { flick: SharedDieFlick; initial: HandBody[]; start: number; speed: number; elapsed: number }
  } | undefined
  let transition: ReturnType<typeof joinThrow> | undefined

  function stopFollow() {
    if (hand) cancelAnimationFrame(hand.frame)
    hand = undefined
    transition = undefined
  }

  // All input, effects and physics use the inner tray. Only the camera and
  // backing buffer extend beyond it for lifted dice, pairs and shadows.
  let halfX = width / 2
  let halfZ = depth / 2
  function project(position: Vec3) {
    return { x: 0.5 + position[0] / (2 * halfX), y: 0.5 + position[2] / (2 * halfZ) }
  }

  /** Normalized canvas coordinates, top left origin, with the requested table height. */
  function atScreen(x: number, y: number, elevation: number): Vec3 {
    return [(x * 2 - 1) * halfX, elevation, (y * 2 - 1) * halfZ]
  }

  function bounds(_aimed: boolean) {
    return {
      width: Math.max(8.12, Math.min(64, halfX * 2)),
      depth: Math.max(8.12, Math.min(64, halfZ * 2)),
    }
  }

  function drawParked() {
    const poses: TrayVisualPose[] = []
    const appearances: Record<string, NativeDiceAppearance> = {}
    const radius = 0.73
    for (const die of parked) {
      if (![2, 3, 4, 6, 8, 10, 12, 20, 100].includes(die.sides)) continue
      if (die.face !== null && (die.face < 1 || die.face > die.sides)) continue
      const held = grab?.id === die.id && grab.revision === die.revision ? grab : undefined
      const point = held?.position ?? die.position
      const pair = die.sides === 100
      const scale = radius * (pair ? 0.68 : 1) * (held ? 1.24 : 1) * (die.face === null ? 1.18 : 1)
      const add = (kind: DieKind, value: number | null, offset: number) => {
        const id = die.id + ':' + kind
        const key = kind + ':' + String(value)
        let rotation = orientations.get(key)
        if (!rotation) {
          const geometry = createDieGeometry(kind)
          // Present the denomination before a throw. No pending outcome enters the renderer.
          rotation = value === null ? previewOrientation(geometry, pair ? 0 : die.sides) : orientationForValue(geometry, value)
          orientations.set(key, rotation)
        }
        // Invert the orthographic projection at the miniature's center height.
        const [x, y, z] = atScreen(point.x, 1 - point.y, scale * (held ? 2.1 : 0.8))
        poses.push({ id, kind, value, scale, position: [x + offset, y, z], quaternion: rotation })
        appearances[id] = die.appearance ?? nativeAppearance(undefined, die.finish)
      }
      if (pair) {
        add('d100', die.face === null ? null : Math.floor((die.face % 100) / 10) * 10, -scale)
        add('d10ones', die.face === null ? null : die.face % 10, scale)
      } else add(('d' + String(die.sides)) as DieKind, die.face, 0)
    }
    registry.render(poses, appearances, media)
    return { poses, appearances }
  }

  function drawHand(now: number) {
    if (!hand || disposed) return
    const { flight, grip, others, appearances } = hand
    if (flight) {
      flight.elapsed = grip.fly((now - flight.start) * flight.speed / 1000)
    } else if (grab) {
      grip.pull(atScreen(grab.position.x, 1 - grab.position.y, 1.65), (now - hand.last) / 1000)
    }
    hand.last = now
    const states = grip.snapshot()
    hand.pieces = hand.pieces.map((pose, i) => {
      const body = states[i]
      return body ? { ...pose, scale: 1, position: body.position, quaternion: body.quaternion } : pose
    })
    registry.render([...others, ...hand.pieces], appearances, media)
    redraw()
    if (!flight || flight.elapsed < 0.5) hand.frame = requestAnimationFrame(drawHand)
  }

  function startGrip(lifted: TrayGrab, ids: readonly string[]) {
    stopFollow()
    grab = undefined
    const { poses, appearances } = drawParked()
    const pieces = ids.flatMap(id => poses.filter(pose => pose.id.startsWith(id + ':')))
    if (!pieces.length) return
    const grip = createPhysicalGrip(pieces, bounds(true))
    grab = lifted
    hand = { id: lifted.id, revision: lifted.revision, grip, pieces, appearances,
      others: poses.filter(pose => !pieces.includes(pose)), last: performance.now(), frame: 0 }
    drawHand(hand.last)
  }

  function release(lifted: TrayGrab, flick: SharedDieFlick, force: number, speed: number) {
    if (!hand || hand.id !== lifted.id || hand.revision !== lifted.revision) return
    cancelAnimationFrame(hand.frame)
    const start = performance.now()
    hand.grip.pull(atScreen(lifted.position.x, 1 - lifted.position.y, 1.65), (start - hand.last) / 1000)
    hand.flight = { flick, initial: hand.grip.release(flick.direction, force), start, speed, elapsed: 0 }
    drawHand(start)
  }

  let lastWidth = canvas.clientWidth || canvas.width
  let lastHeight = canvas.clientHeight || canvas.height
  let zoom = 1
  function resize(viewWidth: number, viewHeight: number, requestedZoom = zoom): void {
    if (disposed || !validSize(viewWidth, 0) || !validSize(viewHeight, 0)) return
    lastWidth = viewWidth
    lastHeight = viewHeight
    const { halfWidth, halfHeight } = trayCameraFrame(width, depth, viewWidth / viewHeight)
    zoom = requestedZoom
    halfX = halfWidth / zoom
    halfZ = halfHeight / zoom
    const pixelsPerUnit = viewWidth / (2 * halfX)
    const bleed = options?.overscan ? Math.ceil(2 * pixelsPerUnit) : 0
    if (options?.overscan) canvas.style.setProperty('--tray-bleed', String(bleed) + 'px')
    const fullWidth = viewWidth + 2 * bleed
    const fullHeight = viewHeight + 2 * bleed
    const drawScale = drawScaleFor(media.quality, canvas.ownerDocument.defaultView?.devicePixelRatio ?? 1, fullWidth, fullHeight)
    renderer.setSize(Math.max(1, Math.round(fullWidth * drawScale)), Math.max(1, Math.round(fullHeight * drawScale)), false)
    camera.right = halfX + bleed / pixelsPerUnit
    camera.left = -camera.right
    camera.top = halfZ + bleed / pixelsPerUnit
    camera.bottom = -camera.top
    camera.updateProjectionMatrix()
    floor.scale.set(2 * camera.right / (width + 3), (camera.top - camera.bottom) * 1.2 / (depth + 3), 1)
    const limits = bounds(false)
    key.shadow.camera.left = -limits.width / 2 - 2
    key.shadow.camera.right = limits.width / 2 + 2
    key.shadow.camera.top = limits.depth / 2 + 2
    key.shadow.camera.bottom = -limits.depth / 2 - 2
    key.shadow.camera.updateProjectionMatrix()
    if (parked.length && !hand) drawParked()
    redraw()
  }

  resize(lastWidth, lastHeight)
  return {
    project,
    atScreen,
    bounds,
    release,
    beginThrow(kinds, localFlick) {
      const flight = hand?.flight
      if (hand && flight && localFlick &&
        flight.flick.direction.x === localFlick.direction.x && flight.flick.direction.y === localFlick.direction.y &&
        flight.initial.length === kinds.length && flight.initial.every((piece, i) => piece.kind === kinds[i])) {
        parked = []
        return { hand: flight.initial, elapsed() {
          if (hand?.flight === flight) cancelAnimationFrame(hand.frame)
          return flight.elapsed
        } }
      }
      this.clear()
      return undefined
    },
    setMedia(next) {
      if (disposed) return
      const qualityChanged = next.quality !== media.quality
      media = next
      lighting.select(next.quality === 'economy' ? 'studio' : next.environment)
      const size = qualityLevels[next.quality].shadowSize
      if (key.shadow.map && (!next.shadows || size !== key.shadow.mapSize.x)) {
        key.shadow.map.dispose()
        key.shadow.map = null
      }
      key.shadow.mapSize.set(size, size)
      key.castShadow = floor.visible = renderer.shadowMap.enabled = next.shadows
      if (next.thormund) thormund.prepare()
      else thormund.stop()
      if (qualityChanged) resize(lastWidth, lastHeight)
      else {
        if (parked.length && !hand) drawParked()
        redraw()
      }
    },
    flyby(position) {
      if (media.thormund) thormund.play(position)
    },
    park(dice, lifted) {
      if (disposed) return
      if (hand?.flight && lifted?.flick === hand.flight.flick) return
      parked = dice
      if (lifted?.throwIds && dice.some(die => die.id === lifted.id && die.revision === lifted.revision)) {
        if (hand && hand.id === lifted.id && hand.revision === lifted.revision && !hand.flight) grab = lifted
        else startGrip(lifted, lifted.throwIds)
        return
      }
      stopFollow()
      grab = lifted
      drawParked()
      redraw()
    },
    render(poses, appearances) {
      if (disposed) return
      parked = []
      if (hand?.flight) {
        const previous = hand.pieces
        stopFollow()
        transition = joinThrow(previous, poses)
      }
      const blended = transition?.(poses)
      if (!blended) transition = undefined
      registry.render(blended ?? poses, appearances, media)
      redraw()
    },
    resize,
    clear() {
      if (disposed) return
      stopFollow()
      thormund.stop()
      parked = []
      registry.clear()
      renderer.clear()
    },
    dispose() {
      if (disposed) return
      stopFollow()
      disposed = true
      registry.clear()
      clock.dispose()
      floorGeometry.dispose()
      floorMaterial.dispose()
      key.shadow.dispose()
      thormund.dispose()
      lighting.dispose()
      scene.clear()
      renderer.dispose()
      if (options?.overscan) canvas.style.setProperty('--tray-bleed', originalBleed)
      if (canvas.style.pointerEvents === 'none') canvas.style.pointerEvents = originalPointerEvents
    }
  }
}
