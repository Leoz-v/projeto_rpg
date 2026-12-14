import { FlatMaterial, type BaseMaterial3D, type ShaderBit } from '@pixi/3d';
import { Texture } from 'pixi.js';
import type { GameMap, MapLayer, MapLightingConfig, Token } from '../../../../shared/protocol';
import {
  computeMapLightGrid,
  computePlayerVisionGrid,
  computeTokenVisionGrid,
  decodeFogBits,
  emptyFogBits,
  getFogCell,
  LIGHT_CODE_BRIGHT,
  LIGHT_CODE_DARKNESS,
  LIGHT_CODE_DIM,
  LIGHT_CODE_MAGICAL_DARKNESS,
  mergeVisionGrids,
  PERCEPTION_CODE_BRIGHT_COLOR,
  PERCEPTION_CODE_DARKVISION_BW,
  PERCEPTION_CODE_DIM_COLOR,
  PERCEPTION_CODE_SENSE_ONLY,
  PERCEPTION_CODE_UNSEEN,
  unionFogBits,
  type VisionGrid,
} from '../../../../shared/protocol';
import {
  type FogRenderOptions,
  type FogViewer,
  isPlayerOwnedToken,
  resolveRendererObserverIds,
  resolveRendererTokenProfile,
  writePixel,
} from '../../canvas/fog-render';
import { createDefaultLightingSettings, type LightingPresetId, type LightingSettings } from './lightingSystem';

/**
 * ShaderBit `@pixi/3d` e gerador de máscara de visão/iluminação ocluída em 3D (nota 0081):
 * - Impede vazamento de `PointLight` sem sombras através de paredes e da laje entre superfície e subsolo;
 * - Aplica Darkvision seletiva em preto e branco apenas onde não há luz;
 * - Mantém áreas iluminadas em cores vivas e oculta regiões não vistas.
 */

export const visionLighting3dBit: ShaderBit = {
  name: 'vttVisionLighting3d',
  textures: ['visionMask', 'lightTint'],
  bindings: {
    material: {
      /** `(mapWidthMeters, mapLengthMeters, enabled [0|1], isGmOverview [0|1])`. */
      uVisionBounds: 'vec4<f32>',
      /** x = color tint enabled, y = interior shadow grade. */
      uVisionTintEnabled: 'vec4<f32>',
    },
  },
  gl: {
    fragment: {
      end: /* glsl */ `
{
  vec2 visionExtent = max(material.uVisionBounds.xy, vec2(0.001));
  vec2 visionUv = clamp(vPosition.xz / visionExtent, 0.0, 1.0);
  vec4 visionSample = sampleVisionMask(visionUv);
  if (material.uVisionBounds.z > 0.5) {
    float desat = visionSample.r;
    float vis = visionSample.g;
    float lightFactor = visionSample.b;

    // Interior unlit surfaces need a deeper shadow floor than moonlit exteriors.
    // Preserve the established floor for darkvision/special-sense presentation.
    float caveGrade = material.uVisionTintEnabled.y * (1.0 - smoothstep(0.75, 0.95, desat));
    float shadowFloor = mix(0.28, 0.20, caveGrade);
    // GM overview gets a stronger shadow lift to compensate for SSAO, without affecting token preview
    // or actual illumination. Bright areas still use the same full scale.
    float gmShadowFloor = shadowFloor + 0.25 * material.uVisionBounds.w;
    float lightScale = mix(gmShadowFloor, 1.0, lightFactor);
    vec3 litColor = finalColor * lightScale;
    if (material.uVisionTintEnabled.x > 0.5 && lightFactor > 0.0) {
      vec4 tint = sampleLightTint(visionUv);
      litColor = litColor * (1.0 - tint.a) + tint.rgb * lightScale;
    }
    float luma = dot(litColor, vec3(0.2126, 0.7152, 0.0722));
    float dvLuma = pow(clamp(luma * 2.1, 0.0, 1.0), 0.85);
    // The vision texture is already linearly filtered across cell boundaries.
    // Recover the unlit-side desaturation before applying the darkvision grade,
    // so the boost fades with illumination instead of switching at desat > 0.85.
    float playerLight = lightFactor * (1.0 - material.uVisionBounds.w);
    float darkSideDesat = desat / max(1.0 - playerLight, 0.001);
    float dvGrade = smoothstep(0.60, 0.85, darkSideDesat);
    float lightEdge = smoothstep(0.0, 0.15, playerLight);
    float colorBlend = mix(desat, smoothstep(0.0, 1.0, desat), dvGrade * lightEdge);
    float dvBoost = dvGrade * (1.0 - smoothstep(0.0, 1.0, playerLight));
    vec3 bwColor = mix(vec3(luma), vec3(0.92, 0.96, 1.04) * dvLuma, dvBoost);
    vec3 graded = mix(litColor, bwColor, colorBlend) * vis;
    finalColor = vis < 0.02 ? vec3(0.008, 0.007, 0.014) : graded;
  }
}`,
    },
  },
  gpu: {
    fragment: {
      end: /* wgsl */ `
{
  let visionExtent = max(material.uVisionBounds.xy, vec2<f32>(0.001));
  let visionUv = clamp(input.vPosition.xz / visionExtent, vec2<f32>(0.0), vec2<f32>(1.0));
  let visionSample = sampleVisionMask(visionUv);
  if (material.uVisionBounds.z > 0.5) {
    let desat = visionSample.r;
    let vis = visionSample.g;
    let lightFactor = visionSample.b;

    let caveGrade = material.uVisionTintEnabled.y * (1.0 - smoothstep(0.75, 0.95, desat));
    let shadowFloor = mix(0.28, 0.20, caveGrade);
    let gmShadowFloor = shadowFloor + 0.25 * material.uVisionBounds.w;
    let lightScale = mix(gmShadowFloor, 1.0, lightFactor);
    var litColor = finalColor * lightScale;
    if (material.uVisionTintEnabled.x > 0.5 && lightFactor > 0.0) {
      let tint = sampleLightTint(visionUv);
      litColor = litColor * (1.0 - tint.a) + tint.rgb * lightScale;
    }
    let luma = dot(litColor, vec3<f32>(0.2126, 0.7152, 0.0722));
    let dvLuma = pow(clamp(luma * 2.1, 0.0, 1.0), 0.85);
    // Match the GLSL path: feather the grade within the existing mask footprint.
    let playerLight = lightFactor * (1.0 - material.uVisionBounds.w);
    let darkSideDesat = desat / max(1.0 - playerLight, 0.001);
    let dvGrade = smoothstep(0.60, 0.85, darkSideDesat);
    let lightEdge = smoothstep(0.0, 0.15, playerLight);
    let colorBlend = mix(desat, smoothstep(0.0, 1.0, desat), dvGrade * lightEdge);
    let dvBoost = dvGrade * (1.0 - smoothstep(0.0, 1.0, playerLight));
    let bwColor = mix(vec3<f32>(luma), vec3<f32>(0.92, 0.96, 1.04) * dvLuma, dvBoost);
    let graded = mix(litColor, bwColor, colorBlend) * vis;
    finalColor = select(graded, vec3<f32>(0.008, 0.007, 0.014), vis < 0.02);
  }
}`,
    },
  },
};

