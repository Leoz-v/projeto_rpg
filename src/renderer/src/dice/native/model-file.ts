import { BufferAttribute, BufferGeometry, Mesh, MeshStandardMaterial } from 'three';
import { z } from 'zod';
import { createDieGeometry, type DieKind } from './geometry';
import { createDieMesh } from './mesh';
import { cutGeometry, MAX_TRIANGLES, packModel, type Cut } from './die-model';

const offset = z.number().int().nonnegative().max(2 * 1024 * 1024);
const glb = z.object({
  asset: z.object({ version: z.literal('2.0') }),
  buffers: z.array(z.object({ byteLength: offset, uri: z.never().optional() })).length(1),
  bufferViews: z.array(z.object({
    buffer: z.literal(0), byteOffset: offset.default(0), byteLength: offset,
    byteStride: z.number().int().min(4).max(252).optional(),
  })).max(128),
  accessors: z.array(z.object({
    bufferView: offset, byteOffset: offset.default(0), componentType: offset, count: offset,
    type: z.string(), sparse: z.never().optional(),
  })).max(128),
  meshes: z.array(z.object({
    primitives: z.array(z.object({
      mode: z.literal(4).optional(), attributes: z.object({ POSITION: offset }), indices: offset.optional(),
    })).length(1),
  })).length(1),
});

/** Read just local triangle coordinates. Never load a scene, URI, image or extension. */
function readPositions(bytes: ArrayBuffer) {
  const file = new DataView(bytes);
  const word = (start: number) => file.getUint32(start, true);
  if (word(0) !== 0x46546c67 || word(4) !== 2 || word(8) !== bytes.byteLength || word(16) !== 0x4e4f534a) throw new Error();
  const jsonLength = word(12);
  const bin = 20 + jsonLength;
  if (jsonLength > 256 * 1024 || word(bin + 4) !== 0x004e4942 || bin + 8 + word(bin) !== bytes.byteLength) throw new Error();
  const data = glb.parse(JSON.parse(new TextDecoder().decode(new Uint8Array(bytes, 20, jsonLength))) as unknown);
  const buffer = data.buffers[0];
  const primitive = data.meshes[0]?.primitives[0];
  if (!buffer || !primitive) throw new Error();
  const binary = new DataView(bytes, bin + 8, buffer.byteLength);
  function accessor(index: number, position: boolean) {
    const a = data.accessors[index];
    if (!a || a.count < 1 || a.count > MAX_TRIANGLES * 3) throw new Error();
    const view = data.bufferViews[a.bufferView];
    if (!view || view.byteLength + view.byteOffset > binary.byteLength) throw new Error();
    if (position ? a.type !== 'VEC3' || a.componentType !== 5126
      : a.type !== 'SCALAR' || ![5121, 5123, 5125].includes(a.componentType)) throw new Error();
    const width = position ? 12 : a.componentType === 5121 ? 1 : a.componentType === 5123 ? 2 : 4;
    const stride = view.byteStride ?? width;
    if (stride < width || a.byteOffset + (a.count - 1) * stride + width > view.byteLength) throw new Error();
    const start = view.byteOffset + a.byteOffset;
    return { count: a.count, width, at: (i: number) => start + i * stride };
  }
  const vertices = accessor(primitive.attributes.POSITION, true);
  const indices = primitive.indices === undefined ? undefined : accessor(primitive.indices, false);
  const count = indices?.count ?? vertices.count;
  if (count % 3) throw new Error();
  const result = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    const index = !indices ? i : indices.width === 1 ? binary.getUint8(indices.at(i))
      : indices.width === 2 ? binary.getUint16(indices.at(i), true) : binary.getUint32(indices.at(i), true);
    if (index >= vertices.count) throw new Error();
    for (let c = 0; c < 3; c++) result[i * 3 + c] = binary.getFloat32(vertices.at(index) + c * 4, true);
  }
  return result;
}

export async function importDieBody(kind: DieKind, file: File) {
  if (file.size > 2 * 1024 * 1024) throw new Error('O arquivo GLB excede 2 MB.');
  let positions: Float32Array;
  try { positions = readPositions(await file.arrayBuffer()); }
  catch { throw new Error('Use um GLB 2.0 sem compressão, com uma única malha e até 2.048 triângulos.'); }
  return packModel(kind, positions);
}

export async function downloadTemplate(kind: DieKind, cut: Cut) {
  const { GLTFExporter } = await import('three/addons/exporters/GLTFExporter.js');
  const data = createDieMesh(cutGeometry(createDieGeometry(kind), cut === 'standard' ? undefined : cut));
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(data.positions, 3));
  geometry.setAttribute('normal', new BufferAttribute(data.normals, 3));
  geometry.setIndex(new BufferAttribute(data.indices, 1));
  const body = new Mesh(geometry, new MeshStandardMaterial());
  body.name = kind;
  try {
    const bytes = await new GLTFExporter().parseAsync(body, { binary: true });
    if (!(bytes instanceof ArrayBuffer)) throw new Error('Não foi possível exportar o molde.');
    const link = document.createElement('a');
    const url = URL.createObjectURL(new Blob([bytes], { type: 'model/gltf-binary' }));
    link.href = url;
    link.download = 'molde-' + kind + '.glb';
    link.click();
    setTimeout(() => { URL.revokeObjectURL(url); }, 1000);
  } finally {
    geometry.dispose();
    body.material.dispose();
  }
}
