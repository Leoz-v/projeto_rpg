/**
 * O texto colado (nota 0148): as normalizações e as peças comuns dos
 * conversores, as mesmas dos importadores do SRD em `srd-source/tools/`.
 */

/** Apóstrofos e aspas ASCII, travessões viram hífen, tabulação vira espaço. */
export function normalizeText(raw: string): string {
  return raw
    .replace(/\f/g, '\n')
    .replace(/[’‘]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/­/g, '')
    .replace(/[−‑–]/g, '-')
    .replace(/—/g, '--')
    .replace(/�/g, '-')
    .replace(/\r/g, '')
    .replace(/\t/g, ' ');
}

/**
 * As linhas sem rodapés, com as partidas por coluna ou página juntadas. Com
 * `modSave`, fica o cabeçalho "MOD SAVE" da tabela de atributos (a descrição
 * das magias o guarda, nos blocos dentro delas).
 */
export function cleanLines(raw: string, options: { modSave?: boolean } = {}): string[] {
  const out: string[] = [];
  for (const line of normalizeText(raw).split('\n')) {
    const s = line.trim().replace(/ {2,}/g, ' ');
    if (!s || /^\d+( System Reference Document 5\.2(\.1)?)?$/.test(s) || (s === 'MOD SAVE' && !options.modSave)) continue;
    const prev = out[out.length - 1];
    if (prev !== undefined) {
      const lower = /^[a-z]/.test(s);
      if (prev.endsWith('-') && !prev.endsWith('--') && lower) {
        out[out.length - 1] = prev.slice(0, -1) + s;
        continue;
      }
      if (!/[.:!?")]$/.test(prev) && lower) {
        out[out.length - 1] = `${prev} ${s}`;
        continue;
      }
    }
    out.push(s);
  }
  return out;
}

/** O id em snake_case: `Young Red Dragon` → `young_red_dragon`. */
export function snake(name: string): string {
  return name
    .toLowerCase()
    .replace(/'/g, '')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

/** `2d6 + 3` → `2d6+3`. */
export const compactDice = (expr: string): string => expr.replace(/\s+/g, '');

/** A média dos dados, arredondada para baixo: `2d6+3` → 10. */
export function diceAverage(expr: string): number {
  let total = 0;
  let sign = 1;
  for (const tok of expr.match(/[+-]|\d+d\d+|\d+/g) ?? []) {
    if (tok === '+' || tok === '-') {
      sign = tok === '+' ? 1 : -1;
      continue;
    }
    if (tok.includes('d')) {
      const [n, m] = tok.split('d').map(Number);
      total += (sign * ((n ?? 0) * ((m ?? 0) + 1))) / 2;
    } else total += sign * Number(tok);
  }
  return Math.floor(total);
}

export const abilityModifier = (score: number): number => Math.floor((score - 10) / 2);

/** Separa por vírgula (e por " and ", com `conj`), sem quebrar dentro de parênteses. */
export function splitList(s: string, conj = true): string[] {
  const parts: string[] = [];
  let depth = 0;
  let cur = '';
  for (const ch of s) {
    if (ch === '(') depth += 1;
    if (ch === ')') depth -= 1;
    if (ch === ',' && depth === 0) {
      parts.push(cur);
      cur = '';
    } else cur += ch;
  }
  parts.push(cur);
  const out: string[] = [];
  for (const p of parts) out.push(...(conj ? p.split(/\s+and\s+(?![^(]*\))/) : [p]));
  return out.map((x) => x.trim()).filter((x) => x.length > 0);
}

/** Os espaços em sequência viram um só (o `" ".join(s.split())` dos importadores). */
export const flat = (s: string): string => s.split(/\s+/).filter((x) => x.length > 0).join(' ');
