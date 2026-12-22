import { installDiceStudioLighting } from './studio-lighting'
import { createDiceWebGLRenderer } from './webgl-renderer'
import { defaultFinish, defaultMedia, drawScaleFor, type DiceMedia, type DieFinish } from './media'
import { createSurfaceClock, type SurfaceClock } from './surface-motion'
import { installSurfaceArt } from './surface-art'
import { drawFaceImage, faceSlot, type FaceArt, type FaceMark } from './face-art'
import { customBody, cutGeometry, type DieModel } from './die-model'
import {
  BufferAttribute, BufferGeometry, CanvasTexture, Color, DirectionalLight, EdgesGeometry,
  Group, HemisphereLight, LineBasicMaterial, LineSegments, Mesh, MeshBasicMaterial, MeshPhysicalMaterial,
  OrthographicCamera, Quaternion, Scene, SRGBColorSpace, Vector3
} from 'three'
import { createDieGeometry, orientationForValue, type DieGeometry, type DieKind, type DieQuaternion } from './geometry'
import { createDieMesh, type DieMesh } from './mesh'
import { makeFinishPixels, NATIVE_SURFACES, type NativeDiceMaterial, type NativeDiceTexture } from './materials'

export interface NativeDiceAppearance {
  /** Parked dice have no readable face until their first Host throw. */
  readonly blank?: boolean
  readonly media?: DiceMedia
  readonly bodyColor?: string
  readonly labelColor?: string
  /** Empty string explicitly hides the edge accent. */
  readonly edgeColor?: string
  readonly outlineColor?: string
  readonly material?: NativeDiceMaterial
  readonly texture?: NativeDiceTexture
  /** Indexed by physical face value minus one; text never changes die orientation. */
  readonly faceLabels?: readonly string[]
  readonly faces?: FaceArt
  readonly model?: DieModel
  readonly finish?: DieFinish
}

export interface NativeDicePreview {
  show(kind: DieKind, value: number, appearance?: NativeDiceAppearance): void
  resize(width: number, height: number): void
  setPose(quaternion: DieQuaternion): void
  rotate(horizontal: number, vertical: number): void
  resetView(): void
  dispose(): void
}

const defaults = { bodyColor: '#214677', labelColor: '#fff3d6', edgeColor: '#83aed2' }
const ART_SIZE = 256
const FACE_LABEL_LIMIT = 24
const CUSTOM_FACE_COUNTS: Partial<Record<DieKind, number>> = { d4: 4, d6: 6, d8: 8, d10: 10, d12: 12, d20: 20 }
type ResolvedAppearance = typeof defaults & {
  blank: boolean
  media: DiceMedia
  outlineColor: string
  material: NativeDiceMaterial
  texture: NativeDiceTexture
  faceLabels: readonly string[] | undefined
  faces: FaceArt | undefined
  model: DieModel | undefined
  finish: DieFinish
}
const Y = new Vector3(0, 1, 0)
const CAMERA = new Vector3(0, 5.3, 2.6)

export interface PreviewLabel {
  readonly mark?: FaceMark
  readonly text: string
  readonly u: number
  readonly v: number
  /** Clockwise from upright in texture pixel space. */
  readonly angle: number
}

export function createDiceBufferGeometry(mesh: DieMesh): BufferGeometry {
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new BufferAttribute(mesh.positions, 3))
  geometry.setAttribute('normal', new BufferAttribute(mesh.normals, 3))
  geometry.setAttribute('uv', new BufferAttribute(mesh.uvs, 2))
  geometry.setIndex(new BufferAttribute(mesh.indices, 1))
  for (const { start, count, materialIndex } of mesh.groups) geometry.addGroup(start, count, materialIndex)
  geometry.computeBoundingSphere()
  return geometry
}

function safeFaceLabels(kind: DieKind, labels: readonly string[] | undefined): readonly string[] | undefined {
  const candidate: unknown = labels
  if (!labels || !Array.isArray(candidate) || candidate.length !== CUSTOM_FACE_COUNTS[kind]) return undefined
  for (const label of labels) {
    if (typeof label !== 'string' || label.length > FACE_LABEL_LIMIT || !/\S/u.test(label) || /[\p{Cc}\p{Zl}\p{Zp}]/u.test(label)) return undefined
  }
  return labels
}

