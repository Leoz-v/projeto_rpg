import type { Area } from '../schemas/area';
import { flat } from './text';

/**
 * A área de efeito lida do texto (notas 0098 e 0148), a mesma de
 * `srd-source/tools/areas.py`: o primeiro padrão do texto.
 */

type Build = (m: RegExpMatchArray) => Area;
const n = (m: RegExpMatchArray, i: number): number => Number(m[i]);

const PATTERNS: [RegExp, Build][] = [
  [/(\d+)-foot-radius,? (\d+)-foot[- ](?:high|tall) Cylinder/, (m) => ({ shape: 'cylinder', radius: n(m, 1), height: n(m, 2) })],
  [/(\d+)-foot-(?:high|tall),? (\d+)-foot-radius Cylinder/, (m) => ({ shape: 'cylinder', radius: n(m, 2), height: n(m, 1) })],
  [/Cylinder that is (\d+) feet tall with a (\d+)-foot radius/, (m) => ({ shape: 'cylinder', radius: n(m, 2), height: n(m, 1) })],
  [/(\d+)-foot-radius (?:Sphere|circle)/, (m) => ({ shape: 'sphere', radius: n(m, 1) })],
  [/spreading to a radius of (\d+) feet/, (m) => ({ shape: 'sphere', radius: n(m, 1) })],
  // Um quadrado no chão (Entangle, Grease, Black Tentacles): o Cubo visto de cima.
  [/(\d+)-foot square (?:on ground|within range|centered)/, (m) => ({ shape: 'cube', size: n(m, 1), origin: 'point' })],
  [/(\d+)-foot Cone/, (m) => ({ shape: 'cone', length: n(m, 1) })],
  [/(\d+)-foot Emanation/, (m) => ({ shape: 'emanation', radius: n(m, 1) })],
  [/Line (?:of [\w ]+? )?(\d+) feet long and (\d+) feet wide/, (m) => ({ shape: 'line', length: n(m, 1), width: n(m, 2) })],
  [/(\d+)-foot-long, (\d+)-foot-wide Line/, (m) => ({ shape: 'line', length: n(m, 1), width: n(m, 2) })],
  [/(\d+)-foot-wide, (\d+)-foot-long Line/, (m) => ({ shape: 'line', length: n(m, 2), width: n(m, 1) })],
  [/(\d+)-foot Cube( originating from (?:you|the [\w -]+))?/, (m) => ({ shape: 'cube', size: n(m, 1), origin: m[2] ? 'self' : 'point' })],
];

/** Junta as quebras do PDF: `10foot`, `footwide`, `foothigh`. */
function normalizeArea(text: string): string {
  return flat(text)
    .replace(/(\d+)foot\b/g, '$1-foot')
    .replace(/foot(wide|high|tall|long)\b/g, 'foot-$1');
}

export function parseArea(text: string): Area | undefined {
  const s = normalizeArea(text);
  let best: { at: number; area: Area } | undefined;
  for (const [pattern, build] of PATTERNS) {
    const m = pattern.exec(s);
    if (m && (best === undefined || m.index < best.at)) best = { at: m.index, area: build(m) };
  }
  return best?.area;
}
