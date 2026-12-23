import { type Environment, EnvironmentSchema, IdSchema, type RandomTable, RandomTableSchema } from 'rules-engine/schemas';
import { z } from 'zod';

/** Tabelas aleatórias da campanha (nota 0324): o registro no estado e o arquivo de troca entre mesas. */
export const MAX_ROLL_TABLES = 200;
/** Em caracteres JSON: as tabelas viajam no estado do mestre e numa coluna só do banco. */
export const MAX_ROLL_TABLES_SIZE = 1_000_000;

export const RollTableRecordSchema = z.strictObject({ id: z.uuid(), revision: z.int().positive(), table: RandomTableSchema });
export type RollTableRecord = z.infer<typeof RollTableRecordSchema>;
export const RollTablesSchema = z.record(z.uuid(), RollTableRecordSchema);

/** Uma lista vazia tira a criatura de todos os ambientes. */
export const MonsterEnvironmentListSchema = z.array(EnvironmentSchema).max(14).refine((list) => new Set(list).size === list.length, 'ambiente repetido');
export const MonsterEnvironmentsSchema = z.record(IdSchema, MonsterEnvironmentListSchema);
export type MonsterEnvironments = z.infer<typeof MonsterEnvironmentsSchema>;
/** Criaturas com ambiente mudado por campanha. */
export const MAX_MONSTER_ENVIRONMENTS = 2000;

/** Uma criatura do compêndio da campanha com o ambiente sugerido, para a lista do mestre. */
export interface MonsterEnvironmentRow { id: string; name: string; cr: number; suggested: readonly Environment[] }

/** `ref` é o id de onde a tabela veio: os resultados que apontam para outra tabela do lote usam ele. */
export const RollTableImportSchema = z.array(z.strictObject({ ref: z.uuid(), table: RandomTableSchema })).min(1).max(MAX_ROLL_TABLES)
  .refine((entries) => new Set(entries.map((entry) => entry.ref)).size === entries.length, 'Tabela repetida no arquivo')
  .refine((entries) => JSON.stringify(entries).length <= MAX_ROLL_TABLES_SIZE, 'As tabelas do arquivo ocupam espaço demais');
export type RollTableImport = z.infer<typeof RollTableImportSchema>;

export const ROLL_TABLE_FILE_FORMAT = 'vtt-roll-tables';
/** A versão 2 trouxe ambiente e níveis (nota 0326); os arquivos da 1 continuam valendo. */
export const ROLL_TABLE_FILE_VERSION = 2;
export const MAX_ROLL_TABLE_FILE_BYTES = 4_000_000;

export class RollTableFileError extends Error {}

export interface RollTableFile {
  fileName: string;
  tables: RollTableImport;
  /** O que ficou de fora ou virou texto, para o mestre ler antes de confirmar. */
  problems: string[];
}

export const tableRefs = (table: RandomTable): string[] => table.rows.flatMap((row) => row.results.flatMap((result) => (result.kind === 'table' ? [result.tableId] : [])));

/** Troca os ids das tabelas citadas; sem par, o resultado vira o texto de `missing`. */
export function remapTableRefs(table: RandomTable, idOf: (id: string) => string | undefined, missing: string): RandomTable {
  return { ...table, rows: table.rows.map((row) => ({ ...row, results: row.results.map((result) => {
    if (result.kind !== 'table') return result;
    const tableId = idOf(result.tableId);
    return tableId === undefined ? { kind: 'text', text: missing } : { ...result, tableId };
  }) })) };
}

export function buildRollTableFile(records: readonly RollTableRecord[], appVersion: string, now: Date): string {
  return `${JSON.stringify({
    format: ROLL_TABLE_FILE_FORMAT, version: ROLL_TABLE_FILE_VERSION, appVersion, exportedAt: now.toISOString(),
    tables: records.map(({ id, table }) => ({ ref: id, table })),
  }, null, 2)}\n`;
}

const EnvelopeSchema = z.strictObject({
  format: z.literal(ROLL_TABLE_FILE_FORMAT), version: z.int().positive(), appVersion: z.string().max(40), exportedAt: z.string().max(40),
  tables: z.array(z.unknown()).min(1).max(MAX_ROLL_TABLES),
});
const EntrySchema = z.strictObject({ ref: z.uuid(), table: RandomTableSchema });

/** Uma tabela inválida fica de fora com o motivo; um envelope inválido recusa o arquivo. */
export function readRollTableFile(text: string, fileName: string): RollTableFile {
  let json: unknown;
  try {
    json = JSON.parse(text.replace(/^\uFEFF/, ''));
  } catch {
    throw new RollTableFileError('O arquivo não é um JSON válido.');
  }
  const envelope = EnvelopeSchema.safeParse(json);
  if (!envelope.success) throw new RollTableFileError('O arquivo não tem tabelas exportadas por este app.');
  if (envelope.data.version > ROLL_TABLE_FILE_VERSION) throw new RollTableFileError('O arquivo foi exportado por uma versão mais nova do app. Atualize o app.');
  const problems: string[] = [];
  const valid = new Map<string, RandomTable>();
  envelope.data.tables.forEach((entry, i) => {
    const parsed = EntrySchema.safeParse(entry);
    if (!parsed.success) problems.push(`Tabela ${i + 1}: ${parsed.error.issues[0]?.message ?? 'inválida'}. Ficou de fora.`);
    else if (valid.has(parsed.data.ref)) problems.push(`${parsed.data.table.name}: repetida no arquivo. Ficou de fora.`);
    else valid.set(parsed.data.ref, parsed.data.table);
  });
  if (valid.size === 0) throw new RollTableFileError('Nenhuma tabela do arquivo é válida.');
  const tables = RollTableImportSchema.safeParse([...valid].map(([ref, table]) => {
    if (tableRefs(table).some((id) => !valid.has(id))) problems.push(`${table.name}: cita uma tabela que não está no arquivo. A citação virou texto.`);
    return { ref, table: remapTableRefs(table, (id) => (valid.has(id) ? id : undefined), 'Role em outra tabela (não veio no arquivo)') };
  }));
  if (!tables.success) throw new RollTableFileError(tables.error.issues[0]?.message ?? 'Arquivo inválido.');
  return { fileName, tables: tables.data, problems };
}
