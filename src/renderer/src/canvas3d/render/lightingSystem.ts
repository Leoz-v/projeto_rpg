/**
 * User-controllable 3D Lighting System for the PixiJS 3D D&D Map Prototype.
 *
 * Manages:
 *  - 5 D&D mood presets (Daylight, Golden Hour, Twilight, Night, Dungeon) + Custom tuning
 *  - Real-time DirectionalLight (azimuth, elevation, color, intensity, shadows)
 *  - Hemisphere ambient sky/ground fill, canvas sky color, and linear distance fog
 *  - Automatic dynamic PointLight sources for placed light-emitting props
 *    (standing_torch, wall_torch, watch_brazier, wall_cresset, lanterns) and
 *    Magma/Lava terrain tiles, with smooth multi-harmonic fire flicker synced to `Anim`.
 */

import type { Container3D } from '@pixi/3d';
import { FlatMaterial, Mesh3D, PointLight, SphereGeometry, SpotLight } from '@pixi/3d';
import { DEFAULT_LIGHT_TINT_PERCENT, MAX_LIGHT_TINT_PERCENT, standaloneLightId, type MapLayer, type MapPropLightSettings, type PropLightOverrides, type ResolvedLightSource } from '../../../../shared/protocol';
import type { SerializedPointLight } from '../map/mapDocument';
import { METERS_PER_FOOT, METERS_PER_HEIGHT_UNIT, TILE_SIZE_METERS } from '../terrain/constants';
import type { Ray3 } from '../terrain/raycast';
import type { TerrainGrid } from '../terrain/terrainGrid';
import type { PlacedAsset, WorldLabAssetEntry } from './assetManager';
import { stablePhase } from './objectAnimator';
import type { SceneManager } from './sceneManager';
import {
  LOCAL_RADIAL_SHADOW_CONE_ANGLE, LOCAL_RADIAL_SHADOW_DIRECTIONS,
  LOCAL_RADIAL_SHADOW_INTENSITY, LOCAL_SHADOW_UPDATE_INTERVAL,
  MAX_LOCAL_LIGHT_SLOTS,
  localConeDirection, nativeSpotHalfAngle, selectLocalShadowSources,
} from './localLightShadows';
import { isWallDecorEntry } from './wallDecoration';

export type LightingPresetId = 'daylight' | 'golden_hour' | 'twilight' | 'night' | 'dungeon' | 'custom';

export interface LightingSettings {
  preset: LightingPresetId;
  sunAzimuthDeg: number;
  sunElevationDeg: number;
  sunIntensity: number;
  sunColor: string;
  ambientIntensity: number;
  skyColor: string;
  groundColor: string;
  backdropColor: string;
  fogEnabled: boolean;
  fogColor: string;
  shadowsEnabled: boolean;
  pointLightsEnabled: boolean;
  pointLightIntensity: number;
  pointLightRangeScale: number;
  lavaGlowEnabled: boolean;
}

export interface PropLightProfile {
  readonly kind: 'torch' | 'wall_torch' | 'brazier' | 'cresset' | 'lantern';
  readonly color: number;
  readonly baseIntensity: number;
  readonly rangeMeters: number;
  readonly radiusMeters: number;
  readonly heightMeters: number;
  readonly forwardOffsetMeters: number;
  readonly flickerAmount: number;
}

export interface LavaLightCluster {
  readonly tileX: number;
  readonly tileZ: number;
  readonly heightUnits: number;
  readonly tileCount: number;
}

export interface CustomPointLight {
  id: string;
  name: string;
  layer: MapLayer;
  tileX: number;
  tileZ: number;
  elevationFeet: number;
  color: string;
  intensity: number;
  brightFeet: number;
  dimFeet: number;
  flicker: boolean;
}

interface ManagedPointLight {
  readonly light: PointLight | SpotLight;
  readonly nativeSpot?: boolean;
  shadowLights?: SpotLight[];
  readonly baseIntensity: number;
  readonly baseRange: number;
  readonly flickerAmount: number;
  readonly phase: number;
  readonly sourceKind: 'prop' | 'lava' | 'custom';
}

export const LIGHTING_PRESETS: Record<Exclude<LightingPresetId, 'custom'>, LightingSettings> = {
  daylight: {
    preset: 'daylight',
    sunAzimuthDeg: 320,
    sunElevationDeg: 48,
    sunIntensity: 2.55,
    sunColor: '#fff5e4',
    ambientIntensity: 0.72,
    skyColor: '#c6ddf5',
    groundColor: '#5c5243',
    backdropColor: '#8ea9c4',
    fogEnabled: true,
    fogColor: '#99b2c9',
    shadowsEnabled: true,
    pointLightsEnabled: true,
    pointLightIntensity: 1.0,
    pointLightRangeScale: 1.0,
    lavaGlowEnabled: true,
  },
  golden_hour: {
    preset: 'golden_hour',
    sunAzimuthDeg: 258,
    sunElevationDeg: 21,
    sunIntensity: 2.35,
    sunColor: '#ffae63',
    ambientIntensity: 0.48,
    skyColor: '#e69b75',
    groundColor: '#3f2c24',
    backdropColor: '#bd7c5c',
    fogEnabled: true,
    fogColor: '#c28567',
    shadowsEnabled: true,
    pointLightsEnabled: true,
    pointLightIntensity: 1.25,
    pointLightRangeScale: 1.05,
    lavaGlowEnabled: true,
  },
  twilight: {
    preset: 'twilight',
    sunAzimuthDeg: 215,
    sunElevationDeg: 24,
    sunIntensity: 1.05,
    sunColor: '#92aef5',
    ambientIntensity: 0.34,
    skyColor: '#4c6591',
    groundColor: '#232633',
    backdropColor: '#29354d',
    fogEnabled: true,
    fogColor: '#2c3952',
    shadowsEnabled: true,
    pointLightsEnabled: true,
    pointLightIntensity: 1.5,
    pointLightRangeScale: 1.1,
    lavaGlowEnabled: true,
  },
  night: {
    preset: 'night',
    sunAzimuthDeg: 38,
    sunElevationDeg: 44,
    sunIntensity: 0.58,
    sunColor: '#7ca2e3',
    ambientIntensity: 0.2,
    skyColor: '#223557',
    groundColor: '#111621',
    backdropColor: '#0e1524',
    fogEnabled: true,
    fogColor: '#121b2e',
    shadowsEnabled: true,
    pointLightsEnabled: true,
    pointLightIntensity: 1.8,
    pointLightRangeScale: 1.2,
    lavaGlowEnabled: true,
  },
  dungeon: {
    preset: 'dungeon',
    sunAzimuthDeg: 315,
    sunElevationDeg: 62,
    sunIntensity: 0,
    sunColor: '#ffffff',
    // Restrained presentation fill for dark caves: no celestial light.
    // Preserve upper/lower contrast without washing out locally cast shadows.
    ambientIntensity: 0.12,
    skyColor: '#72777b',
    groundColor: '#211d19',
    backdropColor: '#100e0d',
    fogEnabled: true,
    fogColor: '#100e0d',
    shadowsEnabled: false,
    pointLightsEnabled: true,
    pointLightIntensity: 1.9,
    pointLightRangeScale: 1.25,
    lavaGlowEnabled: true,
  },
};

