/**
 * Confirmações com o visual do app (nota 0270). Qualquer parte da tela pede;
 * `ConfirmDialog` desenha. A tela continua viva enquanto a pergunta está aberta:
 * leia antes do pedido o que a ação precisa, e o Host confere a revisão.
 */
export interface Confirmation {
  /** A pergunta, com o nome do que será afetado. */
  title: string;
  /** As consequências, se não estiverem claras na pergunta. */
  detail?: string;
  /** O botão que confirma leva o nome da ação ("Excluir"), nunca "OK". */
  action: string;
  /** Apaga ou encerra algo: o botão fica vermelho e o foco começa em "Cancelar". */
  danger?: boolean;
}

let current: { request: Confirmation; answer: (accepted: boolean) => void } | null = null;
const listeners = new Set<() => void>();
const notify = () => { for (const listener of listeners) listener(); };

export const currentConfirmation = (): Confirmation | null => current?.request ?? null;

export function subscribeConfirmation(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

/** Responde à pergunta aberta. Uma resposta atrasada, a outra pergunta, não vale. */
export function answerConfirmation(request: Confirmation | null, accepted: boolean): void {
  if (!current || current.request !== request) return;
  const { answer } = current;
  current = null;
  notify();
  answer(accepted);
}

/** Pergunta e espera. Uma pergunta nova cancela a que estiver aberta. */
export function confirmAction(request: Confirmation): Promise<boolean> {
  answerConfirmation(currentConfirmation(), false);
  return new Promise((resolve) => {
    // Uma cópia: o mesmo objeto pedido duas vezes são duas perguntas.
    current = { request: { ...request }, answer: resolve };
    notify();
  });
}

/** Para os eventos da tela: executa a ação só se a pessoa confirmar. */
export function confirmThen(request: Confirmation, run: () => void): void {
  void confirmAction(request).then((accepted) => { if (accepted) run(); });
}
