import { installDiceStudioLighting } from './studio-lighting'
import { defaultMedia, type DiceMedia } from './media'
import { installSurfaceArt } from './surface-art'
import { drawFaceImage, faceSlot, type FaceArt, type FaceMark } from './face-art'
import {
  BufferAttribute, BufferGeometry, CanvasTexture, Color, DirectionalLight, EdgesGeometry,
  Group, HemisphereLight, LineBasicMaterial, LineSegments, Mesh, MeshBasicMaterial, MeshPhysicalMaterial,
  OrthographicCamera, Quaternion, Scene, SRGBColorSpace, Vector3, WebGLRenderer
} from 'three'
import { bevelDie, createDieGeometry, orientationForValue, type DieGeometry, type DieKind, type DieQuaternion } from './geometry'
import { createDieMesh, type DieMesh } from './mesh'
import { makeFinishPixels, NATIVE_SURFACES, type NativeDiceMaterial, type NativeDiceTexture } from './materials'

export interface NativeDiceAppearance {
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
}

export interface NativeDicePreview {
  show(kind: DieKind, value: number, appearance?: NativeDiceAppearance): void
  resize(width: number, height: number): void
  setPose(quaternion: DieQuaternion): void
  dispose(): void
}

const defaults = { bodyColor: '#214677', labelColor: '#fff3d6', edgeColor: '#83aed2' }
const ART_SIZE = 256
const FACE_LABEL_LIMIT = 24
const CUSTOM_FACE_COUNTS: Partial<Record<DieKind, number>> = { d4: 4, d6: 6, d8: 8, d10: 10, d12: 12, d20: 20 }
type ResolvedAppearance = typeof defaults & {
  media: DiceMedia
  outlineColor: string
  material: NativeDiceMaterial
  texture: NativeDiceTexture
  faceLabels: readonly string[] | undefined
  faces: FaceArt | undefined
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
    bodyColor: color(appearance?.bodyColor, defaults.bodyColor),
    labelColor: color(appearance?.labelColor, defaults.labelColor),
    edgeColor: appearance?.edgeColor === '' ? '' : color(appearance?.edgeColor, defaults.edgeColor),
    outlineColor: color(appearance?.outlineColor, ''),
    material: appearance?.material && Object.hasOwn(NATIVE_SURFACES, appearance.material) ? appearance.material : 'plastic',
    texture: appearance?.texture === 'marble' || appearance?.texture === 'paper' || appearance?.texture === 'cloudy' ? appearance.texture : 'none',
    faceLabels: safeFaceLabels(kind, appearance?.faceLabels),
    faces: appearance?.faces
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

function makeModel(document: Document, geometry: DieGeometry, appearance: ResolvedAppearance, key: string, redraw: () => void): NativeDiceVisual {
  const data = createDieMesh(bevelDie(geometry))
  const labels = previewFaceLabels(geometry, data, appearance.faceLabels, appearance.faces)
  const buffer = createDiceBufferGeometry(data)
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
  const disposeArt = installSurfaceArt(geometry, appearance, surface, surfaceMap, labelMaps, redraw)
  const labelMaterials = labelMaps.map((map) => {
    // The text stays opaque on the visible glass facet, rather than being refracted.
    return map ? new MeshBasicMaterial({
      map, transparent: true, depthWrite: false, alphaTest: 0.08,
      polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1,
      toneMapped: false
    }) : hiddenLabel
  })
  const group = new Group()
  const body = new Mesh(buffer, surface)
  body.castShadow = appearance.material !== 'glass'
  body.receiveShadow = true
  group.add(body)
  const lettering = new Mesh(buffer, labelMaterials)
  lettering.renderOrder = 1
  group.add(lettering)
  const edgesGeometry = appearance.edgeColor ? new EdgesGeometry(buffer, 4) : null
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
const artIds = new WeakMap<FaceArt, number>()
let nextArtId = 1
function resolvedAppearanceKey(kind: DieKind, appearance: ResolvedAppearance): string {
  const faces = appearance.faces
  if (faces && !artIds.has(faces)) artIds.set(faces, nextArtId++)
  return JSON.stringify([kind, appearance.bodyColor, appearance.labelColor, appearance.edgeColor, appearance.outlineColor, appearance.material, appearance.texture, appearance.faceLabels ?? null,
    appearance.media.pattern, appearance.media.pips, appearance.media.coin, faces ? artIds.get(faces) : null])
}

export function nativeDiceAppearanceKey(kind: DieKind, appearance?: NativeDiceAppearance): string {
  return resolvedAppearanceKey(kind, resolveAppearance(kind, appearance))
}

/** Owns its geometry, materials and canvas textures. Clones borrow those resources until dispose. */
export function createNativeDiceVisual(document: Document, kind: DieKind, appearance?: NativeDiceAppearance, redraw = () => {}): NativeDiceVisual {
  const resolved = resolveAppearance(kind, appearance)
  return makeModel(document, createDieGeometry(kind), resolved, resolvedAppearanceKey(kind, resolved), redraw)
}

export function createNativeDicePreview(canvas: HTMLCanvasElement): NativeDicePreview {
  const renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true })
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
  let disposed = false

  function render(): void {
    renderer.render(scene, camera)
  }

  function resize(width: number, height: number): void {
    if (disposed || !Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) return
    const ratio = Math.min(2, canvas.ownerDocument.defaultView?.devicePixelRatio ?? 1)
    const drawScale = Math.min(ratio, 2048 / Math.max(width, height))
    renderer.setSize(Math.max(1, Math.floor(width * drawScale)), Math.max(1, Math.floor(height * drawScale)), false)
    const aspect = width / height
    camera.right = 1.17 * Math.max(1, aspect)
    camera.left = -camera.right
    camera.top = 1.17 * Math.max(1, 1 / aspect)
    camera.bottom = -camera.top
    camera.updateProjectionMatrix()
    render()
  }

  resize(canvas.clientWidth || canvas.width, canvas.clientHeight || canvas.height)
  return {
    show(kind, value, appearance) {
      if (disposed) return
      const resolved = resolveAppearance(kind, appearance)
      lighting.select(resolved.media.environment)
      const key = resolvedAppearanceKey(kind, resolved)
      const geometry = model?.geometry.kind === kind ? model.geometry : createDieGeometry(kind)
      const pose = previewOrientation(geometry, value)
      if (model?.key !== key) {
        const next = makeModel(canvas.ownerDocument, geometry, resolved, key, render)
        if (model) {
          scene.remove(model.group)
          model.dispose()
        }
        model = next
        scene.add(model.group)
      }
      model.group.quaternion.set(...pose)
      render()
    },
    resize,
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
      model = null
      lighting.dispose()
      scene.clear()
      renderer.dispose()
    }
  }
}
