import { parentPort, workerData } from 'node:worker_threads';
import { readStudioPackage, installStudioAssets, StudioPackageError, type StudioPreviewInspection } from './reader';
import { StudioLibrary } from '../db/studio-library';
import { prepareStudioRevision } from './prepare';
import type { ActiveStudioPackage } from '../../shared/protocol/studio-packages';
import type { StudioInstalledPackage } from '../../shared/compendium-studio';

export type StudioWorkerRequest =
  | { kind: 'preview'; manifest: string }
  | { kind: 'install'; manifest: string; revision: string; database: string; assetDirectory: string }
  | { kind: 'prepare'; revision: string; database: string; assetDirectory: string };
export type StudioWorkerMessage =
  | { kind: 'preview'; inspection: StudioPreviewInspection }
  | { kind: 'installed'; result: StudioInstalledPackage }
  | { kind: 'prepared'; result: ActiveStudioPackage }
  | { kind: 'error'; message: string };

async function execute(request: StudioWorkerRequest): Promise<StudioWorkerMessage> {
  if (request.kind === 'prepare') return { kind: 'prepared', result: prepareStudioRevision(request.database, request.revision, request.assetDirectory) };
  const inspection = await readStudioPackage(request.manifest);
  if (request.kind === 'preview') {
    const { preview, entries, revision } = inspection;
    return { kind: 'preview', inspection: { preview, entries, revision } };
  }
  if (request.revision !== inspection.revision) throw new StudioPackageError('O pacote mudou desde a prévia. Abra o manifesto novamente.');
  const assets = await installStudioAssets(request.manifest, inspection.library.assetPaths, request.assetDirectory);
  const library = StudioLibrary.open(request.database);
  try {
    return { kind: 'installed', result: library.install(inspection.library, Date.now(), assets) };
  } finally { library.close(); }
}

const port = parentPort;
if (port) {
  void execute(workerData as StudioWorkerRequest).then(
    result => { port.postMessage(result); },
    (error: unknown) => {
      port.postMessage({
        kind: 'error',
        message: error instanceof StudioPackageError ? error.message : 'Não foi possível analisar ou instalar o pacote.',
      } satisfies StudioWorkerMessage);
    },
  );
}
