import { setTimeout as delay } from 'node:timers/promises';
import { WebSocket } from 'ws';
import { MAX_FRAME_BYTES } from '../../shared/protocol';
import { encode, type OutgoingHostMessage } from './codec';

export const DOWNLOAD_HIGH_WATER_BYTES = MAX_FRAME_BYTES;

/** Som parado na fila de saída já chegaria tarde: melhor perder um trecho do que atrasar a conversa. */
const VOICE_HIGH_WATER_BYTES = 512 * 1024;
export const voiceFits = (socket: Pick<WebSocket, 'bufferedAmount'>): boolean => socket.bufferedAmount <= VOICE_HIGH_WATER_BYTES;

/** Não compete com estado e chat se o socket já tem uma fila de saída. */
export async function waitForDownloadSocket(socket: Pick<WebSocket, 'readyState' | 'bufferedAmount'>, signal: AbortSignal): Promise<void> {
  for (;;) {
    signal.throwIfAborted();
    if (socket.readyState !== WebSocket.OPEN) throw new Error('Conexão encerrada');
    if (socket.bufferedAmount <= DOWNLOAD_HIGH_WATER_BYTES) return;
    await delay(20, undefined, { signal });
  }
}

export async function writeDownloadFrame(socket: WebSocket, message: OutgoingHostMessage, signal: AbortSignal): Promise<void> {
  await waitForDownloadSocket(socket, signal);
  await new Promise<void>((resolve, reject) => {
    const abort = (): void => { reject(new Error('Download cancelado')); };
    if (signal.aborted) {
      abort();
      return;
    }
    signal.addEventListener('abort', abort, { once: true });
    try {
      socket.send(encode(message), (error) => {
        signal.removeEventListener('abort', abort);
        if (error) reject(error);
        else resolve();
      });
    } catch (err: unknown) {
      signal.removeEventListener('abort', abort);
      reject(err instanceof Error ? err : new Error('Falha ao enviar'));
    }
  });
}
