import { Worker } from 'node:worker_threads';
import type { StudioPreview } from '../../shared/compendium-studio';
import type { StudioPreviewMessage } from './preview-worker';

export function runStudioPreview(workerPath: string, manifest: string, signal: AbortSignal): Promise<StudioPreview | null> {
  if (signal.aborted) return Promise.resolve(null);
  return new Promise((resolve, reject) => {
    const worker = new Worker(workerPath, { workerData: manifest, resourceLimits: { maxOldGenerationSizeMb: 512 } });
    let settled = false;
    const finish = (result: StudioPreview | null | Error): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal.removeEventListener('abort', cancel);
      void worker.terminate().catch(() => undefined);
      if (result instanceof Error) reject(result); else resolve(result);
    };
    const cancel = (): void => { finish(null); };
    const timer = setTimeout(() => { finish(new Error('Tempo limite da prévia do pacote excedido.')); }, 120_000);
    signal.addEventListener('abort', cancel, { once: true });
    worker.once('message', (message: StudioPreviewMessage) => {
      finish(message.ok ? message.preview : new Error(message.message));
    });
    worker.once('error', () => { finish(new Error('Não foi possível analisar o pacote.')); });
    worker.once('exit', () => { finish(new Error('A análise do pacote foi interrompida.')); });
  });
}