export function previewFaceLabels(
  geometry: DieGeometry,
  mesh: DieMesh,
  faceLabels?: readonly string[],
  faces?: FaceArt
): readonly (readonly PreviewLabel[])[] {
  const custom = safeFaceLabels(geometry.kind, faceLabels)
  function labelFor(value: number) {
    const text = custom?.[value - 1] ?? (geometry.kind === 'd100' ? String(value).padStart(2, '0') : String(value))
    const mark = faces?.[faceSlot(geometry.kind, value)]
    return mark ? { text, mark } : { text }
  }
  // A tetrahedron vertex is named by the base face that does not contain it.
  const tipValues = geometry.kind === 'd4' ? geometry.vertices.map((_, vertex) =>
    geometry.faces.find((face) => !face.indices.includes(vertex))?.value
  ) : []
  let first = 0
  return geometry.faces.map((face) => {
    const corners = face.indices.map((vertex, corner) => {
      const offset = (first + corner) * 2
      const u = mesh.uvs[offset]
      const v = mesh.uvs[offset + 1]
      if (u === undefined || v === undefined) throw new RangeError('Dice mesh face has no UV coordinate')
      return { u, v, vertex }
    })
    first += corners.length
    if (face.value === null) return []
    const u = corners.reduce((sum, corner) => sum + corner.u, 0) / corners.length
    const v = corners.reduce((sum, corner) => sum + corner.v, 0) / corners.length
    if (geometry.kind !== 'd4') {
      return [{ ...labelFor(face.value), u, v, angle: 0 }]
    }
    return corners.map((corner) => {
      const tip = tipValues[corner.vertex]
      if (tip === undefined || tip === null) throw new RangeError('Missing d4 tip label')
      return {
        ...labelFor(tip),
        u: u + 0.61 * (corner.u - u),
        v: v + 0.61 * (corner.v - v),
        angle: Math.atan2(corner.u - u, corner.v - v)
      }
    })
  })
}

/** Align the supplied result, then rotate only around the already-vertical axis for readability. */
export function previewOrientation(geometry: DieGeometry, value: number): DieQuaternion {
  const pose = new Quaternion(...orientationForValue(geometry, value))
  const face = geometry.faces.find((candidate) => candidate.value === value)
  if (!face) return pose.toArray()
  let yaw = 0
  if (geometry.kind === 'd4') {
    // Present one of the three sides containing the authoritative upward tip.
    const tip = geometry.vertices.findIndex((_, index) => !face.indices.includes(index))
    const side = geometry.faces.find((candidate) => candidate.indices.includes(tip))
    if (side) {
      const normal = new Vector3(...side.normal).applyQuaternion(pose)
      yaw = -Math.atan2(normal.x, normal.z)
    }
  } else {
    // Mesh UV-up = normal cross the first edge. Point that vector away from the camera.
    const [i, j] = face.indices
    const origin = i === undefined ? undefined : geometry.vertices[i]
    const next = j === undefined ? undefined : geometry.vertices[j]
    if (origin && next) {
      const edge = new Vector3(...next).sub(new Vector3(...origin))
      const uvUp = new Vector3(...face.normal).cross(edge).applyQuaternion(pose)
      yaw = Math.atan2(uvUp.x, -uvUp.z)
    }
  }
  return pose.premultiply(new Quaternion().setFromAxisAngle(Y, yaw)).toArray()
}

function color(value: string | undefined, fallback: string): string {
  return value && /^#[0-9a-f]{6}$/i.test(value) ? value.toLowerCase() : fallback
}

function resolveAppearance(kind: DieKind, appearance: NativeDiceAppearance | undefined): ResolvedAppearance {
  return {
    media: appearance?.media ?? defaultMedia,
    blank: appearance?.blank === true,
    bodyColor: color(appearance?.bodyColor, defaults.bodyColor),
    labelColor: color(appearance?.labelColor, defaults.labelColor),
    edgeColor: appearance?.edgeColor === '' ? '' : color(appearance?.edgeColor, defaults.edgeColor),
    outlineColor: color(appearance?.outlineColor, ''),
    material: appearance?.material && Object.hasOwn(NATIVE_SURFACES, appearance.material) ? appearance.material : 'plastic',
    texture: appearance?.texture === 'marble' || appearance?.texture === 'paper' || appearance?.texture === 'cloudy' ? appearance.texture : 'none',
    faceLabels: safeFaceLabels(kind, appearance?.faceLabels),
    faces: appearance?.faces,
    model: appearance?.model,
    finish: appearance?.finish ?? defaultFinish
  }
}

function canvasTexture(canvas: HTMLCanvasElement): CanvasTexture {
  const texture = new CanvasTexture(canvas)
  texture.colorSpace = SRGBColorSpace
  texture.anisotropy = 4
  return texture
}

