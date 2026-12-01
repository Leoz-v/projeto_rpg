import { FlatMaterial, Material3D, RenderPassBit } from '@pixi/3d';
import { BufferImageSource, Texture } from 'pixi.js';
import { describe, expect, it } from 'vitest';
import {
  classifyRgbaAlphaBytes,
  cloneNormalizedGlbMaterial,
  inspectTextureAlpha,
} from '../materialAlpha';
import { visionLighting3dBit } from '../visionShader3d';

function makeRgbaTexture(alphas: readonly number[]): Texture {
  const count = alphas.length;
  const rgba = new Uint8Array(count * 4);
  for (let i = 0; i < count; i++) {
    rgba[i * 4] = 180;
    rgba[i * 4 + 1] = 220;
    rgba[i * 4 + 2] = 140;
    rgba[i * 4 + 3] = alphas[i] ?? 255;
  }
  const source = new BufferImageSource({
    resource: rgba,
    width: count,
    height: 1,
    format: 'rgba8unorm',
  });
  return new Texture({ source });
}

describe('classifyRgbaAlphaBytes & inspectTextureAlpha', () => {
  it('classifies fully opaque, binary cutout, and semi-transparent RGBA buffers', () => {
    const opaqueTex = makeRgbaTexture([255, 255, 255, 250]);
    expect(inspectTextureAlpha(opaqueTex)).toBe('opaque');

    const cutoutTex = makeRgbaTexture([0, 0, 255, 255, 255, 255, 255, 255]);
    expect(inspectTextureAlpha(cutoutTex)).toBe('mask');

    const blendTex = makeRgbaTexture([0, 64, 128, 192, 255, 255, 255, 255]);
    expect(inspectTextureAlpha(blendTex)).toBe('blend');

    expect(classifyRgbaAlphaBytes([])).toBe('unknown');

    opaqueTex.destroy(true);
    cutoutTex.destroy(true);
    blendTex.destroy(true);
  });
});

