import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createGridFromTemplate,
  parseMapDocument,
  sanitizeMapId,
  serializeMapDocument,
  type VttMapDocument,
} from '../mapDocument';
import {
  deleteMapFromStorage,
  describeSaveTarget,
  listSavedMaps,
  loadMapFromStorageWithMeta,
  saveMapToFileHandle,
  saveMapToStorage,
  saveMapToTarget,
  type MapFileHandle,
  type MapSaveTarget,
} from '../mapStorage';

function makeSampleDoc(name = 'Goblin Ambush', id?: string): VttMapDocument {
  const grid = createGridFromTemplate({
    name,
    width: 16,
    length: 16,
    template: 'flat',
    baseUnderlayId: 1,
    baseElevationFeet: 0,
    includeStarterProps: false,
  });
  return serializeMapDocument({
    id,
    name,
    grid,
    props: [],
    shadingMode: 'pbr_shadows',
    showGrid: true,
  });
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('mapStorage save targets & in-place saving', () => {
  it('preserves underscores in sanitizeMapId to match vite /local-maps slug rules', () => {
    expect(sanitizeMapId('goblin_camp_01')).toBe('goblin_camp_01');
    expect(sanitizeMapId('  Grand Sewer!  ')).toBe('grand-sewer');
  });

  it('formats human-readable labels for save targets', () => {
    expect(describeSaveTarget(null)).toBe('Não salvo');
    expect(describeSaveTarget({ kind: 'storage', id: 'tavern', storage: 'disk' })).toBe(
      'maps/tavern.vttmap.json'
    );
    expect(describeSaveTarget({ kind: 'storage', id: 'tavern', storage: 'browser' })).toBe(
      'Armazenamento local: tavern'
    );
    const fakeHandle = { name: 'custom-map.vttmap.json' } as MapFileHandle;
    expect(
      describeSaveTarget({ kind: 'file_handle', handle: fakeHandle, fileName: 'custom-map.vttmap.json' })
    ).toBe('custom-map.vttmap.json');
  });

  it('writes directly back to an opened FileHandle in-place via saveMapToTarget', async () => {
    let writtenPayload = '';
    let closed = false;
    const handle: MapFileHandle = {
      name: 'crypt_v2.vttmap.json',
      getFile: () => Promise.resolve(new File([], 'crypt_v2.vttmap.json')),
      queryPermission: vi.fn(() => Promise.resolve('granted' as const)),
      createWritable: () =>
        Promise.resolve({
          write: (data: string) => {
            writtenPayload = data;
            return Promise.resolve();
          },
          close: () => {
            closed = true;
            return Promise.resolve();
          },
        }),
    };

    const doc = makeSampleDoc('Sunken Crypt', 'sunken-crypt');
    const target: MapSaveTarget = {
      kind: 'file_handle',
      handle,
      fileName: 'crypt_v2.vttmap.json',
    };

    const result = await saveMapToTarget(target, doc);
    expect(closed).toBe(true);
    expect(result.saveTarget).toBe(target);
    expect(result.locationLabel).toBe('crypt_v2.vttmap.json');
    expect((JSON.parse(writtenPayload) as { name: string }).name).toBe('Sunken Crypt');
  });

  it('requests readwrite permission when handle is in prompt state and throws if denied', async () => {
    const requestPermission = vi.fn(() => Promise.resolve('denied' as const));
    const handle: MapFileHandle = {
      name: 'locked.vttmap.json',
      getFile: () => Promise.resolve(new File([], 'locked.vttmap.json')),
      queryPermission: vi.fn(() => Promise.resolve('prompt' as const)),
      requestPermission,
      createWritable: vi.fn(),
    };

    await expect(saveMapToFileHandle(handle, makeSampleDoc())).rejects.toThrow(/permissão de gravação negada/i);
    expect(requestPermission).toHaveBeenCalledWith({ mode: 'readwrite' });
  });

  it('overwrites the exact linked storage id without calling dead /local-maps endpoints', async () => {
    const store = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      get length() { return store.size; },
      key: (index: number) => Array.from(store.keys())[index] ?? null,
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => { store.set(key, value); },
      removeItem: (key: string) => { store.delete(key); },
    });
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    const doc = makeSampleDoc('Renamed Display Name', 'different-id');
    const result = await saveMapToTarget(
      { kind: 'storage', id: 'custom_slot', storage: 'browser' },
      doc
    );

    expect(fetchMock).not.toHaveBeenCalled();
    expect(result.id).toBe('custom_slot');
    expect(result.locationLabel).toBe('armazenamento local');
    expect(result.saveTarget).toEqual({ kind: 'storage', id: 'custom_slot', storage: 'browser' });

    const loaded = await loadMapFromStorageWithMeta('custom_slot');
    expect(loaded.id).toBe('custom_slot');
    expect(loaded.storage).toBe('browser');
    expect(loaded.doc.name).toBe('Renamed Display Name');

    const listed = await listSavedMaps();
    expect(listed.map((m) => m.id)).toEqual(['custom_slot']);

    await deleteMapFromStorage('custom_slot');
    expect(await listSavedMaps()).toEqual([]);
  });

  it('uses IndexedDB when available and migrates legacy localStorage entries on save', async () => {
    const idbStore = new Map<string, unknown>();
    const fakeIndexedDb = {
      open: () => {
        const req: {
          result?: unknown;
          onupgradeneeded?: () => void;
          onsuccess?: () => void;
          onerror?: () => void;
        } = {};
        const db = {
          objectStoreNames: { contains: () => true },
          createObjectStore: vi.fn(),
          close: vi.fn(),
          transaction: () => {
            const tx: {
              objectStore: () => unknown;
              oncomplete?: () => void;
              onerror?: () => void;
              onabort?: () => void;
            } = {
              objectStore: () => ({
                getAll: () => {
                  const r: { result?: unknown; onsuccess?: () => void } = {};
                  queueMicrotask(() => {
                    r.result = Array.from(idbStore.values());
                    r.onsuccess?.();
                  });
                  return r;
                },
                get: (id: string) => {
                  const r: { result?: unknown; onsuccess?: () => void } = {};
                  queueMicrotask(() => {
                    r.result = idbStore.get(id);
                    r.onsuccess?.();
                  });
                  return r;
                },
                put: (value: VttMapDocument) => {
                  idbStore.set(value.id, value);
                  queueMicrotask(() => { tx.oncomplete?.(); });
                },
                delete: (id: string) => {
                  idbStore.delete(id);
                  queueMicrotask(() => { tx.oncomplete?.(); });
                },
              }),
            };
            return tx;
          },
        };
        queueMicrotask(() => {
          req.result = db;
          req.onsuccess?.();
        });
        return req;
      },
    };
    const legacyStore = new Map<string, string>();
    vi.stubGlobal('indexedDB', fakeIndexedDb);
    vi.stubGlobal('localStorage', {
      get length() { return legacyStore.size; },
      key: (index: number) => Array.from(legacyStore.keys())[index] ?? null,
      getItem: (key: string) => legacyStore.get(key) ?? null,
      setItem: (key: string, value: string) => { legacyStore.set(key, value); },
      removeItem: (key: string) => { legacyStore.delete(key); },
    });

    const doc = makeSampleDoc('Huge Dungeon', 'huge-dungeon');
    legacyStore.set('vtt3d_map:huge-dungeon', JSON.stringify(doc));

    const saved = await saveMapToStorage(doc);
    expect(saved.id).toBe('huge-dungeon');
    expect(saved.storage).toBe('browser');
    expect(idbStore.has('huge-dungeon')).toBe(true);
    expect(legacyStore.has('vtt3d_map:huge-dungeon')).toBe(false);

    const loaded = await loadMapFromStorageWithMeta('huge-dungeon');
    expect(loaded.doc.name).toBe('Huge Dungeon');

    await deleteMapFromStorage('huge-dungeon');
    expect(idbStore.has('huge-dungeon')).toBe(false);
  });

  it('round-trips standalone lights and custom prop lightColor in VttMapDocument', () => {
    const grid = createGridFromTemplate({
      name: 'Lit Hall',
      width: 16,
      length: 16,
      template: 'flat',
      baseUnderlayId: 1,
      baseElevationFeet: 0,
      includeStarterProps: false,
    });
    const doc = serializeMapDocument({
      id: 'lit-hall',
      name: 'Lit Hall',
      grid,
      props: [
        {
          key: 'greyvein.standing_torch',
          tileX: 4,
          tileZ: 5,
          rotationDegrees: 0,
          scalePolicy: 'auto_dnd',
          scaleX: 1,
          scaleY: 1,
          scaleZ: 1,
          yOffsetFeet: 0,
          lightColor: '#6ec6ff',
        },
      ],
      lights: [
        {
          id: 'light_1',
          name: 'Arcane Crystal',
          tileX: 8.5,
          tileZ: 8.5,
          elevationFeet: 7,
          color: '#b76eff',
          intensity: 16,
          brightFeet: 25,
          dimFeet: 20,
          flicker: false,
        },
      ],
      shadingMode: 'pbr_shadows',
      showGrid: true,
    });

    const parsed = parseMapDocument(JSON.parse(JSON.stringify(doc)));
    expect(parsed.props[0]?.lightColor).toBe('#6ec6ff');
    expect(parsed.lights).toHaveLength(1);
    expect(parsed.lights?.[0]).toEqual({
      id: 'light_1',
      name: 'Arcane Crystal',
      tileX: 8.5,
      tileZ: 8.5,
      elevationFeet: 7,
      color: '#b76eff',
      intensity: 16,
      brightFeet: 25,
      dimFeet: 20,
      flicker: false,
    });
  });
});
