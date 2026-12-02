/**
 * GLB material alpha-channel inspection and normalization for `@pixi/3d`.
 *
 * Ensures GLB models with alpha channels render with proper transparency:
 *  - Preserves `alphaMode: 'blend'` (smooth/partial transparency) and `alphaMode: 'mask'`
 *    (cutout with its authored `alphaCutoff`) instead of flattening everything to a 0.45 mask.
 *  - Upgrades binary-cutout `'blend'` textures (opaque material alpha + <2% mid-alpha pixels)
 *    to `'mask'` so closed meshes keep `depthMask = true` without inside-out sorting artifacts.
 *  - Detects alpha channels on `baseColor` textures whose `alphaMode` was coerced to `'opaque'`
 *    by `@pixi/3d` due to `KHR_materials_transmission` (e.g. Blender foliage exports) or omitted
 *    on export, rebuilding `Material3D` without `transmission` so alpha transparency actually runs.
 */

import {
  Material3D,
  type BaseMaterial3D,
  type Material3DOptions,
  type ShaderBit,
} from '@pixi/3d';
import { Texture, type TextureSource } from 'pixi.js';
import { resolveUnlitEmissiveFallbackColor } from './meshWinding';

export type TextureAlphaKind = 'opaque' | 'mask' | 'blend' | 'unknown';

export interface ResolvedMaterialAlpha {
  readonly alphaMode: BaseMaterial3D['alphaMode'];
  readonly alphaCutoff: number;
  readonly doubleSided: boolean;
  readonly stripTransmission: boolean;
}

const MAX_INSPECT_DIM = 256;
const TRANSPARENT_ALPHA_THRESHOLD = 16;
const OPAQUE_ALPHA_THRESHOLD = 239;
const SEMI_TRANSPARENT_BLEND_RATIO = 0.02;

const textureAlphaCache = new WeakMap<TextureSource, TextureAlphaKind>();

/**
 * Classifies an RGBA byte buffer by its alpha channel distribution.
 *  - `'opaque'`: all pixels have alpha > 239.
 *  - `'blend'`: at least 2% of pixels are genuinely semi-transparent (16 <= alpha <= 239).
 *  - `'mask'`: has transparent pixels (alpha < 16) with negligible anti-aliased fringe.
 */
export function classifyRgbaAlphaBytes(rgba: ArrayLike<number>): TextureAlphaKind {
  const pixelCount = Math.floor(rgba.length / 4);
  if (pixelCount <= 0) return 'unknown';

  let transparentCount = 0;
  let semiCount = 0;

  for (let i = 3; i < pixelCount * 4; i += 4) {
    const a = rgba[i] ?? 255;
    if (a < TRANSPARENT_ALPHA_THRESHOLD) {
      transparentCount++;
    } else if (a <= OPAQUE_ALPHA_THRESHOLD) {
      semiCount++;
    }
  }

  if (transparentCount === 0 && semiCount === 0) {
    return 'opaque';
  }
  if (semiCount > 0 && semiCount / pixelCount >= SEMI_TRANSPARENT_BLEND_RATIO) {
    return 'blend';
  }
  return 'mask';
}

function isCanvasImageSource(value: unknown): value is CanvasImageSource {
  if (typeof value !== 'object' || value === null) return false;
  if (typeof ImageBitmap !== 'undefined' && value instanceof ImageBitmap) return true;
  if (typeof HTMLImageElement !== 'undefined' && value instanceof HTMLImageElement) return true;
  if (typeof HTMLCanvasElement !== 'undefined' && value instanceof HTMLCanvasElement) return true;
  if (typeof OffscreenCanvas !== 'undefined' && value instanceof OffscreenCanvas) return true;
  return false;
}

/**
 * Inspects a PixiJS `Texture`'s pixel alpha channel (cached per `TextureSource`).
 * Returns `'unknown'` if the texture has no CPU-readable pixel source in the current environment.
 */