// Associate the color raster with its corresponding layer's vision texture so
// all existing material binding paths (including newly loaded assets) share it.
const lightTints = new WeakMap<Texture, Texture>();
const interiorVisionTextures = new WeakSet<Texture>();

/** Store the scene grade with its texture so all terrain, prop and token bindings agree. */
export function setVisionTextureInterior(vision: Texture, interior: boolean): void {
  if (interior) interiorVisionTextures.add(vision);
  else interiorVisionTextures.delete(vision);
}

export function registerVisionLightTint(vision: Texture, tint: Texture): void {
  lightTints.set(vision, tint);
}

export function applyVisionMaskToMaterial(
  mat: BaseMaterial3D,
  texture: Texture,
  worldWidthMeters: number,
  worldLengthMeters: number,
  enabled: boolean,
  isGmOverview: boolean,
): void {
  const texRecord = mat.textures as unknown as Record<string, Texture | undefined>;
  if ('visionMask' in texRecord) {
    texRecord['visionMask'] = texture;
  }
  const tint = mat instanceof FlatMaterial ? lightTints.get(texture) : undefined;
  if ('lightTint' in texRecord) {
    texRecord['lightTint'] = tint ?? Texture.EMPTY;
  }
  const dataRecord = mat.data as unknown as Record<string, unknown>;
  if ('uVisionTintEnabled' in dataRecord) {
    dataRecord['uVisionTintEnabled'] = [tint ? 1 : 0, interiorVisionTextures.has(texture) ? 1 : 0, 0, 0];
  }
  if ('uVisionBounds' in dataRecord) {
    dataRecord['uVisionBounds'] = [worldWidthMeters, worldLengthMeters, enabled ? 1 : 0, isGmOverview ? 1 : 0];
    mat.update();
  }
}

export function mapLightingConfigToPreset(config: MapLightingConfig): Exclude<LightingPresetId, 'custom'> {
  if (config.environment === 'interior') return 'dungeon';
  if (config.ambientOverride === 'bright') return 'daylight';
  if (config.ambientOverride === 'dim') return 'twilight';
  if (config.ambientOverride === 'darkness') return 'night';
  switch (config.timeOfDay) {
    case 'day':
      return 'daylight';
    case 'dawn':
    case 'dusk':
      return 'golden_hour';
    case 'twilight':
      return 'twilight';
    case 'night':
      return 'night';
  }
}

