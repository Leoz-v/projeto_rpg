import { createHash, randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { open, type FileHandle } from 'node:fs/promises';
import { join } from 'node:path';
import { glbProblem, hasGlbHeader } from './glb';
import { isSafeSvg, MAX_SVG_BYTES } from './svg';
import { type AssetMime, MAX_ASSET_BYTES, Sha256Schema } from '../../shared/protocol';

/**
 * Assets endereçados pelo SHA-256 do conteúdo (CLAUDE.md): cada arquivo é
 * gravado uma vez em `<pasta>/<2 primeiros>/<sha256>` e nunca muda. O mesmo
 * armazenamento serve o Host (o que o mestre importou) e o cliente (o cache do
 * que já baixou). A existência do arquivo é a fonte da verdade: não há índice.
 */

export class AssetError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AssetError';
  }
}

export interface StoredAsset {
  sha256: string;
  mime: AssetMime;
  size: number;
}

export interface AssetDownloadSource {
  size: number;
  mime: AssetMime;
  read(offset: number, length: number): Promise<Buffer>;
  close(): Promise<void>;
}

async function readSlice(file: FileHandle, offset: number, length: number): Promise<Buffer> {
  const bytes = Buffer.allocUnsafe(length);
  let filled = 0;
  while (filled < length) {
    const { bytesRead } = await file.read(bytes, filled, length - filled, offset + filled);
    if (bytesRead === 0) throw new AssetError('Asset incompleto');
    filled += bytesRead;
  }
  return bytes;
}

/** O JSON já foi validado no put; aqui só identificamos o tipo sem reler o documento inteiro. */
async function downloadMime(file: FileHandle, size: number, signal: AbortSignal): Promise<AssetMime | undefined> {
  const head = await readSlice(file, 0, Math.min(size, 4_096));
  const media = sniffRasterMime(head) ?? sniffVideoMime(head) ?? sniffAudioMime(head);
  if (media) return media;
  if (hasGlbHeader(head)) return 'model/gltf-binary';
  let start = startsWith(head, [0xef, 0xbb, 0xbf]) ? 3 : 0;
  let offset = 0;
  let part = head;
  for (;;) {
    signal.throwIfAborted();
    for (let i = start; i < part.length; i++) {
      const b = part[i];
      if (b !== 0x20 && b !== 0x09 && b !== 0x0a && b !== 0x0d) {
        if (b === 0x3c && size <= MAX_SVG_BYTES) {
          const bytes = size <= head.length ? head : await readSlice(file, 0, size);
          return isSafeSvg(bytes) ? 'image/svg+xml' : undefined;
        }
        return b === 0x7b ? 'application/json' : undefined;
      }
    }
    offset += part.length;
    if (offset >= size) return undefined;
    part = await readSlice(file, offset, Math.min(4_096, size - offset));
    start = 0;
  }
}

export function sha256Hex(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex');
}

const startsWith = (bytes: Uint8Array, signature: readonly number[], offset = 0): boolean => signature.every((b, i) => bytes[offset + i] === b);

/** O tipo da imagem pela assinatura dos primeiros bytes; `undefined` se não for PNG, JPEG nem WebP. */
function sniffRasterMime(bytes: Uint8Array): Extract<AssetMime, `image/${string}`> | undefined {
  if (startsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'image/png';
  if (startsWith(bytes, [0xff, 0xd8, 0xff])) return 'image/jpeg';
  // RIFF....WEBP
  if (startsWith(bytes, [0x52, 0x49, 0x46, 0x46]) && startsWith(bytes, [0x57, 0x45, 0x42, 0x50], 8)) return 'image/webp';
  return undefined;
}

/** Identifica imagens rasterizadas ou um documento SVG estático inteiramente validado. */
export function sniffImageMime(bytes: Uint8Array): Extract<AssetMime, `image/${string}`> | undefined {
  return sniffRasterMime(bytes) ?? (isSafeSvg(bytes) ? 'image/svg+xml' : undefined);
}

/** Identifica vídeos WebM (EBML/webm) ou MP4 (ISO BMFF ftyp) para mapas e tokens animados. */
export function sniffVideoMime(bytes: Uint8Array): Extract<AssetMime, `video/${string}`> | undefined {
  if (bytes.length < 12) return undefined;
  // WebM: cabeçalho EBML (0x1A 0x45 0xDF 0xA3) contendo o DocType "webm" nos primeiros bytes.
  if (startsWith(bytes, [0x1a, 0x45, 0xdf, 0xa3])) {
    const header = Buffer.from(bytes.buffer, bytes.byteOffset, Math.min(bytes.byteLength, 64));
    if (header.includes('webm')) return 'video/webm';
  }
  // MP4 / ISO BMFF: caixa `ftyp` no deslocamento 4 com tamanho válido (>= 8).
  if (startsWith(bytes, [0x66, 0x74, 0x79, 0x70], 4)) {
    const boxSize = (((bytes[0] ?? 0) << 24) | ((bytes[1] ?? 0) << 16) | ((bytes[2] ?? 0) << 8) | (bytes[3] ?? 0)) >>> 0;
    if (boxSize >= 8 && boxSize <= 1024) return 'video/mp4';
  }
  return undefined;
}

/** Identifica qualquer mídia visual suportada (imagens estáticas ou vídeos WebM/MP4). */
export function sniffVisualMime(bytes: Uint8Array): Extract<AssetMime, `image/${string}` | `video/${string}`> | undefined {
  return sniffImageMime(bytes) ?? sniffVideoMime(bytes);
}

/** O tipo do áudio pela assinatura; `undefined` se não for MP3, OGG, WAV nem FLAC (nota 0290). */
export function sniffAudioMime(bytes: Uint8Array): Extract<AssetMime, `audio/${string}`> | undefined {
  if (startsWith(bytes, [0x4f, 0x67, 0x67, 0x53])) return 'audio/ogg';
  if (startsWith(bytes, [0x66, 0x4c, 0x61, 0x43])) return 'audio/flac';
  // RIFF....WAVE
  if (startsWith(bytes, [0x52, 0x49, 0x46, 0x46]) && startsWith(bytes, [0x57, 0x41, 0x56, 0x45], 8)) return 'audio/wav';
  // MP3: a etiqueta ID3, ou o começo de um quadro MPEG (a camada zero é AAC, que não entra).
  const second = bytes[1] ?? 0;
  if (startsWith(bytes, [0x49, 0x44, 0x33]) || (bytes[0] === 0xff && (second & 0xe0) === 0xe0 && (second & 0x06) !== 0)) return 'audio/mpeg';
  return undefined;
}

/** O tipo do asset, ou `undefined` se não for imagem, vídeo, áudio, modelo GLB nem objeto JSON válido. */
export function sniffMime(bytes: Uint8Array): AssetMime | undefined {
  const media = sniffVisualMime(bytes) ?? sniffAudioMime(bytes);
  if (media) return media;
  if (hasGlbHeader(bytes)) return glbProblem(bytes) === null ? 'model/gltf-binary' : undefined;
  // Objeto JSON UTF-8 (documentos de mapa 3D).
  let i = 0;
  if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) i = 3;
  while (i < bytes.length && (bytes[i] === 0x20 || bytes[i] === 0x09 || bytes[i] === 0x0a || bytes[i] === 0x0d)) i += 1;
  if (bytes[i] === 0x7b) {
    try {
      const parsed: unknown = JSON.parse(Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString('utf8'));
      if (parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)) return 'application/json';
    } catch {
      return undefined;
    }
  }
  return undefined;
}

