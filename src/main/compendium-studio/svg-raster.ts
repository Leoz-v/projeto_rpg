import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import type * as ResvgWasm from '@resvg/resvg-wasm';

const MAX_SVG_BYTES = 1024 * 1024;
const MAX_SVG_DIMENSION = 16384;
const MAX_RASTER_DIMENSION = 1024;
const require = createRequire(import.meta.url);

type Rasterizer = typeof ResvgWasm;
let rasterizer: Promise<Rasterizer> | undefined;

function loadRasterizer(): Promise<Rasterizer> {
  return rasterizer ??= (async () => {
    const library = await import('@resvg/resvg-wasm');
    const wasm = await readFile(require.resolve('@resvg/resvg-wasm/index_bg.wasm'));
    await library.initWasm(Uint8Array.from(wasm));
    return library;
  })();
}

/** SVGs de pacotes nunca são registrados no protocolo de assets.
 * Renderiza apenas arte vetorial estática em WASM, sem DOM, fontes locais,
 * arquivos externos, URLs ou HTML. Limites também valem para o tamanho de saída.
 */
export async function rasterizeStudioSvg(bytes: Buffer): Promise<Buffer | undefined> {
  if (bytes.length === 0 || bytes.length > MAX_SVG_BYTES) return undefined;
  const svg = bytes.toString('utf8');
  // Rejeita documentos ativos, entidades e imagens raster incorporadas (bombas de descompressão).
  if (svg.includes('\uFFFD') || /<!\s*(?:doctype|entity)\b|<\s*(?:[\w.-]+:)?(?:script|foreignObject|image|feImage)\b|\bxml:base\s*=|@import\b/i.test(svg)) return undefined;
  if (!/<(?:[\w.-]+:)?svg(?:\s|>)/i.test(svg)) return undefined;
  // Só referências locais do próprio documento; resvg não recebe resolvedor de imagens.
  for (const match of svg.matchAll(/\b(?:[\w.-]+:)?href\s*=\s*(['"])(.*?)\1/gis)) {
    if (!/^#[\w.:-]+$/.test(match[2] ?? '')) return undefined;
  }
  for (const match of svg.matchAll(/url\(\s*(['"]?)(.*?)\1\s*\)/gis)) {
    if (!/^#[\w.:-]+$/.test(match[2] ?? '')) return undefined;
  }
  const { Resvg } = await loadRasterizer();
  const options = { font: { fontBuffers: [] as Uint8Array[] } };
  let image: InstanceType<typeof Resvg> | undefined;
  let rendered: ReturnType<InstanceType<typeof Resvg>['render']> | undefined;
  try {
    image = new Resvg(svg, options);
    const { width, height } = image;
    if (!Number.isFinite(width) || !Number.isFinite(height) || Math.min(width,height) < 1 || Math.max(width,height) > MAX_SVG_DIMENSION || image.imagesToResolve().length) return undefined;
    if (Math.max(width,height) > MAX_RASTER_DIMENSION) {
      image.free();
      image = undefined;
      image = new Resvg(svg, { ...options, fitTo: { mode: width >= height ? 'width' : 'height', value: MAX_RASTER_DIMENSION } });
    }
    rendered = image.render();
    if (rendered.width < 1 || rendered.height < 1 || rendered.width > MAX_RASTER_DIMENSION || rendered.height > MAX_RASTER_DIMENSION) return undefined;
    return Buffer.from(rendered.asPng());
  } catch {
    // Um documento malformado não impede a instalação das outras imagens.
    return undefined;
  } finally {
    rendered?.free();
    image?.free();
  }
}
