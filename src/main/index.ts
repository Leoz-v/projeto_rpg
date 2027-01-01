/// <reference types="electron-vite/node" />
import { randomUUID } from 'node:crypto';
import { readFileSync, statSync } from 'node:fs';
import { readFile, stat, writeFile } from 'node:fs/promises';
import { basename, extname, join, resolve } from 'node:path';
import { release } from 'node:os';
import { app, BrowserWindow, clipboard, dialog, ipcMain, protocol, session, shell, type IpcMainInvokeEvent } from 'electron';
import { autoUpdater } from 'electron-updater';
import { type Compendium, craftPlan, inventoryEntryProblems, loadSrdCompendium, pruneSelections, resolveCreature, RULES_ENGINE_VERSION, itemRefName } from 'rules-engine';
import { z } from 'zod';
import { type AppInfo, type Asset3dFolder, type ImportedModel, type ImportedSound, IpcChannel, type ItemEditPreview, type IpcResult, MAX_ERROR_REPORT_CHARS, type TableEvent } from '../shared/ipc';
import { canReadSheet, canReadNpc, canUseSheet, readableEquipment } from '../shared/sheet-access';
import { CompendiumQuerySchema } from '../shared/compendium-browser';
import { buildHomebrewFile, HomebrewFileError, type HomebrewImport, MAX_HOMEBREW_FILE_BYTES, readHomebrewFile } from '../shared/homebrew-file';
import { buildRollTableFile, MAX_ROLL_TABLE_FILE_BYTES, MAX_ROLL_TABLES, readRollTableFile, type RollTableFile, RollTableFileError } from '../shared/roll-tables';
import { HostTableRequestSchema, JoinTableRequestSchema, WindowDisplayPatchSchema } from '../shared/ipc-schemas';
import { CraftChoiceSchema, CreatureSchema, ItemSchema } from 'rules-engine/schemas';
import { ContentKindSchema, contentDefinitionProblem, IntentSchema, MAX_CONTENT_ENTRIES, MAX_ASSET_BYTES, MAX_CHAT_HISTORY, MAX_MODEL_BYTES, VoiceCommandSchema, UuidSchema, type SessionState } from '../shared/protocol';
import { captureConsole, describeError, ErrorLog } from './diagnostics';
import { readRecovery, recoveryDetails } from './recovery';
import { PROTOCOL_VERSION } from '../shared/versions';
import { ASSET_SCHEME, AssetError, assetResponse, AssetStore, type Catalog3dController, create3dAssetController, type StoredAsset, VTT_3D_SCHEME } from './assets';
import { sniffAudioMime, sniffVisualMime } from './assets/store';
import { glbProblem } from './assets/glb';
import { MAX_SOUND_BYTES } from '../shared/map-effect';
import catalog3dWorkerPath from './assets/catalog-3d-worker?modulePath';
import studioPreviewWorkerPath from './compendium-studio/preview-worker?modulePath';
import type { ContentPayload } from '../shared/protocol/content';
import { StudioReviewSchema, type StudioReview, StudioLibraryQuerySchema, StudioLibrarySelectionSchema, StudioLibraryDetailQuerySchema, StudioReferenceRequestSchema, StudioActivationSchema, type StudioImportResult, type StudioActivation, type StudioRevisionPreview } from '../shared/compendium-studio';
import { StudioLibrary } from './db/studio-library';
import { StudioPackageResolver } from './compendium-studio/resolver';
import { studioRevisionMigration, studioRevisionSummary } from './compendium-studio/revision-change';
import { artworkUrl, campaignArtworkLookup, decorateCharacterArtwork, decorateItems, decorateMonsters, decorateMonsterArtwork, decorateNpcDefenses, decorateSpellCatalog, type ArtworkLookup } from './compendium-studio/presentation';
import { ActiveStudioPackagesSchema } from '../shared/protocol/studio-packages';
import { runStudioBackup, runStudioInstall, runStudioPreview, runStudioPrepare } from './compendium-studio/preview-runner';
import { create3dCatalogWorkerRunner } from './assets/catalog-3d-runner';
import { characterSheet, creationOptions, presentItemIdentification } from './character-sheet';
import { groupSheetSnapshot } from './group-sheet-snapshot';
import { encounterInventorySnapshot } from './encounter-inventory';
import { browseCompendium } from './compendium-browser';
import { campaignCompendium, contentTemplate, contentTemplates } from './campaign-compendium';
import { effectTargets, monsterActions, monsterBlock, monsterEnvironments, npcDefenseView, presentMonsterBlock, searchItems, searchMonsters, spellCatalog } from './compendium';
import { AppDb, CampaignLibrary, CampaignNotFoundError } from './db';
import { identityPublicKey } from './identity';
import { cryptoRng, resolveAllTokenVisionProfiles } from './session';
import { SessionContext } from './session/context';
import { publishedItemImpact } from './session/content';
import { previewMapForToken } from './session/visibility';
import { createSessionVisionResolver } from './session/vision';
import { npcRollPreviews } from './session/npc-rolls';
import { StateFeed } from '../shared/table-sync';
import { localAddresses, TableController, TableError } from './table';
import { UpdateError, UpdateService } from './updater/update-service';
import { WindowDisplayController } from './window-display';

/** Registro local de erros (nota 0272). */
const errorLog = new ErrorLog(join(app.getPath('userData'), 'errors.log'));
captureConsole(errorLog);
// Só observa: o Electron continua mostrando o erro fatal como antes.
process.on('uncaughtExceptionMonitor', (err) => { errorLog.record('fatal', describeError(err)); });
process.on('unhandledRejection', (reason) => { console.error('[promessa rejeitada]', reason); });
app.on('child-process-gone', (_event, details) => { errorLog.record('processo', `${details.type}: ${details.reason} (${details.exitCode})`); });

function diagnosticsReport(): string {
  const view = table?.view();
  const gpu = app.getGPUFeatureStatus();
  return errorLog.report({
    App: `${app.getVersion()}${app.isPackaged ? '' : ' (desenvolvimento)'}`,
    'Protocolo / regras': `${PROTOCOL_VERSION} / ${RULES_ENGINE_VERSION}`,
    Sistema: `${process.platform} ${release()} ${process.arch}`,
    'Electron / Chrome': `${process.versions.electron} / ${process.versions.chrome}`,
    'Aceleração gráfica': `webgl ${gpu.webgl}, composição ${gpu.gpu_compositing}`,
    'Memória do app (MB)': Math.round(app.getAppMetrics().reduce((sum, { memory }) => sum + memory.workingSetSize, 0) / 1024),
    Mesa: view
      ? `${view.info.mode === 'host' ? 'Host' : 'jogador'}, ${Object.keys(view.state.players).length} participantes, ${Object.keys(view.state.maps).length} mapas, ${Object.keys(view.state.tokens).length} tokens`
      : 'fora de uma mesa',
    'Copiado em': new Date().toISOString(),
  });
}

/**
 * Testes de ponta a ponta: a janela abre fora do monitor e sem foco, para não
 * interromper quem está usando o computador. Escondida, ela não desenharia.
 */
const offscreenWindow = !app.isPackaged && process.env['VTT_OFFSCREEN_WINDOW'] !== undefined;

