import { type SyntheticEvent, useEffect, useRef, useState } from 'react';
import type { TableView } from '../../../shared/ipc';
import { sendIntent } from '../store/table';
import type { MapStageHandle } from '../canvas/MapStage';
import { clearActiveMapDrag, dropTokenOnMap, startMapDrag } from './map-drag';
import { SidebarSection } from './SidebarSection';

/**
 * Personagens da campanha na barra lateral: os seus primeiros, depois os dos
 * outros. Criar um personagem é um `Intent` ao Host; o mestre pode criar para
 * qualquer jogador que já entrou na mesa.
 */

export function Characters({ view, stage, onOpen }: { view: TableView; stage: MapStageHandle | null; onOpen: (characterId: string) => void }) {
  const { playerId, role } = view.info;
  const isGm = role === 'gm';
  const map = isGm && view.state.activeMapId ? view.state.maps[view.state.activeMapId] : undefined;
  const canDragToMap = !!map;
  const [query, setQuery] = useState('');
  const [adding, setAdding] = useState(false);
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

  const characters = Object.values(view.state.characters).sort(
    (a, b) => Number(b.ownerId === playerId) - Number(a.ownerId === playerId) || a.name.localeCompare(b.name, 'pt-BR'),
  );
  const term = query.trim().toLocaleLowerCase('pt-BR');
  const filtered = characters.filter((c) => [c.name, view.state.players[c.ownerId]?.displayName]
    .some((value) => value?.toLocaleLowerCase('pt-BR').includes(term)));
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
    awaiting.current = { known, name: trimmed, ownerId };
    setName('');
  };

  return (
    <SidebarSection
      id="characters"
      title="Personagens"
      ariaLabel="Personagens"
      className="panel characters"
      badge={characters.length > 0 ? <span className="tag">{characters.length}</span> : undefined}
      defaultOpen
    >
      {characters.length === 0 ? (
        <p className="hint">Crie o primeiro personagem para abrir a ficha.</p>
      ) : (
        <>
          <input type="search" aria-label="Buscar por personagem ou jogador" placeholder="Personagem ou jogador" value={query} onChange={(e) => { setQuery(e.target.value); }} />
          {filtered.length === 0 && <p className="hint">Nenhum personagem encontrado.</p>}
          <ul className="roster">
            {filtered.map((c) => (
              <li
                key={c.id}
                className={canDragToMap ? 'character-row draggable-to-map' : 'character-row'}
                draggable={canDragToMap}
                title={canDragToMap ? 'Arraste para o mapa para colocar o token' : undefined}
                onDragStart={
                  canDragToMap
                    ? (e) => {
                        startMapDrag(e.dataTransfer, { kind: 'character', characterId: c.id, label: c.name });
                      }
                    : undefined
                }
                onDragEnd={canDragToMap ? clearActiveMapDrag : undefined}
              >
                <button type="button" className="actor-button" aria-label={c.name} onClick={() => { onOpen(c.id); }}>
                  {c.portrait ? <img src={`vtt-asset://${c.portrait}`} alt="" draggable={false} /> : (
                    <span className="actor-initial">{Array.from(c.name)[0]?.toLocaleUpperCase('pt-BR')}</span>
                  )}
                  <span>
                    <strong>{c.name}</strong>
                    <small>{c.ownerId === playerId ? 'Você' : view.state.players[c.ownerId]?.displayName ?? 'Sem jogador'}
                      {c.baseScores === null && ' · Rascunho'}
                      {placed.has(c.id) && ' · No mapa'}
                    </small>
                  </span>
                </button>
                {map && (
                  <button type="button" className="place-actor" disabled={!stage || placing !== null}
                    title={placed.has(c.id) ? 'Colocar outro token no centro do mapa' : 'Colocar no centro do mapa'}
                    aria-label={`Colocar token de ${c.name}`}
                    onClick={() => {
                      if (!stage) return;
                      setPlacing(c.id);
                      void dropTokenOnMap({ kind: 'character', characterId: c.id, label: c.name }, stage.viewCenter(), map, view.state)
                        .then((message) => { setError(message); setPlacing(null); });
                    }}>
                    <i className="fa-solid fa-map-pin" aria-hidden />
                  </button>
                )}
              </li>
            ))}
          </ul>
        </>
      )}
      {error && <p className="error" role="alert">{error}</p>}
      {characters.length > 0 && (
        <button type="button" className="secondary toggle-actor" aria-expanded={adding} onClick={() => { setAdding(!adding); }}>
          <i className={adding ? 'fa-solid fa-xmark' : 'fa-solid fa-plus'} aria-hidden /> {adding ? 'Cancelar' : 'Novo personagem'}
        </button>
      )}
      {(characters.length === 0 || adding) && <form className="stack" onSubmit={(e) => void create(e)}>
        <label>
          Novo personagem
          <input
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
