import { parentPort, workerData } from 'node:worker_threads';
import { AssetStore } from '../assets/store';
import { TableError } from '../table/error';
import { readStudioBackup, writeStudioBackup, type BackupPreview } from './backup';
import { readStudioPackage, resolveStudioManifest, installStudioAssets, StudioPackageError, type StudioPreviewInspection } from './reader';
import { StudioLibrary } from '../db/studio-library';
import { prepareStudioRevision } from './prepare';
import type { ActiveStudioPackage } from '../../shared/protocol/studio-packages';
import type { StudioInstalledPackage, StudioReview } from '../../shared/compendium-studio';

export type BackupRequest =
  | { kind: 'write-backup'; path: string; assetDirectory: string; snapshot: string }
  | { kind: 'read-backup'; path: string; assetDirectory: string; confirmedDigest?: string };

export type StudioWorkerRequest =
  | BackupRequest
  | { kind: 'preview'; manifest: string; database: string; links: StudioReview['links'] }
  | { kind: 'install'; manifest: string; revision: string; database: string; assetDirectory: string; links: StudioReview['links'] }
  | { kind: 'prepare'; revision: string; database: string; assetDirectory: string };
export type StudioWorkerMessage =
  | { kind: 'backup-written' }
  | { kind: 'backup-read'; result: BackupPreview }
  | { kind: 'preview'; inspection: StudioPreviewInspection }
  | { kind: 'installed'; result: StudioInstalledPackage }
  | { kind: 'prepared'; result: ActiveStudioPackage }
  | { kind: 'error'; message: string };

async function execute(request: StudioWorkerRequest): Promise<StudioWorkerMessage> {
  if (request.kind === 'write-backup') {
    await writeStudioBackup(request.path, request.snapshot, new AssetStore(request.assetDirectory));
    return { kind: 'backup-written' };
  }
  if (request.kind === 'read-backup') {
    const result = await readStudioBackup(request.path, new AssetStore(request.assetDirectory), request.confirmedDigest);
    return { kind: 'backup-read', result };
  }
  if (request.kind === 'prepare') return { kind: 'prepared', result: prepareStudioRevision(request.database, request.revision, request.assetDirectory) };
  const manifest = await resolveStudioManifest(request.manifest);
  const providers = request.links.length ? StudioLibrary.open(request.database) : undefined;
  const reviewed = (() => {
    try { return providers?.resolveProviders(request.links); }
    catch { throw new StudioPackageError('Confira o tipo, a entrada e a revisão do pacote provedor.'); }
    finally { providers?.close(); }
  })();
  const inspection = await readStudioPackage(manifest, reviewed);
  if (request.kind === 'preview') {
    const { preview, entries, revision, sourceDigest } = inspection;
    return { kind: 'preview', inspection: { preview, entries, revision, sourceDigest } };
  }
  if (request.revision !== inspection.revision) throw new StudioPackageError('O pacote mudou desde a prévia. Abra o manifesto novamente.');
  const assets = await installStudioAssets(manifest, inspection.library.assetPaths, request.assetDirectory);
  const library = StudioLibrary.open(request.database);
  try {
    return { kind: 'installed', result: library.install(inspection.library, Date.now(), assets) };
  } finally { library.close(); }
}

function failureMessage(request: StudioWorkerRequest, error: unknown): string {
  if (error instanceof StudioPackageError || error instanceof TableError) return error.message;
  if (request.kind === 'write-backup') return 'Não foi possível exportar a cópia. Escolha um arquivo novo e confira o espaço disponível.';
  if (request.kind === 'read-backup') return 'Não foi possível conferir a cópia e os pacotes ativos.';
  return 'Não foi possível analisar ou instalar o pacote.';
}

const port = parentPort;
if (port) {
  const request = workerData as StudioWorkerRequest;
  void execute(request).then(
    result => { port.postMessage(result); },
    (error: unknown) => {
      port.postMessage({
        kind: 'error',
        message: failureMessage(request, error),
      } satisfies StudioWorkerMessage);
    },
  );
}