function createWindow(): void {
  // Os testes de layout usam uma janela de tamanho conhecido; o app normal segue a preferência.
  const fixedTestWindow = !app.isPackaged && process.env['VTT_E2E_WINDOWED'] !== undefined;
  const maximized = !fixedTestWindow && windowDisplay.startupMode === 'maximized';
  const invisibleNativeTest = offscreenWindow && !fixedTestWindow && process.platform === 'win32';
  const trackPlacement = !fixedTestWindow && (!offscreenWindow || invisibleNativeTest);
  const bounds = trackPlacement ? windowDisplay.startupBounds() : undefined;
  const win = new BrowserWindow({
    width: 1280,
    height: 800,
    ...bounds,
    // Aparece logo, já com o fundo da tela: o aviso de abertura está no `index.html`.
    show: false,
    backgroundColor: '#101217',
    title: 'VTT',
    autoHideMenuBar: !windowDisplay.showMenuBar,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      webSecurity: true,
      zoomFactor: windowDisplay.interfaceScale / 100,
      ...(offscreenWindow ? { backgroundThrottling: false } : {}),
    },
    ...(offscreenWindow ? { focusable: false, skipTaskbar: true,
      // Os testes nativos exercitam a posição real sem cobrir a tela do desenvolvedor.
      ...(invisibleNativeTest ? { opacity: 0 } : { x: -20_000, y: 0 }),
    } : {}),
  });

  windowDisplay.attach(win, trackPlacement);

  let closeApproved = false;
  win.on('close', (event) => {
    if (quitApproved || closeApproved || !table?.hasTableLifecycle() || BrowserWindow.getAllWindows().length > 1) return;
    event.preventDefault();
    finishTableShutdown(() => {
      closeApproved = true;
      if (!win.isDestroyed()) win.close();
    });
  });

  if (maximized) win.maximize();
  if (offscreenWindow && !maximized) win.once('ready-to-show', () => { win.showInactive(); });
  else if (!win.isVisible()) {
    if (offscreenWindow) win.showInactive();
    else win.show();
  }

  // Os erros não tratados chegam por `reportError`, com a pilha.
  win.webContents.on('console-message', ({ level, message, sourceId, lineNumber }) => {
    if (level === 'error' && !message.startsWith('Uncaught')) errorLog.record('tela', `${message} (${sourceId}:${lineNumber})`);
  });
  win.webContents.on('render-process-gone', (_event, { reason, exitCode }) => { errorLog.record('processo', `tela: ${reason} (${exitCode})`); });

  // Links externos abrem no navegador do sistema, nunca dentro do app.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://')) void shell.openExternal(url);
    return { action: 'deny' };
  });
  // Só a própria tela pode ser recarregada (tela de falha, nota 0272).
  win.webContents.on('will-navigate', (event) => {
    if (event.url !== win.webContents.getURL()) event.preventDefault();
  });

  const devUrl = process.env['ELECTRON_RENDERER_URL'];
  if (!app.isPackaged && devUrl) {
    void win.loadURL(devUrl);
  } else {
    void win.loadFile(join(__dirname, '../renderer/index.html'));
  }
}

class InvalidPayload extends Error {}

function parse<T>(schema: z.ZodType<T>, payload: unknown): T {
  const result = schema.safeParse(payload);
  if (!result.success) throw new InvalidPayload(result.error.issues[0]?.message ?? 'Dados inválidos');
  return result.data;
}

/** Registra um canal `invoke`: toda exceção vira `IpcResult` serializável. */
function handle<T>(channel: string, run: (payload: unknown, event: IpcMainInvokeEvent) => T | Promise<T>): void {
  ipcMain.handle(channel, async (event, payload: unknown): Promise<IpcResult<T>> => {
    try {
      return { ok: true, value: await run(payload, event) };
    } catch (err: unknown) {
      if (err instanceof InvalidPayload) return { ok: false, error: { code: 'invalid_payload', message: err.message } };
      if (err instanceof TableError || err instanceof AssetError || err instanceof HomebrewFileError || err instanceof RollTableFileError || err instanceof CampaignNotFoundError || err instanceof UpdateError) return { ok: false, error: { code: 'table_error', message: err.message } };
      console.error(`[ipc ${channel}]`, err);
      return { ok: false, error: { code: 'internal_error', message: 'Erro interno' } };
    }
  });
}

/** O compêndio, carregado (e validado) só quando alguém precisa dele. */
let compendium: Compendium | undefined;
const studioResolver = new StudioPackageResolver();
function lookupSpellPublication(catalog: Compendium): (id: string) => string | undefined {
  const state = table?.view()?.state;
  const published = new Map(Object.values(state?.content ?? {}).filter(record=>record.kind==='spell'&&record.status==='published').map(record=>[record.definition.id,record]));
  const effective = new Map(catalog.spells.map(spell=>[spell.id,spell]));
  const core = new Set((compendium ??= loadSrdCompendium()).spells.map(spell=>spell.id));
  return id => {
    const record=published.get(id);
    if(record?.origin?.kind==='srd')return 'SRD 5.2.1 · Editado na campanha';
    if(record?.origin?.kind==='studio')return record.origin.title+' · Editado na campanha';
    if(record)return id.startsWith('homebrew_cst_')?'Importado':'Homebrew';
    const spell=effective.get(id);
    const revision=spell && studioResolver.revisionOf(spell);
    if (revision) return state?.compendiumPackages?.find(pkg=>pkg.revision===revision)?.title;
    return core.has(id) ? 'SRD 5.2.1' : undefined;
  };
}
const lookupArtwork = (): ArtworkLookup => { const state = table?.view()?.state; return campaignArtworkLookup(state?.content, (kind, id, name) => studioResolver.artwork(state, kind, id, name)); };
const getCompendium = (state: Pick<SessionState, 'content' | 'compendiumPackages'> | undefined = table?.view()?.state): Compendium =>
  campaignCompendium(compendium ??= loadSrdCompendium(), state?.content, studioResolver.entries(state));

/** A criatura de um id: a do compêndio ou o bloco montado de uma magia (nota 0126). */
const creatureOf = (id: string, state?: Pick<SessionState, 'content' | 'compendiumPackages'>) => {
  const { creatures, spells } = getCompendium(state);
  return resolveCreature(creatures, spells, id);
};
const monsterExists = (id: string, state?: Pick<SessionState, 'content' | 'compendiumPackages'>): boolean => creatureOf(id, state) !== undefined;

const feed = new StateFeed();
const emit = (event: TableEvent): void => {
  const encoded = feed.encode(event);
  for (const win of BrowserWindow.getAllWindows()) win.webContents.send(IpcChannel.tableEvent, encoded);
};

/**
 * Atualização automática pelo GitHub Releases (nota 0048). Só no app empacotado,
 * de Windows e Linux (nota 0233).
 */
function createUpdateService(controller: TableController): UpdateService {
  const unavailableReason = !app.isPackaged ? 'Versão de desenvolvimento: sem atualização automática' : undefined;
  return new UpdateService({
    updater: unavailableReason === undefined ? autoUpdater : undefined,
    ...(unavailableReason !== undefined ? { unavailableReason } : {}),
    emit: (status) => {
      for (const win of BrowserWindow.getAllWindows()) win.webContents.send(IpcChannel.updateEvent, status);
    },
    atTable: () => controller.hasTableLifecycle(),
    log: (message) => {
      console.error(`[atualização] ${message}`);
    },
  });
}

/** Escolhe uma imagem no disco; entra no armazenamento local e, se jogador conectado, é enviada ao Host. `null` se cancelou. */
async function importAsset(assets: AssetStore, table: TableController): Promise<StoredAsset | null> {
  const win = BrowserWindow.getFocusedWindow();
  const options: Electron.OpenDialogOptions = {
    title: 'Escolher imagem ou vídeo',
    properties: ['openFile'],
    filters: [{ name: 'Imagens e vídeos (PNG, JPEG, WebP, SVG, WebM, MP4)', extensions: ['png', 'jpg', 'jpeg', 'webp', 'svg', 'webm', 'mp4'] }],
  };
  const result = win ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options);
  const file = result.filePaths[0];
  if (result.canceled || file === undefined) return null;
  // Confere o tamanho antes de ler tudo para a memória.
  if (statSync(file).size > MAX_ASSET_BYTES) throw new AssetError('Arquivo maior que 32 MiB');
  const bytes = readFileSync(file);
  if (!sniffVisualMime(bytes)) throw new AssetError('Formato não suportado: use PNG, JPEG, WebP, SVG estático, WebM ou MP4');
  const stored = assets.put(bytes);
  await table.uploadAsset(stored.sha256);
  return stored;
}

