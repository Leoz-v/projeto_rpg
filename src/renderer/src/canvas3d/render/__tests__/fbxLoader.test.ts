import { Material3D, Model3D } from '@pixi/3d';
import { describe, expect, it } from 'vitest';
import { buildFbxSceneSource, loadFbx, parseFbxAscii, parseFbxBuffer } from '../loaders/fbxLoader';
import { cloneNormalizedGlbMaterial } from '../materialAlpha';
import { normalizeSceneSourceWinding } from '../meshWinding';
import { computeModelBaseScales, type WorldLabAssetEntry } from '../modelScalePolicy';

const SAMPLE_ASCII_FBX = `; FBX 7.4.0 project file
GlobalSettings:  {
  Properties70:  {
    P: "UnitScaleFactor", "double", "Number", "", 1
    P: "UpAxis", "int", "Integer", "", 1
  }
}
Objects:  {
  Geometry: 1000, "Geometry::CubeMesh", "Mesh" {
    Vertices: *24 {
      a: -50,0,-50, 50,0,-50, 50,100,-50, -50,100,-50, -50,0,50, 50,0,50, 50,100,50, -50,100,50
    }
    PolygonVertexIndex: *24 {
      a: 4,5,6,-8, 0,3,2,-2, 0,4,7,-4, 1,2,6,-6, 3,7,6,-3, 0,1,5,-5
    }
    LayerElementUV: 0 {
      MappingInformationType: "ByControlPoint"
      ReferenceInformationType: "Direct"
      UV: *16 {
        a: 0,0, 1,0, 1,1, 0,1, 0,0, 1,0, 1,1, 0,1
      }
    }
    LayerElementMaterial: 0 {
      MappingInformationType: "ByPolygon"
      ReferenceInformationType: "IndexToDirect"
      Materials: *6 {
        a: 0,0,0,1,1,1
      }
    }
  }
  Model: 2000, "Model::Cube", "Mesh" {
    Properties70:  {
      P: "Lcl Translation", "Lcl Translation", "", "A", 0, 0, 0
      P: "Lcl Rotation", "Lcl Rotation", "", "A", 0, 0, 0
      P: "Lcl Scaling", "Lcl Scaling", "", "A", 1, 1, 1
    }
  }
  Material: 3000, "Material::Stone", "" {
    Properties70:  {
      P: "DiffuseColor", "Color", "", "A", 0.5, 0.5, 0.55
      P: "Roughness", "Number", "", "A", 0.85
    }
  }
  Material: 3001, "Material::Flame", "" {
    Properties70:  {
      P: "DiffuseColor", "Color", "", "A", 1.0, 0.5, 0.1
      P: "EmissiveColor", "Color", "", "A", 1.0, 0.4, 0.0
      P: "Opacity", "Number", "", "A", 0.9
    }
  }
  AnimationStack: 4000, "AnimStack::IdleBob", "" {
  }
  AnimationLayer: 4001, "AnimLayer::BaseLayer", "" {
  }
  AnimationCurveNode: 4002, "AnimCurveNode::T", "" {
  }
  AnimationCurve: 4003, "AnimCurve::TY", "" {
    KeyTime: *2 {
      a: 0, 46186158000
    }
    KeyValueFloat: *2 {
      a: 0, 25
    }
  }
}
Connections:  {
  C: "OO", 2000, 0
  C: "OO", 1000, 2000
  C: "OO", 3000, 2000
  C: "OO", 3001, 2000
  C: "OO", 4001, 4000
  C: "OO", 4002, 4001
  C: "OP", 4002, 2000, "Lcl Translation"
  C: "OP", 4003, 4002, "d|Y"
}
`;

const encoder = new TextEncoder();

function concatBytes(parts: readonly Uint8Array[]): Uint8Array {
  let total = 0;
  for (const p of parts) total += p.byteLength;
  const out = new Uint8Array(total);
  let offset = 0;
  for (const p of parts) {
    out.set(p, offset);
    offset += p.byteLength;
  }
  return out;
}

async function deflateZlibWeb(raw: Uint8Array): Promise<Uint8Array> {
  const cs = new CompressionStream('deflate');
  const writer = cs.writable.getWriter();
  const copy = new Uint8Array(raw.byteLength);
  copy.set(raw);
  const writePromise = writer.write(copy).then(() => writer.close());
  const readPromise = new Response(cs.readable).arrayBuffer();
  const [, ab] = await Promise.all([writePromise, readPromise]);
  return new Uint8Array(ab);
}

