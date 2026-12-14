import type { ContentCatalog, ContentKind, ContentPayload, ContentRecord, Intent } from '../../../../shared/protocol';

/**
 * A importação de um arquivo de homebrew (nota 0247): cada entrada do arquivo
 * vira um rascunho novo, substitui a entrada da campanha com o mesmo
 * identificador ou é pulada. O Host confere tudo de novo em cada intenção.
 */
export type ImportChoice = 'create' | 'replace' | 'skip';

export interface ImportRow {
  /** Tipo e identificador: únicos no arquivo e na campanha. */
  key: string;
  payload: ContentPayload;
  /** A entrada da campanha com o mesmo tipo e identificador. */
  existing?: ContentRecord;
  /** A definição do arquivo é igual à da campanha. */
  same: boolean;
  choices: ImportChoice[];
}

export const contentKey = (kind: ContentKind, definitionId: string): string => `${kind}:${definitionId}`;

/** As linhas da importação, na ordem do arquivo, com as escolhas que cada uma permite. */
export function importRows(entries: readonly ContentPayload[], catalog: ContentCatalog | undefined): ImportRow[] {
  const byKey = new Map(Object.values(catalog ?? {}).map(record => [contentKey(record.kind, record.definition.id), record]));
  return entries.map(payload => {
    const key = contentKey(payload.kind, payload.definition.id);
    const existing = byKey.get(key);
    if (!existing) return { key, payload, same: false, choices: ['create', 'skip'] };
    const same = JSON.stringify(existing.definition) === JSON.stringify(payload.definition);
    // Itens publicados seguem a revisão de texto e a cópia (nota 0197): não se substituem.
    const replaceable = !same && !(existing.kind === 'item' && existing.status === 'published');
    return { key, payload, existing, same, choices: replaceable ? ['skip', 'replace'] : ['skip'] };
  });
}

/** A escolha inicial: o que é novo entra; o que já existe fica como está. */
export const defaultChoice = (row: ImportRow): ImportChoice => row.choices[0] ?? 'skip';

/** A intenção de uma linha, ou `null` se ela é pulada. */
export function importIntent(row: ImportRow, choice: ImportChoice): Intent | null {
  if (!row.choices.includes(choice) || choice === 'skip') return null;
  if (choice === 'create') return { kind: 'content.create', data: { content: row.payload } };
  if (!row.existing) return null;
  return { kind: 'content.update', data: { id: row.existing.id, expectedRevision: row.existing.revision, content: row.payload } };
}
