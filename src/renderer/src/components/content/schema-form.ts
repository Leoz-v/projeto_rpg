/**
 * Lógica do formulário gerado do schema (nota 0234): lê o JSON Schema que o
 * Zod gera dos schemas do motor e decide os campos, os valores iniciais e a
 * variante de cada união. Sem React: testada sozinha.
 */

export interface JsonSchema {
  $ref?: string;
  /** O nome de uma opção fixa (ex.: o nome de uma classe numa referência). */
  title?: string;
  /** Display-only catalogue names; do not restrict free identifiers. */
  referenceNames?: Readonly<Record<string, string>>;
  $defs?: Record<string, JsonSchema>;
  type?: string | string[];
  properties?: Record<string, JsonSchema>;
  required?: string[];
  additionalProperties?: boolean | JsonSchema;
  /** As chaves aceitas de um registro (ex.: os atributos de "FOR ou DES 13"). */
  propertyNames?: JsonSchema;
  /** `false` numa tupla: só as posições de `prefixItems`. */
  items?: JsonSchema | boolean;
  /** As posições fixas de uma tupla. */
  prefixItems?: JsonSchema[];
  oneOf?: JsonSchema[];
  anyOf?: JsonSchema[];
  enum?: unknown[];
  const?: unknown;
  default?: unknown;
  minimum?: number;
  maximum?: number;
  exclusiveMinimum?: number;
  exclusiveMaximum?: number;
  multipleOf?: number;
  minItems?: number;
  maxItems?: number;
  minLength?: number;
  maxLength?: number;
  pattern?: string;
}

export type JsonValue = null | boolean | number | string | JsonValue[] | { [key: string]: JsonValue };
export type JsonObject = { [key: string]: JsonValue };

export const isObject = (value: unknown): value is JsonObject =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

/** Segue as referências `#/$defs/...` (as partes recursivas do schema). */
export function resolve(node: JsonSchema, root: JsonSchema): JsonSchema {
  let current = node;
  for (let depth = 0; current.$ref !== undefined && depth < 32; depth += 1) {
    const ref = current.$ref;
    if (ref === '#') { current = root; continue; }
    const name = /^#\/\$defs\/(.+)$/.exec(ref)?.[1];
    const target = name === undefined ? undefined : root.$defs?.[name];
    if (!target) return {};
    current = target;
  }
  return current;
}

/** As variantes de uma união, sem o `null` de um campo anulável. */
export function variantsOf(node: JsonSchema, root: JsonSchema): JsonSchema[] {
  const leaves = (branch: JsonSchema, active: ReadonlySet<JsonSchema>): JsonSchema[] => {
    const resolved = resolve(branch, root);
    if (resolved.type === 'null' || active.has(resolved)) return [];
    const nested = resolved.oneOf ?? resolved.anyOf;
    // Zod emits an inner discriminated union for proficiency categories.
    // Only flatten union-only branches, never an object's own constraints.
    if (nested && !resolved.properties && !resolved.type && resolved.const === undefined) {
      return nested.flatMap(child => leaves(child, new Set([...active, resolved])));
    }
    return [resolved];
  };
  return (node.oneOf ?? node.anyOf ?? []).flatMap(branch => leaves(branch, new Set([node])));
}

/** Um registro: objeto sem propriedades fixas, com o schema dos valores em `additionalProperties`. */
export const isRecord = (node: JsonSchema): boolean =>
  node.properties === undefined && typeof node.additionalProperties === 'object';

/** O schema dos itens de uma lista (não de uma tupla). */
export const itemsOf = (node: JsonSchema): JsonSchema | undefined => (typeof node.items === 'object' ? node.items : undefined);

export const isNullable = (node: JsonSchema): boolean => (node.oneOf ?? node.anyOf ?? []).some(v => v.type === 'null');

/** A propriedade com valor fixo em todas as variantes (`kind`, `type`, `pick`...), se houver. */
export function discriminatorOf(variants: readonly JsonSchema[]): string | undefined {
  const first = variants[0];
  if (!first?.properties) return undefined;
  return Object.keys(first.properties).find(key => variants.every(v => v.properties?.[key]?.const !== undefined));
}

/** O nome curto de uma variante: o valor do discriminador, ou a única chave obrigatória (as condições). */
export function variantKey(variant: JsonSchema, discriminator: string | undefined, index: number): string {
  if (discriminator !== undefined) return String(variant.properties?.[discriminator]?.const);
  if (variant.type === 'object' && variant.required?.length === 1) return variant.required[0] ?? `#${index}`;
  if (typeof variant.const === 'string' || typeof variant.const === 'number' || typeof variant.const === 'boolean') return String(variant.const);
  if (typeof variant.type === 'string') return variant.type;
  return `#${index}`;
}

const typeOf = (value: unknown): string =>
  value === null ? 'null' : Array.isArray(value) ? 'array' : typeof value === 'number' ? (Number.isInteger(value) ? 'integer' : 'number') : typeof value;

function matchesType(node: JsonSchema, value: unknown): boolean {
  if (node.const !== undefined) return node.const === value;
  if (node.enum) return node.enum.includes(value);
  const types = node.type === undefined ? [] : Array.isArray(node.type) ? node.type : [node.type];
  const actual = typeOf(value);
  return types.length === 0 || types.includes(actual) || (actual === 'integer' && types.includes('number'));
}