async function buildBinaryFbx(version: 7400 | 7500, zUp = false): Promise<ArrayBuffer> {
  const is64 = version >= 7500;
  const nullSize = is64 ? 25 : 13;

  const writeNode = (name: string, props: Uint8Array[], children: Uint8Array[], startOffset: number): Uint8Array => {
    const nameBuf = encoder.encode(name);
    const propsBuf = concatBytes(props);
    const headerSize = nullSize + nameBuf.byteLength + propsBuf.byteLength;
    const childrenBuf =
      children.length > 0 ? concatBytes([...children, new Uint8Array(nullSize)]) : new Uint8Array(0);
    const endOffset = startOffset + headerSize + childrenBuf.byteLength;
    const head = new Uint8Array(nullSize);
    const dv = new DataView(head.buffer);
    if (is64) {
      dv.setBigUint64(0, BigInt(endOffset), true);
      dv.setBigUint64(8, BigInt(props.length), true);
      dv.setBigUint64(16, BigInt(propsBuf.byteLength), true);
      dv.setUint8(24, nameBuf.byteLength);
    } else {
      dv.setUint32(0, endOffset, true);
      dv.setUint32(4, props.length, true);
      dv.setUint32(8, propsBuf.byteLength, true);
      dv.setUint8(12, nameBuf.byteLength);
    }
    return concatBytes([head, nameBuf, propsBuf, childrenBuf]);
  };

  const propStr = (s: string): Uint8Array => {
    const b = encoder.encode(s);
    const out = new Uint8Array(5 + b.byteLength);
    const dv = new DataView(out.buffer);
    dv.setUint8(0, 0x53);
    dv.setUint32(1, b.byteLength, true);
    out.set(b, 5);
    return out;
  };
  const propI32 = (v: number): Uint8Array => {
    const out = new Uint8Array(5);
    const dv = new DataView(out.buffer);
    dv.setUint8(0, 0x49);
    dv.setInt32(1, v, true);
    return out;
  };
  const propI64 = (v: bigint): Uint8Array => {
    const out = new Uint8Array(9);
    const dv = new DataView(out.buffer);
    dv.setUint8(0, 0x4c);
    dv.setBigInt64(1, v, true);
    return out;
  };
  const propF64 = (v: number): Uint8Array => {
    const out = new Uint8Array(9);
    const dv = new DataView(out.buffer);
    dv.setUint8(0, 0x44);
    dv.setFloat64(1, v, true);
    return out;
  };
  const propF64ArrCompressed = async (vals: number[]): Promise<Uint8Array> => {
    const raw = new Uint8Array(vals.length * 8);
    const rdv = new DataView(raw.buffer);
    vals.forEach((v, i) => {
      rdv.setFloat64(i * 8, v, true);
    });
    const comp = await deflateZlibWeb(raw);
    const out = new Uint8Array(13 + comp.byteLength);
    const dv = new DataView(out.buffer);
    dv.setUint8(0, 0x64);
    dv.setUint32(1, vals.length, true);
    dv.setUint32(5, 1, true);
    dv.setUint32(9, comp.byteLength, true);
    out.set(comp, 13);
    return out;
  };
  const propI32ArrCompressed = async (vals: number[]): Promise<Uint8Array> => {
    const raw = new Uint8Array(vals.length * 4);
    const rdv = new DataView(raw.buffer);
    vals.forEach((v, i) => {
      rdv.setInt32(i * 4, v, true);
    });
    const comp = await deflateZlibWeb(raw);
    const out = new Uint8Array(13 + comp.byteLength);
    const dv = new DataView(out.buffer);
    dv.setUint8(0, 0x69);
    dv.setUint32(1, vals.length, true);
    dv.setUint32(5, 1, true);
    dv.setUint32(9, comp.byteLength, true);
    out.set(comp, 13);
    return out;
  };

  // Magic header (23 bytes) + 4-byte version
  const magic = new Uint8Array(27);
  const magicStr = 'Kaydara FBX Binary  \0\x1a\0';
  for (let i = 0; i < magicStr.length; i++) magic[i] = magicStr.charCodeAt(i);
  new DataView(magic.buffer).setUint32(23, version, true);
  let cursor = 27;

  // GlobalSettings -> Properties70 -> [UnitScaleFactor, UpAxis]
  const gsHead = nullSize + 'GlobalSettings'.length;
  const p70Head = nullSize + 'Properties70'.length;
  const p1 = writeNode(
    'P',
    [propStr('UnitScaleFactor'), propStr('double'), propStr('Number'), propStr(''), propF64(1)],
    [],
    cursor + gsHead + p70Head
  );
  const p2 = writeNode(
    'P',
    [propStr('UpAxis'), propStr('int'), propStr('Integer'), propStr(''), propI32(zUp ? 2 : 1)],
    [],
    cursor + gsHead + p70Head + p1.byteLength
  );
  const p70 = writeNode('Properties70', [], [p1, p2], cursor + gsHead);
  const gsNode = writeNode('GlobalSettings', [], [p70], cursor);
  cursor += gsNode.byteLength;

  // Objects -> [Geometry (zlib-compressed), Model]
  const objHead = nullSize + 'Objects'.length;
  const geomProps = [propI64(10n), propStr('Geometry::Tri\0\x01Geometry'), propStr('Mesh')];
  const geomHead = nullSize + 'Geometry'.length + concatBytes(geomProps).byteLength;
  const verts = zUp ? [-50, 0, 0, 50, 0, 0, 0, 0, 200] : [-50, 0, 0, 50, 0, 0, 0, 200, 0];
  const vNode = writeNode('Vertices', [await propF64ArrCompressed(verts)], [], cursor + objHead + geomHead);
  const pNode = writeNode(
    'PolygonVertexIndex',
    [await propI32ArrCompressed([0, 1, -3])],
    [],
    cursor + objHead + geomHead + vNode.byteLength
  );
  const geomNode = writeNode('Geometry', geomProps, [vNode, pNode], cursor + objHead);
  const modelProps = [propI64(20n), propStr('Model::TriModel\0\x01Model'), propStr('Mesh')];
  const modelNode = writeNode('Model', modelProps, [], cursor + objHead + geomNode.byteLength);
  const objectsNode = writeNode('Objects', [], [geomNode, modelNode], cursor);
  cursor += objectsNode.byteLength;

  // Connections
  const connHead = nullSize + 'Connections'.length;
  const c1 = writeNode('C', [propStr('OO'), propI64(20n), propI64(0n)], [], cursor + connHead);
  const c2 = writeNode('C', [propStr('OO'), propI64(10n), propI64(20n)], [], cursor + connHead + c1.byteLength);
  const connsNode = writeNode('Connections', [], [c1, c2], cursor);

  const full = concatBytes([magic, gsNode, objectsNode, connsNode, new Uint8Array(nullSize)]);
  const ab = new ArrayBuffer(full.byteLength);
  new Uint8Array(ab).set(full);
  return ab;
}

