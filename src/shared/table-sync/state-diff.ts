import { type PatchOp, toPointer } from '../protocol';

/**
 * As operações que levam `before` a `after` (nota 0267). O estado da sessão é
 * imutável: o que não mudou é o mesmo objeto e não é percorrido. Objetos novos
 * de conteúdo igual são comparados por dentro e não geram operação.
 */

type Path = readonly (string | number)[];
type Dict = Record<string, unknown>;

const isDict = (v: unknown): v is Dict => typeof v === 'object' && v !== null && !Array.isArray(v);

function walk(before: unknown, after: unknown, path: Path, ops: PatchOp[]): void {
  if (Object.is(before, after)) return;
  if (Array.isArray(before) && Array.isArray(after)) walkArray(before, after, path, ops);
  else if (isDict(before) && isDict(after)) walkDict(before, after, path, ops);
  else ops.push({ op: 'replace', path: toPointer(...path), value: after });
}

function walkDict(before: Dict, after: Dict, path: Path, ops: PatchOp[]): void {
  const keys = Object.keys(after);
  const kept = Object.keys(before).filter((key) => Object.hasOwn(after, key));
  const added = keys.filter((key) => !Object.hasOwn(before, key));
  // A tela lista tokens e personagens na ordem das chaves. Nos campos do próprio estado ela não importa.
  if (path.length > 0 && [...kept, ...added].some((key, i) => key !== keys[i])) {
    ops.push({ op: 'replace', path: toPointer(...path), value: after });
    return;
  }
  for (const key of Object.keys(before)) if (!Object.hasOwn(after, key)) ops.push({ op: 'remove', path: toPointer(...path, key) });
  for (const key of kept) walk(before[key], after[key], [...path, key], ops);
  for (const key of added) ops.push({ op: 'add', path: toPointer(...path, key), value: after[key] });
}

/** Cobre os casos comuns: o começo sai (a janela do chat), itens mudam no lugar e itens novos entram no fim. */
function walkArray(before: readonly unknown[], after: readonly unknown[], path: Path, ops: PatchOp[]): void {
  const dropped = Math.max(0, before.indexOf(after[0]));
  const overlap = Math.min(before.length - dropped, after.length);
  const inner: PatchOp[] = [];
  for (let i = 0; i < dropped; i++) inner.push({ op: 'remove', path: toPointer(...path, 0) });
  for (let i = 0; i < overlap; i++) walk(before[dropped + i], after[i], [...path, i], inner);
  for (let i = before.length - dropped - 1; i >= overlap; i--) inner.push({ op: 'remove', path: toPointer(...path, i) });
  for (let i = overlap; i < after.length; i++) inner.push({ op: 'add', path: toPointer(...path, '-'), value: after[i] });
  // Lista muito diferente: mandar inteira é mais simples que muitas operações.
  if (inner.length > after.length + 1) ops.push({ op: 'replace', path: toPointer(...path), value: after });
  else ops.push(...inner);
}

export function diffState<T extends object>(before: T, after: T): PatchOp[] {
  const ops: PatchOp[] = [];
  if (!Object.is(before, after)) walkDict(before as Dict, after as Dict, [], ops);
  return ops;
}