function makeSurfaceTexture(document: Document, appearance: ResolvedAppearance): CanvasTexture | null {
  const canvas = document.createElement('canvas')
  canvas.width = ART_SIZE
  canvas.height = ART_SIZE
  const context = canvas.getContext('2d')
  if (!context) return null
  const image = context.createImageData(ART_SIZE, ART_SIZE)
  image.data.set(makeFinishPixels(ART_SIZE, appearance.bodyColor, appearance.material, appearance.texture))
  context.putImageData(image, 0, 0)
  return canvasTexture(canvas)
}

function makeLabelTexture(document: Document, labels: readonly PreviewLabel[], kind: DieKind, appearance: ResolvedAppearance): CanvasTexture | null {
  const canvas = document.createElement('canvas')
  canvas.width = ART_SIZE
  canvas.height = ART_SIZE
  const context = canvas.getContext('2d')
  if (!context) return null
  const size = kind === 'd4' ? 43 : kind === 'd100' || kind === 'd10' || kind === 'd10ones' ? 84 : 111
  context.font = 'bold ' + String(size) + 'px Georgia, serif'
  context.textAlign = 'center'
  context.textBaseline = 'middle'
  context.fillStyle = appearance.labelColor
  context.strokeStyle = appearance.outlineColor || appearance.labelColor
  context.lineJoin = 'round'
  context.lineWidth = Math.max(2, size * 0.085)
  context.shadowColor = '#031928'
  context.shadowBlur = 3
  context.shadowOffsetY = 2
  for (const { text, u, v, angle, mark } of labels) {
    context.save()
    context.translate(u * ART_SIZE, (1 - v) * ART_SIZE)
    context.rotate(angle)
    context.fillStyle = mark?.color ?? appearance.labelColor
    const tip = kind === 'd4'
    const large = kind === 'd2' || kind === 'd6' || kind === 'd12'
    let numberSize = size
    if (appearance.finish.spectrum && !appearance.faceLabels && !mark?.glyph && !mark?.pixels && !mark?.color) {
      const heart = kind === 'd20' && text === '20'
      numberSize = tip ? 43 : kind === 'd2' ? 49 : kind === 'd6' ? 98 : kind === 'd12' ? 80 : 64
      if (kind === 'd2' || heart) context.translate(0, heart ? 25 : 77)
      if (kind === 'd10' || kind === 'd10ones' || kind === 'd100') context.translate(-21, 10)
      const ink = context.createLinearGradient(-numberSize * 0.38, -numberSize * 0.4, numberSize * 0.38, numberSize * 0.4)
      ink.addColorStop(0, '#73ffde')
      ink.addColorStop(0.45, '#f7f1ff')
      ink.addColorStop(1, '#ff83c9')
      context.fillStyle = ink
      context.font = 'bold ' + String(numberSize) + 'px system-ui, sans-serif'
      context.lineWidth = numberSize * 0.1
      context.strokeStyle = appearance.outlineColor || '#121329'
    }
    if (mark?.glyph || mark?.pixels) {
      const extent = tip ? 22 : large ? 64 : 42
      context.save()
      context.translate(0, tip ? 29 : large ? -33 : -23)
      if (mark.pixels) drawFaceImage(context, mark.pixels, extent)
      else if (mark.glyph) {
        context.font = 'bold ' + String(extent) + 'px system-ui, sans-serif'
        context.lineWidth = extent * 0.07
        if (appearance.outlineColor) context.strokeText(mark.glyph, 0, 0, extent * 1.45)
        context.fillText(mark.glyph, 0, 0, extent * 1.45)
      }
      context.restore()
      numberSize = tip ? 34 : large ? 69 : 53
      context.translate(0, tip ? -1 : large ? 34 : 25)
      context.font = 'bold ' + String(numberSize) + 'px Georgia, serif'
      context.lineWidth = numberSize * 0.085
    }
    const maxWidth = ART_SIZE * (tip ? 0.24 : numberSize !== size && !large ? 0.37 : 0.55)
    if (appearance.outlineColor) context.strokeText(text, 0, 0, maxWidth)
    context.fillText(text, 0, 0, maxWidth)
    // Mark the orientation of the potentially ambiguous single digits.
    if (text === '6' || text === '9') context.fillRect(-numberSize * 0.13, numberSize * 0.4, numberSize * 0.26, 3)
    context.restore()
  }
  return canvasTexture(canvas)
}