/** Escolhe um áudio para os efeitos da campanha (nota 0290). A tela confere a duração antes de enviá-lo à mesa. */
async function importSound(assets: AssetStore): Promise<ImportedSound | null> {
  const win = BrowserWindow.getFocusedWindow();
  const options: Electron.OpenDialogOptions = {
    title: 'Escolher som',
    properties: ['openFile'],
    filters: [{ name: 'Sons (MP3, OGG, WAV, FLAC)', extensions: ['mp3', 'ogg', 'wav', 'flac'] }],
  };
  const result = win ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options);
  const file = result.filePaths[0];
  if (result.canceled || file === undefined) return null;
  if (statSync(file).size > MAX_SOUND_BYTES) throw new AssetError('Som maior que 8 MiB');
  const bytes = readFileSync(file);
  if (!sniffAudioMime(bytes)) throw new AssetError('Formato não suportado: use MP3, OGG, WAV ou FLAC');
  return { sha256: assets.put(bytes).sha256, name: basename(file, extname(file)).trim().slice(0, 60) || 'Som' };
}

/** Escolhe um modelo GLB para a miniatura de um token (nota 0397). */
async function importModel(assets: AssetStore): Promise<ImportedModel | null> {
  const win = BrowserWindow.getFocusedWindow();
  const options: Electron.OpenDialogOptions = {
    title: 'Escolher miniatura 3D',
    properties: ['openFile'],
    filters: [{ name: 'Modelos 3D (GLB)', extensions: ['glb'] }],
  };
  const result = win ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options);
  const file = result.filePaths[0];
  if (result.canceled || file === undefined) return null;
  if (statSync(file).size > MAX_MODEL_BYTES) throw new AssetError('Modelo maior que 16 MiB');
  const bytes = readFileSync(file);
  const problem = glbProblem(bytes);
  if (problem !== null) throw new AssetError(problem);
  return { sha256: assets.put(bytes).sha256, name: basename(file, extname(file)).trim().slice(0, 60) || 'Miniatura' };
}

async function listAsset3dFolders(appDb: AppDb): Promise<Asset3dFolder[]> {
  const folders = appDb.preferences().asset3dFolders ?? [];
  return Promise.all(folders.map(async (path) => ({
    path,
    name: basename(path) || path,
    exists: await stat(path).then(info => info.isDirectory()).catch(() => false),
  })));
}

async function addAsset3dFolder(appDb: AppDb, catalog3d: Catalog3dController): Promise<Asset3dFolder[] | null> {
  const win = BrowserWindow.getFocusedWindow();
  const options: Electron.OpenDialogOptions = {
    title: 'Adicionar pasta de modelos 3D',
    properties: ['openDirectory'],
  };
  const result = win ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options);
  const selected = result.filePaths[0];
  if (result.canceled || selected === undefined) return null;
  const resolved = resolve(selected);
  const existing = appDb.preferences().asset3dFolders ?? [];
  const alreadyPresent = existing.some((p) => resolve(p).toLowerCase() === resolved.toLowerCase());
  if (!alreadyPresent) {
    appDb.savePreferences({ asset3dFolders: [...existing, resolved] });
  }
  catalog3d.invalidate();
  return listAsset3dFolders(appDb);
}

/** O estado da mesa para as trocas em arquivo, que são coisa do mestre (notas 0247 e 0324). */
function gmState(table: TableController): SessionState {
  const view = table.view();
  if (!view || view.info.role !== 'gm') throw new TableError('Só o mestre da mesa exporta e importa homebrew');
  return view.state;
}

/** O catálogo de conteúdo da mesa que este app hospeda. */
const gmContent = (table: TableController): NonNullable<SessionState['content']> => gmState(table).content ?? {};

/** Os registros pedidos pela tela, na ordem da campanha; um id que sumiu do Host no meio do caminho é recusado. */
function pickRecords<T extends { id: string }>(all: Record<string, T> | undefined, ids: readonly string[]): T[] {
  const wanted = new Set(ids);
  const records = Object.values(all ?? {}).filter(record => wanted.has(record.id));
  if (records.length !== wanted.size) throw new TableError('Alguma entrada escolhida não existe mais. Confira a lista e tente de novo.');
  return records;
}

/** `false` se o mestre cancelou. */
async function saveJsonFile(title: string, prefix: string, content: string): Promise<boolean> {
  const win = BrowserWindow.getFocusedWindow();
  const options: Electron.SaveDialogOptions = {
    title,
    defaultPath: `${prefix}-${new Date().toISOString().slice(0, 10)}.json`,
    filters: [{ name: 'JSON', extensions: ['json'] }],
  };
  const result = win ? await dialog.showSaveDialog(win, options) : await dialog.showSaveDialog(options);
  if (result.canceled || !result.filePath) return false;
  try {
    await writeFile(result.filePath, content, 'utf8');
  } catch (err: unknown) {
    console.error(`[${title}]`, err);
    throw new TableError('Não foi possível gravar o arquivo. Escolha outra pasta ou disco.');
  }
  return true;
}

/** `null` se o mestre cancelou. */
async function openJsonFile(title: string, maxBytes: number): Promise<{ text: string; fileName: string } | null> {
  const win = BrowserWindow.getFocusedWindow();
  const options: Electron.OpenDialogOptions = { title, properties: ['openFile'], filters: [{ name: 'JSON', extensions: ['json'] }] };
  const result = win ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options);
  const file = result.filePaths[0];
  if (result.canceled || file === undefined) return null;
  try {
    // Confere o tamanho antes de ler tudo para a memória.
    if ((await stat(file)).size > maxBytes) throw new TableError('O arquivo é grande demais.');
    return { text: await readFile(file, 'utf8'), fileName: basename(file) };
  } catch (err: unknown) {
    if (err instanceof TableError) throw err;
    console.error(`[${title}]`, err);
    throw new TableError('Não foi possível ler o arquivo.');
  }
}

async function exportHomebrew(table: TableController, contentIds: readonly string[]): Promise<number | null> {
  const records = pickRecords(gmState(table).content, contentIds);
  if (records.some(record => record.npcId)) throw new TableError('Variantes de NPC pertencem à campanha.');
  if(records.some(record=>record.origin))throw new TableError('Clone as entradas editadas do catálogo antes de exportá-las como homebrew.');
  return await saveJsonFile('Exportar homebrew', 'homebrew', buildHomebrewFile(records, app.getVersion(), new Date())) ? records.length : null;
}

async function importHomebrew(table: TableController): Promise<HomebrewImport | null> {
  gmState(table);
  const file = await openJsonFile('Importar homebrew', MAX_HOMEBREW_FILE_BYTES);
  return file && readHomebrewFile(file.text, file.fileName);
}

async function exportRollTables(table: TableController, ids: readonly string[]): Promise<number | null> {
  const records = pickRecords(gmState(table).rollTables, ids);
  return await saveJsonFile('Exportar tabelas', 'tabelas', buildRollTableFile(records, app.getVersion(), new Date())) ? records.length : null;
}

async function importRollTables(table: TableController): Promise<RollTableFile | null> {
  gmState(table);
  const file = await openJsonFile('Importar tabelas', MAX_ROLL_TABLE_FILE_BYTES);
  return file && readRollTableFile(file.text, file.fileName);
}

let studioJob: AbortController | undefined;
let studioPending: { id: string; campaign: string; manifest: string; revision: string; entries: ContentPayload[];
  sourceDigest: string; links: StudioReview['links'] } | undefined;
function studioDatabasePath(): string { return join(app.getPath('userData'), 'studio-compendium.db'); }
function studioWorkerPath(): string {
  return app.isPackaged ? studioPreviewWorkerPath.replace(/app\.asar([/\\])/, 'app.asar.unpacked$1') : studioPreviewWorkerPath;
}
function withStudioLibrary<T>(run: (library: StudioLibrary) => T): T {
  const library = StudioLibrary.open(studioDatabasePath());
  try { return run(library); }
  catch (error) { throw new TableError(error instanceof Error ? error.message : 'Erro na biblioteca de pacotes.'); }
  finally { library.close(); }
}

async function pickStudioPackage(directory: boolean) {
  const win = BrowserWindow.getFocusedWindow();
  const options: Electron.OpenDialogOptions = directory ? {
    title: 'Abrir pasta da exportação do Compendium Studio', properties: ['openDirectory'],
  } : {
    title: 'Abrir pacote do Compendium Studio', properties: ['openFile'],
    filters: [{ name: 'Manifesto (JSON)', extensions: ['json'] }],
  };
  const result = win ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options);
  return result.canceled ? undefined : result.filePaths[0];
}

