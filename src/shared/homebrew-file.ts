import { z } from 'zod';
import {
  CONTENT_KIND_LABEL, ContentKindSchema, ContentPayloadSchema, MAX_CONTENT_ENTRIES, MAX_CONTENT_TOTAL_SIZE,
  type ContentPayload, type ContentRecord,
} from './protocol';

/**
 * Arquivo de homebrew (nota 0247): as entradas do catálogo de uma campanha,
 * sem estado de publicação, para reaproveitar em outra mesa. Na importação,
 * cada entrada passa de novo pelo schema do motor e pelas travas gerais.
 */
export const HOMEBREW_FILE_FORMAT = 'vtt-homebrew';
export const HOMEBREW_FILE_VERSION = 1;
/** O catálogo inteiro cabe com folga, já com a indentação do arquivo. */
export const MAX_HOMEBREW_FILE_BYTES = 16_000_000;

export interface HomebrewFile {
  format: typeof HOMEBREW_FILE_FORMAT;
  version: typeof HOMEBREW_FILE_VERSION;
  appVersion: string;
  exportedAt: string;
  entries: ContentPayload[];
}

/** O envelope do arquivo; as entradas são conferidas uma a uma em `readHomebrewFile`. */
const EnvelopeSchema = z.strictObject({
  format: z.literal(HOMEBREW_FILE_FORMAT),
  version: z.int().positive(),
  appVersion: z.string().max(40),
  exportedAt: z.string().max(40),
  entries: z.array(z.unknown()).min(1).max(MAX_CONTENT_ENTRIES),
});

/** Uma entrada recusada do arquivo, com o que se conseguiu ler dela para a lista. */
export interface HomebrewFileProblem {
  index: number;
  label: string;
  problem: string;
}

export interface HomebrewImport {
  fileName: string;
  appVersion: string;
  entries: ContentPayload[];
  invalid: HomebrewFileProblem[];
}

export class HomebrewFileError extends Error {}

/** Monta o arquivo com as entradas escolhidas, na ordem do catálogo. */
export function buildHomebrewFile(records: readonly ContentRecord[], appVersion: string, now: Date): string {
  const file: HomebrewFile = {
    format: HOMEBREW_FILE_FORMAT,
    version: HOMEBREW_FILE_VERSION,
    appVersion,
    exportedAt: now.toISOString(),
    entries: records.map(record => ({ kind: record.kind, definition: record.definition }) as ContentPayload),
  };
  return `${JSON.stringify(file, null, 2)}\n`;
}

/** O nome de uma entrada recusada, quando dá para ler o tipo e o nome. */
function entryLabel(entry: unknown, index: number): string {
  const source = entry !== null && typeof entry === 'object' ? entry as Record<string, unknown> : {};
  const definition = source.definition !== null && typeof source.definition === 'object' ? source.definition as Record<string, unknown> : {};
  const kind = ContentKindSchema.safeParse(source.kind);
  const name = typeof definition.name === 'string' && definition.name.trim() ? definition.name.trim().slice(0, 100) : `Entrada ${index + 1}`;
  return kind.success ? `${CONTENT_KIND_LABEL[kind.data]}: ${name}` : name;
}

/**
 * Lê o texto de um arquivo de homebrew. Um envelope inválido recusa o arquivo
 * inteiro; uma entrada inválida ou repetida vai para `invalid` e não impede as outras.
 */
export function readHomebrewFile(text: string, fileName: string): HomebrewImport {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    throw new HomebrewFileError('O arquivo não é um JSON válido.');
  }
  const envelope = EnvelopeSchema.safeParse(json);
  if (!envelope.success) throw new HomebrewFileError('O arquivo não é um homebrew exportado por este app.');
  if (envelope.data.version > HOMEBREW_FILE_VERSION) {
    throw new HomebrewFileError('O arquivo foi exportado por uma versão mais nova do app. Atualize o app.');
  }
  const entries: ContentPayload[] = [];
  const invalid: HomebrewFileProblem[] = [];
  const seen = new Set<string>();
  let size = 0;
  envelope.data.entries.forEach((entry, index) => {
    const parsed = ContentPayloadSchema.safeParse(entry);
    if (!parsed.success) {
      invalid.push({ index, label: entryLabel(entry, index), problem: parsed.error.issues[0]?.message ?? 'Definição inválida' });
      return;
    }
    const key = `${parsed.data.kind}:${parsed.data.definition.id}`;
    if (seen.has(key)) {
      invalid.push({ index, label: entryLabel(entry, index), problem: `Identificador repetido no arquivo: ${parsed.data.definition.id}` });
      return;
    }
    seen.add(key);
    size += JSON.stringify(parsed.data.definition).length;
    entries.push(parsed.data);
  });
  if (size > MAX_CONTENT_TOTAL_SIZE) throw new HomebrewFileError('O arquivo passa do tamanho máximo do catálogo homebrew.');
  return { fileName, appVersion: envelope.data.appVersion, entries, invalid };
}
