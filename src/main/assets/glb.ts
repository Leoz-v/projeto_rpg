import { MAX_MODEL_BYTES, MAX_MODEL_JOINTS, MAX_MODEL_TRIANGLES } from '../../shared/protocol';

/**
 * Modelos 3D das miniaturas (nota 0397): só glTF binário (`.glb`) com tudo
 * dentro do arquivo. O Host confere antes de guardar e de enviar à mesa.
 */

const MAGIC = 0x46546c67; // "glTF"
const JSON_CHUNK = 0x4e4f534a; // "JSON"
const HEADER_BYTES = 12;
const CHUNK_HEADER_BYTES = 8;

/** Extensões exigidas que a tela desenha sem um decodificador à parte. */
const SUPPORTED_EXTENSIONS = new Set([
  'KHR_texture_transform', 'KHR_mesh_quantization', 'KHR_lights_punctual', 'KHR_node_visibility', 'EXT_texture_webp',
  'KHR_materials_unlit', 'KHR_materials_emissive_strength', 'KHR_materials_specular', 'KHR_materials_ior', 'KHR_materials_clearcoat',
  'KHR_materials_sheen', 'KHR_materials_transmission', 'KHR_materials_volume', 'KHR_materials_iridescence', 'KHR_materials_anisotropy',
]);

export function hasGlbHeader(bytes: Uint8Array): boolean {
  return bytes.length >= 4 && bytes[0] === 0x67 && bytes[1] === 0x6c && bytes[2] === 0x54 && bytes[3] === 0x46;
}

const record = (value: unknown): Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
const list = (value: unknown): Record<string, unknown>[] => (Array.isArray(value) ? value.map(record) : []);

/** O motivo da recusa em pt-BR, ou `null` se o modelo serve para uma miniatura. */
export function glbProblem(bytes: Uint8Array): string | null {
  if (bytes.length > MAX_MODEL_BYTES) return `Modelo maior que ${String(MAX_MODEL_BYTES / 1024 / 1024)} MiB`;
  if (bytes.length < HEADER_BYTES + CHUNK_HEADER_BYTES) return 'Arquivo GLB inválido';
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getUint32(0, true) !== MAGIC) return 'Formato não suportado: use um arquivo GLB';
  if (view.getUint32(4, true) !== 2) return 'Só GLB da versão 2 é aceito';
  if (view.getUint32(8, true) !== bytes.length) return 'Arquivo GLB incompleto';
  const jsonLength = view.getUint32(12, true);
  if (view.getUint32(16, true) !== JSON_CHUNK || HEADER_BYTES + CHUNK_HEADER_BYTES + jsonLength > bytes.length) return 'Arquivo GLB inválido';

  let doc: Record<string, unknown>;
  try {
    const start = HEADER_BYTES + CHUNK_HEADER_BYTES;
    doc = record(JSON.parse(Buffer.from(bytes.buffer, bytes.byteOffset + start, jsonLength).toString('utf8')) as unknown);
  } catch {
    return 'Arquivo GLB inválido';
  }

  // Nada fora do arquivo: um endereço faria a tela de cada jogador buscar algo na rede.
  for (const part of [...list(doc.buffers), ...list(doc.images)]) {
    if (part.uri !== undefined && !(typeof part.uri === 'string' && part.uri.startsWith('data:'))) {
      return 'O modelo depende de outros arquivos: exporte com as texturas embutidas';
    }
  }
  const required = Array.isArray(doc.extensionsRequired) ? doc.extensionsRequired : [];
  if (required.some((name) => typeof name !== 'string' || !SUPPORTED_EXTENSIONS.has(name))) {
    return 'O modelo usa compressão ou recurso não suportado: exporte o GLB sem compressão (Draco, Meshopt ou KTX2)';
  }

  const accessors = list(doc.accessors);
  let triangles = 0;
  for (const mesh of list(doc.meshes)) {
    for (const primitive of list(mesh.primitives)) {
      const index = typeof primitive.indices === 'number' ? primitive.indices : record(primitive.attributes).POSITION;
      const count = typeof index === 'number' ? accessors[index]?.count : undefined;
      if (typeof count !== 'number' || !Number.isSafeInteger(count) || count < 0) return 'Arquivo GLB inválido';
      triangles += count / 3;
    }
  }
  if (triangles === 0) return 'O modelo não tem nenhuma malha';
  if (triangles > MAX_MODEL_TRIANGLES) {
    return `Modelo detalhado demais para a mesa: ${Math.round(triangles).toLocaleString('pt-BR')} triângulos, o limite é ${MAX_MODEL_TRIANGLES.toLocaleString('pt-BR')}`;
  }
  if (list(doc.skins).some((skin) => Array.isArray(skin.joints) && skin.joints.length > MAX_MODEL_JOINTS)) {
    return `O esqueleto passa de ${String(MAX_MODEL_JOINTS)} ossos`;
  }
  return null;
}