async function previewStudioPackage(table: TableController, mode?: 'directory' | StudioReview) {
  gmContent(table);
  if (studioJob) throw new TableError('Já existe uma prévia de pacote em andamento.');
  const campaign = table.view()?.state.campaign.id;
  if (!campaign) throw new TableError('Mesa inexistente.');
  const review = typeof mode === 'object' ? mode : undefined;
  const pending = review ? currentStudioPending(table, review.previewId) : undefined;
  if (!pending) studioPending = undefined;
  const job = new AbortController();
  studioJob = job;
  try {
    const file = pending?.manifest ?? await pickStudioPackage(mode === 'directory');
    if (job.signal.aborted || !file) return null;
    gmContent(table);
    if (campaign !== table.view()?.state.campaign.id) return null;
    const links = review?.links ?? [];
    const inspection = await runStudioPreview(studioWorkerPath(), file, studioDatabasePath(), links, job.signal);
    gmContent(table);
    if (campaign !== table.view()?.state.campaign.id) return null;
    if (!inspection || pending !== studioPending) return null;
    const { preview, entries, revision, sourceDigest } = inspection;
    if (pending && pending.sourceDigest !== sourceDigest) throw new TableError('O pacote mudou. Abra o manifesto novamente.');
    const id = randomUUID();
    studioPending = { id, campaign, manifest: file, revision, entries, links, sourceDigest };
    return { ...preview, installId: id, ...(entries.length ? { importId: id } : {}) };
  } catch (error) {
    throw new TableError(error instanceof Error ? error.message : 'Não foi possível abrir o pacote.');
  } finally {
    studioJob = undefined;
  }
}

function currentStudioPending(table: TableController, id: string) {
  gmContent(table);
  const pending = studioPending;
  if (!pending || pending.id !== id || pending.campaign !== table.view()?.state.campaign.id) {
    throw new TableError('A prévia do pacote expirou. Abra o manifesto novamente.');
  }
  return pending;
}

async function importStudioPackage(table: TableController, id: string): Promise<StudioImportResult> {
  if (studioJob) throw new TableError('Aguarde a operação com pacote em andamento.');
  const pending = currentStudioPending(table, id);
  const result = await importStudioEntries(table, pending.entries);
  if (studioPending === pending) studioPending = undefined;
  return result;
}

async function installStudioPackage(table: TableController, id: string) {
  const pending = currentStudioPending(table, id);
  if (studioJob) throw new TableError('Já existe uma operação com pacote em andamento.');
  const job = new AbortController();
  studioJob = job;
  try {
    // Inicialização do esquema antes de abrir o worker de escrita.
    withStudioLibrary(() => undefined);
    return await runStudioInstall(studioWorkerPath(), pending.manifest, pending.revision, studioDatabasePath(), join(app.getPath('userData'), 'assets'), pending.links, job.signal);
  } catch (error) {
    throw new TableError(error instanceof Error ? error.message : 'Não foi possível instalar o pacote.');
  } finally { studioJob = undefined; }
}

