/** Falha esperada, com mensagem em pt-BR para a tela. */
export class TableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'TableError';
  }
}
