import { useEffect, useRef, useState } from 'react';
import { BIOGRAPHY_FIELDS, type BiographyEdit, type BiographyField, type CharacterBiography } from './host-api';
import type { FoundryBridgeAdapter } from './FoundryBridgeAdapter';
import type { TidyBiographyStub } from './types';

export const biographyLimit = (field: BiographyField): number => BIOGRAPHY_FIELDS.indexOf(field) < 6 ? 4000 : 120;

export function normalizeBiography(value: unknown): TidyBiographyStub {
  const record = typeof value === 'object' && value !== null ? value as Record<string, unknown> : {};
  return Object.fromEntries(BIOGRAPHY_FIELDS.map((field) => [field, typeof record[field] === 'string' ? record[field] : ''])) as unknown as TidyBiographyStub;
}

export function biographyConflicts(edits: readonly BiographyEdit[], host: CharacterBiography): BiographyField[] {
  return edits.filter(({ field, expected, value }) => (host[field] ?? '') !== expected && (host[field] ?? '') !== value).map(({ field }) => field);
}

function readDraft(key: string): BiographyEdit[] {
  try {
    const value: unknown = JSON.parse(globalThis.localStorage?.getItem(key) ?? '[]');
    if (!Array.isArray(value)) return [];
    const entries = new Map<BiographyField, BiographyEdit>();
    for (const raw of value as unknown[]) {
      if (typeof raw !== 'object' || raw === null) continue;
      const entry = raw as Partial<BiographyEdit>;
      if (entry.field === undefined || !BIOGRAPHY_FIELDS.includes(entry.field) || typeof entry.expected !== 'string' || typeof entry.value !== 'string') continue;
      if (entry.expected.length > biographyLimit(entry.field) || entry.value.length > biographyLimit(entry.field)) continue;
      entries.set(entry.field, { field: entry.field, expected: entry.expected, value: entry.value });
    }
    return [...entries.values()];
  } catch { return []; }
}

export interface BiographyEditor {
  supported: boolean;
  values: TidyBiographyStub;
  dirty: boolean;
  busy: boolean;
  conflicts: BiographyField[];
  error: string | null;
  hasLegacy: boolean;
  change: (field: BiographyField, value: string) => void;
  importLegacy: () => void;
  discard: () => void;
  rebase: () => void;
  save: () => Promise<void>;
}

/** Keep edits above the tab lifecycle, and retain a separately scoped unsaved draft. */
export function useBiographyEditor(key: string, characterId: string, host: CharacterBiography | undefined, legacy: TidyBiographyStub, canEdit: boolean, adapter: FoundryBridgeAdapter, target: 'character' | 'npc' | 'npc-public' = 'character'): BiographyEditor {
  const [draft, setDraft] = useState<BiographyEdit[]>(() => readDraft(key).filter(entry => target !== 'npc-public' || entry.field === 'biography'));
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  const [error, setError] = useState<string | null>(null);
  const values = normalizeBiography(host);
  const edits = draft.filter((entry) => entry.value !== (host?.[entry.field] ?? ''));
  if (canEdit && host !== undefined) for (const { field, value } of edits) values[field] = value;
  const conflicts = host === undefined ? [] : biographyConflicts(edits, host);
  const enabled = canEdit && host !== undefined;
  const hasLegacy = enabled && BIOGRAPHY_FIELDS.some((field) => legacy[field].length > 0 && legacy[field].length <= biographyLimit(field) && !values[field]);
  useEffect(() => {
    if (!enabled) return;
    try {
      if (draft.length) globalThis.localStorage?.setItem(key, JSON.stringify(draft));
      else globalThis.localStorage?.removeItem(key);
    } catch { /* Storage is optional; unsaved draft stays in memory. */ }
  }, [key, draft, enabled]);
  function change(field: BiographyField, value: string) {
    if (!enabled || pending.current || value.length > biographyLimit(field)) return;
    setError(null);
    setDraft((previous) => {
      const expected = previous.find((entry) => entry.field === field)?.expected ?? host[field] ?? '';
      const rest = previous.filter((entry) => entry.field !== field);
      return value === (host[field] ?? '') ? rest : [...rest, { field, expected, value }];
    });
  }
  function importLegacy() {
    if (!enabled || pending.current) return;
    setDraft((previous) => [...previous, ...BIOGRAPHY_FIELDS.flatMap((field): BiographyEdit[] =>
      !previous.some((entry) => entry.field === field) && !host[field] && legacy[field] && legacy[field].length <= biographyLimit(field)
        ? [{ field, expected: '', value: legacy[field] }] : [])]);
  }
  function discard() { if (enabled && !pending.current) { setDraft([]); setError(null); } }
  function rebase() {
    if (!enabled || pending.current) return;
    setDraft(edits.map((entry) => ({ ...entry, expected: host[entry.field] ?? '' })));
    setError(null);
  }
  async function save() {
    if (!enabled || pending.current || conflicts.length || !edits.length) return;
    pending.current = true;
    setBusy(true);
    setError(null);
    try {
      const publicEdit = edits.find(entry => entry.field === 'biography');
      const failure = await (target === 'npc-public'
        ? publicEdit ? adapter.updateNpcPublicBiography(characterId, publicEdit.expected, publicEdit.value) : Promise.resolve('Campo público inválido')
        : target === 'npc' ? adapter.updateNpcBiography(characterId, edits) : adapter.updateBiography(characterId, edits));
      setError(failure);
      if (failure === null) setDraft([]);
    } catch (failure) { setError(failure instanceof Error ? failure.message : String(failure)); }
    finally { pending.current = false; setBusy(false); }
  }
  return { supported: host !== undefined, values, dirty: edits.length > 0, busy, conflicts, error, hasLegacy, change, importLegacy, discard, rebase, save };
}
