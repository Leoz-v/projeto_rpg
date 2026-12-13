import {
  DndContext, PointerSensor, useDraggable, useDroppable, useSensor, useSensors,
  type CollisionDetection, type DragEndEvent, type DragStartEvent,
} from '@dnd-kit/core';
import { useLayoutEffect, useRef, useState, type ComponentPropsWithoutRef, type PointerEvent } from 'react';
import { useDragCancellation } from './use-drag-cancellation';

type Position = 'before' | 'after';
type Move = (id: string, target: string, position: Position) => void;
type Hover = { id: string; position: Position };

function live(node: HTMLElement | null): node is HTMLElement {
  return !!node?.isConnected && !node.closest('[hidden], [inert], [aria-hidden="true"]');
}

export function rowDropPosition(y: number, top: number, height: number): Position {
  return y < top + height / 2 ? 'before' : 'after';
}

// Keep the rows stationary. The insertion marker follows the pointer even when
// crossing the midpoint without changing the hovered row.
const collision: CollisionDetection = ({ pointerCoordinates, droppableContainers, droppableRects }) => {
  if (!pointerCoordinates) return [];
  const { x, y } = pointerCoordinates;
  const hit = document.elementFromPoint(x, y);
  if (!hit) return [];
  let closestGap;
  let distance = Infinity;
  for (const row of droppableContainers) {
    const node = row.node.current;
    const rect = droppableRects.get(row.id);
    if (!rect || !live(node)) continue;
    const position = rowDropPosition(y, rect.top, rect.height);
    const match = { id: row.id, data: { position, node } };
    if (node.contains(hit)) return [match];
    // Configuration lists also accept the whitespace between rows.
    if (node.tagName === 'LI' && node.parentElement === hit) {
      const offset = Math.abs(y - (position === 'before' ? rect.top : rect.bottom));
      if (offset < distance) {
        distance = offset;
        closestGap = match;
      }
    }
  }
  return closestGap ? [closestGap] : [];
};

export function useListReorder(snapshot: string, canDrop: (id: string, target: string, position: Position) => boolean, move: Move, select?: (id: string) => void) {
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 5 } }));
  const source = useRef<HTMLElement | null>(null);
  const [dragging, setDragging] = useState(false);
  const [hover, setHover] = useState<Hover | null>(null);
  const invalidate = () => {
    source.current = null;
    setHover(null);
  };
  const finish = () => {
    setDragging(false);
    invalidate();
  };
  // Let the sensor cancel without also dismissing the enclosing sheet.
  useLayoutEffect(() => {
    if (!dragging) return;
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') event.preventDefault();
    };
    window.addEventListener('keydown', escape, true);
    return () => window.removeEventListener('keydown', escape, true);
  }, [dragging]);
  // Native cancellation runs in capture, before the sensor receives Escape.
  // Invalidate the drop but keep the Escape guard until the sensor finishes.
  useDragCancellation(invalidate);
  useLayoutEffect(() => {
    invalidate();
    return () => { source.current = null; };
  }, [snapshot]);

  const destination = ({ active, collisions }: DragEndEvent): Hover | null => {
    const hit = collisions?.[0];
    const position = hit?.data?.position;
    if (!live(source.current) || !hit || !live(hit.data?.node) || !position) return null;
    const id = String(hit.id);
    return canDrop(String(active.id), id, position) ? { id, position } : null;
  };
  const preview = (event: DragEndEvent) => {
    const next = destination(event);
    setHover(old => old?.id === next?.id && old?.position === next?.position ? old : next);
  };
  const list = {
    sensors,
    accessibility: { container: typeof document === 'undefined' ? undefined : document.body },
    collisionDetection: collision,
    onDragStart: ({ active }: DragStartEvent) => {
      setDragging(true);
      source.current = active.data.current?.node.current ?? null;
      select?.(String(active.id));
    },
    onDragMove: preview,
    onDragOver: preview,
    onDragCancel: finish,
    onDragEnd: (event: DragEndEvent) => {
      const next = destination(event);
      finish();
      if (next) move(String(event.active.id), next.id, next.position);
    },
  };
  return { list, hover };
}

export { DndContext as ReorderList };

function useRow(id: string, enabled: boolean) {
  const node = useRef<HTMLElement | null>(null);
  const drag = useDraggable({ id, disabled: !enabled, data: { node } });
  const drop = useDroppable({ id, disabled: !enabled });
  return {
    'data-dragging': drag.isDragging || undefined,
    ref: (element: HTMLElement | null) => {
      node.current = element;
      drag.setNodeRef(element);
      drop.setNodeRef(element);
    },
    onPointerDown: enabled ? (event: PointerEvent) => drag.listeners?.onPointerDown?.(event) : undefined,
    'data-tidy-draggable': enabled ? '' : undefined,
  };
}

export function ReorderItem({ id, enabled, register, ...props }: ComponentPropsWithoutRef<'li'> & {
  id: string; enabled: boolean; register: (element: HTMLLIElement | null) => void;
}) {
  const row = useRow(id, enabled);
  return <li {...props} {...row} className={props.className + (row['data-dragging'] ? ' dragging' : '')} ref={element => { row.ref(element); register(element); }}
    onPointerDown={event => {
      if (!(event.target as Element).closest('.tab-visibility-switch')) row.onPointerDown?.(event);
    }} />;
}

export function ReorderRow({ id, enabled, name, position, kind, ...props }: ComponentPropsWithoutRef<'div'> & {
  id: string; enabled: boolean; name: string; position?: Position; kind: 'favorite' | 'definition';
}) {
  const row = useRow(id, enabled);
  return <div {...props} {...row}
    tabIndex={enabled ? 0 : undefined}
    aria-label={enabled ? name + ' — Alt+seta para reordenar' : undefined}
    aria-keyshortcuts={enabled ? 'Alt+ArrowUp Alt+ArrowDown' : undefined}
    data-favorite-drop-position={kind === 'favorite' ? position : undefined}
    data-definition-drop-position={kind === 'definition' ? position : undefined}
    style={position ? { boxShadow: 'inset 0 ' + (position === 'before' ? '2px' : '-2px') + ' 0 var(--t5e-color-gold, #9f9275)' } : undefined}
  />;
}