export interface NativeDiceVisual {
  readonly group: Group
  readonly geometry: DieGeometry
  readonly key: string
  dispose(): void
}

function makeModel(document: Document, geometry: DieGeometry, appearance: ResolvedAppearance, key: string, redraw: () => void, clock?: SurfaceClock): NativeDiceVisual {
  const data = createDieMesh(cutGeometry(geometry, appearance.model))
  const labels = appearance.blank ? [] : previewFaceLabels(geometry, data, appearance.faceLabels, appearance.faces)
  const buffer = createDiceBufferGeometry(data)
  const shell = typeof appearance.model === 'object' ? customBody(appearance.model) : buffer
  // The single body material draws the whole mesh. Only the original facets
  // need groups for the lettering pass, including the tetrahedron tip labels.
  buffer.groups.length = geometry.faces.length
  const surfaceMap = makeSurfaceTexture(document, appearance)
  const surface = new MeshPhysicalMaterial({
    ...NATIVE_SURFACES[appearance.material],
    map: surfaceMap,
    color: surfaceMap ? 0xffffff : appearance.bodyColor,
    attenuationColor: new Color(appearance.bodyColor).lerp(new Color(0xffffff), 0.54),
    attenuationDistance: 1.7
  })
  const hiddenLabel = new MeshBasicMaterial({ visible: false })
  const labelMaps = labels.map(face => face.length ? makeLabelTexture(document, face, geometry.kind, appearance) : null)
  const disposeArt = installSurfaceArt(geometry, appearance, surface, surfaceMap, labelMaps, redraw, clock)
  const labelMaterials = labelMaps.map((map) => {
    // The text stays opaque on the visible glass facet, rather than being refracted.
    return map ? new MeshBasicMaterial({
      map, transparent: true, depthWrite: false, alphaTest: 0.08,
      polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1,
      toneMapped: false
    }) : hiddenLabel
  })
  const group = new Group()
  const body = new Mesh(shell, surface)
  body.castShadow = surface.transmission < 0.5
  body.receiveShadow = true
  group.add(body)
  const lettering = new Mesh(buffer, labelMaterials)
  lettering.renderOrder = 1
  if (!appearance.blank) group.add(lettering)
  const edgesGeometry = appearance.edgeColor ? new EdgesGeometry(shell, 4) : null
  const edgeMaterial = appearance.edgeColor ? new LineBasicMaterial({
    color: appearance.edgeColor, opacity: 0.28, transparent: true, depthWrite: false
  }) : null
  if (edgesGeometry && edgeMaterial) {
    const edges = new LineSegments(edgesGeometry, edgeMaterial)
    edges.scale.setScalar(1.001)
    group.add(edges)
  }
  return {
    group, geometry, key,
    dispose() {
      disposeArt()
      buffer.dispose()
      if (shell !== buffer) shell.dispose()
      edgesGeometry?.dispose()
      edgeMaterial?.dispose()
      surfaceMap?.dispose()
      surface.dispose()
      for (const material of new Set([...labelMaterials, hiddenLabel])) {
        material.map?.dispose()
        material.dispose()
      }
    }
  }
}

// The editor replaces the face map on every edit. Avoid serializing pixels per frame.
const artIds = new WeakMap<object, number>()
let nextArtId = 1
function artId(art: FaceArt | DieModel | undefined) {
  if (typeof art !== 'object') return art ?? null
  if (!artIds.has(art)) artIds.set(art, nextArtId++)
  return artIds.get(art)
}
function resolvedAppearanceKey(kind: DieKind, appearance: ResolvedAppearance): string {
  return JSON.stringify([kind, appearance.bodyColor, appearance.labelColor, appearance.edgeColor, appearance.outlineColor, appearance.material, appearance.texture, appearance.faceLabels ?? null,
    appearance.media.pattern, appearance.media.pips, appearance.media.coin, appearance.media.quality,
    appearance.media.animateTextures, appearance.finish.coating, appearance.finish.pattern, appearance.finish.motion, appearance.finish.speed,
    appearance.finish.spectrum, appearance.blank,
    artId(appearance.faces), artId(appearance.model)])
}

export function nativeDiceAppearanceKey(kind: DieKind, appearance?: NativeDiceAppearance): string {
  return resolvedAppearanceKey(kind, resolveAppearance(kind, appearance))
}

/** Owns its geometry, materials and canvas textures. Clones borrow those resources until dispose. */
export function createNativeDiceVisual(document: Document, kind: DieKind, appearance?: NativeDiceAppearance, redraw = () => {}, clock?: SurfaceClock): NativeDiceVisual {
  const resolved = resolveAppearance(kind, appearance)
  return makeModel(document, createDieGeometry(kind), resolved, resolvedAppearanceKey(kind, resolved), redraw, clock)
}

