/**
 * Map persistence client:
 *  - Primary: browser IndexedDB (`vtt3d_maps`, large quota suitable for 64×64 / 96×96 maps)
 *  - Legacy fallback: browser `localStorage` when IndexedDB is unavailable (and reads any legacy entries)
 *  - Direct local disk open/save via File System Access API (`showOpenFilePicker` / `showSaveFilePicker`)
 *    so opened `.vttmap.json` files can be saved back in-place without prompting "Save As"
 *  - Fallback file download / `<input type="file">` upload for browsers without File System Access API
 */

import {
  parseMapDocument,
  sanitizeMapId,
  type SavedMapSummary,
  type VttMapDocument,
} from './mapDocument';

const BROWSER_STORAGE_PREFIX = 'vtt3d_map:';
const IDB_NAME = 'vtt3d_maps';
const IDB_VERSION = 1;
const IDB_STORE = 'maps';

export interface MapFileWritable {
  write(data: string): Promise<void>;
  close(): Promise<void>;
}

export interface MapFileHandle {
  readonly name: string;
  getFile(): Promise<File>;
  createWritable(): Promise<MapFileWritable>;
  queryPermission?: (descriptor?: { mode?: 'read' | 'readwrite' }) => Promise<'granted' | 'denied' | 'prompt'>;
  requestPermission?: (descriptor?: { mode?: 'read' | 'readwrite' }) => Promise<'granted' | 'denied' | 'prompt'>;
}

export type MapSaveTarget =
  | {
      kind: 'storage';
      id: string;
      storage: 'disk' | 'browser';
    }
  | {
      kind: 'file_handle';
      handle: MapFileHandle;
      fileName: string;
    };

interface FilePickerWindow {
  showOpenFilePicker?: (options?: {
    multiple?: boolean;
    excludeAcceptAllOption?: boolean;
    types?: Array<{ description?: string; accept: Record<string, string[]> }>;
  }) => Promise<MapFileHandle[]>;
  showSaveFilePicker?: (options?: {
    suggestedName?: string;
    excludeAcceptAllOption?: boolean;
    types?: Array<{ description?: string; accept: Record<string, string[]> }>;
  }) => Promise<MapFileHandle>;
}

const VTT_MAP_PICKER_TYPES = [
  {
    description: 'Mapa 3D do VTT (.vttmap.json)',
    accept: { 'application/json': ['.vttmap.json', '.json'] },
  },
];

export function supportsOpenFilePicker(): boolean {
  return typeof window !== 'undefined' && typeof (window as unknown as FilePickerWindow).showOpenFilePicker === 'function';
}

export function supportsSaveFilePicker(): boolean {
  return typeof window !== 'undefined' && typeof (window as unknown as FilePickerWindow).showSaveFilePicker === 'function';
}

export function describeSaveTarget(target: MapSaveTarget | null): string {
  if (!target) return 'Não salvo';
  if (target.kind === 'file_handle') return target.fileName;
  return target.storage === 'disk' ? `maps/${target.id}.vttmap.json` : `Armazenamento local: ${target.id}`;
}

function openMapDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const request = indexedDB.open(IDB_NAME, IDB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(IDB_STORE)) {
          db.createObjectStore(IDB_STORE, { keyPath: 'id' });
        }
      };
      request.onsuccess = () => { resolve(request.result); };
      request.onerror = () => { resolve(null); };
    } catch {
      resolve(null);
    }
  });
}

function idbGetAll(db: IDBDatabase): Promise<unknown[]> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(IDB_STORE, 'readonly');
    const req = tx.objectStore(IDB_STORE).getAll();
    req.onsuccess = () => { resolve(Array.isArray(req.result) ? req.result : []); };
    req.onerror = () => { reject(req.error ?? new Error('Não foi possível listar os mapas no armazenamento local.')); };
  });
}

function idbGet(db: IDBDatabase, id: string): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(IDB_STORE, 'readonly');
    const req = tx.objectStore(IDB_STORE).get(id);
    req.onsuccess = () => { resolve(req.result); };
    req.onerror = () => { reject(req.error ?? new Error('Não foi possível carregar o mapa do armazenamento local.')); };
  });
}

function idbPut(db: IDBDatabase, doc: VttMapDocument): Promise<void> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(IDB_STORE, 'readwrite');
    tx.objectStore(IDB_STORE).put(doc);
    tx.oncomplete = () => { resolve(); };
    tx.onerror = () => { reject(tx.error ?? new Error('Não foi possível salvar o mapa no armazenamento local.')); };
    tx.onabort = () => { reject(tx.error ?? new Error('Operação no armazenamento local cancelada.')); };
  });
}