describe('cloneNormalizedGlbMaterial', () => {
  it('preserves smooth alpha-channel transparency on textured BLEND materials', () => {
    const blendTex = makeRgbaTexture([0, 80, 140, 200, 255, 255]);
    const src = new Material3D({
      baseColorTexture: blendTex,
      alphaMode: 'blend',
      doubleSided: false,
    });

    const copy = cloneNormalizedGlbMaterial(src, { visionBit: visionLighting3dBit });

    expect(copy.alphaMode).toBe('blend');
    expect(copy.state.blend).toBe(true);
    expect(copy.state.depthMask).toBe(false);
    expect(copy.doubleSided).toBe(true);
    expect(copy.extraBits).toContain(visionLighting3dBit);

    copy.destroy();
    src.destroy();
    blendTex.destroy(true);
  });

  it('preserves authored alphaCutoff on explicit MASK materials without clamping to 0.45', () => {
    const cutoutTex = makeRgbaTexture([0, 0, 255, 255]);
    const src = new Material3D({
      baseColorTexture: cutoutTex,
      alphaMode: 'mask',
      alphaCutoff: 0.2,
    });

    const copy = cloneNormalizedGlbMaterial(src, { visionBit: visionLighting3dBit });

    expect(copy.alphaMode).toBe('mask');
    expect(copy.alphaCutoff).toBeCloseTo(0.2, 5);
    expect(copy.state.blend).toBe(false);
    expect(copy.state.depthMask).toBe(true);
    expect(copy.doubleSided).toBe(true);

    copy.destroy();
    src.destroy();
    cutoutTex.destroy(true);
  });

  it('upgrades binary-cutout BLEND textures to MASK for clean depth sorting while keeping alpha cutout', () => {
    const cutoutTex = makeRgbaTexture([0, 0, 255, 255, 255, 255]);
    const src = new Material3D({
      baseColorTexture: cutoutTex,
      alphaMode: 'blend',
      alpha: 1,
    });

    const copy = cloneNormalizedGlbMaterial(src);

    expect(copy.alphaMode).toBe('mask');
    expect(copy.state.depthMask).toBe(true);
    expect(copy.doubleSided).toBe(true);

    copy.destroy();
    src.destroy();
    cutoutTex.destroy(true);
  });

  it('keeps BLEND mode when material alpha < 1 on both textured and untextured materials', () => {
    const cutoutTex = makeRgbaTexture([0, 255, 255, 255]);
    const texturedGhost = new Material3D({
      baseColorTexture: cutoutTex,
      alphaMode: 'blend',
      alpha: 0.4,
    });
    const texturedCopy = cloneNormalizedGlbMaterial(texturedGhost);
    expect(texturedCopy.alphaMode).toBe('blend');
    expect(texturedCopy.alpha).toBeCloseTo(0.4, 5);
    expect(texturedCopy.state.blend).toBe(true);

    const glass = new Material3D({
      baseColor: 0x66ccff,
      alphaMode: 'blend',
      alpha: 0.35,
      doubleSided: true,
    });
    const glassCopy = cloneNormalizedGlbMaterial(glass);
    expect(glassCopy.alphaMode).toBe('blend');
    expect(glassCopy.alpha).toBeCloseTo(0.35, 5);
    expect(glassCopy.doubleSided).toBe(true);
    expect(glassCopy.state.blend).toBe(true);

    texturedCopy.destroy();
    texturedGhost.destroy();
    glassCopy.destroy();
    glass.destroy();
    cutoutTex.destroy(true);
  });

  it('repairs KHR_materials_transmission + alpha-channel textures coerced to opaque by @pixi/3d', () => {
    // Mirrors Blender GLB exports like mothprops/tree.glb where @pixi/3d coerces alphaMode to 'opaque'
    // and sets transmission, causing transparent leaf pixels to render as opaque quads.
    const leafTex = makeRgbaTexture([0, 0, 90, 150, 255, 255, 255, 255]);
    const src = new Material3D({
      label: 'Material.001',
      baseColorTexture: leafTex,
      alphaMode: 'opaque',
      doubleSided: true,
      transmission: { factor: 0.7 },
    });

    const copy = cloneNormalizedGlbMaterial(src, { visionBit: visionLighting3dBit });

    expect(copy).toBeInstanceOf(Material3D);
    if (!(copy instanceof Material3D)) {
      throw new Error('Expected Material3D');
    }
    expect(copy.transmission).toBeUndefined();
    expect(copy.alphaMode).toBe('blend');
    expect(copy.state.blend).toBe(true);
    expect(copy.state.depthMask).toBe(false);
    expect(copy.doubleSided).toBe(true);
    expect(copy._passBit & RenderPassBit.TRANSMISSION).toBe(0);
    expect(copy._passBit & RenderPassBit.TRANSPARENT).toBe(RenderPassBit.TRANSPARENT);

    copy.destroy();
    src.destroy();
    leafTex.destroy(true);
  });

  it('activates alpha transparency when an opaque-tagged GLB texture has transparent pixels', () => {
    const cutoutTex = makeRgbaTexture([0, 0, 255, 255]);
    const src = new Material3D({
      baseColorTexture: cutoutTex,
      alphaMode: 'opaque',
    });

    const copy = cloneNormalizedGlbMaterial(src);

    expect(copy.alphaMode).toBe('mask');
    expect(copy.doubleSided).toBe(true);

    copy.destroy();
    src.destroy();
    cutoutTex.destroy(true);
  });

  it('keeps truly opaque materials opaque and single-sided', () => {
    const opaqueTex = makeRgbaTexture([255, 255, 255, 255]);
    const src = new Material3D({
      baseColorTexture: opaqueTex,
      alphaMode: 'opaque',
      doubleSided: true,
    });

    const copy = cloneNormalizedGlbMaterial(src);

    expect(copy.alphaMode).toBe('opaque');
    expect(copy.doubleSided).toBe(false);
    expect(copy.state.blend).toBe(false);
    expect(copy.state.depthMask).toBe(true);

    copy.destroy();
    src.destroy();
    opaqueTex.destroy(true);
  });

  it('supports unlit FlatMaterial alpha channels and ghost previews', () => {
    const blendTex = makeRgbaTexture([0, 120, 180, 255]);
    const src = new FlatMaterial({
      baseColorTexture: blendTex,
      alphaMode: 'blend',
    });

    const normalCopy = cloneNormalizedGlbMaterial(src, { visionBit: visionLighting3dBit });
    expect(normalCopy.alphaMode).toBe('blend');
    expect(normalCopy.doubleSided).toBe(true);

    const ghostCopy = cloneNormalizedGlbMaterial(src, { ghost: true, visionBit: visionLighting3dBit });
    expect(ghostCopy.alphaMode).toBe('blend');
    expect(ghostCopy.alpha).toBeCloseTo(0.55, 5);
    expect(ghostCopy.extraBits).not.toContain(visionLighting3dBit);

    normalCopy.destroy();
    ghostCopy.destroy();
    src.destroy();
    blendTex.destroy(true);
  });
});