async function enableStudioPackage(table: TableController, assets: AssetStore, request: StudioActivation, preview: boolean): Promise<StudioRevisionPreview> {
  const { revision, expectedRevision, migrationDigest } = request;
  gmContent(table);
  const campaign = table.view()?.state.campaign.id;
  if (!campaign || studioJob) throw new TableError('Aguarde a operação com pacote em andamento.');
  const job = new AbortController();
  studioJob = job;
  try {
    const pkg = await runStudioPrepare(studioWorkerPath(), revision, studioDatabasePath(), join(app.getPath('userData'), 'assets'), job.signal);
    gmContent(table);
    const state = table.view()?.state;
    if (!pkg || !state || state.campaign.id !== campaign) throw new TableError('A mesa mudou durante a preparação do pacote.');
    const existing = state.compendiumPackages ?? [];
    const previous = existing.find(old => old.namespace === pkg.namespace);
    const replacing = previous !== undefined && previous.revision !== pkg.revision;
    if (replacing ? previous.revision !== expectedRevision : expectedRevision !== undefined) {
      throw new TableError('A revisão ativa mudou. Confira a troca novamente.');
    }
    const checked = ActiveStudioPackagesSchema.safeParse(previous ? existing.map(old => old === previous ? pkg : old) : [...existing, pkg]);
    if (!checked.success) throw new TableError(checked.error.issues[0]?.message ?? 'Origem já ativa ou biblioteca acima dos limites.');
    await studioResolver.prepare({ compendiumPackages: checked.data }, hash => Promise.resolve(assets.read(hash)?.bytes));
    gmContent(table);
    const current = table.view()?.state;
    if (!current || current.campaign.id !== campaign ||
        JSON.stringify(current.compendiumPackages ?? []) !== JSON.stringify(existing)) {
      throw new TableError('A mesa ou a revisão ativa mudou durante a preparação do pacote.');
    }
    const summary = studioRevisionSummary(previous ? studioResolver.entries({ compendiumPackages: [previous] }) : [],
      studioResolver.entries({ compendiumPackages: [pkg] }));
    if (preview) {
      if (!replacing) return summary;
      const prospective = { ...current, compendiumPackages: checked.data };
      const plan = studioRevisionMigration(current, studioResolver.entries(current), studioResolver.entries(prospective), getCompendium(prospective), getCompendium(current));
      return { ...summary, ...(plan.problem ? { problem: plan.problem } : {}), ...(plan.migration ? { migration: plan.migration } : {}) };
    }
    const result = await table.send(parse(IntentSchema, { kind: 'content.enable_package', data: { package: pkg, ...(expectedRevision ? { expectedRevision } : {}),
      ...(migrationDigest ? { migrationDigest } : {}) } }));
    if (result.status !== 'applied') throw new TableError(result.message);
    return summary;
  } catch (error) { throw new TableError(error instanceof Error ? error.message : 'Não foi possível habilitar o pacote.'); }
  finally { studioJob = undefined; }
}
async function importStudioEntries(table: TableController, entries: ContentPayload[]): Promise<StudioImportResult> {
  const catalog = gmContent(table);
  // Planos e definições vieram do worker, e o Host valida tudo de novo.
  const existing = new Set(Object.values(catalog).map(record => record.kind + ':' + record.definition.id));
  const unchanged = entries.filter(entry => existing.has(entry.kind + ':' + entry.definition.id)).length;
  const result = await table.send(parse(IntentSchema, { kind: 'content.import_batch', data: { entries } }));
  if (result.status !== 'applied') throw new TableError(result.message);
  return { created: entries.length - unchanged, unchanged };
}
function registerIpc(appDb: AppDb, table: TableController, library: CampaignLibrary, assets: AssetStore, catalog3d: Catalog3dController): void {
  handle(IpcChannel.importAsset, () => importAsset(assets, table));
  handle(IpcChannel.importSound, () => {
    if (table.view()?.info.role !== 'gm') throw new TableError('Só o mestre importa sons');
    return importSound(assets);
  });
  handle(IpcChannel.importModel, () => {
    if (table.view()?.info.role !== 'gm') throw new TableError('Só o mestre escolhe miniaturas');
    return importModel(assets);
  });
  handle(IpcChannel.voiceCommand, (payload) => {
    table.voiceCommand(parse(VoiceCommandSchema, payload));
    return null;
  });
  handle(IpcChannel.voiceRoster, () => table.voiceRoster());
  handle(IpcChannel.effectTargets, () => { requireCatalog(); return effectTargets(getCompendium()); });
  handle(IpcChannel.save3dMapAsset, (payload) => {
    const json = parse(z.string().min(2).max(MAX_ASSET_BYTES), payload);
    const bytes = Buffer.from(json, 'utf8');
    if (bytes.length > MAX_ASSET_BYTES) throw new AssetError('Mapa 3D maior que 32 MiB');
    return assets.put(bytes);
  });
  handle(IpcChannel.list3dAssetFolders, () => listAsset3dFolders(appDb));
  handle(IpcChannel.add3dAssetFolder, () => addAsset3dFolder(appDb, catalog3d));
  handle(IpcChannel.remove3dAssetFolder, (payload) => {
    const folderPath = resolve(parse(z.string().min(1).max(1024), payload));
    const existing = appDb.preferences().asset3dFolders ?? [];
    const next = existing.filter((p) => resolve(p).toLowerCase() !== folderPath.toLowerCase());
    appDb.savePreferences({ asset3dFolders: next });
    catalog3d.invalidate();
    return listAsset3dFolders(appDb);
  });
  handle(IpcChannel.asset3dCatalogStatus, () => catalog3d.status());
  handle(IpcChannel.reload3dAssets, async () => {
    catalog3d.invalidate();
    try {
      await catalog3d.ready();
    } catch {
      throw new TableError('Não foi possível atualizar o catálogo 3D.');
    }
    return null;
  });
  handle(IpcChannel.getAppInfo, (): AppInfo => ({ appVersion: app.getVersion(), protocolVersion: PROTOCOL_VERSION, rulesEngineVersion: RULES_ENGINE_VERSION }));
  handle(IpcChannel.reportError, (payload) => {
    errorLog.record('tela', parse(z.string().max(MAX_ERROR_REPORT_CHARS), payload));
    return null;
  });
  handle(IpcChannel.copyDiagnostics, async () => {
    await clipboard.writeText(diagnosticsReport());
    return null;
  });
  handle(IpcChannel.getPreferences, () => appDb.preferences());
  const senderWindow = (event: IpcMainInvokeEvent) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    if (!win || win.isDestroyed()) throw new InvalidPayload('Janela indisponível.');
    return win;
  };
  handle(IpcChannel.getWindowDisplay, (_payload, event) => windowDisplay.state(senderWindow(event)));
  handle(IpcChannel.setWindowDisplay, (payload, event) =>
    windowDisplay.update(senderWindow(event), parse(WindowDisplayPatchSchema, payload)));
  handle(IpcChannel.listCampaigns, () => library.list().map(({ id, name, lastOpenedAt }) => ({ id, name, lastOpenedAt })));
  function requireCatalog() {
    if (table.view()?.info.role !== 'gm') throw new TableError('O compêndio está disponível apenas para o mestre.');
  }
  function readableMonster(id: string): boolean {
    const view = table.view();
    if (!view) return false;
    const { playerId, role } = view.info;
    return role === 'gm' || [...Object.values(view.state.tokens), ...Object.values(view.state.storedNpcs ?? {})].some(t => canReadNpc(t, playerId) &&
      t.detectionLevel !== 'imprecise' && !t.hidden && (t.monsterId === id || t.form?.monsterId === id)) ||
      Object.values(view.state.characters).some(c => canReadSheet(c, playerId) && c.form?.monsterId === id);
  }
  handle(IpcChannel.browseCompendium, (payload) => {
    requireCatalog();
    const page = browseCompendium(
      compendium ??= loadSrdCompendium(), table.view()?.state.content, parse(CompendiumQuerySchema, payload), studioResolver.entries(table.view()?.state),
      definition => studioResolver.revisionOf(definition),
    );
    const lookup = lookupArtwork();
    return { ...page, entries: page.entries.map(entry => {
      const art = entry.contentKind ? lookup(entry.contentKind, entry.id) : undefined;
      const image = artworkUrl(art);
      const tokenHash = art?.token ?? art?.variants?.[0];
      const tokenImage = tokenHash ? 'vtt-asset://' + tokenHash : undefined;
      return {
        ...entry,
        ...(image ? { image } : {}),
        ...(tokenImage ? { tokenImage } : {}),
      };
    }) };
  });
  handle(IpcChannel.searchMonsters, (payload) => {
    const view = table.view();
    if (!view) return [];
    const { playerId, role } = view.info;
    // O seletor de metamorfose precisa só de nomes e limites de formas elegíveis.
    const shapes = role === 'gm' ? [] : view.state.chat.flatMap(entry => {
      if (entry.kind !== 'spell_cast' || !entry.shape) return [];
      const caster = entry.characterId ? view.state.characters[entry.characterId] : entry.tokenId ? view.state.tokens[entry.tokenId] : undefined;
      if (!caster || ('ownerIds' in caster ? !caster.ownerIds.includes(playerId) : !canUseSheet(caster, playerId))) return [];
      return !entry.concentration || caster.concentration?.spellId === entry.shape.spellId ? [entry.shape] : [];
    });
    if (role !== 'gm' && !shapes.length) return [];
    const privateIds = new Set(Object.values(view.state.content ?? {}).filter(r => r.npcId).map(r => r.definition.id));
    const creatures = getCompendium().creatures.filter(c => !privateIds.has(c.id));
    const eligible = role === 'gm' ? creatures : creatures.filter(c => shapes.some(s => s.maxCr === 'target' || c.cr <= s.maxCr));
    return decorateMonsters(searchMonsters(eligible, parse(z.string().max(100), payload)), lookupArtwork());
  });
  const requireLobby = () => {
    if (table.hasTableLifecycle()) throw new TableError('Encerre a mesa antes de usar a recuperação.');
  };
  handle(IpcChannel.recoveryIdentity, () => {
    requireLobby();
    return { playerId: appDb.playerId(), publicKey: identityPublicKey(appDb.playerIdentityPrivateKey()) };
  });
  handle(IpcChannel.recoveryPlayers, payload => {
    requireLobby();
    return library.manageIdentities(parse(UuidSchema, payload), db => db.recoveryPlayers());
  });
  handle(IpcChannel.approvePlayerKey, payload => {
    requireLobby();
    // Canonical DER SubjectPublicKeyInfo for Ed25519, followed by the 32-byte public key.
    const { campaignId, playerId, publicKey, previous } = parse(z.strictObject({
      campaignId: UuidSchema, playerId: UuidSchema, previous: z.string().regex(/^[a-f0-9]{88}$/).nullable(),
      publicKey: z.string().regex(/^302a300506032b6570032100[a-f0-9]{64}$/),
    }), payload);
    return library.manageIdentities(campaignId, (db, name) => {
      const player = db.recoveryPlayers().find(p => p.id === playerId);
      if (!player || previous !== player.previous) throw new TableError('Atualize a lista de jogadores e confira o vínculo.');
      if (publicKey === previous) throw new TableError('Esta chave já está autorizada.');
      const answer = dialog.showMessageBoxSync({
        type: 'warning', buttons: ['Cancelar', 'Autorizar chave'], cancelId: 0, defaultId: 0,
        message: 'Autorizar acesso de ' + player.displayName + ' em ' + name + '?',
        detail: ['Confirme o ID e a chave com o jogador por outro canal. A chave anterior perderá acesso.',
          'ID do jogador', player.id, 'Nova chave pública', publicKey].join('\n'),
      });
      if (answer !== 1) return false;
      db.approvePlayerKey(playerId, previous, publicKey);
      return true;
    });
  });
  handle(IpcChannel.deleteCampaign, async (payload) => {
    const id = parse(UuidSchema, payload);
    if (table.isHosting(id)) throw new TableError('Encerre a mesa antes de excluir esta campanha');
    await library.delete(id);
    return null;
  });
  handle(IpcChannel.hostTable, async (payload) => {
    const request = parse(HostTableRequestSchema, payload);
    const view = await table.host(request);
    try {
      appDb.savePreferences({ displayName: request.displayName, ...(request.port !== undefined ? { lastPort: request.port } : {}), ...(request.maxPlayers !== undefined ? { lastMaxPlayers: request.maxPlayers } : {}) });
    } catch (err: unknown) {
      // O banco de preferências também pode falhar (ex.: disco cheio).
      // Não esconda a mesa já aberta, nem sua interface de recuperação.
      console.error('[preferências da mesa]', err);
    }
    return feed.view(view);
  });
  handle(IpcChannel.joinTable, async (payload) => {
    const request = parse(JoinTableRequestSchema, payload);
    const view = await table.join(request);
    try {
      appDb.savePreferences({ displayName: request.displayName, lastAddress: request.address });
    } catch (err: unknown) {
      console.error('[preferências da mesa]', err);
    }
    return feed.view(view);
  });
  handle(IpcChannel.leaveTable, async () => {
    await table.leave();
    return null;
  });
  handle(IpcChannel.retryPersistence, () => {
    table.retryPersistence();
    return null;
  });
  // O arquivo já conferido, à espera da resposta na tela: só o último aberto vale.
  const assetDirectory = join(app.getPath('userData'), 'assets');
  let recovery: { id: string; state: SessionState } | { id: string; path: string; digest: string } | null = null;
  handle(IpcChannel.openRecovery, async () => {
    recovery = null;
    requireLobby();
    const result = await dialog.showOpenDialog({
      title: 'Restaurar campanha de um arquivo de recuperação',
      properties: ['openFile'], filters: [{ name: 'Recuperação de campanha', extensions: ['json', 'vttbackup'] }],
    });
    const path = result.filePaths[0];
    if (result.canceled || !path) return null;
    try {
      if (extname(path).toLowerCase() === '.vttbackup') {
        const preview = await runStudioBackup(studioWorkerPath(), { kind: 'read-backup', path, assetDirectory });
        if (preview.kind !== 'backup-read') throw new TableError('Prévia de recuperação indisponível.');
        requireLobby();
        recovery = { id: randomUUID(), path, digest: preview.result.digest };
        return { id: recovery.id, campaignName: preview.result.state.campaign.name, details: preview.result.details };
      }
      const info = await stat(path);
      if (!info.isFile() || info.size > 128 * 1024 * 1024) throw new TableError('Selecione um JSON de recuperação de até 128 MB.');
      const { state, exportedAt } = readRecovery(await readFile(path, 'utf8'));
      recovery = { id: randomUUID(), state };
      return {
        id: recovery.id, campaignName: state.campaign.name,
        details: new Date(exportedAt).toLocaleString('pt-BR') + '\n' + recoveryDetails(state, hash => assets.has(hash)),
      };
    } catch (error) {
      if (error instanceof TableError) throw error;
      throw new TableError('Não foi possível ler a cópia. Verifique o arquivo.');
    }
  });
  handle(IpcChannel.restoreRecovery, async (payload) => {
    const id = parse(UuidSchema, payload);
    const opened = recovery;
    if (opened?.id !== id) throw new TableError('Abra o arquivo de recuperação de novo.');
    recovery = null;
    requireLobby();
    try {
      if ('state' in opened) return library.restoreCopy(opened.state);
      const restored = await runStudioBackup(studioWorkerPath(), {
        kind: 'read-backup', path: opened.path, assetDirectory, confirmedDigest: opened.digest,
      });
      if (restored.kind !== 'backup-read') throw new TableError('Cópia indisponível.');
      requireLobby();
      return library.restoreCopy(restored.result.state);
    } catch (error) {
      if (error instanceof TableError) throw error;
      throw new TableError('Não foi possível gravar a cópia. Verifique o espaço disponível.');
    }
  });
  handle(IpcChannel.exportRecovery, async payload => {
    const portable = parse(z.literal('with-packages').optional(), payload) === 'with-packages';
    const capture = table.prepareRecoveryExport();
    const win = BrowserWindow.getFocusedWindow();
    const options: Electron.SaveDialogOptions = {
      title: portable ? 'Exportar campanha com pacotes ativos' : 'Exportar recuperação da campanha',
      defaultPath: `campanha-recuperacao-${Date.now()}.${portable ? 'vttbackup' : 'json'}`,
      filters: portable ? [{ name: 'Campanha com pacotes ativos', extensions: ['vttbackup'] }]
        : [{ name: 'Estado da campanha (JSON)', extensions: ['json'] }],
    };
    const result = win ? await dialog.showSaveDialog(win, options) : await dialog.showSaveDialog(options);
    if (result.canceled || !result.filePath) return false;
    const snapshot = capture();
    if (portable) {
      const path = result.filePath;
      if (extname(path).toLowerCase() !== '.vttbackup') throw new TableError('Use a extensão .vttbackup.');
      await runStudioBackup(studioWorkerPath(), { kind: 'write-backup', path, assetDirectory, snapshot });
      return true;
    }
    try {
      // Não sobrescreva outra cópia de emergência.
      await writeFile(result.filePath, snapshot, { encoding: 'utf8', flag: 'wx', mode: 0o600 });
    } catch (err: unknown) {
      console.error('[recuperação da campanha]', err);
      throw new TableError('Não foi possível exportar a recuperação. Escolha outro arquivo ou disco.');
    }
    return true;
  });
  handle(IpcChannel.getTable, async () => {
    const view = await table.viewWhenStable();
    return view && feed.view(view);
  });
  handle(IpcChannel.sendIntent, (payload) => table.send(parse(IntentSchema, payload)));
  handle(IpcChannel.chatHistory, (payload) => {
    const { before, limit } = parse(z.strictObject({ before: z.int().nonnegative(), limit: z.int().min(1).max(MAX_CHAT_HISTORY) }), payload);
    return table.chatHistory(before, limit);
  });
  handle(IpcChannel.creationOptions, () => creationOptions(getCompendium()));
  handle(IpcChannel.spellCatalog, (payload) => {
    requireCatalog();
    const catalog = getCompendium();
    return decorateSpellCatalog(spellCatalog(catalog, parse(z.int().min(0).max(9), payload)), lookupArtwork(), lookupSpellPublication(catalog));
  });
  // Só o SRD: o conteúdo da campanha já está no estado da mesa (nota 0234).
  handle(IpcChannel.contentTemplates, (payload) => { requireCatalog(); return contentTemplates(campaignCompendium(compendium ??= loadSrdCompendium(), undefined, studioResolver.entries(table.view()?.state)), parse(ContentKindSchema, payload)); });
  handle(IpcChannel.contentTemplate, (payload) => {
    const { kind, id } = parse(z.strictObject({ kind: ContentKindSchema, id: z.string().max(100) }), payload);
    const view = table.view();
    if (view?.info.role !== 'gm') {
      const hasItem = view && kind === 'item' && readableEquipment(view.state, view.info.playerId).items.has(id);
      if (!hasItem) return null;
    }
    return contentTemplate(getCompendium(), kind, id);
  });
  handle(IpcChannel.previewMonsterBlock, (payload) => {
    requireCatalog();
    // A definição em edição: inválida ou grande demais vira `null`, como um bloco que não existe.
    const creature = CreatureSchema.safeParse(payload);
    if (!creature.success || contentDefinitionProblem(creature.data, true) !== undefined) return null;
    const catalog = getCompendium();
    return presentMonsterBlock(creature.data, catalog.spells, catalog.items, undefined, creature.data.cr, catalog.classes);
  });
  handle(IpcChannel.exportHomebrew, (payload) => exportHomebrew(table, parse(z.array(UuidSchema).min(1).max(MAX_CONTENT_ENTRIES), payload)));
  handle(IpcChannel.importHomebrew, () => importHomebrew(table));
  handle(IpcChannel.exportRollTables, (payload) => exportRollTables(table, parse(z.array(UuidSchema).min(1).max(MAX_ROLL_TABLES), payload)));
  handle(IpcChannel.importRollTables, () => importRollTables(table));
  handle(IpcChannel.monsterEnvironments, () => { requireCatalog(); return monsterEnvironments(getCompendium().creatures); });
  handle(IpcChannel.previewStudioPackage, payload =>
    previewStudioPackage(table, parse(z.union([z.literal('directory'), StudioReviewSchema]).optional(), payload)));
  handle(IpcChannel.cancelStudioPreview, () => { gmContent(table); studioJob?.abort(); studioPending = undefined; return null; });
  handle(IpcChannel.importStudioPackage, payload => importStudioPackage(table, parse(UuidSchema, payload)));
  handle(IpcChannel.installStudioPackage, payload => installStudioPackage(table, parse(UuidSchema, payload)));
  handle(IpcChannel.enableStudioPackage, payload => enableStudioPackage(table, assets, parse(StudioActivationSchema, payload), false));
  handle(IpcChannel.previewStudioRevision, payload => enableStudioPackage(table, assets, parse(StudioActivationSchema, payload), true));
  handle(IpcChannel.listStudioPackages, () => { gmContent(table); return withStudioLibrary(library => library.list()); });
  handle(IpcChannel.removeStudioRevision, payload => {
    gmContent(table);
    const revision = parse(StudioActivationSchema.shape.revision, payload);
    if (studioJob) throw new TableError('Aguarde a operação com pacote em andamento.');
    if (table.view()?.state.compendiumPackages?.some(pkg => pkg.revision === revision)) {
      throw new TableError('Desative a revisão nesta campanha antes de removê-la.');
    }
    return withStudioLibrary(studio => studio.removeRevision(revision, library));
  });
  handle(IpcChannel.browseStudioPackage, payload => {
    gmContent(table);
    const query = parse(StudioLibraryQuerySchema, payload);
    return withStudioLibrary(library => library.browse(query));
  });
  handle(IpcChannel.detailStudioEntry, payload => {
    gmContent(table);
    const query = parse(StudioLibraryDetailQuerySchema, payload);
    return withStudioLibrary(library => library.detail(query));
  });
  handle(IpcChannel.applyStudioReference, async payload => {
    gmContent(table);
    const request = parse(StudioReferenceRequestSchema, payload);
    try {
      const data = withStudioLibrary(library => library.prepareReference(request));
      const result = await table.send(parse(IntentSchema, {kind:'studio.reference',data}));
      if(result.status!=='applied') throw new TableError(result.message);
      return null;
    } catch(error) { throw new TableError(error instanceof Error?error.message:'Referência incompatível.'); }
  });
  handle(IpcChannel.importStudioSelection, payload => {
    gmContent(table);
    const selection = parse(StudioLibrarySelectionSchema, payload);
    const entries = withStudioLibrary(library => library.resolveSelection(selection));
    return importStudioEntries(table, entries);
  });
  handle(IpcChannel.previewItemEdit, (payload): ItemEditPreview => {
    const request = parse(z.union([z.strictObject({contentId: UuidSchema, definition:z.unknown()}),z.strictObject({sourceItemId:z.string().min(1).max(100),definition:z.unknown()})]),payload);
    const view=table.view();
    if(!view||view.info.role!=='gm')throw new TableError('Item publicado não encontrado');
    const record='contentId' in request?view.state.content?.[request.contentId]:undefined;
    const source='sourceItemId' in request?getCompendium(view.state).items.find(row=>row.id===request.sourceItemId):record?.kind==='item'&&record.status==='published'?record.definition:undefined;
    if(!source)throw new TableError('Item publicado não encontrado');
    const item=ItemSchema.safeParse(request.definition);
    if(!item.success)return {owners:[],problem:'Definição inválida'};
    const problem=contentDefinitionProblem(item.data,true);
    if(problem)return {owners:[],problem};
    if(item.data.id!==source.id)return {owners:[],problem:'Identificador e tipo do conteúdo são imutáveis'};
    const prospective=record?.kind==='item'?{...record,definition:item.data}:{id:randomUUID(),kind:'item' as const,status:'published' as const,revision:1,origin:{kind:'srd' as const},definition:item.data};
    const impact=publishedItemImpact(view.state,source,prospective,getCompendium);
    return { owners: impact.owners, problem: impact.problem };
  });
  handle(IpcChannel.monsterBlock, (payload) => {
    const id = parse(z.string().max(100), payload);
    const catalog = getCompendium();
    if (!readableMonster(id)) return null;
    return decorateMonsterArtwork(monsterBlock(catalog, id), lookupArtwork(), lookupSpellPublication(catalog));
  });
  handle(IpcChannel.npcDefenses, (payload) => {
    const id = parse(UuidSchema, payload);
    const view = table.view();
    const token = view?.state.tokens[id] ?? view?.state.storedNpcs?.[id];
    if (!view || !token || token.characterId !== null || (view.info.role !== 'gm' && !canReadNpc(token, view.info.playerId))) return null;
    const compendium = getCompendium();
    const defenses = decorateNpcDefenses(npcDefenseView(compendium, token, view.state.homebrewRules), lookupArtwork(), lookupSpellPublication(compendium));
    if (!defenses?.resolved || view.state.storedNpcs?.[id]) return defenses;
    // Derive from the already-filtered local snapshot; no hidden state, RNG,
    // mutation or chat entry is available to this preview context.
    const unavailable = (): never => { throw new Error('Operação indisponível em prévia'); };
    const ctx = new SessionContext({
      rng: { roll: unavailable }, now: unavailable, newId: unavailable,
      monsterExists: id => !!creatureOf(id), assetExists: () => false,
      pruneSteps: unavailable, itemProblems: unavailable,
      characterSheet: character => characterSheet(character, compendium).sheet ?? undefined,
      monsterHpMax: id => creatureOf(id)?.hp.average,
      creature: creatureOf, item: id => compendium.items.find(item => item.id === id),
      spell: id => compendium.spells.find(spell => spell.id === id),
    });
    ctx.current = view.state;
    try {
      return { ...defenses, rollPreviews: npcRollPreviews(ctx, token) };
    } catch (error) {
      console.warn('Prévia de rolagens do NPC indisponível', error);
      return defenses;
    }
  });
  handle(IpcChannel.traps, () => { requireCatalog(); return getCompendium().traps; });
  handle(IpcChannel.hazards, () => { requireCatalog(); return getCompendium().hazards; });
  handle(IpcChannel.afflictions, () => getCompendium().afflictions);
  handle(IpcChannel.craftPlan, (payload) => {
    const compendium = getCompendium();
    const item = (id: string) => compendium.items.find((i) => i.id === id);
    const plan = craftPlan(parse(CraftChoiceSchema, payload), { item, spell: (id) => compendium.spells.find((s) => s.id === id) });
    return 'problem' in plan ? plan : { ...plan, toolNames: plan.requirements.tools.map((id) => item(id)?.name ?? id) };
  });
  handle(IpcChannel.vessels, () => getCompendium().items.flatMap((i) => (i.kind === 'gear' && i.vehicle ? [{ id: i.id, name: i.name, mph: i.vehicle.speedMph }] : [])));
  handle(IpcChannel.monsterActions, (payload) => {
    const id = parse(z.string().max(100), payload);
    return readableMonster(id) ? monsterActions(getCompendium(), id) : [];
  });
  handle(IpcChannel.characterHpMaxima, () => {
    const characters = Object.values(table.view()?.state.characters ?? {});
    return Object.fromEntries(characters.flatMap((c) => {
      const max = characterSheet(c, getCompendium()).sheet?.hpMax.total;
      return max === undefined ? [] : [[c.id, max]];
    }));
  });
  const previewVision = createSessionVisionResolver({
    characterSheet: (c) => characterSheet(c, getCompendium()).sheet ?? undefined,
    creature: creatureOf,
    readAsset: (sha) => assets.read(sha)?.bytes,
  });
  handle(IpcChannel.tokenVisionPreview, (payload) => {
    const tokenId = parse(UuidSchema, payload);
    const view = table.view();
    if (!view || view.info.role !== 'gm') return null;
    return previewMapForToken(view.state, tokenId, previewVision);
  });
  handle(IpcChannel.tokenVisionProfiles, () => {
    const state = table.view()?.state;
    if (!state) return {};
    return resolveAllTokenVisionProfiles(state, {
      characterSheet: (c) => characterSheet(c, getCompendium()).sheet ?? undefined,
      creature: creatureOf,
    });
  });
  handle(IpcChannel.searchItems, (payload) => {
    const view = table.view();
    if (!view) return [];
    const query = parse(z.string().max(100), payload);
    const catalog = getCompendium();
    if (view.info.role === 'gm') return decorateItems(searchItems(catalog, query), lookupArtwork());
    const { items, spells } = readableEquipment(view.state, view.info.playerId);
    // Fabricação precisa somente dos nomes das magias que a ficha conhece.
    if (query === 'Spell Scroll') {
      for (const pc of Object.values(view.state.characters)) {
        if (!canReadSheet(pc, view.info.playerId)) continue;
        for (const spell of characterSheet(pc, catalog).sheet?.spellcasting.castable ?? []) spells.add(spell.spellId);
      }
      if (spells.size) items.add('spell_scroll');
    }
    const available = { ...catalog, items: catalog.items.filter(i => items.has(i.id)), spells: catalog.spells.filter(s => spells.has(s.id)) };
    return decorateItems(searchItems(available, query), lookupArtwork());
  });
  handle(IpcChannel.inventoryLabels, (payload) => {
    const ref = z.string().min(1).max(200);
    const entries = parse(z.array(z.strictObject({ itemId: ref, variantId: ref.optional(), baseItemId: ref.optional(), spellId: ref.optional() })).max(500), payload);
    const compendium = getCompendium();
    const items = new Map(compendium.items.map((i) => [i.id, i]));
    const spells = new Map(compendium.spells.map((s) => [s.id, s.name]));
    return entries.map((entry) => itemRefName({ itemId: entry.itemId, variantId: entry.variantId, baseItemId: entry.baseItemId, spellId: entry.spellId }, (id) => items.get(id), (id) => spells.get(id)));
  });
  handle(IpcChannel.encounterInventorySnapshot, (payload) => {
    const id = parse(UuidSchema, payload);
    const view = table.view();
    if (!view || view.info.role !== 'gm' || !view.state.encounters?.[id]) throw new TableError('Encontro não encontrado');
    const result = encounterInventorySnapshot(view, id, getCompendium(view.state), lookupArtwork());
    if (!result) throw new TableError('Encontro não encontrado');
    return result;
  });
  handle(IpcChannel.groupSheetSnapshot, (payload) => {
    const id = parse(UuidSchema, payload);
    const view = table.view();
    const group = view?.state.groups?.[id];
    if (!view || !group) throw new TableError('Grupo não encontrado');
    return groupSheetSnapshot(view, group, getCompendium(view.state));
  });
  handle(IpcChannel.characterSheet, (payload) => {
    const view = table.view();
    const record = view?.state.characters[parse(UuidSchema, payload)];
    if (!record || (view.info.role !== 'gm' && !canReadSheet(record, view.info.playerId))) throw new TableError('Personagem não encontrado');
    const catalog = getCompendium();
    const sheet = characterSheet(record, catalog, undefined, view.state.homebrewRules);
    return decorateCharacterArtwork(view.info.role === 'gm' ? sheet : presentItemIdentification(sheet, record), lookupArtwork(), lookupSpellPublication(catalog));
  });
}

