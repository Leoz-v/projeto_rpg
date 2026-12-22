import { parentPort, workerData } from 'node:worker_threads';
import { readStudioPackage, StudioPackageError, type StudioInspection } from './reader';


export type StudioPreviewMessage = { ok: true; inspection: StudioInspection } | { ok: false; message: string };

const port = parentPort;
if (port && typeof workerData === 'string') {
  void readStudioPackage(workerData).then(
    inspection => { port.postMessage({ ok: true, inspection } satisfies StudioPreviewMessage); },
    (error: unknown) => {
      port.postMessage({
        ok: false,
        message: error instanceof StudioPackageError ? error.message : 'Não foi possível ler todos os arquivos do pacote.',
      } satisfies StudioPreviewMessage);
    },
  );
}
