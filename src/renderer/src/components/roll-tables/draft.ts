import { type RandomTableRange, randomTableCoverage } from 'rules-engine/random-tables';
import { type Environment, type RandomTable, RandomTableDiceSchema, type RandomTableResult, RandomTableSchema } from 'rules-engine/schemas';
import { type RollTableRecord, tableRefs } from '../../../../shared/roll-tables';

/** A tabela em edição (nota 0324): as faixas ficam como texto até salvar, para não brigar com quem digita. */
export interface DraftRow { key: number; min: string; max: string; results: RandomTableResult[] }
export interface DraftTable { name: string; dice: string; rows: DraftRow[]; environments: Environment[]; minLevel: string; maxLevel: string }

export const ENVIRONMENT_LABEL: Record<Environment, string> = {
  arctic: 'Ártico', coast: 'Litoral', desert: 'Deserto', forest: 'Floresta', grassland: 'Campo', hill: 'Colinas', mountain: 'Montanha', swamp: 'Pântano',
  underground: 'Subterrâneo', underwater: 'Subaquático', ruins: 'Ruínas', road: 'Estrada', urban: 'Cidade', planar: 'Outros planos',
};

/** Filtro da lista: a tabela sem ambiente só aparece sem filtro de ambiente; a sem níveis serve para qualquer nível. */
export const tableMatches = (table: RandomTable, query: string, environment: Environment | '', level: number | undefined): boolean =>
  table.name.toLowerCase().includes(query.trim().toLowerCase())
  && (environment === '' || (table.environments ?? []).includes(environment))
  && (level === undefined || !table.levels || (level >= table.levels.min && level <= table.levels.max));

let nextKey = 0;
export const draftRow = (min: string, max: string, results: RandomTableResult[] = [{ kind: 'text', text: '' }]): DraftRow => ({ key: nextKey++, min, max, results });
export const toDraft = (table: RandomTable): DraftTable => ({ name: table.name, dice: table.dice, rows: table.rows.map((row) => draftRow(String(row.min), String(row.max), row.results)),
  environments: table.environments ?? [], minLevel: String(table.levels?.min ?? ''), maxLevel: String(table.levels?.max ?? '') });

const number = (raw: string): number => (/^\d+$/.test(raw.trim()) ? Number(raw) : NaN);
const content = (draft: DraftTable) => ({
  name: draft.name, dice: draft.dice.toLowerCase().replace(/\s+/g, '').replace(/^d/, '1d'),
  rows: draft.rows.map((row) => ({ min: number(row.min), max: number(row.max), results: row.results })),
  ...(draft.environments.length > 0 ? { environments: draft.environments } : {}),
  // Um nível só: o outro lado acompanha.
  ...(draft.minLevel.trim() || draft.maxLevel.trim() ? { levels: { min: number(draft.minLevel.trim() || draft.maxLevel), max: number(draft.maxLevel.trim() || draft.minLevel) } } : {}),
});
/** Compara o que o mestre vê, sem as chaves das linhas. */
export const sameDraft = (a: DraftTable, b: DraftTable): boolean => JSON.stringify(content(a)) === JSON.stringify(content(b));

export interface DraftCheck {
  table?: RandomTable;
  /** Problemas que impedem salvar, pela linha (`-1`: nome e dado). */
  errors: Map<number, string>;
  /** Salva mesmo assim: o mestre pode querer uma faixa sem resultado. */
  warnings: string[];
}

function rowProblem(path: readonly PropertyKey[], message: string, custom: boolean): string {
  const field = path.at(-1);
  if (field === 'text' || field === 'name') return 'Preencha o resultado.';
  if (field === 'tableId') return 'Escolha a tabela.';
  if (field === 'count' || field === 'amount') return 'Quantidade inválida. Use um número ou dados, como 2d4+1.';
  if (field === 'times') return 'Multiplicador inválido: use de 2 a 10.000.';
  if (field === 'min' || field === 'max') return 'Preencha a faixa com números.';
  return custom ? `Linha inválida: ${message}.` : 'Linha inválida.';
}

const span = ({ min, max }: RandomTableRange): string => (min === max ? String(min) : `${min}–${max}`);

export function checkDraft(draft: DraftTable): DraftCheck {
  const value = content(draft);
  const parsed = RandomTableSchema.safeParse(value);
  const errors = new Map<number, string>();
  for (const issue of parsed.error?.issues ?? []) {
    const [root, index] = issue.path;
    if (root === 'rows' && typeof index === 'number') { if (!errors.has(index)) errors.set(index, rowProblem(issue.path, issue.message, issue.code === 'custom')); }
    else if (!errors.has(-1)) errors.set(-1, root === 'name' ? 'Dê um nome à tabela.' : root === 'levels' ? 'Níveis inválidos. Use de 1 a 20.' : root === 'dice' ? 'Dado inválido. Use, por exemplo, 1d100 ou 2d6.' : issue.code === 'custom' ? 'Duas faixas da tabela se sobrepõem.' : 'A tabela precisa de 1 a 200 linhas.');
  }
  const warnings: string[] = [];
  const ranges = value.rows.filter((row) => row.min <= row.max);
  if (ranges.length > 0 && RandomTableDiceSchema.safeParse(value.dice).success && value.dice.includes('d')) {
    const { gaps, unreachable } = randomTableCoverage(value.dice, ranges);
    if (gaps.length > 0) warnings.push(`Sem resultado para: ${gaps.slice(0, 8).map(span).join(', ')}${gaps.length > 8 ? '…' : ''}.`);
    if (unreachable.length > 0) warnings.push(`O dado nunca chega a: ${unreachable.slice(0, 8).map(span).join(', ')}${unreachable.length > 8 ? '…' : ''}.`);
  }
  return {
    ...(parsed.success ? { table: { ...parsed.data, rows: [...parsed.data.rows].sort((a, b) => a.min - b.min) } } : {}), errors, warnings,
  };
}

/** A tabela e todas as que ela cita, direta ou indiretamente: um arquivo que funciona sozinho. */
export function withCited(id: string, tables: Record<string, RollTableRecord>): string[] {
  const found = new Set<string>();
  const visit = (each: string): void => {
    const record = tables[each];
    if (!record || found.has(each)) return;
    found.add(each);
    tableRefs(record.table).forEach(visit);
  };
  visit(id);
  return [...found];
}