/** Abre o `app.db` na pasta de dados do app. Sem ele, o app não abre: avisa e sai. */
function openAppDb(): AppDb | undefined {
  try {
    return AppDb.open(join(app.getPath('userData'), 'app.db'));
  } catch (err: unknown) {
    dialog.showErrorBox('Não foi possível abrir os dados do app', err instanceof Error ? err.message : String(err));
    return undefined;
  }
}

let table: TableController | undefined;
let windowDisplay: WindowDisplayController;
let shutdownPending = false;
let quitApproved = false;

/** Não destrua a última janela nem saia do app antes de confirmar a persistência. */
function finishTableShutdown(onSuccess: () => void): void {
  if (shutdownPending) return;
  shutdownPending = true;
  void (table?.leave() ?? Promise.resolve()).then(() => {
    shutdownPending = false;
    onSuccess();
  }, (err: unknown) => {
    shutdownPending = false;
    dialog.showErrorBox('Não foi possível encerrar a mesa', err instanceof Error ? err.message : 'Falha ao encerrar a mesa. Tente novamente.');
    // Se a janela já foi destruída, reabra a interface para permitir recuperação.
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
}

// `vtt-asset://<sha256>`: imagens e documentos 3D da mesa; `vtt-3d://`: catálogo e modelos GLB embutidos (precisa vir antes do `ready`).
protocol.registerSchemesAsPrivileged([
  { scheme: ASSET_SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true } },
  { scheme: VTT_3D_SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true } },
]);