export function inspectTextureAlpha(texture: Texture | undefined): TextureAlphaKind {
  if (texture === undefined || texture === Texture.WHITE) {
    return 'opaque';
  }

  const source = texture.source;
  const cached = textureAlphaCache.get(source);
  if (cached !== undefined) {
    return cached;
  }

  const resource: unknown = source.resource;
  let result: TextureAlphaKind = 'unknown';

  if (resource instanceof Uint8Array || resource instanceof Uint8ClampedArray) {
    result = classifyRgbaAlphaBytes(resource);
  } else if (isCanvasImageSource(resource) && source.pixelWidth > 0 && source.pixelHeight > 0) {
    const scale = Math.min(1, MAX_INSPECT_DIM / Math.max(source.pixelWidth, source.pixelHeight));
    const width = Math.max(1, Math.round(source.pixelWidth * scale));
    const height = Math.max(1, Math.round(source.pixelHeight * scale));

    try {
      if (typeof document !== 'undefined') {
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (ctx) {
          ctx.clearRect(0, 0, width, height);
          ctx.drawImage(resource, 0, 0, width, height);
          const imageData = ctx.getImageData(0, 0, width, height);
          result = classifyRgbaAlphaBytes(imageData.data);
        }
      } else if (typeof OffscreenCanvas !== 'undefined') {
        const canvas = new OffscreenCanvas(width, height);
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (ctx) {
          ctx.clearRect(0, 0, width, height);
          ctx.drawImage(resource, 0, 0, width, height);
          const imageData = ctx.getImageData(0, 0, width, height);
          result = classifyRgbaAlphaBytes(imageData.data);
        }
      }
    } catch {
      result = 'unknown';
    }
  }

  textureAlphaCache.set(source, result);
  return result;
}

/**
 * Resolves the effective `alphaMode`, `alphaCutoff`, `doubleSided`, and whether
 * `KHR_materials_transmission` should be stripped for a loaded GLB material.
 */
export function resolveMaterialAlpha(
  mat: BaseMaterial3D,
  textureAlpha: TextureAlphaKind
): ResolvedMaterialAlpha {
  const baseTex = mat.textures.baseColor;
  const hasBaseTex = baseTex !== undefined && baseTex !== Texture.WHITE;
  const hasTransmission = mat instanceof Material3D && mat.transmission !== undefined;
  const authoredCutoff = Number.isFinite(mat.alphaCutoff) && mat.alphaCutoff > 0 ? mat.alphaCutoff : 0.5;

  if (mat.alphaMode === 'mask') {
    return {
      alphaMode: 'mask',
      alphaCutoff: authoredCutoff,
      doubleSided: hasBaseTex ? true : mat.doubleSided,
      stripTransmission: hasTransmission,
    };
  }

  if (mat.alphaMode === 'blend') {
    const isBinaryCutoutTexture = hasBaseTex && mat.alpha >= 0.99 && textureAlpha === 'mask';
    return {
      alphaMode: isBinaryCutoutTexture ? 'mask' : 'blend',
      alphaCutoff: authoredCutoff,
      doubleSided: hasBaseTex ? true : mat.doubleSided,
      stripTransmission: hasTransmission,
    };
  }

  // `alphaMode === 'opaque'`: check if the baseColor texture actually has transparent pixels
  // (e.g. `@pixi/3d` coerced `alphaMode: 'BLEND'` to `'opaque'` because of `KHR_materials_transmission`,
  // or the GLB author omitted `alphaMode` on an RGBA cutout/translucent texture).
  if (hasBaseTex && (textureAlpha === 'blend' || textureAlpha === 'mask')) {
    return {
      alphaMode: textureAlpha,
      alphaCutoff: authoredCutoff,
      doubleSided: true,
      stripTransmission: hasTransmission,
    };
  }

  // Untextured material with baseColorFactor alpha < 1
  if (mat.alpha < 0.99) {
    return {
      alphaMode: 'blend',
      alphaCutoff: authoredCutoff,
      doubleSided: mat.doubleSided,
      stripTransmission: hasTransmission,
    };
  }

  return {
    alphaMode: 'opaque',
    alphaCutoff: authoredCutoff,
    doubleSided: false,
    stripTransmission: false,
  };
}

function buildMaterial3DWithoutTransmission(
  mat: Material3D,
  overrides: {
    baseColor: number;
    alpha: number;
    alphaMode: BaseMaterial3D['alphaMode'];
    alphaCutoff: number;
    doubleSided: boolean;
    extraBits: ShaderBit[];
    emissive?: Material3DOptions['emissive'];
  }
): Material3D {
  const options: Material3DOptions = {
    ...(mat.label !== undefined ? { label: mat.label } : {}),
    baseColor: overrides.baseColor,
    alpha: overrides.alpha,
    baseColorTexture: mat.textures.baseColor,
    normalTexture: mat.textures.normal,
    normalScale: mat.normalScale,
    metallicRoughnessTexture: mat.textures.metallicRoughness,
    occlusionTexture: mat.textures.occlusion,
    occlusionStrength: mat.occlusionStrength,
    ior: mat.ior,
    roughness: 0.98,
    metallic: 0.0,
    flatShading: true,
    fog: mat.fog,
    vertexColors: mat.vertexColors,
    topology: mat.topology,
    doubleSided: overrides.doubleSided,
    alphaMode: overrides.alphaMode,
    alphaCutoff: overrides.alphaCutoff,
    extraBits: overrides.extraBits,
    ...(overrides.emissive !== undefined ? { emissive: overrides.emissive } : {}),
  };

  return new Material3D(options);
}

