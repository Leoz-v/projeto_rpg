import { Worker } from 'node:worker_threads';
import type { Catalog3dProgress, Catalog3dScanner, Catalog3dSnapshot } from './catalog-3d';
import type { CatalogWorkerMessage } from './catalog-3d-worker';

/** Um único worker mantém o cache dos cabeçalhos entre buscas e atualizações. */
export function create3dCatalogWorkerRunner(path: string): { scan: Catalog3dScanner; close: () => void } {
  let worker: Worker | undefined;
  let closed = false;
  let waiting: {
    report: (state: Catalog3dProgress) => void;
    resolve: (snapshot: Catalog3dSnapshot) => void;
    reject: (error: Error) => void;
  } | undefined;
  const fail = () => {
    const job = waiting;
    waiting = undefined;
    job?.reject(new Error('Não foi possível indexar os modelos 3D.'));
  };

  function start(): Worker {
    const next = new Worker(path);
    const onFailure = () => {
      if (worker !== next) return;
      worker = undefined;
      fail();
      void next.terminate().catch(() => undefined);
    };
    next.on('message', (message: CatalogWorkerMessage) => {
      if (worker !== next || !waiting) return;
      if (message.kind === 'progress') waiting.report(message.progress);
      else if (message.kind === 'error') fail();
      else {
        const job = waiting;
        waiting = undefined;
        job.resolve(message.snapshot);
      }
    });
    next.on('error', onFailure);
    next.on('messageerror', onFailure);
    next.on('exit', onFailure);
    return next;
  }

  return {
    scan: (request, report) => new Promise((resolve, reject) => {
      if (closed || waiting) {
        reject(new Error('Indexação 3D indisponível.'));
        return;
      }
      worker ??= start();
      waiting = { report, resolve, reject };
      try {
        worker.postMessage(request);
      } catch {
        fail();
      }
    }),
    close: () => {
      closed = true;
      const active = worker;
      worker = undefined;
      fail();
      void active?.terminate().catch(() => undefined);
    },
  };
}