/** Resolve presentation lighting without introducing celestial lighting indoors. */
export function mapLightingConfigToSettings(config: MapLightingConfig): LightingSettings {
  const settings = createDefaultLightingSettings(mapLightingConfigToPreset(config));
  if (config.environment !== 'interior') return settings;
  if (config.ambientOverride === 'bright') {
    return { ...settings, ambientIntensity: 0.95, skyColor: '#eee8df', groundColor: '#a09788', fogEnabled: false };
  }
  if (config.ambientOverride === 'dim') {
    return { ...settings, ambientIntensity: 0.55, skyColor: '#cbc3b9', groundColor: '#66584b' };
  }
  return settings;
}

function occludedLightByte(lightCode: number): number {
  switch (lightCode) {
    case LIGHT_CODE_BRIGHT:
      return 255;
    case LIGHT_CODE_DIM:
      return 150;
    case LIGHT_CODE_MAGICAL_DARKNESS:
    case LIGHT_CODE_DARKNESS:
    default:
      return 0;
  }
}

function buildExploredBitsForToken3d(token: Token, map: GameMap, options?: FogRenderOptions): Uint8Array | null {
  if (!map.fog.autoEnabled || !map.fog.rememberExplored) return null;
  const keys = new Set<string>(token.ownerIds);
  const charOwner =
    token.characterId !== null ? options?.characters?.[token.characterId]?.ownerId : undefined;
  if (charOwner) keys.add(charOwner);
  if (keys.size === 0) keys.add(token.id);

  let merged = emptyFogBits(map.width, map.height);
  let hasAny = false;
  for (const key of keys) {
    const encoded = map.fog.explored[key];
    if (encoded !== undefined) {
      merged = unionFogBits(merged, decodeFogBits(encoded, map.width, map.height));
      hasAny = true;
    }
  }
  return hasAny ? merged : null;
}

function computeAllPlayersGrid3d(
  map: GameMap,
  tokens: readonly Token[],
  layer: MapLayer,
  lightGrid: ReturnType<typeof computeMapLightGrid>,
  manualFogBits: Uint8Array,
  options?: FogRenderOptions,
): VisionGrid {
  const grids: VisionGrid[] = [];
  for (const t of tokens) {
    if (t.mapId !== map.id || !isPlayerOwnedToken(t, options?.characters)) continue;
    grids.push(
      computeTokenVisionGrid(map, t, resolveRendererTokenProfile(t, map, options), lightGrid, {
        layer,
        manualFogBits,
        ...(options?.heightfield !== undefined ? { heightfield: options.heightfield } : {}),
      }),
    );
  }
  return mergeVisionGrids(map.width, map.height, layer, grids);
}

/**
 * Preenche `data` (`width * height * 4`) para a textura `visionMask` do `ShaderBit` 3D:
 * `(R = dessaturação, G = visibilidade, B = luzOcluída, A = 255)`.
 * Mantém `A = 255` sempre para evitar perda por alpha pré-multiplicado no WebGL/WebGPU.
 */