/**
 * Clones and normalizes a loaded GLB material for WorldLab flat-faceted rendering while
 * preserving GLB alpha-channel transparency (`mask` and `blend`), fixing `KHR_materials_transmission`
 * alpha coercion, and applying optional ghost-preview / flame / Blender-emission-fallback rules.
 */
export function cloneNormalizedGlbMaterial(
  mat: BaseMaterial3D,
  options: {
    readonly ghost?: boolean;
    readonly visionBit?: ShaderBit;
    readonly flameOut?: Material3D[];
  } = {}
): BaseMaterial3D {
  const ghost = options.ghost ?? false;
  const baseTex = mat.textures.baseColor;
  const hasBaseTex = baseTex !== undefined && baseTex !== Texture.WHITE;
  const textureAlpha = hasBaseTex ? inspectTextureAlpha(baseTex) : 'opaque';
  const resolved = resolveMaterialAlpha(mat, textureAlpha);
  const label = mat.label ?? '';
  const isFlameMat = /\b(flame|fire|ember|embers)\b/i.test(label);

  const extraBits =
    !ghost && options.visionBit !== undefined && !mat.extraBits.includes(options.visionBit)
      ? [...mat.extraBits, options.visionBit]
      : [...mat.extraBits];

  const effectiveAlphaMode: BaseMaterial3D['alphaMode'] = ghost ? 'blend' : resolved.alphaMode;
  const effectiveAlpha = ghost ? Math.min(mat.alpha, 0.55) : mat.alpha;

  if (mat instanceof Material3D) {
    const hasBlackBase = !hasBaseTex && mat.baseColor === 0x000000;
    const hasEmissive = mat.emissive !== undefined && mat.emissive.color !== 0x000000 && mat.emissive.strength > 0;
    const fallbackStone = hasBlackBase && hasEmissive ? resolveUnlitEmissiveFallbackColor(label) : null;

    const emissiveOverride: Material3DOptions['emissive'] | undefined =
      fallbackStone !== null
        ? { color: 0x000000, strength: 0 }
        : isFlameMat && !ghost
          ? { color: mat.baseColor || 0xff7b1c, strength: 1.75 }
          : undefined;

    let copy: Material3D;
    if (resolved.stripTransmission) {
      const inheritedEmissive: Material3DOptions['emissive'] | undefined =
        emissiveOverride ??
        (mat.emissive !== undefined
          ? {
              color: mat.emissive.color,
              strength: mat.emissive.strength,
              texture: mat.emissive.texture,
            }
          : undefined);
      copy = buildMaterial3DWithoutTransmission(mat, {
        baseColor: fallbackStone ?? mat.baseColor,
        alpha: effectiveAlpha,
        alphaMode: effectiveAlphaMode,
        alphaCutoff: resolved.alphaCutoff,
        doubleSided: resolved.doubleSided,
        extraBits,
        ...(inheritedEmissive !== undefined ? { emissive: inheritedEmissive } : {}),
      });
    } else {
      copy = mat.clone({
        flatShading: true,
        roughness: 0.98,
        metallic: 0.0,
        doubleSided: resolved.doubleSided,
        extraBits,
        alphaMode: effectiveAlphaMode,
        alphaCutoff: resolved.alphaCutoff,
        alpha: effectiveAlpha,
        ...(fallbackStone !== null ? { baseColor: fallbackStone } : {}),
        ...(emissiveOverride !== undefined ? { emissive: emissiveOverride } : {}),
      });
    }

    if (isFlameMat && !ghost && options.flameOut) {
      options.flameOut.push(copy);
    }
    return copy;
  }

  return mat.clone({
    flatShading: true,
    doubleSided: resolved.doubleSided,
    extraBits,
    alphaMode: effectiveAlphaMode,
    alphaCutoff: resolved.alphaCutoff,
    alpha: effectiveAlpha,
  });
}
