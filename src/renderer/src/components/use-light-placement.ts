import { useLayoutEffect, useRef, useState, type RefObject } from 'react';
import type { GameMap, Point } from '../../../shared/protocol';
import { allowsMapShortcut } from '../canvas/map-keyboard';
import { pointLightAttachment, type PointLightAttachment } from './lighting-hud-helpers';

export interface LightPlacementRequest {
  readonly label: string;
  readonly place: (attach: PointLightAttachment) => void;
}

/** A escolha de posição é local; só o clique confirmado envia a intenção ao Host. */
export function useLightPlacement(
  host: RefObject<HTMLDivElement | null>,
  map: GameMap | null,
  enabled: boolean,
  project: (clientX: number, clientY: number) => Point | null,
) {
  const mapId = map?.id;
  const [request, setRequest] = useState<{ mapId: string; placement: LightPlacementRequest } | null>(null);
  // Descarta pedidos de outro mapa ou de uma ferramenta já fechada.
  if (request && (!enabled || request.mapId !== mapId)) setRequest(null);
  const pending = enabled && request && request.mapId === mapId ? request.placement : null;
  const latest = useRef({ map, pending, project });

  useLayoutEffect(() => {
    latest.current = { map, pending, project };
  });

  // Registra antes dos efeitos que criam o PixiJS e o TokenRenderer3d: o clique
  // de posicionamento não pode selecionar/arrastar tokens nem acionar suas luzes.
  useLayoutEffect(() => {
    const controller = new AbortController();
    const options = { capture: true, signal: controller.signal };
    const isCanvas = (event: PointerEvent): boolean =>
      event.target instanceof HTMLCanvasElement && host.current?.contains(event.target) === true;
    let gesture: { id: number; x: number; y: number; placement: LightPlacementRequest } | null = null;
    const consume = (event: PointerEvent): void => {
      event.preventDefault();
      event.stopImmediatePropagation();
    };

    window.addEventListener('pointerdown', (event) => {
      const placement = latest.current.pending;
      if (!placement || event.button !== 0 || !isCanvas(event)) return;
      gesture = { id: event.pointerId, x: event.clientX, y: event.clientY, placement };
      consume(event);
    }, options);

    window.addEventListener('pointerup', (event) => {
      if (!gesture || gesture.id !== event.pointerId || event.button !== 0) return;
      const down = gesture;
      gesture = null;
      consume(event);
      const current = latest.current;
      if (current.pending !== down.placement || !current.map || !isCanvas(event) ||
          Math.hypot(event.clientX - down.x, event.clientY - down.y) > 5) return;
      const world = current.project(event.clientX, event.clientY);
      if (!world) return;
      const attach = pointLightAttachment(world, current.map.width, current.map.height);
      if (!attach) return;
      // Desarma imediatamente, inclusive antes do próximo render.
      latest.current = { ...current, pending: null };
      setRequest(null);
      down.placement.place(attach);
    }, options);

    window.addEventListener('pointercancel', (event) => {
      if (gesture?.id === event.pointerId) gesture = null;
    }, options);

    window.addEventListener('keydown', (event) => {
      if (event.code !== 'Escape' || !latest.current.pending || !allowsMapShortcut(event)) return;
      event.preventDefault();
      latest.current = { ...latest.current, pending: null };
      setRequest(null);
    }, options);

    return () => { controller.abort(); };
  }, [host]);

  return {
    pending,
    start: (placement: LightPlacementRequest): void => {
      if (enabled && mapId !== undefined) setRequest({ mapId, placement });
    },
    cancel: (): void => {
      setRequest(null);
    },
  };
}