export function fillVision3dMaskImageData(
  data: Uint8ClampedArray,
  map: GameMap,
  tokens: readonly Token[],
  viewer: FogViewer,
  options?: FogRenderOptions & { readonly layer?: MapLayer },
): void {
  const layer: MapLayer = options?.layer ?? 'surface';
  const { width, height, fog } = map;
  const manual = decodeFogBits(fog.manual, width, height);
  const lightGrid = computeMapLightGrid(map, tokens, {
    layer,
    ...(options?.bakedPropLights ? { bakedPropLights: options.bakedPropLights } : {}),
    ...(options?.heightfield !== undefined ? { heightfield: options.heightfield } : {}),
  });

  if (viewer.role === 'gm') {
    const previewToken =
      viewer.previewTokenId !== undefined && viewer.previewTokenId !== null
        ? tokens.find((t) => t.id === viewer.previewTokenId && t.mapId === map.id)
        : undefined;

    if (previewToken) {
      const vision = fog.autoEnabled
        ? computeTokenVisionGrid(map, previewToken, resolveRendererTokenProfile(previewToken, map, options), lightGrid, {
            layer,
            manualFogBits: manual,
            ...(options?.heightfield !== undefined ? { heightfield: options.heightfield } : {}),
          })
        : null;
      const explored = buildExploredBitsForToken3d(previewToken, map, options);

      for (let row = 0; row < height; row++) {
        for (let col = 0; col < width; col++) {
          const idx = row * width + col;
          const offset = idx * 4;
          if (getFogCell(manual, width, col, row)) {
            writePixel(data, offset, [0, 0, 0, 255]);
            continue;
          }
          const lightByte = occludedLightByte(lightGrid.levels[idx] ?? LIGHT_CODE_DARKNESS);
          if (vision) {
            const pCode = vision.perception[idx] ?? PERCEPTION_CODE_UNSEEN;
            const seen = explored !== null && getFogCell(explored, width, col, row);
            writePixel(data, offset, pixelForPerception(pCode, lightByte, seen));
          } else {
            writePixel(data, offset, pixelForUnfoggedLight(lightGrid.levels[idx] ?? LIGHT_CODE_DARKNESS));
          }
        }
      }
      return;
    }

    const anyVision = fog.autoEnabled ? computeAllPlayersGrid3d(map, tokens, layer, lightGrid, manual, options) : null;
    for (let row = 0; row < height; row++) {
      for (let col = 0; col < width; col++) {
        const idx = row * width + col;
        const offset = idx * 4;
        const lightByte = occludedLightByte(lightGrid.levels[idx] ?? LIGHT_CODE_DARKNESS);
        if (getFogCell(manual, width, col, row)) {
          writePixel(data, offset, [90, 110, lightByte, 255]);
        } else if (anyVision && !getFogCell(anyVision.seenBits, width, col, row)) {
          writePixel(data, offset, [40, 165, lightByte, 255]);
        } else {
          writePixel(data, offset, [0, 255, lightByte, 255]);
        }
      }
    }
    return;
  }

  const observerIds = resolveRendererObserverIds(map, tokens, viewer.playerId, options);
  const vision = fog.autoEnabled
    ? computePlayerVisionGrid(
        map,
        tokens,
        (t) => resolveRendererTokenProfile(t as Token, map, options),
        (t) => observerIds.has(t.id),
        {
          layer,
          lightGrid,
          manualFogBits: manual,
          ...(options?.heightfield !== undefined ? { heightfield: options.heightfield } : {}),
        },
      )
    : null;
  const exploredBase64 = fog.autoEnabled && fog.rememberExplored ? fog.explored[viewer.playerId] : undefined;
  const explored = exploredBase64 !== undefined ? decodeFogBits(exploredBase64, width, height) : null;

  for (let row = 0; row < height; row++) {
    for (let col = 0; col < width; col++) {
      const idx = row * width + col;
      const offset = idx * 4;
      if (getFogCell(manual, width, col, row)) {
        writePixel(data, offset, [0, 0, 0, 255]);
        continue;
      }
      const lightByte = occludedLightByte(lightGrid.levels[idx] ?? LIGHT_CODE_DARKNESS);
      if (vision) {
        const pCode = vision.perception[idx] ?? PERCEPTION_CODE_UNSEEN;
        const seen = explored !== null && getFogCell(explored, width, col, row);
        writePixel(data, offset, pixelForPerception(pCode, lightByte, seen));
      } else {
        writePixel(data, offset, pixelForUnfoggedLight(lightGrid.levels[idx] ?? LIGHT_CODE_DARKNESS));
      }
    }
  }
}

// Memory-only terrain is a subdued silhouette, not current vision. Keep R
// at the lower endpoint of the darkvision grade and B at zero even if a hidden room
// contains an active light. G is a linear-light visibility multiplier.
const MEMORY_ONLY_PIXEL = [153, 140, 0, 255] as const;

function pixelForPerception(
  pCode: number,
  lightByte: number,
  explored: boolean,
): readonly [number, number, number, number] {
  switch (pCode) {
    case PERCEPTION_CODE_BRIGHT_COLOR:
      return [0, 255, Math.max(lightByte, 255), 255];
    case PERCEPTION_CODE_DIM_COLOR:
      return [0, 175, Math.max(lightByte, 155), 255];
    case PERCEPTION_CODE_DARKVISION_BW:
      return [255, 215, 0, 255];
    case PERCEPTION_CODE_SENSE_ONLY:
      return [220, 140, 0, 255];
    case PERCEPTION_CODE_UNSEEN:
    default:
      return explored ? MEMORY_ONLY_PIXEL : [0, 0, 0, 255];
  }
}

function pixelForUnfoggedLight(lightCode: number): readonly [number, number, number, number] {
  switch (lightCode) {
    case LIGHT_CODE_BRIGHT:
      return [0, 255, 255, 255];
    case LIGHT_CODE_DIM:
      return [0, 185, 150, 255];
    case LIGHT_CODE_DARKNESS:
      return [0, 140, 0, 255];
    case LIGHT_CODE_MAGICAL_DARKNESS:
    default:
      return [0, 0, 0, 255];
  }
}