export function createNativeDicePreview(canvas: HTMLCanvasElement): NativeDicePreview {
  const renderer = createDiceWebGLRenderer(canvas)
  renderer.setClearColor(0x000000, 0)
  const scene = new Scene()
  const lighting = installDiceStudioLighting(renderer, scene, render)
  const camera = new OrthographicCamera(-1.2, 1.2, 1.2, -1.2, 0.1, 30)
  camera.position.copy(CAMERA)
  camera.lookAt(0, 0, 0)
  scene.add(new HemisphereLight(0xf4f7ff, 0x536280, 2.0))
  const keyLight = new DirectionalLight(0xffe2ba, 2.1)
  keyLight.position.set(-2, 5, 3)
  scene.add(keyLight)
  const fill = new DirectionalLight(0x7bafff, 1.15)
  fill.position.set(3, 2, -3)
  scene.add(fill)
  let model: NativeDiceVisual | null = null
  let selectedValue: number | undefined
  const home = new Quaternion()
  const inspection = new Quaternion()
  const screenUp = new Vector3(0, 1, 0).applyQuaternion(camera.quaternion)
  const screenRight = new Vector3(1, 0, 0).applyQuaternion(camera.quaternion)
  const turn = new Quaternion()
  let disposed = false
  let quality = defaultMedia.quality
  let viewWidth = canvas.clientWidth || canvas.width
  let viewHeight = canvas.clientHeight || canvas.height

  const clock = createSurfaceClock(canvas.ownerDocument, render)
  function render(): void {
    if (disposed) return
    clock.advance()
    renderer.render(scene, camera)
  }

  function resize(width: number, height: number): void {
    if (disposed || !Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) return
    viewWidth = width
    viewHeight = height
    const drawScale = drawScaleFor(quality, canvas.ownerDocument.defaultView?.devicePixelRatio ?? 1, width, height)
    renderer.setSize(Math.max(1, Math.floor(width * drawScale)), Math.max(1, Math.floor(height * drawScale)), false)
    const aspect = width / height
    camera.right = 1.17 * Math.max(1, aspect)
    camera.left = -camera.right
    camera.top = 1.17 * Math.max(1, 1 / aspect)
    camera.bottom = -camera.top
    camera.updateProjectionMatrix()
    render()
  }

  resize(viewWidth, viewHeight)
  return {
    show(kind, value, appearance) {
      if (disposed) return
      const resolved = resolveAppearance(kind, appearance)
      if (quality !== resolved.media.quality) {
        quality = resolved.media.quality
        resize(viewWidth, viewHeight)
      }
      lighting.select(quality === 'economy' ? 'studio' : resolved.media.environment)
      const key = resolvedAppearanceKey(kind, resolved)
      const geometry = model?.geometry.kind === kind ? model.geometry : createDieGeometry(kind)
      if (model?.geometry.kind !== kind || selectedValue !== value) {
        home.set(...previewOrientation(geometry, value))
        selectedValue = value
        inspection.identity()
      }
      if (model?.key !== key) {
        const next = makeModel(canvas.ownerDocument, geometry, resolved, key, render, clock)
        if (model) {
          scene.remove(model.group)
          model.dispose()
        }
        model = next
        scene.add(model.group)
      }
      model.group.quaternion.multiplyQuaternions(inspection, home)
      render()
    },
    resize,
    rotate(horizontal, vertical) {
      if (!model || disposed || !Number.isFinite(horizontal) || !Number.isFinite(vertical)) return
      inspection.premultiply(turn.setFromAxisAngle(screenUp, horizontal))
      inspection.premultiply(turn.setFromAxisAngle(screenRight, vertical)).normalize()
      model.group.quaternion.multiplyQuaternions(inspection, home)
      render()
    },
    resetView() {
      if (!model || disposed) return
      inspection.identity()
      model.group.quaternion.copy(home)
      render()
    },
    setPose(quaternion) {
      if (!model || disposed) return
      if (!quaternion.every(Number.isFinite) || Math.hypot(...quaternion) < 1e-9) return
      model.group.quaternion.set(...quaternion).normalize()
      render()
    },
    dispose() {
      if (disposed) return
      disposed = true
      model?.dispose()
      clock.dispose()
      model = null
      lighting.dispose()
      scene.clear()
      renderer.dispose()
    }
  }
}
