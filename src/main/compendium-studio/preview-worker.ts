import { parentPort, workerData } from 'node:worker_threads';
import { inspectStudioPackage, StudioPackageError } from './reader';
import type { StudioPreview } from '../../shared/compendium-studio';

export type StudioPreviewMessage = { ok: true; preview: StudioPreview } | { ok: false; message: string };

const port = parentPort;
if (port && typeof workerData === 'string') {
  void inspectStudioPackage(workerData).then(
    preview => { port.postMessage({ ok: true, preview } satisfies StudioPreviewMessage); },
    (error: unknown) => {
      port.postMessage({
        ok: false,
        message: error instanceof StudioPackageError ? error.message : 'Não foi possível ler todos os arquivos do pacote.',
      } satisfies StudioPreviewMessage);
    },
  );
}
