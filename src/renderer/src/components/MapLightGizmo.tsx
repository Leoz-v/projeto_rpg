import { useEffect, useRef, useState, type PointerEvent } from 'react';
import { spaceSquares } from 'rules-engine/space';
import { WORLD_UNITS_PER_CELL, ZERO_LIGHT_OFFSET, type GameMap, type LightOffset, type Token, type ExtractedPropLight } from '../../../shared/protocol';
import type { LightAxis, LightGizmoAnchor } from '../canvas/map-hud';
import type { LightHudTarget } from './lighting-hud-helpers';
import { sendIntent } from '../store/table';
import type { LightTranslationGizmo } from '../canvas3d/render/lightTranslationGizmo';
import { projectTranslationGizmo } from '../canvas3d/render/lightTranslationProjection';

const handles = [
  { axis: 'x', sign: 1, label: 'X positivo' }, { axis: 'x', sign: -1, label: 'X negativo' },
  { axis: 'y', sign: 1, label: 'Y positivo' }, { axis: 'y', sign: -1, label: 'Y negativo' },
  { axis: 'elevationFeet', sign: 1, label: 'Elevar luz' }, { axis: 'elevationFeet', sign: -1, label: 'Abaixar luz' },
] as const;

function direction(axis: LightAxis, vector: { x: number; y: number }) {
  const length = Math.hypot(vector.x, vector.y);
  // A height axis is not visible from straight above: use a diagonal handle.
  if (length < 1) return axis === 'elevationFeet' ? { x: 0.707, y: -0.707, length: 20 } : { x: axis === 'x' ? 1 : 0, y: axis === 'y' ? 1 : 0, length: 20 };
  return { x: vector.x / length, y: vector.y / length, length };
}

export function adjustLightOffset(base: { x: number; y: number }, offset: LightOffset, axis: LightAxis, delta: number,
  map: Pick<GameMap, 'width' | 'height'>): LightOffset {
  const min = axis === 'x' ? Math.max(-10, -base.x) : axis === 'y' ? Math.max(-10, -base.y) : -50;
  const max = axis === 'x' ? Math.min(10, map.width - base.x) : axis === 'y' ? Math.min(10, map.height - base.y) : 50;
  const value = Math.max(min, Math.min(max, Math.round((offset[axis] + delta) * 100) / 100));
  return { ...offset, [axis]: value };
}

interface Props {
  selection: { target: LightHudTarget; anchor: LightGizmoAnchor };
  map: GameMap;
  bakedPropLights: readonly ExtractedPropLight[];
  tokens: Readonly<Record<string, Token>>;
  onError: (error: string | null) => void;
  nativeGizmo?: LightTranslationGizmo;
}
interface Drag {
  id: number;
  x: number;
  y: number;
  axis: LightAxis;
  sign: number;
  vector: ReturnType<typeof direction>;
  offset: LightOffset;
  delta: number;
}

