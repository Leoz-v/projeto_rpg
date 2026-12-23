import { type PointerEvent as ReactPointerEvent, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ListBox, ListBoxItem, Toolbar } from 'react-aria-components';
import { MAX_CELL_PX } from '../../../shared/protocol';
import { ModeTabs } from './ModeTabs';
import { type Camera, screenToWorld } from '../canvas/geometry';
import { cellPxBounds, clampCellPx, gridDimensionsForImage, recommendedCellSizes } from '../canvas/map-grid';
import { ModalDialog, ModalTitle } from './ModalDialog';

/**
 * Modal de calibração do grid em pixels sobre a imagem escolhida: preview com
 * zoom, arrasto e ajuste fino de deslocamento X/Y em tempo real, alternando entre
 * divisores exatos recomendados e seleção livre por pixel.
 */

export interface MapGridCalibration {
  cellPx: number;
  gridOffsetX: number;
  gridOffsetY: number;
}

export interface MapGridModalProps {
  image: HTMLImageElement;
  initialCellPx: number;
  initialOffsetX?: number;
  initialOffsetY?: number;
  subtitle?: string;
  error?: string | null;
  onReplaceImage?: () => void;
  onApply: (calibration: MapGridCalibration) => void;
  onCancel: () => void;
}

type GridMode = 'recommended' | 'free';
type GridTone = 'light' | 'dark' | 'accent';

const PREVIEW_MIN_ZOOM = 0.05;
const PREVIEW_MAX_ZOOM = 8;
const ZOOM_SPEED = 0.0015;
const FIT_MARGIN = 24;

const TONE_STYLES: Record<GridTone, { label: string; stroke: string }> = {
  light: { label: 'Claro', stroke: 'rgba(255, 255, 255, 0.55)' },
  dark: { label: 'Escuro', stroke: 'rgba(12, 11, 18, 0.72)' },
  accent: { label: 'Roxo', stroke: 'rgba(143, 124, 247, 0.8)' },
};

const clampZoom = (zoom: number): number => Math.min(PREVIEW_MAX_ZOOM, Math.max(PREVIEW_MIN_ZOOM, zoom));

function clampOffsetPx(value: number, imageSpan: number): number {
  const rounded = Math.round(value);
  if (!Number.isFinite(rounded)) return 0;
  const min = -Math.min(MAX_CELL_PX, Math.max(1, imageSpan - 1));
  const max = MAX_CELL_PX;
  return Math.min(max, Math.max(min, rounded));
}

function fitImageCamera(contentW: number, contentH: number, viewW: number, viewH: number): Camera {
  const usableW = Math.max(1, viewW - FIT_MARGIN * 2);
  const usableH = Math.max(1, viewH - FIT_MARGIN * 2);
  const zoom = clampZoom(Math.min(usableW / Math.max(1, contentW), usableH / Math.max(1, contentH)));
  return { zoom, x: (viewW - contentW * zoom) / 2, y: (viewH - contentH * zoom) / 2 };
}

function zoomPreviewAt(camera: Camera, point: { x: number; y: number }, factor: number): Camera {
  const zoom = clampZoom(camera.zoom * factor);
  const anchor = screenToWorld(camera, point);
  return { zoom, x: point.x - anchor.x * zoom, y: point.y - anchor.y * zoom };
}