function idbDelete(db: IDBDatabase, id: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(IDB_STORE, 'readwrite');
    tx.objectStore(IDB_STORE).delete(id);
    tx.oncomplete = () => { resolve(); };
    tx.onerror = () => { reject(tx.error ?? new Error('Não foi possível excluir o mapa do armazenamento local.')); };
    tx.onabort = () => { reject(tx.error ?? new Error('Operação no armazenamento local cancelada.')); };
  });
}

function toSummary(doc: VttMapDocument): SavedMapSummary {
  return {
    id: doc.id,
    name: doc.name,
    width: doc.terrain.width,
    length: doc.terrain.length,
    propCount: doc.props.length,
    updatedAt: doc.updatedAt,
    storage: 'browser',
  };
}

function listLegacyLocalStorageMaps(): SavedMapSummary[] {
  const results: SavedMapSummary[] = [];
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (!k || !k.startsWith(BROWSER_STORAGE_PREFIX)) continue;
      const raw = localStorage.getItem(k);
      if (!raw) continue;
      try {
        results.push(toSummary(parseMapDocument(JSON.parse(raw))));
      } catch {
        // Ignore corrupted entry
      }
    }
  } catch {
    // localStorage unavailable
  }
  return results;
}

export async function listSavedMaps(): Promise<SavedMapSummary[]> {
  const byId = new Map<string, SavedMapSummary>();
  for (const legacy of listLegacyLocalStorageMaps()) {
    byId.set(legacy.id, legacy);
  }

  const db = await openMapDb();
  if (db) {
    try {
      const records = await idbGetAll(db);
      for (const record of records) {
        try {
          const summary = toSummary(parseMapDocument(record));
          byId.set(summary.id, summary);
        } catch {
          // Ignore corrupted entry
        }
      }
    } catch {
      // Fall back to any legacy localStorage entries
    } finally {
      db.close();
    }
  }

  const results = Array.from(byId.values());
  results.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  return results;
}

export async function saveMapToStorage(doc: VttMapDocument): Promise<SavedMapSummary> {
  const id = sanitizeMapId(doc.id || doc.name);
  const payload: VttMapDocument = { ...doc, id };

  const db = await openMapDb();
  if (db) {
    try {
      await idbPut(db, payload);
      try {
        localStorage.removeItem(`${BROWSER_STORAGE_PREFIX}${id}`);
      } catch {
        // Ignore localStorage cleanup errors
      }
      return toSummary(payload);
    } finally {
      db.close();
    }
  }

  localStorage.setItem(`${BROWSER_STORAGE_PREFIX}${id}`, JSON.stringify(payload));
  return toSummary(payload);
}

export async function loadMapFromStorageWithMeta(
  id: string
): Promise<{ doc: VttMapDocument; storage: 'disk' | 'browser'; id: string }> {
  const safeId = sanitizeMapId(id);

  const db = await openMapDb();
  if (db) {
    try {
      const record = await idbGet(db, safeId);
      if (record !== undefined) {
        return { doc: parseMapDocument(record, safeId), storage: 'browser', id: safeId };
      }
    } finally {
      db.close();
    }
  }

  const raw = localStorage.getItem(`${BROWSER_STORAGE_PREFIX}${safeId}`);
  if (!raw) {
    throw new Error(`Mapa salvo '${safeId}' não encontrado.`);
  }
  return { doc: parseMapDocument(JSON.parse(raw), safeId), storage: 'browser', id: safeId };
}

export async function loadMapFromStorage(id: string): Promise<VttMapDocument> {
  const { doc } = await loadMapFromStorageWithMeta(id);
  return doc;
}

export async function deleteMapFromStorage(id: string): Promise<void> {
  const safeId = sanitizeMapId(id);
  const db = await openMapDb();
  if (db) {
    try {
      await idbDelete(db, safeId);
    } catch {
      // Ignore IndexedDB delete error
    } finally {
      db.close();
    }
  }
  try {
    localStorage.removeItem(`${BROWSER_STORAGE_PREFIX}${safeId}`);
  } catch {
    // Ignore
  }
}