function matchesLiterals(node:JsonSchema,value:JsonObject):boolean {
  return Object.entries(node.properties??{}).every(([key,property])=>property.const===undefined||
    (!Object.hasOwn(value,key)&&!node.required?.includes(key))||property.const===value[key]);
}

/** Qual variante descreve o valor atual. */
export function variantIndex(variants: readonly JsonSchema[], discriminator: string | undefined, value: unknown): number {
  if (discriminator !== undefined && isObject(value)) {
    const candidates = variants.map((variant, index) => ({ variant, index }))
      .filter(({ variant }) => variant.properties?.[discriminator]?.const === value[discriminator]);
    const exact = candidates.find(({ variant }) => matchesLiterals(variant,value));
    if (exact) return exact.index;
    if (candidates[0]) return candidates[0].index;
  }
  if (isObject(value)) {
    const keys = Object.keys(value);
    const found = variants.findIndex(v => v.type === 'object' && (v.required ?? []).every(key => keys.includes(key))
      && keys.every(key => v.properties?.[key] !== undefined)
      && matchesLiterals(v,value));
    if (found >= 0) return found;
  }
  const found = variants.findIndex(v => matchesType(v, value));
  return found >= 0 ? found : 0;
}

/** O padrão das cores `#rrggbb` do motor (`HEX_COLOR_PATTERN`): o campo vira um seletor de cor. */
export const isColor = (node: JsonSchema): boolean => node.pattern === '^#[0-9a-fA-F]{6}$';

/** Um valor inicial válido o bastante para começar a editar: só os campos obrigatórios. */
export function defaultFor(node: JsonSchema, root: JsonSchema, depth = 0): JsonValue {
  const schema = resolve(node, root);
  if (schema.const !== undefined) return schema.const as JsonValue;
  if (schema.default !== undefined) return structuredClone(schema.default) as JsonValue;
  if (schema.enum && schema.enum.length > 0) return schema.enum[0] as JsonValue;
  const variants = variantsOf(schema, root);
  if (variants.length > 0) {
    if (isNullable(schema)) return null;
    const first = variants[0];
    return first && depth < 16 ? defaultFor(first, root, depth + 1) : null;
  }
  const type = Array.isArray(schema.type) ? schema.type[0] : schema.type;
  switch (type) {
    case 'object': {
      if (isRecord(schema)) return {};
      const result: JsonObject = {};
      for (const key of schema.required ?? []) {
        const property = schema.properties?.[key];
        if (property && depth < 16) result[key] = defaultFor(property, root, depth + 1);
      }
      return result;
    }
    case 'array': {
      if (schema.prefixItems) return depth < 16 ? schema.prefixItems.map(item => defaultFor(item, root, depth + 1)) : [];
      const items = itemsOf(schema);
      const count = schema.minItems ?? 0;
      return items && depth < 16 ? Array.from({ length: count }, () => defaultFor(items, root, depth + 1)) : [];
    }
    case 'string': return isColor(schema) ? '#b48cff' : '';
    case 'integer':
    case 'number': {
      const low = schema.minimum ?? (schema.exclusiveMinimum !== undefined ? schema.exclusiveMinimum + (schema.multipleOf ?? 1) : undefined);
      return low ?? 0;
    }
    case 'boolean': return false;
    default: return null;
  }
}

/** Troca de variante numa união: mantém os campos que a variante nova também tem. */
export function switchVariant(previous: unknown, variant: JsonSchema, root: JsonSchema): JsonValue {
  const fresh = defaultFor(variant, root);
  if (!isObject(fresh) || !isObject(previous)) return fresh;
  const kept = Object.fromEntries(Object.entries(previous).filter(([key]) => variant.properties?.[key] !== undefined && variant.properties[key].const === undefined));
  return { ...fresh, ...kept };
}

export type Path = readonly (string | number)[];
export const pathKey = (path: Path): string => path.join('.');

/** Os erros de validação agrupados pelo caminho do campo. */
export function issuesByPath(issues: readonly { path: readonly PropertyKey[]; message: string }[]): Map<string, string[]> {
  const map = new Map<string, string[]>();
  for (const issue of issues) {
    const key = pathKey(issue.path.map(part => (typeof part === 'symbol' ? String(part) : part)));
    map.set(key, [...(map.get(key) ?? []), issue.message]);
  }
  return map;
}

/** A união de alvos usa padrões finitos gerados pelos template literals do Zod.
 * Expanda somente alternativas literais; não restrinja padrões de texto livre.
 */
export function finiteTargetOptions(node: JsonSchema, root: JsonSchema): string[] | undefined {
  const branches = variantsOf(resolve(node, root), root);
  if (!branches.length) return undefined;
  const values: string[] = [];
  for (const branch of branches) {
    if (typeof branch.const === 'string') { values.push(branch.const); continue; }
    if (branch.enum?.every(value => typeof value === 'string')) {
      values.push(...branch.enum);
      continue;
    }
    const match = /^\^([a-z]+)\\\.\(([a-z_]+(?:\|[a-z_]+)*)\)\$$/.exec(branch.pattern ?? '');
    if (!match?.[1] || !match[2]) return undefined;
    const prefix = match[1];
    values.push(...match[2].split('|').map(value => prefix + '.' + value));
  }
  return [...new Set(values)];
}