export function MapGridModal({
  image,
  initialCellPx,
  initialOffsetX = 0,
  initialOffsetY = 0,
  subtitle,
  error,
  onReplaceImage,
  onApply,
  onCancel,
}: MapGridModalProps) {
  const imageSize = useMemo(() => ({ width: image.naturalWidth, height: image.naturalHeight }), [image]);
  const bounds = useMemo(() => cellPxBounds(imageSize), [imageSize]);
  const recommended = useMemo(() => recommendedCellSizes(imageSize), [imageSize]);

  const initialClamped = clampCellPx(initialCellPx, bounds);
  const [cellPx, setCellPx] = useState(initialClamped);
  const [inputText, setInputText] = useState(String(initialClamped));
  const [offsetX, setOffsetX] = useState(() => clampOffsetPx(initialOffsetX, imageSize.width));
  const [offsetY, setOffsetY] = useState(() => clampOffsetPx(initialOffsetY, imageSize.height));
  const [offsetXText, setOffsetXText] = useState(() => String(clampOffsetPx(initialOffsetX, imageSize.width)));
  const [offsetYText, setOffsetYText] = useState(() => String(clampOffsetPx(initialOffsetY, imageSize.height)));
  const [mode, setMode] = useState<GridMode>(() =>
    recommended.some((item) => item.cellPx === initialClamped) ? 'recommended' : 'free',
  );
  const [tone, setTone] = useState<GridTone>('light');
  const [zoomPercent, setZoomPercent] = useState(100);

  const dims = useMemo(
    () => gridDimensionsForImage(imageSize, cellPx, { x: offsetX, y: offsetY }),
    [imageSize, cellPx, offsetX, offsetY],
  );

  const viewportRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const cameraRef = useRef<Camera>({ x: 0, y: 0, zoom: 1 });
  const fittedRef = useRef(false);
  const dragRef = useRef<
    | { kind: 'pan'; pointerId: number; fromX: number; fromY: number; camera: Camera }
    | { kind: 'offset'; pointerId: number; fromX: number; fromY: number; startOffsetX: number; startOffsetY: number; zoom: number }
    | null
  >(null);
  const renderParamsRef = useRef({ image, imageSize, cellPx, offsetX, offsetY, dims, tone });
  useLayoutEffect(() => {
    renderParamsRef.current = { image, imageSize, cellPx, offsetX, offsetY, dims, tone };
  });

  const draw = useCallback(() => {
    const canvas = canvasRef.current;
    const viewport = viewportRef.current;
    if (!canvas || !viewport) return;
    const viewW = viewport.clientWidth;
    const viewH = viewport.clientHeight;
    if (viewW === 0 || viewH === 0) return;

    const dpr = window.devicePixelRatio || 1;
    const targetW = Math.round(viewW * dpr);
    const targetH = Math.round(viewH * dpr);
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const {
      image: img,
      imageSize: imgSize,
      cellPx: px,
      offsetX: ox,
      offsetY: oy,
      dims: gridDims,
      tone: gridTone,
    } = renderParamsRef.current;
    const mapPxW = gridDims.width * px;
    const mapPxH = gridDims.height * px;

    if (!fittedRef.current) {
      fittedRef.current = true;
      cameraRef.current = fitImageCamera(mapPxW, mapPxH, viewW, viewH);
      setZoomPercent(Math.round(cameraRef.current.zoom * 100));
    }

    const cam = cameraRef.current;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#16151a';
    ctx.fillRect(0, 0, viewW, viewH);

    ctx.save();
    ctx.translate(cam.x, cam.y);
    ctx.scale(cam.zoom, cam.zoom);

    // Piso do mapa completo (incluindo eventual borda parcial quando `cellPx` não divide exato).
    ctx.fillStyle = '#22212a';
    ctx.fillRect(0, 0, mapPxW, mapPxH);

    ctx.drawImage(img, ox, oy, imgSize.width, imgSize.height);

    // Escurece suavemente trechos da imagem fora dos limites do grid (ex.: borda recortada com offset negativo).
    if (ox < 0 || oy < 0 || ox + imgSize.width > mapPxW || oy + imgSize.height > mapPxH) {
      ctx.fillStyle = 'rgba(12, 11, 18, 0.58)';
      if (ox < 0) ctx.fillRect(ox, oy, -ox, imgSize.height);
      if (oy < 0) ctx.fillRect(Math.max(0, ox), oy, imgSize.width - Math.max(0, -ox), -oy);
      if (ox + imgSize.width > mapPxW) ctx.fillRect(mapPxW, Math.max(0, oy), ox + imgSize.width - mapPxW, imgSize.height);
      if (oy + imgSize.height > mapPxH) ctx.fillRect(Math.max(0, ox), mapPxH, Math.min(mapPxW, ox + imgSize.width) - Math.max(0, ox), oy + imgSize.height - mapPxH);
    }

    // Realce discreto da faixa extra quando a imagem não preenche toda a última célula ou há deslocamento positivo.
    if (!gridDims.exact || ox > 0 || oy > 0) {
      ctx.fillStyle = 'rgba(143, 124, 247, 0.16)';
      const imgRight = Math.min(mapPxW, ox + imgSize.width);
      const imgBottom = Math.min(mapPxH, oy + imgSize.height);
      if (ox > 0) ctx.fillRect(0, 0, Math.min(mapPxW, ox), mapPxH);
      if (oy > 0) ctx.fillRect(Math.max(0, ox), 0, mapPxW - Math.max(0, ox), Math.min(mapPxH, oy));
      if (mapPxW > imgRight) ctx.fillRect(Math.max(0, imgRight), Math.max(0, oy), mapPxW - Math.max(0, imgRight), mapPxH - Math.max(0, oy));
      if (mapPxH > imgBottom) ctx.fillRect(Math.max(0, ox), Math.max(0, imgBottom), Math.max(0, imgRight - Math.max(0, ox)), mapPxH - Math.max(0, imgBottom));
    }

    // Linhas do grid com espessura constante na tela.
    ctx.beginPath();
    for (let x = 0; x <= mapPxW; x += px) {
      ctx.moveTo(x, 0);
      ctx.lineTo(x, mapPxH);
    }
    for (let y = 0; y <= mapPxH; y += px) {
      ctx.moveTo(0, y);
      ctx.lineTo(mapPxW, y);
    }
    ctx.strokeStyle = TONE_STYLES[gridTone].stroke;
    ctx.lineWidth = 1 / cam.zoom;
    ctx.stroke();

    if (!gridDims.exact || ox !== 0 || oy !== 0) {
      ctx.save();
      ctx.setLineDash([6 / cam.zoom, 4 / cam.zoom]);
      ctx.strokeStyle = 'rgba(255, 209, 102, 0.85)';
      ctx.lineWidth = 1.5 / cam.zoom;
      ctx.strokeRect(ox, oy, imgSize.width, imgSize.height);
      ctx.restore();
    }

    // Borda externa do mapa.
    ctx.strokeStyle = 'rgba(143, 124, 247, 0.85)';
    ctx.lineWidth = 2 / cam.zoom;
    ctx.strokeRect(0, 0, mapPxW, mapPxH);
    ctx.restore();
  }, []);

  useEffect(() => {
    draw();
  }, [draw, cellPx, offsetX, offsetY, dims, tone]);

  useEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport) return;
    const observer = new ResizeObserver(() => {
      draw();
    });
    observer.observe(viewport);
    return () => {
      observer.disconnect();
    };
  }, [draw]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const onWheel = (event: WheelEvent): void => {
      event.preventDefault();
      const rect = canvas.getBoundingClientRect();
      const point = { x: event.clientX - rect.left, y: event.clientY - rect.top };
      cameraRef.current = zoomPreviewAt(cameraRef.current, point, Math.exp(-event.deltaY * ZOOM_SPEED));
      setZoomPercent(Math.round(cameraRef.current.zoom * 100));
      draw();
    };
    canvas.addEventListener('wheel', onWheel, { passive: false });
    return () => {
      canvas.removeEventListener('wheel', onWheel);
    };
  }, [draw]);

  const applyCellPx = (value: number): void => {
    const clamped = clampCellPx(value, bounds);
    setCellPx(clamped);
    setInputText(String(clamped));
  };

  const applyOffsetX = (value: number): void => {
    const clamped = clampOffsetPx(value, imageSize.width);
    setOffsetX(clamped);
    setOffsetXText(String(clamped));
  };

  const applyOffsetY = (value: number): void => {
    const clamped = clampOffsetPx(value, imageSize.height);
    setOffsetY(clamped);
    setOffsetYText(String(clamped));
  };

  const switchMode = (next: GridMode): void => {
    setMode(next);
    if (next === 'recommended' && recommended.length > 0 && !recommended.some((r) => r.cellPx === cellPx)) {
      const [first, ...rest] = recommended;
      if (first) {
        const nearest = rest.reduce(
          (best, current) => (Math.abs(current.cellPx - cellPx) < Math.abs(best.cellPx - cellPx) ? current : best),
          first,
        );
        applyCellPx(nearest.cellPx);
      }
    }
  };

  const fitView = (): void => {
    const viewport = viewportRef.current;
    if (!viewport) return;
    cameraRef.current = fitImageCamera(dims.width * cellPx, dims.height * cellPx, viewport.clientWidth, viewport.clientHeight);
    setZoomPercent(Math.round(cameraRef.current.zoom * 100));
    draw();
  };

  const zoomCenter = (factor: number): void => {
    const viewport = viewportRef.current;
    if (!viewport) return;
    const center = { x: viewport.clientWidth / 2, y: viewport.clientHeight / 2 };
    cameraRef.current = zoomPreviewAt(cameraRef.current, center, factor);
    setZoomPercent(Math.round(cameraRef.current.zoom * 100));
    draw();
  };

  const onPointerDown = (event: ReactPointerEvent<HTMLCanvasElement>): void => {
    if (event.button !== 0) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    if (event.shiftKey) {
      dragRef.current = {
        kind: 'offset',
        pointerId: event.pointerId,
        fromX: event.clientX,
        fromY: event.clientY,
        startOffsetX: offsetX,
        startOffsetY: offsetY,
        zoom: cameraRef.current.zoom,
      };
      return;
    }
    dragRef.current = {
      kind: 'pan',
      pointerId: event.pointerId,
      fromX: event.clientX,
      fromY: event.clientY,
      camera: cameraRef.current,
    };
  };

  const onPointerMove = (event: ReactPointerEvent<HTMLCanvasElement>): void => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    if (drag.kind === 'offset') {
      const dxPx = Math.round((event.clientX - drag.fromX) / drag.zoom);
      const dyPx = Math.round((event.clientY - drag.fromY) / drag.zoom);
      applyOffsetX(drag.startOffsetX + dxPx);
      applyOffsetY(drag.startOffsetY + dyPx);
      return;
    }
    cameraRef.current = {
      ...drag.camera,
      x: drag.camera.x + (event.clientX - drag.fromX),
      y: drag.camera.y + (event.clientY - drag.fromY),
    };
    draw();
  };

  const onPointerUp = (event: ReactPointerEvent<HTMLCanvasElement>): void => {
    if (dragRef.current?.pointerId !== event.pointerId) return;
    dragRef.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
  };

  return (
    <ModalDialog onClose={onCancel}>
      <header className="modal-header">
        <div>
          <ModalTitle>Ajustar grid do mapa</ModalTitle>
          <p className="hint">
            {subtitle ? `${subtitle} · ` : ''}Imagem: {imageSize.width} × {imageSize.height} px · Arraste para mover a vista, Shift+Arraste para deslocar a imagem e use a roda do mouse para dar zoom.
          </p>
        </div>
        <div className="row">
          {onReplaceImage && (
            <button type="button" className="secondary" onClick={onReplaceImage}>
              Trocar imagem…
            </button>
          )}
          <button type="button" className="secondary" onClick={onCancel}>
            Fechar
          </button>
        </div>
      </header>

      <div className="grid-modal-body">
        <div className="grid-preview-pane">
          <div ref={viewportRef} className="grid-preview-viewport">
            <canvas
              ref={canvasRef}
              className="grid-preview-canvas"
              onPointerDown={onPointerDown}
              onPointerMove={onPointerMove}
              onPointerUp={onPointerUp}
              onPointerCancel={onPointerUp}
            />
          </div>
          <Toolbar className="grid-preview-toolbar" aria-label="Prévia do grid">
            <div className="toolbar-group" role="group" aria-label="Zoom">
              <button
                type="button"
                className="secondary"
                aria-label="Diminuir zoom"
                onClick={() => {
                  zoomCenter(1 / 1.25);
                }}
              >
                −
              </button>
              <span className="zoom-readout">{zoomPercent}%</span>
              <button
                type="button"
                className="secondary"
                aria-label="Aumentar zoom"
                onClick={() => {
                  zoomCenter(1.25);
                }}
              >
                +
              </button>
              <button type="button" className="secondary" onClick={fitView}>
                Ajustar à tela
              </button>
            </div>
            <div className="toolbar-group" role="group" aria-label="Contraste do grid">
              <span className="hint">Linhas:</span>
              {(Object.keys(TONE_STYLES) as GridTone[]).map((key) => (
                <button
                  key={key}
                  type="button"
                  aria-pressed={tone === key}
                  className={tone === key ? 'pill active' : 'pill'}
                  onClick={() => {
                    setTone(key);
                  }}
                >
                  {TONE_STYLES[key].label}
                </button>
              ))}
            </div>
          </Toolbar>
        </div>

        <aside className="grid-controls-pane">
          <ModeTabs
            label="Modo de seleção do grid"
            className="segmented"
            value={mode}
            onChange={switchMode}
            options={[
              { value: 'recommended', label: `Recomendados (${recommended.length})` },
              { value: 'free', label: 'Seleção livre' },
            ]}
          >
            {mode === 'recommended' ? (
              recommended.length > 0 ? (
                <ListBox
                  className="recommended-list"
                  aria-label="Tamanhos recomendados em pixels"
                  selectionMode="single"
                  selectionBehavior="replace"
                  disallowEmptySelection
                  selectedKeys={[cellPx]}
                  onSelectionChange={keys => {
                    const [next] = keys;
                    if (typeof next === 'number') applyCellPx(next);
                  }}
                >
                  {recommended.map(option => (
                    <ListBoxItem
                      key={option.cellPx}
                      id={option.cellPx}
                      textValue={`${option.cellPx} px`}
                      className="recommended-item"
                    >
                      <strong>{option.cellPx} px</strong>
                      <span className="hint">{option.width} × {option.height} células</span>
                    </ListBoxItem>
                  ))}
                </ListBox>
              ) : (
                <p className="hint">
                  Esta imagem ({imageSize.width} × {imageSize.height} px) não tem divisores exatos em comum dentro do limite de células. Use a{' '}
                  <button
                    type="button"
                    className="link"
                    onClick={() => {
                      switchMode('free');
                    }}
                  >
                    seleção livre
                  </button>
                  .
                </p>
              )
            ) : (
              <div className="stack free-controls">
                <div>
                  <label htmlFor="grid-cell-px">Tamanho da célula (px)</label>
                  <div className="stepper-row">
                    <button
                      type="button"
                      className="secondary"
                      aria-label="Diminuir 1 pixel"
                      disabled={cellPx <= bounds.min}
                      onClick={() => {
                        applyCellPx(cellPx - 1);
                      }}
                    >
                      −
                    </button>
                    <input
                      id="grid-cell-px"
                      type="number"
                      min={bounds.min}
                      max={bounds.max}
                      step={1}
                      value={inputText}
                      onChange={(event) => {
                        const raw = event.target.value;
                        setInputText(raw);
                        const parsed = Number(raw);
                        if (Number.isInteger(parsed) && parsed >= bounds.min && parsed <= bounds.max) setCellPx(parsed);
                      }}
                      onBlur={() => {
                        const parsed = Number(inputText);
                        applyCellPx(Number.isFinite(parsed) && inputText.trim() !== '' ? parsed : cellPx);
                      }}
                    />
                    <button
                      type="button"
                      className="secondary"
                      aria-label="Aumentar 1 pixel"
                      disabled={cellPx >= bounds.max}
                      onClick={() => {
                        applyCellPx(cellPx + 1);
                      }}
                    >
                      +
                    </button>
                  </div>
                </div>
                <input
                  type="range"
                  aria-label="Ajustar tamanho da célula em pixels"
                  min={bounds.min}
                  max={bounds.max}
                  step={1}
                  value={cellPx}
                  onChange={(event) => {
                    applyCellPx(Number(event.target.value));
                  }}
                />
                <div className="range-bounds hint">
                  <span>{bounds.min} px</span>
                  <span>{bounds.max} px</span>
                </div>
              </div>
            )}
          </ModeTabs>

          <div className="stack grid-offset-controls">
            <div className="row" style={{ justifyContent: 'space-between', alignItems: 'center' }}>
              <span className="hint">Deslocamento da imagem (px)</span>
              {(offsetX !== 0 || offsetY !== 0) && (
                <button
                  type="button"
                  className="link"
                  onClick={() => {
                    applyOffsetX(0);
                    applyOffsetY(0);
                  }}
                >
                  Zerar
                </button>
              )}
            </div>
            <div className="row">
              <div style={{ flex: 1 }}>
                <label htmlFor="grid-offset-x">X (px)</label>
                <div className="stepper-row">
                  <button
                    type="button"
                    className="secondary"
                    aria-label="Deslocar imagem 1 pixel para a esquerda"
                    onClick={() => {
                      applyOffsetX(offsetX - 1);
                    }}
                  >
                    −
                  </button>
                  <input
                    id="grid-offset-x"
                    type="number"
                    step={1}
                    value={offsetXText}
                    onChange={(event) => {
                      const raw = event.target.value;
                      setOffsetXText(raw);
                      const parsed = Number(raw);
                      if (Number.isInteger(parsed)) setOffsetX(clampOffsetPx(parsed, imageSize.width));
                    }}
                    onBlur={() => {
                      const parsed = Number(offsetXText);
                      applyOffsetX(Number.isFinite(parsed) && offsetXText.trim() !== '' ? parsed : offsetX);
                    }}
                  />
                  <button
                    type="button"
                    className="secondary"
                    aria-label="Deslocar imagem 1 pixel para a direita"
                    onClick={() => {
                      applyOffsetX(offsetX + 1);
                    }}
                  >
                    +
                  </button>
                </div>
              </div>
              <div style={{ flex: 1 }}>
                <label htmlFor="grid-offset-y">Y (px)</label>
                <div className="stepper-row">
                  <button
                    type="button"
                    className="secondary"
                    aria-label="Deslocar imagem 1 pixel para cima"
                    onClick={() => {
                      applyOffsetY(offsetY - 1);
                    }}
                  >
                    −
                  </button>
                  <input
                    id="grid-offset-y"
                    type="number"
                    step={1}
                    value={offsetYText}
                    onChange={(event) => {
                      const raw = event.target.value;
                      setOffsetYText(raw);
                      const parsed = Number(raw);
                      if (Number.isInteger(parsed)) setOffsetY(clampOffsetPx(parsed, imageSize.height));
                    }}
                    onBlur={() => {
                      const parsed = Number(offsetYText);
                      applyOffsetY(Number.isFinite(parsed) && offsetYText.trim() !== '' ? parsed : offsetY);
                    }}
                  />
                  <button
                    type="button"
                    className="secondary"
                    aria-label="Deslocar imagem 1 pixel para baixo"
                    onClick={() => {
                      applyOffsetY(offsetY + 1);
                    }}
                  >
                    +
                  </button>
                </div>
              </div>
            </div>
          </div>

          <dl className="grid-summary">
            <div>
              <dt>Célula</dt>
              <dd>{cellPx} × {cellPx} px</dd>
            </div>
            {(offsetX !== 0 || offsetY !== 0) && (
              <div>
                <dt>Deslocamento</dt>
                <dd>{offsetX} px, {offsetY} px</dd>
              </div>
            )}
            <div>
              <dt>Mapa resultante</dt>
              <dd>
                {dims.width} × {dims.height} células
              </dd>
            </div>
            <div>
              <dt>Alinhamento</dt>
              <dd className={dims.exact ? 'status-exact' : 'notice'}>
                {dims.exact
                  ? 'Divisão exata'
                  : `Sobra parcial (${dims.remainderX} px × ${dims.remainderY} px) — sem distorção`}
              </dd>
            </div>
          </dl>
        </aside>
      </div>

      <footer className="modal-footer">
        {error && (
          <p className="error" role="alert" style={{ margin: '0 auto 0 0' }}>
            {error}
          </p>
        )}
        <button type="button" className="secondary" onClick={onCancel}>
          Cancelar
        </button>
        <button
          type="button"
          onClick={() => {
            onApply({ cellPx, gridOffsetX: offsetX, gridOffsetY: offsetY });
          }}
        >
          Aplicar grid
        </button>
      </footer>
    </ModalDialog>
  );
}