export const LIGHTING_PRESET_ORDER: readonly Exclude<LightingPresetId, 'custom'>[] = [
  'daylight',
  'golden_hour',
  'twilight',
  'night',
  'dungeon',
];

export const LIGHTING_PRESET_LABELS: Record<LightingPresetId, string> = {
  daylight: 'Dia',
  golden_hour: 'Entardecer',
  twilight: 'Crepúsculo',
  night: 'Noite',
  dungeon: 'Masmorra',
  custom: 'Personalizada',
};

export function createDefaultLightingSettings(
  preset: Exclude<LightingPresetId, 'custom'> = 'daylight'
): LightingSettings {
  return { ...LIGHTING_PRESETS[preset] };
}

export function hexStringToNumber(hex: string, fallback = 0xffffff): number {
  const clean = hex.trim().replace(/^#/, '');
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return fallback;
  return parseInt(clean, 16);
}

/**
 * Intersects a 3D ray with a sphere centered at `(centerX, centerY, centerZ)` of radius `radius`.
 * Returns the nearest non-negative distance along the normalized ray direction, or `null` on miss.
 */
export function intersectRaySphere(
  ray: Ray3,
  centerX: number,
  centerY: number,
  centerZ: number,
  radius: number,
): number | null {
  const dirLen = Math.hypot(ray.dirX, ray.dirY, ray.dirZ);
  if (dirLen < 1e-8 || radius <= 0) return null;
  const dx = ray.dirX / dirLen;
  const dy = ray.dirY / dirLen;
  const dz = ray.dirZ / dirLen;

  const ocX = ray.originX - centerX;
  const ocY = ray.originY - centerY;
  const ocZ = ray.originZ - centerZ;

  const b = ocX * dx + ocY * dy + ocZ * dz;
  const c = ocX * ocX + ocY * ocY + ocZ * ocZ - radius * radius;
  const disc = b * b - c;
  if (disc < 0) return null;

  const sqrtDisc = Math.sqrt(disc);
  const t0 = -b - sqrtDisc;
  if (t0 >= 0) return t0;
  const t1 = -b + sqrtDisc;
  return t1 >= 0 ? t1 : null;
}

/** Classifies whether a placed WorldLab/local asset emits dynamic light. */
export function classifyPropLightSource(entry: WorldLabAssetEntry): PropLightProfile | null {
  const text = `${entry.key} ${entry.name}`.toLowerCase();
  if (/watch_brazier|brazier/.test(text)) {
    return {
      kind: 'brazier',
      color: 0xff7824,
      baseIntensity: 18,
      rangeMeters: 12.0, // ~40 ft bright+dim
      radiusMeters: 0.35,
      heightMeters: 1.75,
      forwardOffsetMeters: 0,
      flickerAmount: 0.18,
    };
  }
  if (/wall_torch/.test(text)) {
    return {
      kind: 'wall_torch',
      color: 0xff8c2e,
      baseIntensity: 13.5,
      rangeMeters: 9.5, // ~30 ft D&D torch
      radiusMeters: 0.25,
      heightMeters: 2.35,
      forwardOffsetMeters: 0.45,
      flickerAmount: 0.15,
    };
  }
  if (/wall_cresset|cresset/.test(text)) {
    return {
      kind: 'cresset',
      color: 0xff8429,
      baseIntensity: 13.0,
      rangeMeters: 9.0,
      radiusMeters: 0.25,
      heightMeters: 2.15,
      forwardOffsetMeters: 0.45,
      flickerAmount: 0.15,
    };
  }
  if (/standing_torch|torch/.test(text)) {
    return {
      kind: 'torch',
      color: 0xff8a2b,
      baseIntensity: 14.0,
      rangeMeters: 9.5,
      radiusMeters: 0.25,
      heightMeters: 2.15,
      forwardOffsetMeters: 0,
      flickerAmount: 0.15,
    };
  }
  if (/lantern|lamp|campfire|hearth|fireplace/.test(text)) {
    return {
      kind: 'lantern',
      color: 0xffa64a,
      baseIntensity: 12.0,
      rangeMeters: 8.5,
      radiusMeters: 0.25,
      heightMeters: 1.45,
      forwardOffsetMeters: 0,
      flickerAmount: 0.1,
    };
  }
  return null;
}

/**
 * Finds Magma/Lava overlay tiles (id === 118) and clusters them into well-spaced
 * PointLight emitters so lava channels & fire pits glow warmly without wasting lights.
 */
export function extractLavaLightClusters(grid: TerrainGrid, maxClusters = 10): LavaLightCluster[] {
  const lavaTiles: { tx: number; tz: number; h: number }[] = [];
  for (let tz = 0; tz < grid.length; tz++) {
    for (let tx = 0; tx < grid.width; tx++) {
      if (grid.getTile(tx, tz).overlayId !== 118) continue;
      const h =
        (grid.getHeight(tx, tz) +
          grid.getHeight(tx + 1, tz) +
          grid.getHeight(tx, tz + 1) +
          grid.getHeight(tx + 1, tz + 1)) *
        0.25;
      lavaTiles.push({ tx, tz, h });
    }
  }
  if (lavaTiles.length === 0) return [];

  // Greedy spatial clustering within 3.6 tiles so each lava pool/channel gets 1-2 smooth lights
  const clusters: { sumX: number; sumZ: number; sumH: number; count: number }[] = [];
  const mergeRadius = 3.6;

  for (const tile of lavaTiles) {
    let best: (typeof clusters)[number] | null = null;
    let bestDist = mergeRadius;
    for (const c of clusters) {
      const cx = c.sumX / c.count;
      const cz = c.sumZ / c.count;
      const d = Math.hypot(tile.tx + 0.5 - cx, tile.tz + 0.5 - cz);
      if (d < bestDist) {
        bestDist = d;
        best = c;
      }
    }
    if (best) {
      best.sumX += tile.tx + 0.5;
      best.sumZ += tile.tz + 0.5;
      best.sumH += tile.h;
      best.count++;
    } else {
      clusters.push({ sumX: tile.tx + 0.5, sumZ: tile.tz + 0.5, sumH: tile.h, count: 1 });
    }
  }

  clusters.sort((a, b) => b.count - a.count);
  return clusters.slice(0, maxClusters).map((c) => ({
    tileX: c.sumX / c.count,
    tileZ: c.sumZ / c.count,
    heightUnits: c.sumH / c.count,
    tileCount: c.count,
  }));
}

/**
 * Computes an approximate unlit RGB tint hex for Flat RS2 / Gouraud RS2 fallback modes
 * so switching to Dusk/Night/Dungeon visibly adapts unlit RS2 terrain too.
 */
export function computeUnlitMoodTintHex(settings: LightingSettings): number {
  // Indoor unlit materials are graded by the occluded vision/light mask, not a night tint.
  if (settings.preset === 'dungeon') return 0xffffff;
  const sunHex = hexStringToNumber(settings.sunColor, 0xffffff);
  const skyHex = hexStringToNumber(settings.skyColor, 0xc6ddf5);
  const sr = ((sunHex >> 16) & 0xff) / 255;
  const sg = ((sunHex >> 8) & 0xff) / 255;
  const sb = (sunHex & 0xff) / 255;
  const ar = ((skyHex >> 16) & 0xff) / 255;
  const ag = ((skyHex >> 8) & 0xff) / 255;
  const ab = (skyHex & 0xff) / 255;

  const sunW = Math.min(1, settings.sunIntensity / 2.55);
  const ambW = Math.min(1, settings.ambientIntensity / 0.72);
  const energy = Math.max(0.24, Math.min(1.15, sunW * 0.68 + ambW * 0.36));

  const r = Math.min(1, (sr * sunW * 0.72 + ar * ambW * 0.38) / Math.max(0.25, sunW * 0.72 + ambW * 0.38)) * energy;
  const g = Math.min(1, (sg * sunW * 0.72 + ag * ambW * 0.38) / Math.max(0.25, sunW * 0.72 + ambW * 0.38)) * energy;
  const b = Math.min(1, (sb * sunW * 0.72 + ab * ambW * 0.38) / Math.max(0.25, sunW * 0.72 + ambW * 0.38)) * energy;

  const ir = Math.max(0, Math.min(255, Math.round(r * 255)));
  const ig = Math.max(0, Math.min(255, Math.round(g * 255)));
  const ib = Math.max(0, Math.min(255, Math.round(b * 255)));
  return (ir << 16) | (ig << 8) | ib;
}

/** Preserve the authored/default 3D intensity at the shared default setting.
 * A square-root response gives a useful upper range without multiplying the
 * existing physical light intensity by over 32 at the end of the slider.
 */
export function lightStrength3dScale(percent = DEFAULT_LIGHT_TINT_PERCENT): number {
  return Math.sqrt(Math.max(0, Math.min(MAX_LIGHT_TINT_PERCENT, percent)) / DEFAULT_LIGHT_TINT_PERCENT);
}

const MAX_ACTIVE_POINT_LIGHTS = 28;

export interface LightingSceneHost {
  readonly sun: SceneManager['sun'];
  readonly skybox: Pick<SceneManager['skybox'], 'applyLightingSettings'>;
  setEnvironmentAndAtmosphere: SceneManager['setEnvironmentAndAtmosphere'];
  fitSunShadows: SceneManager['fitSunShadows'];
}

export class LightingManager {
  private readonly scene: LightingSceneHost;
  private readonly lightsRoot: Container3D;
  private readonly managedLights: ManagedPointLight[] = [];
  // Reuse nodes and their GPU shadow allocations across token movement and light edits.
  private readonly localLightPool = new Map<string, PointLight | SpotLight>();
  private readonly usedLocalLightKeys = new Set<string>();
  private readonly darknessMeshes: Mesh3D[] = [];
  private readonly gizmoMeshes: Mesh3D[] = [];
  private readonly ownedGizmoMaterials: FlatMaterial[] = [];
  private sharedUnitSphereGeo: SphereGeometry | null = null;
  private sharedDarknessMat: FlatMaterial | null = null;
  private sharedHaloMat: FlatMaterial | null = null;
  private customLights: CustomPointLight[] = [];
  private nextCustomLightId = 1;
  private editorGizmosEnabled = false;
  private selectedCustomLightId: string | null = null;

  settings: LightingSettings = createDefaultLightingSettings('daylight');
  private mapWidth = 32;
  private mapLength = 32;
  private elapsedSeconds = 0;

  private activePropLightCount = 0;
  private activeLavaLightCount = 0;
  private activeCustomLightCount = 0;

  onMoodTintChange?: (tintHex: number) => void;

  constructor(scene: LightingSceneHost, lightsRoot: Container3D) {
    this.scene = scene;
    this.lightsRoot = lightsRoot;
  }

  get propLightCount(): number {
    return this.activePropLightCount;
  }

  get lavaLightCount(): number {
    return this.activeLavaLightCount;
  }

  get customLightCount(): number {
    return this.activeCustomLightCount;
  }

  get totalLightCount(): number {
    return this.managedLights.length;
  }

  setEditorGizmosEnabled(enabled: boolean): void {
    this.editorGizmosEnabled = enabled;
  }

  setSelectedCustomLightId(id: string | null): void {
    this.selectedCustomLightId = id;
  }

  getCustomLights(layer?: MapLayer): readonly CustomPointLight[] {
    if (!layer) return this.customLights;
    return this.customLights.filter((l) => l.layer === layer);
  }

  getCustomLightById(id: string): CustomPointLight | null {
    return this.customLights.find((l) => l.id === id) ?? null;
  }

  addCustomLight(input: Omit<CustomPointLight, 'id'> & { id?: string }): CustomPointLight {
    const id = input.id?.trim() || `light_${this.nextCustomLightId++}`;
    const color = /^#[0-9a-fA-F]{6}$/.test(input.color.trim()) ? input.color.trim().toLowerCase() : '#ff9442';
    const light: CustomPointLight = {
      id,
      name: input.name.trim() || `Luz ${this.customLights.length + 1}`,
      layer: input.layer,
      tileX: input.tileX,
      tileZ: input.tileZ,
      elevationFeet: Math.max(-20, Math.min(100, input.elevationFeet)),
      color,
      intensity: Math.max(1, Math.min(40, input.intensity)),
      brightFeet: Math.max(0, Math.min(300, Math.round(input.brightFeet))),
      dimFeet: Math.max(0, Math.min(300, Math.round(input.dimFeet))),
      flicker: input.flicker,
    };
    this.customLights.push(light);
    return light;
  }

  updateCustomLight(id: string, patch: Partial<Omit<CustomPointLight, 'id'>>): CustomPointLight | null {
    const light = this.customLights.find((l) => l.id === id);
    if (!light) return null;
    if (patch.name !== undefined) light.name = patch.name.trim() || light.name;
    if (patch.layer !== undefined) light.layer = patch.layer;
    if (patch.tileX !== undefined && Number.isFinite(patch.tileX)) light.tileX = patch.tileX;
    if (patch.tileZ !== undefined && Number.isFinite(patch.tileZ)) light.tileZ = patch.tileZ;
    if (patch.elevationFeet !== undefined && Number.isFinite(patch.elevationFeet)) {
      light.elevationFeet = Math.max(-20, Math.min(100, patch.elevationFeet));
    }
    if (patch.color !== undefined && /^#[0-9a-fA-F]{6}$/.test(patch.color.trim())) {
      light.color = patch.color.trim().toLowerCase();
    }
    if (patch.intensity !== undefined && Number.isFinite(patch.intensity)) {
      light.intensity = Math.max(1, Math.min(40, patch.intensity));
    }
    if (patch.brightFeet !== undefined && Number.isFinite(patch.brightFeet)) {
      light.brightFeet = Math.max(0, Math.min(300, Math.round(patch.brightFeet)));
    }
    if (patch.dimFeet !== undefined && Number.isFinite(patch.dimFeet)) {
      light.dimFeet = Math.max(0, Math.min(300, Math.round(patch.dimFeet)));
    }
    if (patch.flicker !== undefined) light.flicker = patch.flicker;
    return light;
  }

  removeCustomLight(id: string): boolean {
    const idx = this.customLights.findIndex((l) => l.id === id);
    if (idx < 0) return false;
    this.customLights.splice(idx, 1);
    if (this.selectedCustomLightId === id) {
      this.selectedCustomLightId = null;
    }
    return true;
  }

  clearCustomLights(): void {
    this.customLights = [];
    this.selectedCustomLightId = null;
  }

  loadCustomLights(lights: readonly SerializedPointLight[]): void {
    this.customLights = lights.map((l, idx) => ({
      id: l.id || `light_${idx + 1}`,
      name: l.name || `Luz ${idx + 1}`,
      layer: l.layer === 'interior' ? 'interior' : 'surface',
      tileX: l.tileX,
      tileZ: l.tileZ,
      elevationFeet: l.elevationFeet,
      color: /^#[0-9a-fA-F]{6}$/.test(l.color) ? l.color.toLowerCase() : '#ff9442',
      intensity: l.intensity,
      brightFeet: l.brightFeet,
      dimFeet: l.dimFeet,
      flicker: l.flicker,
    }));
    this.nextCustomLightId = this.customLights.length + 1;
    this.selectedCustomLightId = null;
  }

  serializeCustomLights(): SerializedPointLight[] {
    return this.customLights.map((l) => ({
      id: l.id,
      name: l.name,
      ...(l.layer === 'interior' ? { layer: 'interior' as const } : {}),
      tileX: l.tileX,
      tileZ: l.tileZ,
      elevationFeet: l.elevationFeet,
      color: l.color,
      intensity: l.intensity,
      brightFeet: l.brightFeet,
      dimFeet: l.dimFeet,
      flicker: l.flicker,
    }));
  }

  pickCustomLight(tileX: number, tileZ: number, layer: MapLayer, maxTileDist = 0.85): CustomPointLight | null {
    let best: CustomPointLight | null = null;
    let bestDist = maxTileDist;
    for (const l of this.customLights) {
      if (l.layer !== layer) continue;
      const d = Math.hypot(l.tileX - tileX, l.tileZ - tileZ);
      if (d <= bestDist) {
        bestDist = d;
        best = l;
      }
    }
    return best;
  }

  /**
   * 3D raycast picking against each custom light's elevated gizmo sphere at `elevationFeet`,
   * allowing accurate selection of high lights even at oblique camera angles or against the sky.
   */
  pickCustomLightByRay(
    ray: Ray3,
    grid: TerrainGrid,
    layer: MapLayer,
    layerOffsetY = 0,
    pickRadiusMeters = 0.55,
  ): CustomPointLight | null {
    let best: CustomPointLight | null = null;
    let bestT = Infinity;
    for (const l of this.customLights) {
      if (l.layer !== layer) continue;
      const groundY = grid.sampleHeightAtTileCoord(l.tileX, l.tileZ) * METERS_PER_HEIGHT_UNIT + layerOffsetY;
      const wx = l.tileX * TILE_SIZE_METERS;
      const wz = l.tileZ * TILE_SIZE_METERS;
      const wy = groundY + l.elevationFeet * METERS_PER_FOOT;
      const radius = Math.max(pickRadiusMeters, l.id === this.selectedCustomLightId ? 0.6 : pickRadiusMeters);
      const t = intersectRaySphere(ray, wx, wy, wz, radius);
      if (t !== null && t < bestT) {
        bestT = t;
        best = l;
      }
    }
    return best;
  }

  setMapBounds(width: number, length: number): void {
    this.mapWidth = width;
    this.mapLength = length;
    this.applyEnvironmentAndSun();
  }

  applyPreset(preset: Exclude<LightingPresetId, 'custom'>): void {
    this.settings = createDefaultLightingSettings(preset);
    this.applyEnvironmentAndSun();
    this.applyPointLightScalars();
  }

  loadSettings(next: Partial<LightingSettings> | undefined): void {
    const base =
      next?.preset && next.preset !== 'custom' && next.preset in LIGHTING_PRESETS
        ? createDefaultLightingSettings(next.preset)
        : createDefaultLightingSettings('daylight');
    this.settings = {
      ...base,
      ...(next ?? {}),
    };
    this.applyEnvironmentAndSun();
    this.applyPointLightScalars();
  }

  patchSettings(patch: Partial<LightingSettings>): void {
    this.settings = {
      ...this.settings,
      ...patch,
      preset: patch.preset ?? 'custom',
    };
    this.applyEnvironmentAndSun();
    this.applyPointLightScalars();
  }

  /** Pushes current DirectionalLight, Hemisphere environment, Fog, and sky background to SceneManager. */
  applyEnvironmentAndSun(): void {
    const s = this.settings;
    const worldW = this.mapWidth * TILE_SIZE_METERS;
    const worldL = this.mapLength * TILE_SIZE_METERS;
    const maxSpan = Math.max(worldW, worldL);
    const cx = worldW * 0.5;
    const cz = worldL * 0.5;

    const azRad = (s.sunAzimuthDeg * Math.PI) / 180;
    const elRad = (Math.max(5, Math.min(88, s.sunElevationDeg)) * Math.PI) / 180;
    const dist = Math.max(42, maxSpan * 1.15);
    const cosEl = Math.cos(elRad);

    this.scene.sun.position.set(
      cx + Math.sin(azRad) * cosEl * dist,
      Math.sin(elRad) * dist,
      cz + Math.cos(azRad) * cosEl * dist
    );
    this.scene.sun.lookAt({ x: cx, y: 0, z: cz });
    this.scene.sun.color = hexStringToNumber(s.sunColor, 0xfff5e4);
    this.scene.sun.intensity = s.sunIntensity;
    // Celestial and local lights are independent. In a cave the sun must
    // not participate in light collection or the shadow pass at all.
    this.scene.sun.visible = s.sunIntensity > 0;
    this.scene.sun.castShadow = s.shadowsEnabled && s.sunIntensity > 0.05;

    // Update Hemisphere environment & sky backdrop
    const skyHex = hexStringToNumber(s.skyColor, 0xc6ddf5);
    const groundHex = hexStringToNumber(s.groundColor, 0x5c5243);
    const backdropHex = hexStringToNumber(s.backdropColor, 0x8ea9c4);

    this.scene.setEnvironmentAndAtmosphere({
      skyColor: skyHex,
      groundColor: groundHex,
      ambientIntensity: s.ambientIntensity,
      backdropColor: backdropHex,
      fogEnabled: s.fogEnabled,
      fogColor: hexStringToNumber(s.fogColor, backdropHex),
      // Subtle depth haze for caves, rather than the outdoor sky-colored atmosphere.
      fogNear: s.preset === 'dungeon' ? Math.max(24, maxSpan * 0.8) : Math.max(48, maxSpan * 1.05),
      fogFar: s.preset === 'dungeon' ? Math.max(80, maxSpan * 2.2) : Math.max(150, maxSpan * 3.1),
    });

    this.scene.skybox.applyLightingSettings(s);

    if (this.scene.sun.castShadow) {
      this.scene.fitSunShadows();
    }

    this.onMoodTintChange?.(computeUnlitMoodTintHex(s));
  }

  private getSharedUnitSphere(): SphereGeometry {
    if (!this.sharedUnitSphereGeo) {
      this.sharedUnitSphereGeo = new SphereGeometry({ radius: 1, widthSegments: 16, heightSegments: 12 });
    }
    return this.sharedUnitSphereGeo;
  }

  private getSharedDarknessMaterial(): FlatMaterial {
    if (!this.sharedDarknessMat) {
      this.sharedDarknessMat = new FlatMaterial({
        baseColor: 0x0b0716,
        alphaMode: 'blend',
        alpha: 0.72,
        doubleSided: true,
      });
    }
    return this.sharedDarknessMat;
  }

  private getSharedHaloMaterial(): FlatMaterial {
    if (!this.sharedHaloMat) {
      this.sharedHaloMat = new FlatMaterial({
        baseColor: 0xffffff,
        alphaMode: 'blend',
        alpha: 0.28,
        doubleSided: true,
      });
    }
    return this.sharedHaloMat;
  }

  private clearSphereOverlays(): void {
    for (const mesh of this.darknessMeshes) {
      this.lightsRoot.removeChild(mesh);
      mesh.destroy();
    }
    this.darknessMeshes.length = 0;
    for (const mesh of this.gizmoMeshes) {
      this.lightsRoot.removeChild(mesh);
      mesh.destroy();
    }
    this.gizmoMeshes.length = 0;
    for (const mat of this.ownedGizmoMaterials) {
      mat.destroy();
    }
    this.ownedGizmoMaterials.length = 0;
  }

  /** Rebuilds dynamic PointLight emitters from runtime lights, standalone custom lights, active placed light props, and lava terrain tiles. */
  syncLightSources(
    grid: TerrainGrid,
    placedAssets: readonly PlacedAsset[],
    layerOffsetY = 0,
    options?: {
      readonly layer?: MapLayer;
      readonly runtimeLights?: readonly ResolvedLightSource[];
      readonly propLightOverrides?: PropLightOverrides;
      readonly propLightSettings?: MapPropLightSettings | undefined;
      readonly showDarknessSpheres?: boolean;
    },
  ): void {
    this.managedLights.length = 0;
    this.usedLocalLightKeys.clear();
    this.clearSphereOverlays();
    this.activePropLightCount = 0;
    this.activeLavaLightCount = 0;
    this.activeCustomLightCount = 0;

    const targetLayer: MapLayer = options?.layer ?? 'surface';

    // 1. Runtime map/spell/token light sources & Magical Darkness zones
    for (const src of options?.runtimeLights ?? []) {
      if (src.layer !== targetLayer) continue;
      const groundY = grid.sampleHeightAtTileCoord(src.x, src.y) * METERS_PER_HEIGHT_UNIT + layerOffsetY;
      const wx = src.x * TILE_SIZE_METERS;
      const wz = src.y * TILE_SIZE_METERS;
      const wy = groundY + src.elevationFeet * METERS_PER_FOOT;

      if (src.kind === 'darkness') {
        if (options?.showDarknessSpheres !== false && src.darknessFeet > 0) {
          const radius = Math.max(0.5, src.darknessFeet * METERS_PER_FOOT);
          const mesh = new Mesh3D({
            geometry: this.getSharedUnitSphere(),
            material: this.getSharedDarknessMaterial(),
            castShadow: false,
            receiveShadow: false,
            label: `darkness_zone_${src.id}`,
          });
          mesh.position.set(wx, wy, wz);
          mesh.scale.set(radius, radius, radius);
          this.lightsRoot.addChild(mesh);
          this.darknessMeshes.push(mesh);
        }
        continue;
      }

      if (this.managedLights.length >= MAX_ACTIVE_POINT_LIGHTS) continue;
      const rangeMeters = Math.max(1.5, (src.brightFeet + src.dimFeet) * METERS_PER_FOOT);
      const baseIntensity = 15 * lightStrength3dScale(src.tintStrength2d);
      const halfAngle = nativeSpotHalfAngle(src.angleDeg);
      const label = `runtime_light_${src.id}`;
      const light = this.acquireLocalLight(label, {
        color: hexStringToNumber(src.color, 0xff9442),
        intensity: baseIntensity,
        range: rangeMeters,
        radius: 0.3,
      }, halfAngle);
      light.position.set(wx, wy, wz);
      if (light instanceof SpotLight) {
        const dir = localConeDirection(src.directionDeg);
        light.lookAt({ x: wx + dir.x, y: wy, z: wz + dir.z });
      }

      this.managedLights.push({
        light,
        nativeSpot: halfAngle !== null,
        baseIntensity,
        baseRange: rangeMeters,
        flickerAmount: src.flicker ? 0.14 : 0,
        phase: stablePhase(src.id, src.kind),
        sourceKind: 'prop',
      });
      this.activePropLightCount++;
    }

    // 2. Standalone authored point lights (no 3D prop object required)
    for (let lightIndex = 0; lightIndex < this.customLights.length; lightIndex++) {
      const cl = this.customLights[lightIndex]!;
      if (cl.layer !== targetLayer) continue;
      const id = standaloneLightId(lightIndex, cl.id);
      const overrideState = options?.propLightOverrides?.[id];
      const settings = options?.propLightSettings?.[id];
      if (overrideState === 'off' || overrideState === 'removed') continue;

      const groundY = grid.sampleHeightAtTileCoord(cl.tileX, cl.tileZ) * METERS_PER_HEIGHT_UNIT + layerOffsetY;
      const wx = (cl.tileX + (settings?.offset?.x ?? 0)) * TILE_SIZE_METERS;
      const wz = (cl.tileZ + (settings?.offset?.y ?? 0)) * TILE_SIZE_METERS;
      const wy = groundY + (cl.elevationFeet + (settings?.offset?.elevationFeet ?? 0)) * METERS_PER_FOOT;
      const colorHex = hexStringToNumber(settings?.color ?? cl.color, 0xff9442);

      if (this.managedLights.length < MAX_ACTIVE_POINT_LIGHTS) {
        const rangeMeters = Math.max(1.5, ((settings?.brightFeet ?? cl.brightFeet) + (settings?.dimFeet ?? cl.dimFeet)) * METERS_PER_FOOT);
        const baseIntensity = cl.intensity * lightStrength3dScale(settings?.tintStrength2d);
        const light = this.acquireLocalLight(`custom_light_${cl.id}`, {
          color: colorHex,
          intensity: baseIntensity,
          range: rangeMeters,
          radius: 0.3,
        });
        light.position.set(wx, wy, wz);

        this.managedLights.push({
          light,
          baseIntensity,
          baseRange: rangeMeters,
          flickerAmount: (settings?.flicker ?? cl.flicker) ? 0.14 : 0,
          phase: stablePhase(cl.id, 'custom'),
          sourceKind: 'custom',
        });
        this.activeCustomLightCount++;
      }

      if (this.editorGizmosEnabled) {
        const isSelected = cl.id === this.selectedCustomLightId;
        const unitGeo = this.getSharedUnitSphere();
        const bulbRadius = isSelected ? 0.24 : 0.16;
        const bulbMat = new FlatMaterial({
          baseColor: colorHex,
          alphaMode: 'blend',
          alpha: isSelected ? 0.96 : 0.84,
          doubleSided: true,
        });
        this.ownedGizmoMaterials.push(bulbMat);
        const bulbMesh = new Mesh3D({
          geometry: unitGeo,
          material: bulbMat,
          castShadow: false,
          receiveShadow: false,
          label: `custom_light_gizmo_${cl.id}`,
        });
        bulbMesh.position.set(wx, wy, wz);
        bulbMesh.scale.set(bulbRadius, bulbRadius, bulbRadius);
        this.lightsRoot.addChild(bulbMesh);
        this.gizmoMeshes.push(bulbMesh);

        if (isSelected) {
          const haloMesh = new Mesh3D({
            geometry: unitGeo,
            material: this.getSharedHaloMaterial(),
            castShadow: false,
            receiveShadow: false,
            label: `custom_light_halo_${cl.id}`,
          });
          haloMesh.position.set(wx, wy, wz);
          haloMesh.scale.set(0.36, 0.36, 0.36);
          this.lightsRoot.addChild(haloMesh);
          this.gizmoMeshes.push(haloMesh);
        }
      }
    }

    // 3. Add dynamic PointLights for active placed light-emitting props (skipping off/removed overrides)
    for (const p of placedAssets) {
      if (this.managedLights.length >= MAX_ACTIVE_POINT_LIGHTS) break;
      if (p.propLightState === 'off' || p.propLightState === 'removed') continue;
      const profile = classifyPropLightSource(p.entry);
      if (!profile) continue;

      const avgScale = (p.scaleX + p.scaleY + p.scaleZ) / 3;
      const groundY = grid.sampleHeightAtTileCoord(p.tileX, p.tileZ) * METERS_PER_HEIGHT_UNIT + layerOffsetY;
      const extraY = p.yOffsetFeet * (TILE_SIZE_METERS / 5);
      const yaw = (p.rotationDegrees * Math.PI) / 180;

      // For wall decorations, push the light slightly outward along local +Z so it illuminates
      // the wall face cleanly instead of sitting buried inside the wall masonry!
      const fwd = isWallDecorEntry(p.entry) ? profile.forwardOffsetMeters : 0;
      const settings = p.propLightId ? options?.propLightSettings?.[p.propLightId] : undefined;
      const wx = (p.tileX + (settings?.offset?.x ?? 0)) * TILE_SIZE_METERS + Math.sin(yaw) * fwd;
      const wz = (p.tileZ + (settings?.offset?.y ?? 0)) * TILE_SIZE_METERS + Math.cos(yaw) * fwd;
      const wy = groundY + extraY + profile.heightMeters * Math.max(0.5, p.scaleY) +
        (settings?.offset?.elevationFeet ?? 0) * METERS_PER_FOOT;
      const color = settings?.color ?? p.lightColor;
      const range = settings?.brightFeet !== undefined && settings.dimFeet !== undefined
        ? Math.max(1.5, (settings.brightFeet + settings.dimFeet) * METERS_PER_FOOT)
        : profile.rangeMeters * Math.max(0.7, avgScale);
      const baseIntensity = profile.baseIntensity * avgScale * lightStrength3dScale(settings?.tintStrength2d);
      const light = this.acquireLocalLight(`light_${p.id}`, {
        color: color ? hexStringToNumber(color, profile.color) : profile.color,
        intensity: baseIntensity,
        range,
        radius: profile.radiusMeters,
      });
      light.position.set(wx, wy, wz);

      this.managedLights.push({
        light,
        baseIntensity,
        baseRange: range,
        flickerAmount: settings?.flicker === undefined ? profile.flickerAmount : settings.flicker ? Math.max(0.14, profile.flickerAmount) : 0,
        phase: stablePhase(p.id, profile.kind),
        sourceKind: 'prop',
      });
      this.activePropLightCount++;
    }

    // 2. Add warm glowing PointLights for Magma / Lava terrain clusters
    const remainingBudget = Math.max(0, MAX_ACTIVE_POINT_LIGHTS - this.managedLights.length);
    if (remainingBudget > 0) {
      const clusters = extractLavaLightClusters(grid, Math.min(10, remainingBudget));
      for (let i = 0; i < clusters.length; i++) {
        const c = clusters[i]!;
        const sizeBoost = Math.min(1.6, 0.85 + Math.sqrt(c.tileCount) * 0.25);
        const baseIntensity = 13.0 * sizeBoost;
        const baseRange = 8.5 * Math.min(1.45, 0.9 + Math.sqrt(c.tileCount) * 0.16);

        const light = this.acquireLocalLight(`lava_light_${i}`, {
          color: 0xff4b14,
          intensity: baseIntensity,
          range: baseRange,
          radius: 0.65,
        });
        light.position.set(
          c.tileX * TILE_SIZE_METERS,
          c.heightUnits * METERS_PER_HEIGHT_UNIT + layerOffsetY + 1.35,
          c.tileZ * TILE_SIZE_METERS
        );
        this.managedLights.push({
          light,
          baseIntensity,
          baseRange,
          flickerAmount: 0.1,
          phase: stablePhase(`lava_${i}`, `${c.tileX.toFixed(1)}_${c.tileZ.toFixed(1)}`),
          sourceKind: 'lava',
        });
        this.activeLavaLightCount++;
      }
    }

    this.createLocalShadowLights();
    this.pruneLocalLightPool();
    this.applyPointLightScalars();
    for (const m of this.managedLights) {
      if (m.light instanceof SpotLight && m.light.castShadow) m.light.refreshShadows();
      for (const shadow of m.shadowLights ?? []) shadow.refreshShadows();
    }
  }

  /**
   * The native point light has no shadow map. Replace its direct contribution
   * with four co-located shadowed cones covering the floor and lateral walls.
   * No unshadowed point contribution remains for a selected emitter.
   * Upward/ceiling coverage remains limited; this is not a cube shadow map.
   */
  private createLocalShadowLights(): void {
    const selected = new Set(selectLocalShadowSources(this.managedLights));
    for (const [index, m] of this.managedLights.entries()) {
      if (m.light instanceof SpotLight) {
        m.light.castShadow = selected.has(index);
        continue;
      }
      if (!selected.has(index)) continue;
      const point = m.light;
      const shadows: SpotLight[] = [];
      for (const [face, direction] of LOCAL_RADIAL_SHADOW_DIRECTIONS.entries()) {
        const shadow = this.acquireLocalLight(`local_shadow_${point.label ?? index}_${face}`, {
          color: point.color.toNumber(),
          intensity: 0,
          range: m.baseRange,
          radius: point.radius,
        }, LOCAL_RADIAL_SHADOW_CONE_ANGLE);
        if (!(shadow instanceof SpotLight)) continue;
        shadow.castShadow = true;
        shadow.penumbra = 0.1;
        shadow.position.set(point.position.x, point.position.y, point.position.z);
        shadow.lookAt({
          x: point.position.x + direction.x,
          y: point.position.y + direction.y,
          z: point.position.z + direction.z,
        });
        shadows.push(shadow);
      }
      if (shadows.length > 0) m.shadowLights = shadows;
    }
  }

  private acquireLocalLight(
    label: string,
    options: { color: number; intensity: number; range: number; radius: number },
    halfAngle: number | null = null,
  ): PointLight | SpotLight {
    let light = this.localLightPool.get(label);
    if (light && (light instanceof SpotLight) !== (halfAngle !== null)) {
      this.lightsRoot.removeChild(light);
      light.destroy();
      light = undefined;
    }
    if (!light) {
      light = halfAngle === null
        ? new PointLight({ ...options, label })
        : new SpotLight({ ...options, label, coneAngle: halfAngle, penumbra: 0.08, castShadow: false });
      this.localLightPool.set(label, light);
      this.lightsRoot.addChild(light);
    }
    this.usedLocalLightKeys.add(label);
    light.color = options.color;
    light.intensity = options.intensity;
    light.range = options.range;
    light.radius = options.radius;
    if (light instanceof SpotLight && halfAngle !== null) {
      light.coneAngle = halfAngle;
      light.shadow.update = LOCAL_SHADOW_UPDATE_INTERVAL;
    }
    return light;
  }

  private pruneLocalLightPool(): void {
    for (const [key, light] of this.localLightPool) {
      if (this.usedLocalLightKeys.has(key)) continue;
      this.lightsRoot.removeChild(light);
      light.destroy();
      this.localLightPool.delete(key);
    }
  }

  private clearManagedLights(): void {
    this.managedLights.length = 0;
    this.usedLocalLightKeys.clear();
    this.pruneLocalLightPool();
  }

  private setLocalLightIntensity(m: ManagedPointLight, intensity: number): void {
    m.light.intensity = m.shadowLights?.length ? 0 : intensity;
    for (const shadow of m.shadowLights ?? []) shadow.intensity = intensity * LOCAL_RADIAL_SHADOW_INTENSITY;
  }

  private applyPointLightScalars(): void {
    const s = this.settings;
    // Reserve active GPU light slots for shadow casters first so non-shadowed lights
    // (including lava clusters) stay within the 31 local light limit without starving shadows.
    let remainingSlots = MAX_LOCAL_LIGHT_SLOTS;
    const unshadowedCandidates: ManagedPointLight[] = [];

    for (const m of this.managedLights) {
      const enabled = m.sourceKind === 'lava' ? s.lavaGlowEnabled && s.pointLightsEnabled : s.pointLightsEnabled;
      const range = m.baseRange * s.pointLightRangeScale;
      m.light.range = range;
      const isRadialShadowed = Boolean(m.shadowLights?.length);
      const isNativeSpotShadowed = m.light instanceof SpotLight && m.light.castShadow;

      if (isRadialShadowed) {
        const slotCost = m.shadowLights!.length;
        const canEnable = enabled && remainingSlots >= slotCost;
        if (canEnable) remainingSlots -= slotCost;
        m.light.visible = false;
        for (const shadow of m.shadowLights!) {
          shadow.visible = canEnable;
          shadow.range = range;
        }
        this.setLocalLightIntensity(m, canEnable ? m.baseIntensity * s.pointLightIntensity : 0);
      } else if (isNativeSpotShadowed) {
        const canEnable = enabled && remainingSlots >= 1;
        if (canEnable) remainingSlots -= 1;
        m.light.visible = canEnable;
        this.setLocalLightIntensity(m, canEnable ? m.baseIntensity * s.pointLightIntensity : 0);
      } else if (enabled) {
        unshadowedCandidates.push(m);
      } else {
        m.light.visible = false;
        this.setLocalLightIntensity(m, 0);
      }
    }

    // Fill remaining light slots with highest-priority unshadowed lights (props/custom before lava).
    unshadowedCandidates.sort(
      (a, b) =>
        Number(a.sourceKind === 'lava') - Number(b.sourceKind === 'lava') ||
        b.baseIntensity - a.baseIntensity ||
        b.baseRange - a.baseRange,
    );
    for (const m of unshadowedCandidates) {
      const canEnable = remainingSlots >= 1;
      if (canEnable) remainingSlots -= 1;
      m.light.visible = canEnable;
      this.setLocalLightIntensity(m, canEnable ? m.baseIntensity * s.pointLightIntensity : 0);
    }
  }

  /** Refreshes all local shadow maps and sun shadow bounds after WebGL context loss. */
  handleContextRestored(): void {
    for (const m of this.managedLights) {
      if (m.light instanceof SpotLight && m.light.castShadow) m.light.refreshShadows();
      for (const shadow of m.shadowLights ?? []) shadow.refreshShadows();
    }
    this.scene.fitSunShadows();
  }

  /** Animates subtle organic fire flicker on all active prop & lava PointLights. */
  tick(dtSeconds: number, animate: boolean): void {
    if (!animate) return;
    this.elapsedSeconds += Math.min(0.05, dtSeconds);
    const s = this.settings;
    if (!s.pointLightsEnabled) return;

    for (const m of this.managedLights) {
      if (!(m.light.visible || m.shadowLights?.some((shadow) => shadow.visible)) || m.flickerAmount === 0) continue;
      const t = this.elapsedSeconds * 5.0 + m.phase * Math.PI * 2;
      const wave = Math.sin(t) * 0.65 + Math.sin(t * 2.3 + 0.9) * 0.35;
      this.setLocalLightIntensity(m, m.baseIntensity * s.pointLightIntensity * (1 + wave * m.flickerAmount));
    }
  }

  destroy(): void {
    this.clearManagedLights();
    this.clearSphereOverlays();
    this.sharedUnitSphereGeo?.destroy(true);
    this.sharedUnitSphereGeo = null;
    this.sharedDarknessMat?.destroy();
    this.sharedDarknessMat = null;
    this.sharedHaloMat?.destroy();
    this.sharedHaloMat = null;
    this.activePropLightCount = 0;
    this.activeLavaLightCount = 0;
    this.activeCustomLightCount = 0;
    this.onMoodTintChange = undefined;
  }
}