// Voz (nota 0398): quem só ouve, sem microfone, também precisa anunciar o endereço da rede virtual aos outros da mesa.
app.commandLine.appendSwitch('disable-features', 'WebRtcHideLocalIpsWithMdns');

void app.whenReady().then(() => {
  // A tela só usa o microfone; câmera e captura de tela nunca.
  session.defaultSession.setPermissionRequestHandler((_contents, permission, callback, details) => {
    if (permission === 'display-capture') callback(false);
    else if (permission === 'media') callback('mediaTypes' in details && details.mediaTypes?.includes('video') !== true);
    else callback(true);
  });
  const appDb = openAppDb();
  if (!appDb) {
    app.quit();
    return;
  }
  windowDisplay = new WindowDisplayController(appDb);
  const library = new CampaignLibrary(appDb, join(app.getPath('userData'), 'campaigns'), Date.now, (file) => shell.trashItem(file));
  const assets = new AssetStore(join(app.getPath('userData'), 'assets'));
  const bundled3dAssetsDir = app.isPackaged ? join(process.resourcesPath, '3d-assets') : join(app.getAppPath(), 'resources', '3d-assets');
  const user3dAssetsDir = join(app.getPath('userData'), '3d-assets');
  const workerPath = app.isPackaged ? catalog3dWorkerPath.replace(/app\.asar([/\\])/, 'app.asar.unpacked$1') : catalog3dWorkerPath;
  const catalogWorker = create3dCatalogWorkerRunner(workerPath);
  const catalog3d = create3dAssetController(bundled3dAssetsDir, catalogWorker.scan,
    () => [user3dAssetsDir, ...(appDb.preferences().asset3dFolders ?? [])], status => {
      for (const win of BrowserWindow.getAllWindows()) win.webContents.send(IpcChannel.asset3dCatalogEvent, status);
    });
  const controller = new TableController({
    assets,
    appVersion: app.getVersion(),
    playerId: appDb.playerId(),
    identityPrivateKey: () => appDb.playerIdentityPrivateKey(),
    campaigns: library,
    rng: cryptoRng,
    monsterExists,
    compendium: getCompendium,
    packageEntries: state => studioResolver.entries(state),
    packageArtwork: (state, kind, id) => studioResolver.artwork(state, kind, id),
    packageAssetHashes: state => studioResolver.assetHashes(state),
    packageRulesReady: state => studioResolver.ready(state),
    retainPackageRules: state => { studioResolver.retain(state); },
    preparePackageRules: (state, read) => studioResolver.prepare(state, read),
    pruneSteps: (steps, state) => pruneSelections(steps, getCompendium(state)),
    characterSheet: (character, state, requestedToolCheck) => characterSheet(character, getCompendium(state), requestedToolCheck).sheet ?? undefined,
    monsterHpMax: (id, state) => creatureOf(id, state)?.hp.average,
    creature: creatureOf,
    item: (id, state) => getCompendium(state).items.find((i) => i.id === id),
    spell: (id, state) => getCompendium(state).spells.find((s) => s.id === id),
    itemProblems: (entry, state) => inventoryEntryProblems(entry, getCompendium(state)),
    resolve3dAssetMetrics: (key) => catalog3d.getEntry(key),
    prepare3dAssetMetrics: catalog3d.ready,
    addresses: localAddresses,
    emit,
    log: (message) => {
      console.error(`[mesa] ${message}`);
    },
  });
  table = controller;
  protocol.handle(ASSET_SCHEME, (request) => assetResponse(request, (sha) => controller.asset(sha)));
  protocol.handle(VTT_3D_SCHEME, catalog3d.handler);
  registerIpc(appDb, controller, library, assets, catalog3d);
  const updates = createUpdateService(controller);
  handle(IpcChannel.getUpdateStatus, () => updates.status);
  handle(IpcChannel.installUpdate, () => {
    updates.installNow();
    return null;
  });
  updates.start();
  app.on('will-quit', () => {
    catalogWorker.close();
    appDb.close();
  });
  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('before-quit', (event) => {
  if (quitApproved || !table?.hasTableLifecycle()) return;
  event.preventDefault();
  finishTableShutdown(() => {
    quitApproved = true;
    app.quit();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
  else if (!quitApproved && table?.hasTableLifecycle()) finishTableShutdown(() => undefined);
});