export function exportMapToDownload(doc: VttMapDocument): void {
  const filename = `${sanitizeMapId(doc.name)}.vttmap.json`;
  const blob = new Blob([JSON.stringify(doc, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export async function importMapFromFile(file: File): Promise<VttMapDocument> {
  const text = await file.text();
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error(`O arquivo '${file.name}' não contém JSON válido.`);
  }
  const stem = file.name.replace(/\.vttmap\.json$/i, '').replace(/\.json$/i, '') || 'Mapa importado';
  return parseMapDocument(parsed, stem);
}

function isAbortError(err: unknown): boolean {
  return err instanceof Error && err.name === 'AbortError';
}

/**
 * Opens a `.vttmap.json` file via the browser's File System Access API, returning
 * both the parsed document and the live file handle so subsequent Save (`Ctrl+S`)
 * writes directly back to the same file. Returns `null` if the user cancels.
 */
export async function openMapFromFilePicker(): Promise<{
  doc: VttMapDocument;
  handle: MapFileHandle;
  fileName: string;
} | null> {
  const picker = (window as unknown as FilePickerWindow).showOpenFilePicker;
  if (typeof picker !== 'function') {
    throw new Error('O seletor nativo de arquivos não está disponível.');
  }
  let handles: MapFileHandle[];
  try {
    handles = await picker({
      multiple: false,
      types: VTT_MAP_PICKER_TYPES,
    });
  } catch (err) {
    if (isAbortError(err)) return null;
    throw err;
  }
  const handle = handles[0];
  if (!handle) return null;
  const file = await handle.getFile();
  const doc = await importMapFromFile(file);
  return { doc, handle, fileName: handle.name || file.name };
}

/**
 * Writes a VttMapDocument directly to an existing File System Access API file handle.
 */
export async function saveMapToFileHandle(handle: MapFileHandle, doc: VttMapDocument): Promise<void> {
  if (typeof handle.queryPermission === 'function') {
    const state = await handle.queryPermission({ mode: 'readwrite' });
    if (state !== 'granted') {
      if (typeof handle.requestPermission === 'function') {
        const next = await handle.requestPermission({ mode: 'readwrite' });
        if (next !== 'granted') {
          throw new Error(`Permissão de gravação negada para '${handle.name}'.`);
        }
      } else {
        throw new Error(`Permissão de gravação negada para '${handle.name}'.`);
      }
    }
  }
  const writable = await handle.createWritable();
  await writable.write(JSON.stringify(doc, null, 2));
  await writable.close();
}

/**
 * Prompts the user for a destination `.vttmap.json` file via `showSaveFilePicker`,
 * writes the document, and returns the handle so subsequent Saves write in-place.
 * Returns `null` if the user cancels.
 */
export async function saveMapWithFilePicker(
  doc: VttMapDocument
): Promise<{ handle: MapFileHandle; fileName: string } | null> {
  const picker = (window as unknown as FilePickerWindow).showSaveFilePicker;
  if (typeof picker !== 'function') {
    throw new Error('O seletor nativo de destino não está disponível.');
  }
  const suggestedName = `${sanitizeMapId(doc.id || doc.name)}.vttmap.json`;
  let handle: MapFileHandle;
  try {
    handle = await picker({
      suggestedName,
      types: VTT_MAP_PICKER_TYPES,
    });
  } catch (err) {
    if (isAbortError(err)) return null;
    throw err;
  }
  await saveMapToFileHandle(handle, doc);
  return { handle, fileName: handle.name || suggestedName };
}

/**
 * Saves a map directly to its currently linked target (either workspace storage or
 * an opened local file handle) without prompting for a new name/location.
 */
export async function saveMapToTarget(
  target: MapSaveTarget,
  doc: VttMapDocument
): Promise<{ saveTarget: MapSaveTarget; id: string; name: string; locationLabel: string }> {
  if (target.kind === 'file_handle') {
    await saveMapToFileHandle(target.handle, doc);
    return {
      saveTarget: target,
      id: doc.id,
      name: doc.name,
      locationLabel: target.fileName,
    };
  }

  const saved = await saveMapToStorage({ ...doc, id: target.id });
  const nextTarget: MapSaveTarget = {
    kind: 'storage',
    id: saved.id,
    storage: saved.storage,
  };
  return {
    saveTarget: nextTarget,
    id: saved.id,
    name: saved.name,
    locationLabel: saved.storage === 'disk' ? `maps/${saved.id}.vttmap.json` : 'armazenamento local',
  };
}