export function MapLightGizmo({ selection, map, bakedPropLights, tokens, onError, nativeGizmo }: Props) {
  const root = useRef<HTMLDivElement>(null);
  const drag = useRef<Drag | null>(null);
  const hovered = useRef<LightAxis | null>(null);
  const pending = useRef(false);
  const [busy, setBusy] = useState(false);
  const { target, anchor } = selection;
  const light = target.kind === 'runtime' ? map.lights.find(entry => entry.id === target.id) : undefined;
  const prop = target.kind === 'prop' ? bakedPropLights.find(entry => entry.id === target.id) : undefined;
  const token = light?.attach.kind === 'token' ? tokens[light.attach.tokenId] : undefined;
  const base = light?.attach.kind === 'point' ? light.attach : token ? {
    x: token.position.x / WORLD_UNITS_PER_CELL + spaceSquares(token.size) / 2,
    y: token.position.y / WORLD_UNITS_PER_CELL + spaceSquares(token.size) / 2,
  } : prop;
  const offset = light?.offset ?? (prop ? map.propLightSettings?.[prop.id]?.offset : undefined) ?? ZERO_LIGHT_OFFSET;

  useEffect(() => {
    let frame = 0;
    const tick = () => {
      const element = root.current;
      const point = anchor();
      if (element && nativeGizmo) {
        const projection = point?.world ? projectTranslationGizmo(point.world, drag.current ?? undefined) : null;
        element.style.visibility = projection ? 'visible' : 'hidden';
        if (!projection) nativeGizmo.hide();
        else {
          element.style.left = String(projection.origin.x) + 'px';
          element.style.top = String(projection.origin.y) + 'px';
          const visible = new Set<LightAxis>();
          for (const handle of handles) {
            if (handle.sign < 0) continue;
            const button = element.querySelector<HTMLButtonElement>('[data-light-axis="' + handle.axis + ':1"]');
            if (!button) continue;
            const tip = projection.tips[handle.axis];
            button.hidden = !tip;
            if (!tip) continue;
            visible.add(handle.axis);
            const length = Math.hypot(tip.x, tip.y);
            const start = Math.min(14, length / 3);
            button.style.left = String(tip.x * (length + start) / (2 * length)) + 'px';
            button.style.top = String(tip.y * (length + start) / (2 * length)) + 'px';
            button.style.width = String(length - start + 6) + 'px';
            button.style.setProperty('--axis-rotation', String(Math.atan2(tip.y, tip.x)) + 'rad');
          }
          nativeGizmo.set(projection.center, projection.scale, visible, drag.current?.axis ?? null, hovered.current);
        }
      } else if (element) {
        element.style.visibility = point ? 'visible' : 'hidden';
        if (point) {
          const current = drag.current;
          const travel = current ? current.delta * current.vector.length : 0;
          element.style.left = String(point.x + (current?.vector.x ?? 0) * travel) + 'px';
          element.style.top = String(point.y + (current?.vector.y ?? 0) * travel) + 'px';
          for (const handle of handles) {
            const button = element.querySelector<HTMLButtonElement>('[data-light-axis="' + handle.axis + ':' + String(handle.sign) + '"]');
            const vector = point.axes[handle.axis];
            if (!button) continue;
            button.hidden = !vector;
            if (!vector) continue;
            const unit = direction(handle.axis, vector);
            const radius = handle.axis === 'elevationFeet' ? 48 : 35;
            button.style.left = String(unit.x * radius * handle.sign) + 'px';
            button.style.top = String(unit.y * radius * handle.sign) + 'px';
            button.style.setProperty('--axis-rotation', String(Math.atan2(unit.y * handle.sign, unit.x * handle.sign)) + 'rad');
          }
        }
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => { cancelAnimationFrame(frame); drag.current = null; hovered.current = null; nativeGizmo?.hide(); };
  }, [anchor, nativeGizmo]);

  if (!base || target.mapId !== map.id || (!light && !prop)) return null;

  const save = async (next: LightOffset) => {
    if (pending.current || (next.x === offset.x && next.y === offset.y && next.elevationFeet === offset.elevationFeet)) return;
    pending.current = true;
    setBusy(true);
    try {
      onError(await sendIntent(light
        ? { kind: 'light.update', data: { mapId: map.id, lightId: light.id, offset: next } }
        : { kind: 'map_prop_light.update', data: { mapId: map.id, propLightId: target.id, settings: { offset: next } } }));
    } catch { onError('Não foi possível ajustar a posição da luz.'); }
    finally { pending.current = false; setBusy(false); }
  };
  const nudge = (axis: LightAxis, sign: number) => { void save(adjustLightOffset(base, offset, axis, sign * (axis === 'elevationFeet' ? 0.25 : 0.05), map)); };
  const move = (event: PointerEvent<HTMLButtonElement>) => {
    const current = drag.current;
    if (!current || current.id !== event.pointerId) return;
    const pixels = (event.clientX - current.x) * current.vector.x + (event.clientY - current.y) * current.vector.y;
    current.delta = adjustLightOffset(base, current.offset, current.axis, pixels / current.vector.length, map)[current.axis] - current.offset[current.axis];
  };

  return <div className={nativeGizmo ? "map-light-gizmo native-3d" : "map-light-gizmo"} role="group" aria-label="Ajustar centro da luz" ref={root}
    onContextMenu={event => { event.preventDefault(); event.stopPropagation(); }}>
    {handles.filter(handle => !nativeGizmo || handle.sign > 0).map(handle => <button type="button" key={handle.label} data-light-axis={handle.axis + ':' + String(handle.sign)}
      aria-label={nativeGizmo && handle.axis === 'y' ? 'Z positivo' : handle.label} title={(nativeGizmo && handle.axis === 'y' ? 'Z positivo' : nativeGizmo && handle.axis === 'elevationFeet' ? 'Y (altura)' : handle.label) + ' — clique ou arraste'} className={'light-gizmo-axis axis-' + handle.axis} disabled={busy}
      onPointerEnter={() => { hovered.current = handle.axis; }}
      onPointerLeave={() => { hovered.current = null; }}
      onFocus={() => { hovered.current = handle.axis; }}
      onBlur={() => { hovered.current = null; }}
      onPointerDown={event => {
        if (event.button !== 0 || pending.current) return;
        event.stopPropagation();
        const vector = anchor()?.axes[handle.axis];
        if (!vector || (nativeGizmo && Math.hypot(vector.x, vector.y) < 0.001)) return;
        event.currentTarget.setPointerCapture(event.pointerId);
        drag.current = { id: event.pointerId, x: event.clientX, y: event.clientY, axis: handle.axis, sign: handle.sign,
          vector: nativeGizmo ? { x: vector.x / Math.hypot(vector.x, vector.y), y: vector.y / Math.hypot(vector.x, vector.y), length: Math.hypot(vector.x, vector.y) } : direction(handle.axis, vector), offset, delta: 0 };
      }}
      onPointerMove={move}
      onPointerUp={event => {
        const current = drag.current;
        if (!current || current.id !== event.pointerId) return;
        event.stopPropagation();
        move(event);
        drag.current = null;
        if (current.offset.x !== offset.x || current.offset.y !== offset.y || current.offset.elevationFeet !== offset.elevationFeet) return;
        if (Math.hypot(event.clientX - current.x, event.clientY - current.y) < 3) nudge(current.axis, current.sign);
        else void save(adjustLightOffset(base, offset, current.axis, current.delta, map));
      }}
      onPointerCancel={() => { drag.current = null; }}
      onLostPointerCapture={() => { drag.current = null; }}
      onClick={event => { if (event.detail === 0) nudge(handle.axis, handle.sign); }}>
      <span aria-hidden="true">➤</span>
    </button>)}
  </div>;
}
