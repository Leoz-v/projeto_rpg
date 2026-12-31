/**
 * Como a imagem do token é desenhada (nota 0393): `portrait` é recortada no
 * disco com moldura; `ready` já vem pronta, com fundo transparente (token
 * redondo com moldura própria ou figura vista de cima), e aparece inteira.
 */
export type TokenArtworkKind = 'portrait' | 'ready';

/** Lado da amostra reduzida: basta para ler o contorno sem percorrer a imagem inteira. */
const SAMPLE_SIDE = 64;
/** Abaixo disto o pixel conta como fundo; acima do zero, tolera sombras suaves e ruído de compressão. */
const CLEAR_ALPHA = 64;
/** Um token redondo rente às bordas toca cerca de um quarto de cada lado; um retrato cortado, bem mais. */
const MAX_SIDE_COVERAGE = 0.5;

/** Classifica pela transparência das bordas. `pixels` é RGBA, linha a linha. */
export function classifyArtwork(pixels: ArrayLike<number>, width: number, height: number): TokenArtworkKind {
  if (width < 2 || height < 2) return 'portrait';
  const solid = (x: number, y: number): boolean => (pixels[(y * width + x) * 4 + 3] ?? 255) >= CLEAR_ALPHA;
  const covered = (length: number, at: (i: number) => boolean): boolean => {
    let count = 0;
    for (let i = 0; i < length; i++) if (at(i)) count++;
    return count / length > MAX_SIDE_COVERAGE;
  };
  const touchesFrame = covered(width, (x) => solid(x, 0)) || covered(width, (x) => solid(x, height - 1)) ||
    covered(height, (y) => solid(0, y)) || covered(height, (y) => solid(width - 1, y));
  return touchesFrame ? 'portrait' : 'ready';
}

/** Tamanho na área quadrada, sem deformar: o retrato a preenche, a arte pronta cabe inteira. */
export function artworkSize(kind: TokenArtworkKind, width: number, height: number, side: number): { width: number; height: number } {
  if (width <= 0 || height <= 0) return { width: side, height: side };
  const scale = kind === 'portrait' ? side / Math.min(width, height) : side / Math.max(width, height);
  return { width: width * scale, height: height * scale };
}

const known = new WeakMap<object, TokenArtworkKind>();

/** Lê a imagem já carregada uma vez só. Sem conseguir lê-la, trata como retrato. */
export function artworkKindOf(resource: unknown): TokenArtworkKind {
  if (!(resource instanceof HTMLImageElement || resource instanceof HTMLCanvasElement || resource instanceof HTMLVideoElement)) return 'portrait';
  const cached = known.get(resource);
  if (cached) return cached;
  let kind: TokenArtworkKind = 'portrait';
  const canvas = document.createElement('canvas');
  canvas.width = SAMPLE_SIDE;
  canvas.height = SAMPLE_SIDE;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (ctx) {
    try {
      ctx.drawImage(resource, 0, 0, SAMPLE_SIDE, SAMPLE_SIDE);
      kind = classifyArtwork(ctx.getImageData(0, 0, SAMPLE_SIDE, SAMPLE_SIDE).data, SAMPLE_SIDE, SAMPLE_SIDE);
    } catch {
      // Imagem ilegível para o canvas: segue como retrato.
    }
  }
  known.set(resource, kind);
  return kind;
}
