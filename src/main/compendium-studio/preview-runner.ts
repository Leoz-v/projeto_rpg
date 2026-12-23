import { Worker } from 'node:worker_threads';
import type { ActiveStudioPackage } from '../../shared/protocol/studio-packages';
import type { StudioInstalledPackage, StudioReview } from '../../shared/compendium-studio';
import type { StudioPreviewInspection } from './reader';
import type { BackupRequest, StudioWorkerMessage, StudioWorkerRequest } from './preview-worker';
import { TableError } from '../table/error';

let backupRunning = false;

export async function runStudioBackup(path: string, request: BackupRequest) {
  if (backupRunning) throw new TableError('Já existe uma operação de recuperação em andamento.');
  backupRunning = true;
  try {
    const result = await runStudioJob(path, request, new AbortController().signal);
    if (result?.kind === 'backup-read' || result?.kind === 'backup-written') return result;
    throw new Error('Resposta inesperada da recuperação.');
  } catch (error) {
    throw new TableError(error instanceof Error ? error.message : 'Erro na recuperação com pacotes.');
  } finally {
    backupRunning = false;
  }
}

function runStudioJob(path: string, request: StudioWorkerRequest, signal: AbortSignal): Promise<StudioWorkerMessage | null> {
  if (signal.aborted) return Promise.resolve(null);
  return new Promise((resolve, reject) => {
    const worker = new Worker(path, { workerData: request, resourceLimits: { maxOldGenerationSizeMb: 512 } });
    let settled = false;
    const finish = (result: StudioWorkerMessage | null | Error): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal.removeEventListener('abort', cancel);
      void worker.terminate().catch(() => undefined);
      if (result instanceof Error) reject(result); else resolve(result);
    };
    const cancel = (): void => { finish(null); };
    const timer = setTimeout(() => { finish(new Error('Tempo limite da operação com o pacote excedido.')); }, request.kind === 'preview' ? 120_000 : 300_000);
    signal.addEventListener('abort', cancel, { once: true });
    worker.once('message', (message: StudioWorkerMessage) => {
      finish(message.kind === 'error' ? new Error(message.message) : message);
    });
    worker.once('error', () => { finish(new Error('Não foi possível analisar o pacote.')); });
    worker.once('exit', () => { finish(new Error('A análise do pacote foi interrompida.')); });
  });
}

export async function runStudioPreview(path: string, manifest: string, database: string, links: StudioReview['links'], signal: AbortSignal): Promise<StudioPreviewInspection | null> {
  const result = await runStudioJob(path, { kind: 'preview', manifest, database, links }, signal);
  if (!result) return null;
  if (result.kind !== 'preview') throw new Error('Resposta inesperada da prévia.');
  return result.inspection;
}

export async function runStudioInstall(path: string, manifest: string, revision: string, database: string, assetDirectory: string, links: StudioReview['links'], signal: AbortSignal): Promise<StudioInstalledPackage | null> {
  const result = await runStudioJob(path, { kind: 'install', manifest, revision, database, assetDirectory, links }, signal);
  if (!result) return null;
  if (result.kind !== 'installed') throw new Error('Resposta inesperada da instalação.');
  return result.result;
}

export async function runStudioPrepare(path: string, revision: string, database: string, assetDirectory: string, signal: AbortSignal): Promise<ActiveStudioPackage | null> {
  const result = await runStudioJob(path, { kind: 'prepare', revision, database, assetDirectory }, signal);
  if (!result) return null;
  if (result.kind !== 'prepared') throw new Error('Resposta inesperada da preparação.');
  return result.result;
}
