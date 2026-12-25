/** Formata apenas os valores exibidos no editor; nunca os valores de inputs ou documentos. */
export function formatEditorNumber(value: number, digits: number): string {
  return value.toLocaleString('pt-BR', { minimumFractionDigits: digits, maximumFractionDigits: digits, useGrouping: false });
}
