import { SaxesParser } from 'saxes';

export const MAX_SVG_BYTES = 1024 * 1024;
const SVG = 'http://www.w3.org/2000/svg';
const XLINK = 'http://www.w3.org/1999/xlink';
const XML = 'http://www.w3.org/XML/1998/namespace';
const XMLNS = 'http://www.w3.org/2000/xmlns/';
const MAX_DIMENSION = 16384;
const STATIC_ELEMENTS = new Set([
  'svg', 'g', 'defs', 'path', 'rect', 'circle', 'ellipse', 'line', 'polygon', 'polyline',
  'title', 'desc', 'symbol', 'use', 'linearGradient', 'radialGradient', 'stop',
  'clipPath', 'mask', 'pattern', 'text', 'tspan', 'textPath', 'marker',
]);
const LOCAL_REFERENCE = /^#[\w.:-]+$/u;
const DIMENSION = /^(\d+(?:\.\d+)?|\.\d+)(px|%)?$/u;

function validDimension(value: string): boolean {
  const match = DIMENSION.exec(value.trim());
  if (!match) return false;
  const n = Number(match[1]);
  return n > 0 && n <= (match[2] === '%' ? 100 : MAX_DIMENSION);
}

/** Valida o XML inteiro (nunca apenas a assinatura). Somente vetores estáticos:
 * sem scripts, HTML, fontes/recursos externos, entidades, animações ou imagens
 * raster embutidas. Os valores das referências já foram decodificados pelo XML.
 * A política do protocolo acrescenta CSP e sandbox ao SVG servido.
 */
export function isSafeSvg(bytes: Uint8Array): boolean {
  if (!bytes.length || bytes.length > MAX_SVG_BYTES) return false;
  let text: string;
  try { text = new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch { return false; }
  if (!text.trimStart().startsWith('<')) return false;
  let depth = 0, nodes = 0, rootSeen = false;
  const fail = (): never => { throw new Error('SVG incompatível ou inseguro'); };
  try {
    const parser = new SaxesParser({ xmlns: true, fragment: false });
    parser.on('error', fail);
    parser.on('doctype', fail);
    parser.on('processinginstruction', fail);
    parser.on('opentag', tag => {
      if (++nodes > 10_000 || depth >= 64 || tag.uri !== SVG || !STATIC_ELEMENTS.has(tag.local)) fail();
      if (depth === 0) {
        if (rootSeen || tag.local !== 'svg') fail();
        rootSeen = true;
      }
      const attrs = Object.values(tag.attributes);
      if (attrs.length > 64) fail();
      for (const attr of attrs) {
        const name = attr.local;
        const value = attr.value.trim();
        if (attr.uri === XMLNS) continue;
        if (attr.uri === XML && (name === 'lang' || name === 'space')) continue;
        if (attr.uri && !(attr.uri === XLINK && name === 'href')) fail();
        if (/^on/i.test(name) || name === 'src' || name === 'base') fail();
        if (name === 'href' && !LOCAL_REFERENCE.test(value)) fail();
        // Sem escapes CSS, imports, URLs externas ou esquemas. Referências
        // de gradient/clip/mask/pattern continuam permitidas por ID local.
        if (/\\|@import|(?:javascript|data|file|https?):/i.test(value)) fail();
        for (const match of value.matchAll(/url\(\s*(['"]?)(.*?)\1\s*\)/gis)) {
          if (!LOCAL_REFERENCE.test(match[2] ?? '')) fail();
        }
        if (tag.local === 'svg' && (name === 'width' || name === 'height') && !validDimension(value)) fail();
        if (tag.local === 'svg' && name === 'viewBox') {
          const values = value.split(/[\s,]+/).map(Number);
          if (values.length !== 4 || values.some(n => !Number.isFinite(n) || Math.abs(n) > 1_000_000) ||
              (values[2] ?? 0) <= 0 || (values[3] ?? 0) <= 0 || (values[2] ?? 0) > MAX_DIMENSION || (values[3] ?? 0) > MAX_DIMENSION) fail();
        }
      }
      depth++;
    });
    parser.on('closetag', () => { depth--; });
    parser.write(text).close();
    // O parser rejeita ausência de raiz, raízes múltiplas e tags abertas.
    return true;
  } catch { return false; }
}
