import { type CSSProperties, type ReactNode, useState, useSyncExternalStore } from 'react';

const panels = {
  drawer: { label: 'Largura das ferramentas', id: 'table-panel', min: 284, max: 460, initial: 304, direction: 1 },
  feed: { label: 'Largura da conversa', id: 'table-feed', min: 308, max: 540, initial: 342, direction: -1 },
};
type Side = keyof typeof panels;

function subscribe(onResize: () => void) {
  window.addEventListener('resize', onResize);
  return () => { window.removeEventListener('resize', onResize); };
}

function preferred(side: Side) {
  try {
    const value = Number(localStorage.getItem(`vtt:width:${side}`));
    if (value >= panels[side].min && value <= panels[side].max) return value;
  } catch { /* Perfil sem armazenamento local. */ }
  return panels[side].initial;
}

// Só a moldura muda durante o arraste. A árvore da mesa é recebida por children.
export function TableFrame({ withRail, drawer, feed, children }: { withRail: boolean; drawer: boolean; feed: boolean; children: ReactNode }) {
  const railWidth = withRail ? 76 : 0;
  const viewport = useSyncExternalStore(subscribe, () => window.innerWidth);
  const [sizes, setSizes] = useState(() => ({ drawer: preferred('drawer'), feed: preferred('feed') }));
  const max = (side: Side) => Math.max(panels[side].min, Math.min(panels[side].max, Math.floor(viewport * (side === 'drawer' ? 0.24 : 0.26))));
  const width = (side: Side) => Math.min(max(side), sizes[side]);

  function divider(side: Side) {
    const { id, direction, min, label, initial } = panels[side];
    function resize(value: number, save: boolean) {
      const next = Math.max(min, Math.min(max(side), Math.round(value)));
      setSizes((previous) => ({ ...previous, [side]: next }));
      if (save) {
        try { localStorage.setItem(`vtt:width:${side}`, String(next)); } catch { /* Só nesta sessão. */ }
      }
    }
    const position = (x: number) => side === 'drawer' ? x - railWidth : viewport - x;
    return (
      <div className={`divider divider-${side}`} role="separator" tabIndex={0} aria-label={label}
        aria-orientation="vertical" aria-controls={id} aria-valuenow={width(side)} aria-valuemin={min} aria-valuemax={max(side)}
        title={`${label} · Arraste ou use as setas. Clique duas vezes para restaurar.`}
        onPointerDown={(event) => { if (event.button === 0) event.currentTarget.setPointerCapture(event.pointerId); }}
        onPointerMove={(event) => {
          if (event.currentTarget.hasPointerCapture(event.pointerId)) resize(position(event.clientX), false);
        }}
        onPointerUp={(event) => {
          if (event.currentTarget.hasPointerCapture(event.pointerId)) resize(position(event.clientX), true);
        }}
        onDoubleClick={() => { resize(initial, true); }}
        onKeyDown={(event) => {
          if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
            event.preventDefault();
            resize(width(side) + (event.key === 'ArrowRight' ? 16 : -16) * direction, true);
          } else if (event.key === 'Home' || event.key === 'End') {
            event.preventDefault();
            resize(event.key === 'Home' ? min : max(side), true);
          }
        }}
      />
    );
  }

  return (
    <div className="table" style={{ '--rail': `${railWidth}px`, '--drawer': `${drawer ? width('drawer') : 0}px`, '--activity': `${feed ? width('feed') : 0}px` } as CSSProperties}>
      {children}
      {viewport > 1200 && drawer && divider('drawer')}
      {viewport > 1200 && feed && divider('feed')}
    </div>
  );
}
