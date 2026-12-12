import { parentPort } from 'node:worker_threads';
import { create3dCatalogIndexer, type Catalog3dProgress, type Catalog3dScanRequest, type Catalog3dSnapshot } from './catalog-3d';

export type CatalogWorkerMessage =
  | { kind: 'progress'; progress: Catalog3dProgress }
  | { kind: 'complete'; snapshot: Catalog3dSnapshot }
  | { kind: 'error' };

const port = parentPort;
if (port) {
  const scan = create3dCatalogIndexer();
  const send = (message: CatalogWorkerMessage): void => { port.postMessage(message); };
  port.on('message', (request: Catalog3dScanRequest) => {
    try {
      const snapshot = scan(request, progress => { send({ kind: 'progress', progress }); });
      send({ kind: 'complete', snapshot });
    } catch {
      send({ kind: 'error' });
    }
  });
}