export class AssetStore {
  constructor(private readonly dir: string) {}

  private pathOf(sha256: string): string {
    if (!Sha256Schema.safeParse(sha256).success) throw new AssetError('SHA-256 inválido');
    return join(this.dir, sha256.slice(0, 2), sha256);
  }

  has(sha256: string): boolean {
    return Sha256Schema.safeParse(sha256).success && existsSync(this.pathOf(sha256));
  }

  /** O conteúdo e o tipo, ou `undefined` se não existe. */
  read(sha256: string): { bytes: Buffer; mime: AssetMime } | undefined {
    if (!this.has(sha256)) return undefined;
    const bytes = readFileSync(this.pathOf(sha256));
    const mime = sniffMime(bytes);
    return mime ? { bytes, mime } : undefined;
  }

  /** Abre um asset imutável para download sem carregar o arquivo em memória. */
  async openDownload(sha256: string, signal: AbortSignal): Promise<AssetDownloadSource | undefined> {
    signal.throwIfAborted();
    let file: FileHandle;
    try {
      file = await open(this.pathOf(sha256), 'r');
    } catch (err: unknown) {
      if (err instanceof Error && 'code' in err && err.code === 'ENOENT') return undefined;
      throw err;
    }
    let handedOff = false;
    try {
      const stats = await file.stat();
      if (!stats.isFile() || stats.size < 1 || stats.size > MAX_ASSET_BYTES) return undefined;
      signal.throwIfAborted();
      const mime = await downloadMime(file, stats.size, signal);
      signal.throwIfAborted();
      if (!mime) return undefined;
      handedOff = true;
      return {
        size: stats.size, mime,
        read: (offset, length) => readSlice(file, offset, length),
        close: () => file.close(),
      };
    } finally {
      if (!handedOff) await file.close();
    }
  }

  /**
   * Valida e grava. `expected`: o hash anunciado (asset recebido do Host);
   * se não bater, nada é gravado. Gravar de novo o mesmo conteúdo não faz nada.
   */
  put(bytes: Uint8Array, expected?: string): StoredAsset {
    if (bytes.length === 0) throw new AssetError('Arquivo vazio');
    if (bytes.length > MAX_ASSET_BYTES) throw new AssetError('Arquivo maior que 32 MiB');
    const mime = sniffMime(bytes);
    if (!mime) throw new AssetError('Formato não suportado: use PNG, JPEG, WebP, SVG estático, WebM, MP4, MP3, OGG, WAV, FLAC, GLB ou JSON de mapa 3D');
    const sha256 = sha256Hex(bytes);
    if (expected !== undefined && expected !== sha256) throw new AssetError('O conteúdo não confere com o SHA-256');

    const target = this.pathOf(sha256);
    if (!existsSync(target)) {
      mkdirSync(join(this.dir, sha256.slice(0, 2)), { recursive: true });
      // Grava num temporário e renomeia: um arquivo com esse nome está sempre completo.
      const temp = `${target}.${randomUUID()}.tmp`;
      try {
        writeFileSync(temp, bytes);
        renameSync(temp, target);
      } catch (err: unknown) {
        rmSync(temp, { force: true });
        throw err;
      }
    }
    return { sha256, mime, size: bytes.length };
  }
}
