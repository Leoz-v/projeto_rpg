import { type ReactNode, useLayoutEffect, useRef } from 'react';
import { Toolbar } from 'react-aria-components';
import { Icon } from './Icon';

const tools = {
  sheets: ['Fichas', 'address-book'],
  maps: ['Mapas', 'map'],
  tokens: ['Tokens', 'chess-pawn'],
  encounters: ['Encontros', 'shield-halved'],
  journey: ['Jornada', 'compass'],
  catalog: ['Compêndio', 'book-open'],
  options: ['Opções', 'gear'],
  session: ['Sessão', 'users'],
} as const;

export type TableTool = keyof typeof tools;
const gmTools: TableTool[] = ['sheets', 'maps', 'tokens', 'encounters', 'journey', 'catalog', 'options', 'session'];
const playerTools: TableTool[] = ['sheets', 'catalog', 'options', 'session'];

interface ToolProps {
  tool: TableTool | null;
  onChange: (next: TableTool | null) => void;
}

export function TableTools({ gm, online, tool, onChange }: ToolProps & { gm: boolean; online: number }) {
  return (
    <nav className={gm ? 'table-tools gm-tools' : 'table-tools'} aria-label="Ferramentas da mesa">
      <Toolbar aria-label="Painéis da mesa" className="tool-buttons">
        {(gm ? gmTools : playerTools).map((key) => {
          const [name, icon] = tools[key];
          const active = tool === key;
          return (
            <button key={key} id={`tool-${key}`} type="button" aria-label={name}
              title={active ? `Recolher ${name}` : name} aria-pressed={active} aria-controls="table-panel"
              aria-describedby={key === 'session' ? 'player-count' : undefined}
              onClick={() => { onChange(active ? null : key); }}>
              <Icon name={icon} />
              <span className="tool-name">{name}</span>
              {key === 'session' && <span id="player-count" className="online-count">{online} online</span>}
            </button>
          );
        })}
      </Toolbar>
    </nav>
  );
}

/** Uma posição por ferramenta. Os painéis continuam montados para guardar os formulários. */
export function ToolDrawer({ tool, onChange, children }: ToolProps & { children: ReactNode }) {
  const body = useRef<HTMLDivElement>(null);
  const positions = useRef<Partial<Record<TableTool, number>>>({});
  useLayoutEffect(() => {
    if (tool && body.current) body.current.scrollTop = positions.current[tool] ?? 0;
  }, [tool]);

  function close() {
    onChange(null);
    if (tool) document.getElementById(`tool-${tool}`)?.focus();
  }

  return (
    <aside className="tool-drawer" id="table-panel" aria-label={tool ? tools[tool][0] : undefined}
      hidden={!tool} onKeyDown={(event) => {
        if (event.key !== 'Escape' || event.defaultPrevented || event.nativeEvent.isComposing) return;
        if (!(event.target instanceof HTMLElement) || !event.currentTarget.contains(event.target)) return;
        if (event.target.closest('input, textarea, select, [contenteditable], [role="dialog"]')) return;
        event.preventDefault();
        close();
      }}>
      <div className="panel-title">
        {tool && <h2>{tools[tool][0]}</h2>}
        <button type="button" aria-label="Recolher painel" title="Recolher painel (Esc)" onClick={close}>
          <Icon name="angles-left" />
        </button>
      </div>
      <div className="tool-content" ref={body} onScroll={(event) => {
        if (tool) positions.current[tool] = event.currentTarget.scrollTop;
      }}>
        {children}
      </div>
    </aside>
  );
}
