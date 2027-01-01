import { CampaignGrantButton } from './CompendiumSheetDrop';
import { WORLD_UNITS_PER_CELL } from '../../../shared/protocol';
import { canReadSheet, canUseSheet } from '../../../shared/sheet-access';
import { canOpenFullNpc } from './tidy-actor-access';
import { CampaignPreview, DocumentDetails, entryOwner, SheetSettings, type DirectoryEntry } from './CampaignSheets';
import { Icon } from './Icon';
import { Fragment, type ReactNode, type SyntheticEvent, useEffect, useRef, useState } from 'react';
import type { TableView } from '../../../shared/ipc';
import { sendIntent } from '../store/table';
import type { MapStageHandle } from '../canvas/MapStage';
import { clearActiveMapDrag, dropTokenOnMap, startMapDrag, type MapDragPayload } from './map-drag';
import { SidebarSection } from './SidebarSection';

export function Characters({ view, stage, onOpen, onOpenNpc }: {
  view: TableView; stage: MapStageHandle | null; onOpen: (id: string) => void;
  onOpenNpc: (id: string) => void;
}) {
  const [folder, setFolder] = useState('');
  const [panel, setPanel] = useState<{ id: string; mode: 'access' | 'notes' } | null>(null);
  const panelTrigger = useRef<HTMLButtonElement | null>(null);
  const closePanel = () => {
    setPanel(null);
    panelTrigger.current?.focus({ preventScroll: true });
  };
  const [preview, setPreview] = useState<string | null>(null);
  const { playerId, role } = view.info;
  const isGm = role === 'gm';
  const map = isGm && view.state.activeMapId ? view.state.maps[view.state.activeMapId] : undefined;

  const [query, setQuery] = useState('');
  const nameInput = useRef<HTMLInputElement>(null);
  const [adding, setAdding] = useState(false);
  useEffect(() => { if (adding) nameInput.current?.focus(); }, [adding]);
  const [placing, setPlacing] = useState<string | null>(null);
  const placed = new Set(Object.values(view.state.tokens).filter((token) => token.mapId === view.state.activeMapId).map((token) => token.characterId));
  const [name, setName] = useState('');
  const [ownerId, setOwnerId] = useState(playerId);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  /** Personagem pedido ao Host (que gera o id): é o novo com esse nome e dono, fora dos ids que já existiam. */
  const awaiting = useRef<{ known: Set<string>; name: string; ownerId: string } | null>(null);

  useEffect(() => {
    const wanted = awaiting.current;
    if (!wanted) return;
    const created = Object.values(view.state.characters).find((c) => !wanted.known.has(c.id) && c.name === wanted.name && c.ownerId === wanted.ownerId);
    if (!created) return;
    awaiting.current = null;
    onOpen(created.id);
  });

  const characters = Object.values(view.state.characters);
  const entries: DirectoryEntry[] = [
    ...characters.filter(c => isGm || canReadSheet(c, playerId)).map(sheet => ({ type: 'character' as const, sheet })),
    ...Object.values(view.state.tokens).filter(t => !t.characterId && !t.summon && canOpenFullNpc(view, t))
      .map(sheet => ({ type: 'npc' as const, sheet, stored: false })),
    ...Object.values(view.state.storedNpcs ?? {}).map(sheet => ({ type: 'npc' as const, sheet, stored: true })),
    ...Object.values(view.state.campaignSheets ?? {}).map(sheet => ({ type: 'document' as const, sheet })),
  ];
  const hasDirectory = entries.length > 0 || characters.length > 0;
  const folders = [...new Set(entries.flatMap(e => e.sheet.folder ? [e.sheet.folder] : []))].sort((a, b) => a.localeCompare(b, 'pt-BR'));
  const selectedFolder = folders.includes(folder) ? folder : '';
  const previewEntry = entries.find(e => e.sheet.id === preview);
  const term = query.trim().toLocaleLowerCase('pt-BR');
  const filtered = entries.filter(e => (!selectedFolder || e.sheet.folder === selectedFolder) &&
    [e.sheet.name, e.sheet.folder, view.state.players[entryOwner(e, view)]?.displayName,
      e.type === 'npc' && !e.stored ? view.state.maps[e.sheet.mapId]?.name : undefined]
      .some(value => value?.toLocaleLowerCase('pt-BR').includes(term)))
    .sort((a, b) => Number(entryOwner(b, view) === playerId) - Number(entryOwner(a, view) === playerId)
      || a.sheet.name.localeCompare(b.sheet.name, 'pt-BR'));
  const players = Object.entries(view.state.players).sort(([, a], [, b]) => a.displayName.localeCompare(b.displayName, 'pt-BR'));

  const create = async (event: SyntheticEvent): Promise<void> => {
    event.preventDefault();
    const trimmed = name.trim();
    if (trimmed === '') return;
    setBusy(true);
    const known = new Set(Object.keys(view.state.characters));
    const refused = await sendIntent({ kind: 'character.create', data: { name: trimmed, ...(ownerId !== playerId ? { ownerId } : {}) } });
    setBusy(false);
    setError(refused);
    if (refused) return;
    setAdding(false);
    setQuery('');
    setFolder('');
    awaiting.current = { known, name: trimmed, ownerId };
    setName('');
  };

  return (
    <SidebarSection
      id="characters"
      title="Personagens"
      className="panel characters"
      badge={<span className="tag">{entries.length}</span>}
      defaultOpen
    >
      <div className="directory-search">
        <input type="search" aria-label="Buscar por personagem ou jogador" placeholder="Ficha, jogador ou cena" value={query} onChange={e => { setQuery(e.target.value); }} />
        {hasDirectory && <button type="button" aria-expanded={adding} aria-label={adding ? 'Cancelar' : 'Novo personagem'}
          title={adding ? 'Cancelar' : 'Novo personagem'} onClick={() => { setAdding(!adding); }}>
          <Icon name={adding ? 'xmark' : 'plus'} />
        </button>}
      </div>
      {!adding && folders.length > 0 && (
        <select className="sheet-folder-filter" aria-label="Filtrar por pasta" value={selectedFolder}
          onChange={e => { setFolder(e.target.value); }}>
          <option value="">Todas as pastas</option>
          {folders.map(f => <option key={f}>{f}</option>)}
        </select>
      )}
      {!adding && term && !filtered.length && <p className="hint" role="status">Nenhuma ficha encontrada.</p>}
      {!adding && !term && !entries.length && hasDirectory && <p className="hint">Nenhuma ficha disponível. Use + para criar um personagem.</p>}
      {!adding && <DirectorySections entries={filtered} selectedFolder={selectedFolder} renderRow={entry => {
          const { type, sheet } = entry;
          const { id, name: label } = sheet;
          const owner = entryOwner(entry, view);
          const image = type === 'character' ? sheet.portrait : type === 'npc' ? sheet.npcPortrait ?? sheet.image : sheet.image;
          const editable = isGm || (type === 'npc' ? sheet.ownerIds.includes(playerId) : canUseSheet(sheet, playerId));
          const scene = type === 'npc' ? entry.stored ? 'Guardado' : view.state.maps[sheet.mapId]?.name : undefined;
          const cell = type === 'npc' && !entry.stored ? [sheet.position.x, sheet.position.y]
            .map(value => Math.floor(value / WORLD_UNITS_PER_CELL) + 1).join(', ') : undefined;
          const meta = [
            editable ? owner === playerId ? 'Você' : isGm ? view.state.players[owner]?.displayName : 'Pode editar' : 'Só leitura',
            cell && '(' + cell + ')', scene, type === 'character' && sheet.baseScores === null && 'Rascunho',
            type === 'character' && placed.has(id) && 'No mapa',
          ].filter(Boolean).join(' · ');
          const drag: MapDragPayload | null = !map ? null
            : type === 'character' ? { kind: 'character', characterId: id, label }
            : type === 'npc' && (entry.stored || sheet.mapId === map.id) ? { kind: 'npc', tokenId: id, label }
            : null;
          const canPlace = drag && (type === 'character' || (type === 'npc' && entry.stored));
          const expanded = panel?.id === id;
          const toggle = (mode: 'access' | 'notes', trigger: HTMLButtonElement) => {
            panelTrigger.current = trigger;
            setPanel(expanded && panel.mode === mode ? null : { id, mode });
          };
          const open = () => {
            if (type === 'character') onOpen(id);
            else if (type === 'npc') onOpenNpc(id);
            else setPreview(id);
          };
          const identity = <>
            {image ? <img src={`vtt-asset://${image}`} alt="" draggable={false} /> : (
              <span className="actor-initial">{Array.from(label)[0]?.toLocaleUpperCase('pt-BR')}</span>
            )}
            <span><strong>{label}</strong><small title={meta}>{meta}</small></span>
          </>;
          const place = async () => {
            if (!stage || !map || !drag) return;
            setPlacing(id);
            const message = await dropTokenOnMap(drag, stage.viewCenter(), map, view.state);
            setError(message);
            setPlacing(null);
          };
          return <Fragment key={id}>
            <li className="character-row">
              {isGm && type === 'document' ? <CampaignGrantButton sheet={sheet} open={open}>{identity}</CampaignGrantButton> :
              <button type="button" className={drag ? 'actor-button draggable-to-map' : 'actor-button'} aria-label={label} onClick={open}
                draggable={!!drag} title={drag ? canPlace ? 'Arraste para colocar no mapa' : 'Arraste para mover no mapa' : undefined}
                onDragStart={drag ? e => { startMapDrag(e.dataTransfer, drag); } : undefined}
                onDragEnd={drag ? clearActiveMapDrag : undefined}>
                {identity}
              </button>}
              {canPlace && <button type="button" className="place-actor" disabled={!stage || placing !== null}
                title={placed.has(id) ? 'Colocar outro token no centro do mapa' : 'Colocar no centro do mapa'}
                aria-label={'Colocar token de ' + label} onClick={() => void place()}><Icon name="map-pin" /></button>}
              {type === 'document' && <button type="button" className="place-actor" aria-expanded={expanded && panel.mode === 'notes'} aria-label={'Anotações de ' + label}
                title="Nome e anotações" onClick={event => { toggle('notes', event.currentTarget); }}><Icon name="feather-pointed" /></button>}
              {isGm && <button type="button" className="place-actor" aria-label={'Organizar e compartilhar ' + label}
                aria-expanded={expanded && panel.mode === 'access'} title="Pasta, dono e permissões" onClick={event => { toggle('access', event.currentTarget); }}><Icon name="gear" /></button>}
            </li>
            {expanded && <li className="sheet-options" onKeyDown={event => {
              if (event.key === 'Escape' && !event.defaultPrevented) {
                event.stopPropagation();
                closePanel();
              }
            }}>
              {panel.mode === 'access' && isGm && <SheetSettings view={view} entry={entry} folders={folders} close={closePanel} />}
              {panel.mode === 'notes' && type === 'document' && <DocumentDetails view={view} sheet={sheet} close={closePanel} />}
            </li>}
          </Fragment>;
      }} />}
      {previewEntry?.type === 'document' && <CampaignPreview entry={previewEntry} view={view} close={() => { setPreview(null); }} />}
      {error && <p className="error" role="alert">{error}</p>}
      {(!hasDirectory || adding) && <form className="stack new-character" onSubmit={(e) => void create(e)}>
        <label>
          Novo personagem
          <input
            ref={nameInput}
            value={name}
            maxLength={100}
            placeholder="Nome"
            onChange={(e) => {
              setName(e.target.value);
              setError(null);
            }}
          />
        </label>
        {isGm && (
          <label>
            Jogador
            <select
              value={ownerId}
              onChange={(e) => {
                setOwnerId(e.target.value);
              }}
            >
              {players.map(([id, p]) => (
                <option key={id} value={id}>
                  {p.displayName}
                  {id === playerId ? ' (você)' : ''}
                </option>
              ))}
            </select>
          </label>
        )}
        <button type="submit" disabled={busy || name.trim() === ''}>
          {busy ? 'Criando…' : 'Criar personagem'}
        </button>
      </form>}
    </SidebarSection>
  );
}

