import { Material3D, Model3D } from '@pixi/3d';
import { Texture } from 'pixi.js';
import { describe, expect, it } from 'vitest';
import { buildObjSceneSource, loadObj, parseMtlText, parseObjText } from '../loaders/objLoader';
import { cloneNormalizedGlbMaterial } from '../materialAlpha';
import { normalizeSceneSourceWinding } from '../meshWinding';
import { computeModelBaseScales, type WorldLabAssetEntry } from '../modelScalePolicy';

const SAMPLE_OBJ = `
# Sample multi-material crate with quads, flipped UVs, negative indices, and vertex colors
mtllib crate.mtl

o CrateBody
v -0.5 0.0 -0.5 1.0 0.5 0.0
v  0.5 0.0 -0.5 1.0 0.5 0.0
v  0.5 1.0 -0.5 1.0 0.5 0.0
v -0.5 1.0 -0.5 1.0 0.5 0.0
v -0.5 0.0  0.5
v  0.5 0.0  0.5
v  0.5 1.0  0.5
v -0.5 1.0  0.5

vt 0.0 0.0
vt 1.0 0.0
vt 1.0 1.0
vt 0.0 1.0

vn 0.0 0.0 1.0

usemtl Wood
f 5/1/1 6/2/1 7/3/1 8/4/1

usemtl IronBand
# Negative relative indices without normals (auto flat normals)
f -8/1 -7/2 -6/3 -5/4
`;

const SAMPLE_MTL = `
newmtl Wood
Kd 0.6 0.4 0.2
Ns 120
map_Kd -s 1 1 1 textures\\wood_albedo.png
map_Bump -bm 0.8 textures/wood_normal.png

newmtl IronBand
Kd 0.25 0.25 0.28
Ke 0.1 0.05 0.0
d 0.85
Pm 0.8
Pr 0.35
`;

describe('objLoader', () => {
  it('matches .obj URLs and model/obj data URLs', () => {
    expect(loadObj.test?.('vtt-3d://models/pack/crate.obj')).toBe(true);
    expect(loadObj.test?.('vtt-3d://models/pack/CRATE.OBJ')).toBe(true);
    expect(loadObj.test?.('data:model/obj;base64,diAwIDAgMA==')).toBe(true);
    expect(loadObj.test?.('vtt-3d://models/pack/crate.glb')).toBe(false);
    expect(loadObj.test?.('vtt-3d://models/pack/crate.fbx')).toBe(false);
  });

  it('parses MTL colors, PBR extensions, transparency, and texture directives', () => {
    const mtl = parseMtlText(SAMPLE_MTL);
    const wood = mtl.get('Wood');
    expect(wood).toBeDefined();
    expect(wood?.baseColor).toEqual([0.6, 0.4, 0.2]);
    expect(wood?.diffuseMap).toBe('textures/wood_albedo.png');
    expect(wood?.normalMap).toBe('textures/wood_normal.png');
    expect(wood?.normalScale).toBeCloseTo(0.8, 4);

    const iron = mtl.get('IronBand');
    expect(iron).toBeDefined();
    expect(iron?.alpha).toBeCloseTo(0.85, 4);
    expect(iron?.metallic).toBeCloseTo(0.8, 4);
    expect(iron?.roughness).toBeCloseTo(0.35, 4);
    expect(iron?.emissiveColor).toEqual([0.1, 0.05, 0]);
  });

  it('parses OBJ quads, flipped V coordinates, negative indices, and generates fallback normals', () => {
    const parsed = parseObjText(SAMPLE_OBJ);
    expect(parsed.mtlLibs).toEqual(['crate.mtl']);
    expect(parsed.objects).toHaveLength(1);

    const obj = parsed.objects[0]!;
    expect(obj.name).toBe('CrateBody');
    expect(obj.primitives).toHaveLength(2);

    const woodPrim = obj.primitives.find((p) => p.materialName === 'Wood')!;
    expect(woodPrim.indices.length).toBe(6); // 1 quad -> 2 triangles
    expect(woodPrim.uvs).toBeDefined();
    // vt 0.0 0.0 -> flipped V = 1.0; vt 1.0 1.0 -> flipped V = 0.0
    expect(woodPrim.uvs![1]).toBeCloseTo(1, 5);
    expect(woodPrim.uvs![5]).toBeCloseTo(0, 5);

    const ironPrim = obj.primitives.find((p) => p.materialName === 'IronBand')!;
    expect(ironPrim.indices.length).toBe(6);
    expect(ironPrim.colors).toBeDefined();
    expect(ironPrim.normals.length).toBe(ironPrim.positions.length);
  });

  it('builds a Scene3DSource with full GLB parity (Model3D, winding, material normalization, scaling)', () => {
    const parsed = parseObjText(SAMPLE_OBJ);
    const mtl = parseMtlText(SAMPLE_MTL);
    const textures = new Map<string, Texture>([['textures/wood_albedo.png', Texture.WHITE]]);
    const source = buildObjSceneSource(parsed, mtl, textures);

    expect(source.geometries).toHaveLength(1);
    expect(source.geometries[0]).toHaveLength(2);
    expect(source.materials).toHaveLength(2);
    expect(source.material['Wood']).toBeInstanceOf(Material3D);
    expect(source.material['IronBand']?.alphaMode).toBe('blend');

    // Winding repair runs cleanly without throwing
    expect(() => normalizeSceneSourceWinding(source)).not.toThrow();

    // Model3D instantiation, bounds, material cloning, and scale policy all match GLB flow
    const model = new Model3D({ source, label: 'test_obj' });
    model.materials = (mat) => cloneNormalizedGlbMaterial(mat);
    const bounds = model.getLocalBounds();
    const size = bounds.getSize();
    expect(size.x).toBeCloseTo(1.0, 3);
    expect(size.y).toBeCloseTo(1.0, 3);
    expect(size.z).toBeCloseTo(1.0, 3);

    const entry: WorldLabAssetEntry = {
      key: 'custom.crate',
      pack: 'custom',
      name: 'Crate',
      glbUrl: 'vtt-3d://models/custom/crate.obj',
      format: 'obj',
      unitsPerTile: 1,
      nominalWidthTiles: 1,
      nominalLengthTiles: 1,
      fitFootprint: false,
      anchor: 'BOUNDS_MIN',
      category: 'prop',
    };
    const scales = computeModelBaseScales(entry, size, 'auto_dnd');
    expect(scales.x).toBeCloseTo(scales.y, 5);
    expect(scales.y).toBeCloseTo(scales.z, 5);

    model.destroy({ children: true });
    source.destroy();
  });
});
