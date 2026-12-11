import {staysInDropTarget} from './drag-lifecycle';
import type { DragEvent as ReactDragEvent } from 'react';

export const TIDY_DRAG_MIME = 'application/x-tidy5e-drag';

export type TidyDragPayload =
  | { kind: 'item'; docId: string; itemId: string; sourceSection?: string }
  | { kind: 'spell'; docId: string; spellId: string }
  | { kind: 'pin'; docId: string; pinId: string }
  | { kind: 'section'; docId: string; sectionKey: string }
  | { kind: 'compendium-item'; itemId: string; name: string }
  | { kind: 'actor'; actorId: string; actorType: string };

export function serializeDragPayload(payload: TidyDragPayload): string {
  return JSON.stringify(payload);
}

const MAX_DRAG_PAYLOAD_LENGTH = 16_384;
const MAX_ID_LENGTH = 512;

/** Identifiers are opaque: never trim or normalize a source identity into another. */
export function validDragIdentity(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= MAX_ID_LENGTH && value === value.trim() && !/[\u0000-\u001f\u007f]/u.test(value);
}

export function parseDragPayload(raw: string | null | undefined): TidyDragPayload | null {
  if (!raw || raw.length > MAX_DRAG_PAYLOAD_LENGTH) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    const p = parsed as Record<string, unknown>;
    const valid = validDragIdentity;
    const label = (value: unknown): value is string => typeof value === 'string' && value.trim().length > 0 && value.length <= 2048;
    switch (p.kind) {
      case 'item':
        if (!valid(p.docId) || !valid(p.itemId) || (p.sourceSection !== undefined && !valid(p.sourceSection))) return null;
        return { kind: 'item', docId: p.docId, itemId: p.itemId, ...(typeof p.sourceSection === 'string' ? { sourceSection: p.sourceSection } : {}) };
      case 'spell':
        return valid(p.docId) && valid(p.spellId) ? { kind: 'spell', docId: p.docId, spellId: p.spellId } : null;
      case 'pin':
        return valid(p.docId) && valid(p.pinId) ? { kind: 'pin', docId: p.docId, pinId: p.pinId } : null;
      case 'section':
        return valid(p.docId) && valid(p.sectionKey) ? { kind: 'section', docId: p.docId, sectionKey: p.sectionKey } : null;
      case 'compendium-item':
        return valid(p.itemId) && label(p.name) ? { kind: 'compendium-item', itemId: p.itemId, name: p.name } : null;
      case 'actor':
        return valid(p.actorId) && valid(p.actorType) ? { kind: 'actor', actorId: p.actorId, actorType: p.actorType } : null;
      default:
        return null;
    }
  } catch {
    return null;
  }
}

/** Native DataTransfer is protected during dragover. A kind-specific marker
 * permits early routing without treating untrusted payload text as authorization. */
const kindMimePrefix = TIDY_DRAG_MIME + '-';
const kinds: readonly TidyDragPayload['kind'][] = ['item','spell','pin','section','compendium-item','actor'];

export function tidyDragKindMime(kind: TidyDragPayload['kind']): string {
  return kindMimePrefix + kind;
}

export function advertisedDragKind(types: readonly string[]): TidyDragPayload['kind'] | null {
  const markers = types.filter(type => type.startsWith(kindMimePrefix));
  if (markers.length !== 1) return null;
  return kinds.find(kind => tidyDragKindMime(kind) === markers[0]) ?? null;
}

export function acceptsTidyDrag(types: readonly string[], accept?: readonly TidyDragPayload['kind'][]): boolean {
  if (!types.includes(TIDY_DRAG_MIME) || accept?.length === 0) return false;
  const hasMarker = types.some(type => type.startsWith(kindMimePrefix));
  const kind = advertisedDragKind(types);
  // Legacy typed producers are eligible provisionally; the payload is checked on drop.
  return hasMarker ? kind !== null && (!accept || accept.includes(kind)) : true;
}

type DragData = Pick<DataTransfer,'types'|'getData'>;
export function readTidyDrop(data: DragData, accept?: readonly TidyDragPayload['kind'][]): TidyDragPayload | null {
  if (!acceptsTidyDrag(Array.from(data.types),accept)) return null;
  try {
    const payload = parseDragPayload(data.getData(TIDY_DRAG_MIME));
    const advertised = advertisedDragKind(Array.from(data.types));
    if (!payload || (advertised && advertised !== payload.kind) || (accept && !accept.includes(payload.kind))) return null;
    return payload;
  } catch { return null; }
}

export function createDragHandlers(payload: TidyDragPayload) {
  return {
    draggable: true,
    onDragStart: (e: ReactDragEvent) => {
      const raw = serializeDragPayload(payload);
      const valid = parseDragPayload(raw);
      if (!valid) { e.preventDefault(); return; }
      e.dataTransfer.effectAllowed = valid.kind === 'compendium-item' ? 'copy' : 'move';
      e.dataTransfer.setData(TIDY_DRAG_MIME, raw);
      e.dataTransfer.setData(tidyDragKindMime(valid.kind), '');
      // Retain text for external consumers, never accept it as a typed document drop.
      e.dataTransfer.setData('text/plain', raw);
    },
  };
}

export function createDropZoneHandlers(params: {
  accept?: readonly TidyDragPayload['kind'][];
  /** Current eligibility, including nested recipient boundaries, before highlighting. */
  canTarget?: (event: ReactDragEvent) => boolean;
  canDrop?: (payload: TidyDragPayload, event: ReactDragEvent) => boolean;
  onDrop: (payload: TidyDragPayload, event: ReactDragEvent) => void;
  onDragStateChange?: (over: boolean) => void;
}) {
  const eligible = (event: ReactDragEvent) => (params.canTarget?.(event) ?? true) && acceptsTidyDrag(Array.from(event.dataTransfer.types),params.accept);
  return {
    onDragOver: (e: ReactDragEvent) => {
      if (e.defaultPrevented || !eligible(e)) { params.onDragStateChange?.(false); return; }
      e.preventDefault();
      e.stopPropagation();
      const kind = advertisedDragKind(Array.from(e.dataTransfer.types));
      e.dataTransfer.dropEffect = kind === 'compendium-item' || e.dataTransfer.effectAllowed === 'copy' ? 'copy' : 'move';
      params.onDragStateChange?.(true);
    },
    onDragLeave: (e: ReactDragEvent) => {
      if (staysInDropTarget(e.currentTarget,e.relatedTarget)) return;
      params.onDragStateChange?.(false);
    },
    onDrop: (e: ReactDragEvent) => {
      params.onDragStateChange?.(false);
      if (e.defaultPrevented || !eligible(e)) return;
      const payload = readTidyDrop(e.dataTransfer,params.accept);
      if (!payload || !(params.canDrop?.(payload,e) ?? true)) return;
      e.preventDefault();
      e.stopPropagation();
      params.onDrop(payload, e);
    },
  };
}

/** Immutably moves an item in an array from `fromIndex` to `toIndex`. */
export function reorderArray<T>(list: readonly T[], fromIndex: number, toIndex: number): T[] {
  if (
    !Number.isInteger(fromIndex) || !Number.isInteger(toIndex) ||
    fromIndex < 0 ||
    toIndex < 0 ||
    fromIndex >= list.length ||
    toIndex >= list.length ||
    fromIndex === toIndex
  ) {
    return [...list];
  }
  const next = [...list];
  const moved = next.splice(fromIndex, 1);
  next.splice(toIndex, 0, ...moved);
  return next;
}
