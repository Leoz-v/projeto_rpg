import { installDiceStudioLighting } from './studio-lighting'
import { defaultMedia, type DiceMedia } from './media'
import { createThormund } from './thormund'
import {
  DirectionalLight, Group, HemisphereLight, Mesh, OrthographicCamera, PCFShadowMap,
  PlaneGeometry, Scene, ShadowMaterial, Vector3, WebGLRenderer
} from 'three'
import type { DieKind, DieQuaternion, Vec3 } from './geometry'
import { createDieGeometry, orientationForValue } from './geometry'
import type { SharedDie } from '../../../../shared/protocol'
import { nativeAppearance } from './native-appearance'
import { createNativeDiceVisual, nativeDiceAppearanceKey, type NativeDiceAppearance } from './preview'

export interface TrayVisualPose {
  readonly id: string
  readonly kind: DieKind
  /** Authoritative display metadata; the render transform uses the supplied pose. */
  readonly value: number
  readonly position: Vec3
  readonly quaternion: DieQuaternion
  readonly scale?: number
}

export interface NativeDiceTrayOptions {
  readonly width?: number
  readonly depth?: number
}

export interface NativeDiceTrayRenderer {
  setMedia(media: DiceMedia): void
  flyby(position: Vec3): void
  park(dice: readonly SharedDie[]): void
  project(position: Vec3): { x: number; y: number }
  render(poses: readonly TrayVisualPose[], appearances?: Readonly<Record<string, NativeDiceAppearance>>, media?: DiceMedia): void
  resize(width: number, height: number): void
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
const TILT_Y = 13
const TILT_Z = 7

function validSize(size: number | undefined, fallback: number): number {
  return size !== undefined && Number.isFinite(size) && size > 0 ? size : fallback
}

export function trayCameraFrame(width: number, depth: number, aspect: number): { halfWidth: number; halfHeight: number } {
  const safeAspect = validSize(aspect, 1)
  const horizontal = validSize(width, DEFAULT_WIDTH) / 2 + 1.15
  const depthProjection = TILT_Y / Math.hypot(TILT_Y, TILT_Z)
  const vertical = validSize(depth, DEFAULT_DEPTH) / 2 * depthProjection + 1.65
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

export function createNativeDiceTrayRenderer(canvas: HTMLCanvasElement, options?: NativeDiceTrayOptions): NativeDiceTrayRenderer {
  const width = validSize(options?.width, DEFAULT_WIDTH)
  const depth = validSize(options?.depth, DEFAULT_DEPTH)
  const renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true })
  const originalPointerEvents = canvas.style.pointerEvents
  canvas.style.pointerEvents = 'none'
  renderer.setClearColor(0x000000, 0)
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = PCFShadowMap
  const scene = new Scene()
  let media = defaultMedia
  const lighting = installDiceStudioLighting(renderer, scene, redraw)
  const dice = new Group()
  scene.add(dice)
  const registry = createTrayVisualRegistry(dice, (kind, appearance) => createNativeDiceVisual(canvas.ownerDocument, kind, appearance, redraw))

  const camera = new OrthographicCamera(-1, 1, 1, -1, 0.1, 160)
  const cameraScale = Math.max(width, depth) / DEFAULT_WIDTH
  camera.position.set(0, TILT_Y * cameraScale, TILT_Z * cameraScale)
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
    if (!disposed) renderer.render(scene, camera)
  }
  const thormund = createThormund(scene, camera, redraw)
  let parked: readonly SharedDie[] = []
  const orientations = new Map<string, DieQuaternion>()

  function project(position: Vec3) {
    const point = new Vector3(...position).project(camera)
    return { x: (1 + point.x) / 2, y: (1 - point.y) / 2 }
  }

  function drawParked() {
    const poses: TrayVisualPose[] = []
    const appearances: Record<string, NativeDiceAppearance> = {}
    const radius = Math.min(camera.right * 0.073, camera.top * 0.112)
    for (const die of parked) {
      if (die.face === null || die.face < 1 || die.face > die.sides) continue
      const pair = die.sides === 100
      const scale = pair ? radius * 0.68 : radius
      const add = (kind: DieKind, value: number, offset: number) => {
        const id = die.id + ':' + kind
        const key = kind + ':' + String(value)
        let rotation = orientations.get(key)
        if (!rotation) {
          rotation = orientationForValue(createDieGeometry(kind), value)
          orientations.set(key, rotation)
        }
        // Invert the orthographic projection at the miniature's center height.
        const x = (die.position.x * 2 - 1) * camera.right + offset
        const elevation = scale * 0.8
        const z = (elevation * TILT_Z - (die.position.y * 2 - 1) * camera.top * Math.hypot(TILT_Y, TILT_Z)) / TILT_Y
        poses.push({ id, kind, value, scale, position: [x, elevation, z], quaternion: rotation })
        appearances[id] = nativeAppearance(undefined, die.finish)
      }
      if (pair) {
        add('d100', Math.floor((die.face % 100) / 10) * 10, -scale)
        add('d10ones', die.face % 10, scale)
      } else add(('d' + String(die.sides)) as DieKind, die.face, 0)
    }
    registry.render(poses, appearances, media)
  }

  function resize(viewWidth: number, viewHeight: number): void {
    if (disposed || !validSize(viewWidth, 0) || !validSize(viewHeight, 0)) return
    const ratio = Math.min(2, canvas.ownerDocument.defaultView?.devicePixelRatio ?? 1)
    const drawScale = Math.min(ratio, 2048 / Math.max(viewWidth, viewHeight))
    renderer.setSize(Math.max(1, Math.floor(viewWidth * drawScale)), Math.max(1, Math.floor(viewHeight * drawScale)), false)
    const { halfWidth, halfHeight } = trayCameraFrame(width, depth, viewWidth / viewHeight)
    camera.left = -halfWidth
    camera.right = halfWidth
    camera.bottom = -halfHeight
    camera.top = halfHeight
    camera.updateProjectionMatrix()
    if (parked.length) drawParked()
    renderer.render(scene, camera)
  }

  resize(canvas.clientWidth || canvas.width, canvas.clientHeight || canvas.height)
  return {
    project,
    setMedia(next) {
      if (disposed) return
      media = next
      lighting.select(next.environment)
      if (next.thormund) thormund.prepare()
      else thormund.stop()
      if (parked.length) drawParked()
      redraw()
    },
    flyby(position) {
      if (media.thormund) thormund.play(position)
    },
    park(dice) {
      if (disposed) return
      parked = dice
      drawParked()
      renderer.render(scene, camera)
    },
    render(poses, appearances) {
      if (disposed) return
      parked = []
      registry.render(poses, appearances, media)
      renderer.render(scene, camera)
    },
    resize,
    clear() {
      if (disposed) return
      thormund.stop()
      parked = []
      registry.clear()
      renderer.clear()
    },
    dispose() {
      if (disposed) return
      disposed = true
      registry.clear()
      floorGeometry.dispose()
      floorMaterial.dispose()
      key.shadow.dispose()
      thormund.dispose()
      lighting.dispose()
      scene.clear()
      renderer.dispose()
      if (canvas.style.pointerEvents === 'none') canvas.style.pointerEvents = originalPointerEvents
    }
  }
}
