import type { IntentResultPayload, IpcResult } from '../../../shared/ipc';

/** A resposta de uma Intent no formato que a ficha Tidy lê. */
export interface TidyIntentResult {
  accepted: boolean;
  reason?: string;
}

/**
 * Traduz a resposta do Host para a ficha Tidy. A ficha espera `{ accepted, reason }`,
 * mas o app devolve o `IntentResult` do protocolo (`applied`, `rejected` ou `pending_gm`).
 * Sem a tradução, toda ação da ficha mostrava "Ação recusada pelo Host.", mesmo aplicada.
 * Só `rejected` é recusa: `pending_gm` foi aceita e aguarda o mestre.
 */
export function toTidyIntentResult(result: IpcResult<IntentResultPayload>): IpcResult<TidyIntentResult> {
  if (!result.ok) return result;
  const reply = result.value;
  return { ok: true, value: reply.status === 'rejected' ? { accepted: false, reason: reply.message } : { accepted: true } };
}