function DirectorySections({ entries, selectedFolder, renderRow }: {
  entries: DirectoryEntry[];
  selectedFolder: string;
  renderRow: (entry: DirectoryEntry) => ReactNode;
}) {
  const sections = [
    ['character', 'PJs'], ['npc', 'NPCs'], ['item', 'Itens'], ['spell', 'Magias'],
  ] as const;
  return sections.map(([kind, title]) => {
    const rows = entries.filter(entry => (entry.type === 'document' ? entry.sheet.source.kind : entry.type) === kind);
    if (!rows.length) return null;
    const groups = new Map<string, DirectoryEntry[]>();
    for (const entry of rows) {
      const key = selectedFolder ? '' : entry.sheet.folder ?? '';
      const group = groups.get(key);
      if (group) group.push(entry);
      else groups.set(key, [entry]);
    }
    return <details key={kind} className="sheet-section" open>
      <summary>{title} <span className="tag">{rows.length}</span></summary>
      {[...groups].sort(([a], [b]) => a.localeCompare(b, 'pt-BR')).map(([key, members]) => {
        const list = <ul className="roster">{members.map(renderRow)}</ul>;
        return key ? <details className="sheet-folder" key={key} open>
          <summary><Icon name="folder" /> {key} <span className="tag">{members.length}</span></summary>
          {list}
        </details> : <Fragment key={key}>{list}</Fragment>;
      })}
    </details>;
  });
}
