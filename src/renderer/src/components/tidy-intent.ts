import type { IntentResultPayload, IpcResult } from '../../../shared/ipc';

/** Preserva o resultado autoritativo; a versão atual do Tidy trata applied, rejected e pending_gm. */
export function toTidyIntentResult(result: IpcResult<IntentResultPayload>): IpcResult<IntentResultPayload> {
  return result;
}