describe('fbxLoader', () => {
  it('matches .fbx URLs and FBX data URLs', () => {
    expect(loadFbx.test?.('vtt-3d://models/pack/hero.fbx')).toBe(true);
    expect(loadFbx.test?.('vtt-3d://models/pack/HERO.FBX')).toBe(true);
    expect(loadFbx.test?.('data:model/fbx;base64,AA==')).toBe(true);
    expect(loadFbx.test?.('vtt-3d://models/pack/hero.glb')).toBe(false);
    expect(loadFbx.test?.('vtt-3d://models/pack/hero.obj')).toBe(false);
  });

  it('parses ASCII FBX geometry, multi-materials, animations, and achieves full GLB parity', () => {
    const nodes = parseFbxAscii(SAMPLE_ASCII_FBX);
    const source = buildFbxSceneSource(nodes);

    expect(source.geometries).toHaveLength(1);
    expect(source.geometries[0]).toHaveLength(2);
    expect(source.materials).toHaveLength(2);
    expect(source.material['Stone']).toBeInstanceOf(Material3D);
    expect(source.material['Flame']?.alphaMode).toBe('blend');

    expect(Object.keys(source.animations)).toEqual(['IdleBob']);
    expect(source.animations['IdleBob']?.duration).toBeCloseTo(1.0, 3);

    expect(() => normalizeSceneSourceWinding(source)).not.toThrow();
    const model = new Model3D({ source, label: 'test_fbx' });
    expect(model.player).toBeDefined();
    expect(model.player?.animationLabels).toEqual(['IdleBob']);

    const flameMats: Material3D[] = [];
    model.materials = (mat) => cloneNormalizedGlbMaterial(mat, { flameOut: flameMats });
    expect(flameMats.length).toBe(1);

    const bounds = model.getLocalBounds();
    const size = bounds.getSize();
    expect(size.x).toBeCloseTo(1.0, 3);
    expect(size.y).toBeCloseTo(1.0, 3);
    expect(size.z).toBeCloseTo(1.0, 3);

    const entry: WorldLabAssetEntry = {
      key: 'custom.cube',
      pack: 'custom',
      name: 'Cube',
      glbUrl: 'vtt-3d://models/custom/cube.fbx',
      format: 'fbx',
      unitsPerTile: 1,
      nominalWidthTiles: 1,
      nominalLengthTiles: 1,
      fitFootprint: false,
      anchor: 'BOUNDS_MIN',
      category: 'prop',
      hasAnimation: true,
      animations: ['IdleBob'],
    };
    const scales = computeModelBaseScales(entry, size, 'auto_dnd');
    expect(scales.x).toBeCloseTo(scales.y, 5);
    expect(scales.y).toBeCloseTo(scales.z, 5);

    model.destroy({ children: true });
    source.destroy();
  });

  it('parses Binary FBX v7400 (32-bit offsets) with zlib-compressed arrays', async () => {
    const ab = await buildBinaryFbx(7400, false);
    const nodes = await parseFbxBuffer(ab);
    const source = buildFbxSceneSource(nodes);

    const model = new Model3D({ source });
    const size = model.getLocalBounds().getSize();
    expect(size.x).toBeCloseTo(1.0, 3);
    expect(size.y).toBeCloseTo(2.0, 3);
    model.destroy({ children: true });
    source.destroy();
  });

  it('parses Binary FBX v7500 (64-bit offsets) and converts Z-up to Y-up', async () => {
    const ab = await buildBinaryFbx(7500, true);
    const nodes = await parseFbxBuffer(ab);
    const source = buildFbxSceneSource(nodes);

    const model = new Model3D({ source });
    const size = model.getLocalBounds().getSize();
    expect(size.x).toBeCloseTo(1.0, 3);
    expect(size.y).toBeCloseTo(2.0, 3);
    model.destroy({ children: true });
    source.destroy();
  });
});
