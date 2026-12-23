import { Icon } from './Icon';
import { type ChangeEvent, type SyntheticEvent, useEffect, useRef, useState } from 'react';
import type { Size } from 'rules-engine/schemas';
import type { ImportedAsset, MonsterSummary, TableView } from '../../../shared/ipc';
import { type GameMap, MAX_VISION_FEET, MIN_VISION_FEET, type Token } from '../../../shared/protocol';
import type { MapStageHandle } from '../canvas/MapStage';
import type { FogTool } from '../canvas/fog-render';
import { placeToken, tokenSide } from '../canvas/geometry';
import { defaultCellPx, gridDimensionsForImage } from '../canvas/map-grid';
import { parseMapDocument } from '../canvas3d/map/mapDocument';
import { sendIntent } from '../store/table';
import { isTokenDead, tokenHealth } from '../canvas/health';
import { MonsterActions } from './MonsterActions';
import { TokenForm, TokenShift } from './Forms';
import { Multiattack } from './Multiattack';
import { TokenConcentration } from './Concentration';
import { TokenEffects } from './TokenEffects';
import { tokenConditions } from '../canvas/conditions';
import { combatantOptions } from '../canvas/conditions';
import { ConditionsControl } from './Conditions';
import { FogPanel } from './FogPanel';
import { HitPointsControl, HitPointsSummary } from './HitPoints';
import { MapCard } from './MapCard';
import { PartyTransferDialog } from './PartyTransferDialog';
import { MapGridModal } from './MapGridModal';
import type { TableTool } from './TableTools';
import type { MapViewerMode } from './MapView';
import { clearActiveMapDrag, type MapDragPayload, startMapDrag } from './map-drag';
import { countTokensByMap } from './map-preview';
import { DawnPanel } from './ItemCharges';
import { RestPanel } from './Rest';
import { SaveEffectForm } from './SaveEffect';
import { SidebarSection } from './SidebarSection';
import { TrapPanel } from './Traps';
import { HazardPanel } from './Hazards';
import { AfflictionPanel } from './Afflictions';
import { EncounterPanel } from './Encounters';
import { RollTables } from './roll-tables/RollTables';
import { EncounterComposer } from './roll-tables/EncounterComposer';
import { TreasureComposer } from './roll-tables/TreasureComposer';
import { TreasurePanel } from './roll-tables/TreasurePanel';
import { TravelPanel } from './Travel';
import { crLabel } from './sheet-labels';
import { nextTokenName } from '../../../shared/token-name';

/** Painel do mestre: mapas (criar e mostrar) e tokens (colocar e remover). Tudo vira `Intent`. */

const SIZES: readonly { value: Size; label: string }[] = [
  { value: 'tiny', label: 'Miúdo' },
  { value: 'small', label: 'Pequeno' },
  { value: 'medium', label: 'Médio' },
  { value: 'large', label: 'Grande' },
  { value: 'huge', label: 'Enorme' },
  { value: 'gargantuan', label: 'Imenso' },
];
const sizeLabel = (size: Size): string => SIZES.find((s) => s.value === size)?.label ?? size;

/** Abre o seletor de imagens; devolve a imagem, `null` se cancelou, ou a mensagem de erro. */
async function chooseImage(): Promise<ImportedAsset | null | string> {
  const result = await window.vtt.importAsset();
  return result.ok ? result.value : result.error.message;
}

function ImagePicker({ value, onChange, onError }: { value: ImportedAsset | null; onChange: (a: ImportedAsset | null) => void; onError: (m: string) => void }) {
  return (
    <div className="image-picker">
      <button
        type="button"
        className="secondary"
        onClick={() =>
          void chooseImage().then((picked) => {
            if (typeof picked === 'string') onError(picked);
            else if (picked) onChange(picked);
          })
        }
      >
        {value ? 'Trocar imagem…' : 'Escolher imagem…'}
      </button>
      {value && (
        <>
          <img src={`vtt-asset://${value.sha256}`} alt="" className="thumb" />
          <button
            type="button"
            className="link"
            onClick={() => {
              onChange(null);
            }}
          >
            Remover
          </button>
        </>
      )}
    </div>
  );
}

/** Carrega a imagem importada para ler as dimensões reais e alimentar o preview do grid. */
function loadMapImage(sha256: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      resolve(img);
    };
    img.onerror = () => {
      reject(new Error('Não foi possível carregar a imagem do mapa'));
    };
    img.src = `vtt-asset://${sha256}`;
  });
}

interface BackgroundGrid {
  asset: ImportedAsset;
  image: HTMLImageElement;
  cellPx: number;
  gridOffsetX: number;
  gridOffsetY: number;
}

interface Recalibrating2dMap {
  mapId: string;
  mapName: string;
  backgroundSha: string;
  image: HTMLImageElement;
  cellPx: number;
  gridOffsetX: number;
  gridOffsetY: number;
  error: string | null;
}

function Maps({
  view,
  activeViewerMode,
  onSelectViewerMode,
  onError,
  onOpen3dEditor,
}: {
  view: TableView;
  activeViewerMode: MapViewerMode;
  onSelectViewerMode: (mapId: string, mode: MapViewerMode) => void;
  onError: (m: string | null) => void;
  onOpen3dEditor: (map: GameMap | null) => void;
}) {
  const { maps, activeMapId, tokens } = view.state;
  const [transfer, setTransfer] = useState<{ from: string; to: string } | null>(null);
  const destination = transfer ? maps[transfer.to] : undefined;
  const [search, setSearch] = useState('');
  const mapList = Object.values(maps).sort((a, b) => Number(b.id === activeMapId) - Number(a.id === activeMapId)
    || a.name.localeCompare(b.name, 'pt-BR'));
  const visibleMaps = mapList.filter((map) => map.name.toLocaleLowerCase('pt-BR').includes(search.trim().toLocaleLowerCase('pt-BR')));
  const tokenCounts = countTokensByMap(tokens);
  const [name, setName] = useState('');
  const [width, setWidth] = useState('30');
  const [height, setHeight] = useState('20');
  const [background, setBackground] = useState<BackgroundGrid | null>(null);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [recalibrating, setRecalibrating] = useState<Recalibrating2dMap | null>(null);
  const [open, setOpen] = useState(false);
  const [importing3d, setImporting3d] = useState(false);
  const import3dInputRef = useRef<HTMLInputElement>(null);

  const handleImport3dFile = async (event: ChangeEvent<HTMLInputElement>): Promise<void> => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setImporting3d(true);
    onError(null);
    try {
      const text = await file.text();
      const raw: unknown = JSON.parse(text);
      const fallbackName = file.name.replace(/\.vttmap\.json$/i, '').replace(/\.json$/i, '') || 'Mapa 3D';
      const doc = parseMapDocument(raw, fallbackName);
      const stored = await window.vtt.save3dMapAsset(JSON.stringify(doc));
      if (!stored.ok) {
        onError(stored.error.message);
        return;
      }
      const mapName = doc.name.trim().slice(0, 100) || fallbackName.slice(0, 100);
      const refused = await sendIntent({
        kind: 'map.create',
        data: {
          name: mapName,
          width: doc.terrain.width,
          height: doc.terrain.length,
          scene3d: stored.value.sha256,
        },
      });
      onError(refused);
    } catch (err: unknown) {
      onError(err instanceof Error ? err.message : 'Arquivo de mapa 3D inválido');
    } finally {
      setImporting3d(false);
    }
  };

  const backgroundDims = background
    ? gridDimensionsForImage(
        { width: background.image.naturalWidth, height: background.image.naturalHeight },
        background.cellPx,
        { x: background.gridOffsetX, y: background.gridOffsetY },
      )
    : null;

  const handleBackgroundChange = (asset: ImportedAsset | null): void => {
    if (!asset) {
      setBackground(null);
      setPreviewOpen(false);
      return;
    }
    void loadMapImage(asset.sha256).then(
      (image) => {
        const cellPx = defaultCellPx({ width: image.naturalWidth, height: image.naturalHeight });
        setBackground({ asset, image, cellPx, gridOffsetX: 0, gridOffsetY: 0 });
        setPreviewOpen(true);
        onError(null);
      },
      (err: unknown) => {
        onError(err instanceof Error ? err.message : 'Não foi possível carregar a imagem do mapa');
      },
    );
  };

  const handleOpenRecalibrate2d = (map: GameMap): void => {
    if (map.scene3d !== null) return;
    if (map.background === null) {
      void chooseImage().then((picked) => {
        if (typeof picked === 'string') {
          onError(picked);
          return;
        }
        if (!picked) return;
        void loadMapImage(picked.sha256).then(
          (image) => {
            const cellPx = defaultCellPx({ width: image.naturalWidth, height: image.naturalHeight });
            setRecalibrating({
              mapId: map.id,
              mapName: map.name,
              backgroundSha: picked.sha256,
              image,
              cellPx,
              gridOffsetX: 0,
              gridOffsetY: 0,
              error: null,
            });
            onError(null);
          },
          (err: unknown) => {
            onError(err instanceof Error ? err.message : 'Não foi possível carregar a imagem do mapa');
          },
        );
      });
      return;
    }
    const sha = map.background;
    void loadMapImage(sha).then(
      (image) => {
        const cellPx = map.cellPx ?? defaultCellPx({ width: image.naturalWidth, height: image.naturalHeight });
        setRecalibrating({
          mapId: map.id,
          mapName: map.name,
          backgroundSha: sha,
          image,
          cellPx,
          gridOffsetX: map.gridOffsetX ?? 0,
          gridOffsetY: map.gridOffsetY ?? 0,
          error: null,
        });
        onError(null);
      },
      (err: unknown) => {
        onError(err instanceof Error ? err.message : 'Não foi possível carregar a imagem do mapa');
      },
    );
  };

  const handleReplaceRecalibratingImage = (): void => {
    void chooseImage().then((picked) => {
      if (typeof picked === 'string') {
        setRecalibrating((cur) => (cur ? { ...cur, error: picked } : null));
        return;
      }
      if (!picked) return;
      void loadMapImage(picked.sha256).then(
        (image) => {
          const cellPx = defaultCellPx({ width: image.naturalWidth, height: image.naturalHeight });
          setRecalibrating((cur) =>
            cur
              ? {
                  ...cur,
                  backgroundSha: picked.sha256,
                  image,
                  cellPx,
                  gridOffsetX: 0,
                  gridOffsetY: 0,
                  error: null,
                }
              : null,
          );
        },
        (err: unknown) => {
          const msg = err instanceof Error ? err.message : 'Não foi possível carregar a imagem do mapa';
          setRecalibrating((cur) => (cur ? { ...cur, error: msg } : null));
        },
      );
    });
  };

  const create = async (event: SyntheticEvent): Promise<void> => {
    event.preventDefault();
    const mapWidth = backgroundDims ? backgroundDims.width : Number(width);
    const mapHeight = backgroundDims ? backgroundDims.height : Number(height);
    const refused = await sendIntent({
      kind: 'map.create',
      data: {
        name: name.trim(),
        width: mapWidth,
        height: mapHeight,
        ...(background
          ? {
              background: background.asset.sha256,
              cellPx: background.cellPx,
              ...(background.gridOffsetX !== 0 ? { gridOffsetX: background.gridOffsetX } : {}),
              ...(background.gridOffsetY !== 0 ? { gridOffsetY: background.gridOffsetY } : {}),
            }
          : {}),
      },
    });
    onError(refused);
    if (refused) return;
    setName('');
    setSearch('');
    setBackground(null);
    setPreviewOpen(false);
    setOpen(false);
  };

  const activateMap = (mapId: string, mode: MapViewerMode): void => {
    onSelectViewerMode(mapId, mode);
    void sendIntent({ kind: 'map.activate', data: { mapId } }).then(onError);
  };

  return (
    <SidebarSection
      id="maps"
      title="Cenas da campanha"
      ariaLabel="Mapas"
      className="panel scenes"
      badge={mapList.length > 0 ? <span className="tag">{mapList.length}</span> : undefined}
      defaultOpen
    >
      {!open && mapList.length > 0 && (
        <div className="scene-directory">
          <input type="search" placeholder="Buscar mapa" aria-label="Buscar mapa" value={search} onChange={(e) => { setSearch(e.target.value); }} />
          {visibleMaps.length === 0 && <p className="hint">Nenhum mapa encontrado.</p>}
          <ul className="map-cards">
            {visibleMaps.map((m) => (
              <MapCard
                key={m.id}
                map={m}
                tokenCount={tokenCounts[m.id] ?? 0}
                isActive={m.id === activeMapId}
                activeViewerMode={activeViewerMode}
                onActivate={activateMap}
                onSwitchViewerMode={onSelectViewerMode}
                onOpen3dEditor={onOpen3dEditor}
                onRecalibrate2d={handleOpenRecalibrate2d}
                {...(activeMapId !== null && m.id !== activeMapId && m.scene3d === null && view.state.combat === null
                  ? { onTransferParty: () => { setTransfer({ from: activeMapId, to: m.id }); } }
                  : {})}
              />
            ))}
          </ul>
        </div>
      )}
      {transfer && destination && <PartyTransferDialog key={destination.id} view={view} map={destination}
        sourceId={transfer.from} close={() => { setTransfer(null); }} />}
      {open ? (
        <form className="stack" onSubmit={(e) => void create(e)}>
          <label>
            Nome do mapa
            <input
              value={name}
              onChange={(e) => {
                setName(e.target.value);
              }}
              required
              maxLength={100}
            />
          </label>
          <span className="hint">Imagem de fundo (opcional)</span>
          <ImagePicker value={background?.asset ?? null} onChange={handleBackgroundChange} onError={onError} />
          {background && backgroundDims ? (
            <div className="grid-config-card">
              <div className="grid-config-info">
                <strong>
                  {background.cellPx} px / célula → {backgroundDims.width} × {backgroundDims.height} células
                </strong>
                <span className="hint">
                  {background.image.naturalWidth} × {background.image.naturalHeight} px
                  {background.gridOffsetX !== 0 || background.gridOffsetY !== 0
                    ? ` · desloc. (${background.gridOffsetX}, ${background.gridOffsetY}) px`
                    : ''}
                  {backgroundDims.exact ? ' · divisão exata' : ' · borda parcial'}
                </span>
              </div>
              <button
                type="button"
                className="secondary"
                aria-haspopup="dialog"
                onClick={() => {
                  setPreviewOpen(true);
                }}
              >
                Ajustar grid…
              </button>
            </div>
          ) : (
            <div className="row">
              <label>
                Largura (células)
                <input
                  type="number"
                  min={1}
                  max={200}
                  value={width}
                  onChange={(e) => {
                    setWidth(e.target.value);
                  }}
                  required
                />
              </label>
              <label>
                Altura (células)
                <input
                  type="number"
                  min={1}
                  max={200}
                  value={height}
                  onChange={(e) => {
                    setHeight(e.target.value);
                  }}
                  required
                />
              </label>
            </div>
          )}
          <div className="row">
            <button type="submit">Criar mapa</button>
            <button
              type="button"
              className="link"
              onClick={() => {
                setOpen(false);
              }}
            >
              Cancelar
            </button>
          </div>
        </form>
      ) : (
        <div className="stack">
          <div className="row">
            <button
              type="button"
              className="secondary"
              onClick={() => {
                setOpen(true);
              }}
            >
              Novo mapa 2D
            </button>
            <button
              type="button"
              className="secondary"
              onClick={() => {
                onOpen3dEditor(null);
              }}
            >
              Novo mapa 3D
            </button>
          </div>
          <button
            type="button"
            className="link"
            title="Importar mapa 3D (.vttmap.json)"
            disabled={importing3d}
            onClick={() => {
              import3dInputRef.current?.click();
            }}
          >
            {importing3d ? 'Importando mapa 3D…' : 'Importar mapa 3D…'}
          </button>
          <input
            ref={import3dInputRef}
            type="file"
            accept=".json,.vttmap.json,application/json"
            style={{ display: 'none' }}
            onChange={(e) => {
              void handleImport3dFile(e);
            }}
          />
        </div>
      )}
      {previewOpen && background && (
        <MapGridModal
          key={background.asset.sha256}
          image={background.image}
          initialCellPx={background.cellPx}
          initialOffsetX={background.gridOffsetX}
          initialOffsetY={background.gridOffsetY}
          onApply={({ cellPx, gridOffsetX, gridOffsetY }) => {
            setBackground((current) => (current ? { ...current, cellPx, gridOffsetX, gridOffsetY } : null));
            setPreviewOpen(false);
          }}
          onCancel={() => {
            setPreviewOpen(false);
          }}
        />
      )}
      {recalibrating && (
        <MapGridModal
          key={`${recalibrating.mapId}:${recalibrating.backgroundSha}`}
          image={recalibrating.image}
          initialCellPx={recalibrating.cellPx}
          initialOffsetX={recalibrating.gridOffsetX}
          initialOffsetY={recalibrating.gridOffsetY}
          subtitle={recalibrating.mapName}
          error={recalibrating.error}
          onReplaceImage={handleReplaceRecalibratingImage}
          onApply={({ cellPx, gridOffsetX, gridOffsetY }) => {
            const dims = gridDimensionsForImage(
              { width: recalibrating.image.naturalWidth, height: recalibrating.image.naturalHeight },
              cellPx,
              { x: gridOffsetX, y: gridOffsetY },
            );
            void sendIntent({
              kind: 'map.update',
              data: {
                mapId: recalibrating.mapId,
                width: dims.width,
                height: dims.height,
                background: recalibrating.backgroundSha,
                cellPx,
                gridOffsetX,
                gridOffsetY,
              },
            }).then((refused) => {
              if (refused) {
                setRecalibrating((cur) => (cur ? { ...cur, error: refused } : null));
                return;
              }
              onError(null);
              setRecalibrating(null);
            });
          }}
          onCancel={() => {
            setRecalibrating(null);
          }}
        />
      )}
    </SidebarSection>
  );
}

/** Busca no compêndio enquanto o mestre digita. */
function useMonsterSearch(query: string): MonsterSummary[] {
  const [found, setFound] = useState<{ query: string; results: MonsterSummary[] }>({ query: '', results: [] });
  const active = query.trim().length >= 2;
  useEffect(() => {
    if (!active) return;
    let current = true;
    const timer = setTimeout(() => {
      void window.vtt.searchMonsters(query).then((r) => {
        if (current) setFound({ query, results: r.ok ? r.value : [] });
      });
    }, 150);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [query, active]);
  // Resultado de uma busca antiga, ou consulta curta demais: nada.
  return active && found.query === query ? found.results : [];
}

function Tokens({ view, stage, selectedId, onSelectToken, onError }: { onSelectToken: (id: string | null) => void; view: TableView; stage: MapStageHandle | null; selectedId: string | null; onError: (m: string | null) => void }) {
  const { state } = view;
  const map = state.activeMapId !== null ? state.maps[state.activeMapId] : undefined;
  const [query, setQuery] = useState('');
  const [monster, setMonster] = useState<MonsterSummary | null>(null);
  const [name, setName] = useState('');
  const [size, setSize] = useState<Size>('medium');
  const [owners, setOwners] = useState<string[]>([]);
  const [image, setImage] = useState<ImportedAsset | null>(null);
  const [hpMax, setHpMax] = useState('');
  const results = useMonsterSearch(monster ? '' : query);
  const players = Object.entries(state.players).filter(([, p]) => p.role === 'player');
  const selected = selectedId !== null && state.tokens[selectedId]?.mapId === map?.id ? state.tokens[selectedId] : undefined;
  const selectedHealth = selected ? tokenHealth(selected, state.characters, {}) : null;

  if (!map) return null;
  const onMap = Object.values(state.tokens).filter((t) => t.mapId === map.id)
    .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR', { numeric: true }));
  const namesOnMap = onMap.map((t) => t.name);

  const choose = (m: MonsterSummary): void => {
    setMonster(m);
    setSize(m.size);
    setName(nextTokenName(m.name, namesOnMap));
    setQuery('');
    // Monstro novo não herda os donos do token anterior.
    setOwners([]);
  };

  const place = async (event: SyntheticEvent): Promise<void> => {
    event.preventDefault();
    // No centro da tela, encaixado no grid e dentro do mapa.
    const center = stage?.viewCenter() ?? { x: 0, y: 0 };
    const half = tokenSide(size) / 2;
    const position = placeToken({ x: center.x - half, y: center.y - half }, size, map);
    const refused = await sendIntent({
      kind: 'token.create',
      data: {
        mapId: map.id,
        name: name.trim(),
        position,
        size,
        ...(monster ? { monsterId: monster.id } : {}),
        ...(image ? { image: image.sha256 } : {}),
        ...(owners.length > 0 ? { ownerIds: owners } : {}),
        ...(hpMax.trim() !== '' && Number.isInteger(Number(hpMax)) && Number(hpMax) >= 1 ? { hpMax: Number(hpMax) } : {}),
      },
    });
    onError(refused);
    if (refused) return;
    // Donos e imagem não passam para o próximo token (um ogre não vira da Ana sem querer).
    setOwners([]);
    setImage(null);
    // O próximo do mesmo monstro já vem numerado.
    if (monster) setName(nextTokenName(monster.name, [...namesOnMap, name.trim()]));
  };

  const parsedHpMax = hpMax.trim() !== '' && Number.isInteger(Number(hpMax)) && Number(hpMax) >= 1 ? Number(hpMax) : undefined;

  const buildFormDragPayload = (): MapDragPayload | null => {
    const trimmed = name.trim();
    if (monster) {
      return {
        kind: 'monster',
        monsterId: monster.id,
        name: monster.name,
        size,
        ...(trimmed !== '' ? { customName: trimmed } : {}),
        ...(parsedHpMax !== undefined ? { hpMax: parsedHpMax } : {}),
        ...(image ? { image: image.sha256 } : {}),
        ...(owners.length > 0 ? { ownerIds: owners } : {}),
      };
    }
    if (trimmed === '') return null;
    return {
      kind: 'custom',
      name: trimmed,
      size,
      ...(parsedHpMax !== undefined ? { hpMax: parsedHpMax } : {}),
      ...(image ? { image: image.sha256 } : {}),
      ...(owners.length > 0 ? { ownerIds: owners } : {}),
    };
  };

  return (
    <>
      {onMap.length > 0 && (
        <div className="token-selection" role="region" aria-label="Tokens no mapa">
          <label htmlFor="token-picker">No mapa <span>{onMap.length}</span></label>
          <div className="directory-search">
            <select id="token-picker" aria-label="Selecionar token no mapa" value={selected?.id ?? ''}
              onChange={(event) => { onSelectToken(event.target.value || null); }}>
              <option value="">Selecionar token</option>
              {onMap.map((token) => <option key={token.id} value={token.id}>{token.name}{token.hidden ? ' (oculto)' : ''}</option>)}
            </select>
            {selected && (
              <button type="button" title="Desmarcar e adicionar token" aria-label="Adicionar token" onClick={() => { onSelectToken(null); }}>
                <Icon name="plus" />
              </button>
            )}
          </div>
        </div>
      )}
      {selected && (
        <div className="selected stack token-inspector sidebar-section">
          <div className="row">
            <label className="check">
              <input
                type="checkbox"
                checked={selected.hidden}
                onChange={(e) => {
                  void sendIntent({ kind: 'token.hidden', data: { tokenId: selected.id, hidden: e.target.checked } }).then(onError);
                }}
              />
              Oculto dos jogadores
            </label>
            <label className="check">
              <input
                type="checkbox"
                checked={isTokenDead(selected, state.characters)}
                onChange={(e) => {
                  void sendIntent({ kind: 'token.dead', data: { tokenId: selected.id, dead: e.target.checked } }).then(onError);
                }}
              />
              Morto
            </label>
          </div>
          {selected.characterId === null ? (
            <>
              {selectedHealth && (
                <span>
                  PV <HitPointsSummary health={selectedHealth} />
                </span>
              )}
              <HitPointsControl key={selected.id} target={{ tokenId: selected.id }} health={selectedHealth} allowMax />
              <ConditionsControl key={`conditions:${selected.id}`} target={{ tokenId: selected.id }} state={selected.conditions} canEdit combatants={combatantOptions(state)} />
              <TokenConcentration tokenId={selected.id} current={selected.concentration} canEdit />
              <TokenEffects token={selected} canEdit />
              {selected.form && <TokenForm token={selected} onError={onError} />}
              {selected.monsterId !== null && <TokenShift key={`shift:${selected.id}`} token={selected} onError={onError} />}
              {selected.monsterId !== null && (
                <Multiattack
                  key={`multi:${selected.id}`}
                  token={selected}
                  targets={Object.values(state.tokens).filter((t) => t.mapId === selected.mapId && t.id !== selected.id)}
                  onError={onError}
                />
              )}
              {selected.monsterId !== null && (
                <MonsterActions
                  key={`actions:${selected.id}`}
                  tokenId={selected.id}
                  uses={selected.uses}
                  monsterId={selected.form?.monsterId ?? selected.monsterId}
                  shiftId={selected.shift?.formId}
                  targets={Object.values(state.tokens).filter((t) => t.mapId === selected.mapId && t.id !== selected.id)}
                  onError={onError}
                />
              )}
            </>
          ) : (
            <>
              <p className="hint">Os PV deste token são os do personagem: mude na ficha.</p>
              <ConditionsControl
                key={`conditions:${selected.id}`}
                target={{ tokenId: selected.id }}
                state={tokenConditions(selected, state.characters)}
                canEdit
                combatants={combatantOptions(state)}
              />
            </>
          )}
          <details>
            <summary>Opções do token</summary>
            <TokenVisionControl key={`vision:${selected.id}`} token={selected} defaultFeet={map.fog.visionFeet} onError={onError} />
            <button type="button" className="link danger" onClick={() => void sendIntent({ kind: 'token.remove', data: { tokenId: selected.id } }).then(onError)}>
              Remover token
            </button>
          </details>
        </div>
      )}
      <div hidden={!!selected}>
        <SidebarSection id="tokens" title="Monstros e tokens avulsos" ariaLabel="Tokens" className="panel token-form">
          <form className="stack" onSubmit={(e) => void place(e)}>
            {monster ? (
              <div
                className="chosen draggable-to-map"
                draggable
                title="Arraste para o mapa para colocar o token"
                onDragStart={(e) => {
                  const payload = buildFormDragPayload();
                  if (payload) startMapDrag(e.dataTransfer, payload);
                }}
                onDragEnd={clearActiveMapDrag}
              >
                <span>
                  <span className="drag-grip" aria-hidden="true">
                    ⋮⋮
                  </span>{' '}
                  {monster.name}{' '}
                  <span className="hint">
                    ({sizeLabel(monster.size)}, ND {crLabel(monster.cr)})
                  </span>
                </span>
                <button
                  type="button"
                  className="link"
                  onClick={() => {
                    setMonster(null);
                  }}
                >
                  Trocar
                </button>
              </div>
            ) : (
              <label>
                Monstro do compêndio (opcional)
                <input
                  value={query}
                  onChange={(e) => {
                    setQuery(e.target.value);
                  }}
                  placeholder="ex.: goblin"
                />
              </label>
            )}
            {results.length > 0 && (
              <ul className="results">
                {results.map((m) => (
                  <li
                    key={m.id}
                    className="draggable-to-map"
                    draggable
                    title="Clique para configurar ou arraste para o mapa"
                    onDragStart={(e) => {
                      startMapDrag(e.dataTransfer, { kind: 'monster', monsterId: m.id, name: m.name, size: m.size });
                    }}
                    onDragEnd={clearActiveMapDrag}
                  >
                    <span className="drag-grip" aria-hidden="true">
                      ⋮⋮
                    </span>{' '}
                    <button
                      type="button"
                      className="link"
                      onClick={() => {
                        choose(m);
                      }}
                    >
                      {m.name}
                    </button>{' '}
                    <span className="hint">
                      {sizeLabel(m.size)}, ND {crLabel(m.cr)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
            <label>
              Nome do token
              <input
                value={name}
                onChange={(e) => {
                  setName(e.target.value);
                }}
                required
                maxLength={100}
              />
            </label>
            <label>
              Tamanho
              <select
                value={size}
                onChange={(e) => {
                  setSize(SIZES.find((s) => s.value === e.target.value)?.value ?? 'medium');
                }}
              >
                {SIZES.map((s) => (
                  <option key={s.value} value={s.value}>
                    {s.label}
                  </option>
                ))}
              </select>
            </label>
            {players.length > 0 && (
              <fieldset>
                <legend>Quem pode mover</legend>
                {players.map(([id, p]) => (
                  <label key={id} className="check">
                    <input
                      type="checkbox"
                      checked={owners.includes(id)}
                      onChange={(e) => {
                        setOwners(e.target.checked ? [...owners, id] : owners.filter((o) => o !== id));
                      }}
                    />
                    {p.displayName}
                  </label>
                ))}
              </fieldset>
            )}
            <label>
              PV máximos (opcional)
              <input
                type="number"
                min={1}
                value={hpMax}
                placeholder={monster ? 'média do monstro' : 'sem PV'}
                onChange={(e) => {
                  setHpMax(e.target.value);
                }}
              />
            </label>
            <ImagePicker value={image} onChange={setImage} onError={onError} />
            <button
              type="submit"
              className={name.trim() !== '' || monster ? 'draggable-to-map' : undefined}
              draggable={name.trim() !== '' || monster !== null}
              title={name.trim() !== '' || monster ? 'Clique para colocar no centro ou arraste para o mapa' : undefined}
              onDragStart={(e) => {
                const payload = buildFormDragPayload();
                if (payload) startMapDrag(e.dataTransfer, payload);
              }}
              onDragEnd={clearActiveMapDrag}
            >
              Colocar no mapa
            </button>
          </form>
        </SidebarSection>
        <CharacterTokens view={view} stage={stage} onError={onError} />
      </div>
    </>
  );
}

/**
 * Token de um personagem da mesa: nome, tamanho (da ficha) e dono vêm do
 * personagem, e o token fica ligado a ele (`characterId`).
 */
function CharacterTokens({ view, stage, onError }: { view: TableView; stage: MapStageHandle | null; onError: (m: string | null) => void }) {
  const { state } = view;
  const map = state.activeMapId !== null ? state.maps[state.activeMapId] : undefined;
  const characters = Object.values(state.characters).sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
  const [characterId, setCharacterId] = useState('');
  const [busy, setBusy] = useState(false);
  if (!map || characters.length === 0) return null;
  const chosen = state.characters[characterId] ?? characters[0];
  if (!chosen) return null;
  const onMap = Object.values(state.tokens).some((t) => t.mapId === map.id && t.characterId === chosen.id);

  const place = async (): Promise<void> => {
    setBusy(true);
    const sheet = await window.vtt.characterSheet(chosen.id);
    const size: Size = (sheet.ok ? sheet.value.sheet?.size : undefined) ?? 'medium';
    const center = stage?.viewCenter() ?? { x: 0, y: 0 };
    const half = tokenSide(size) / 2;
    const position = placeToken({ x: center.x - half, y: center.y - half }, size, map);
    const refused = await sendIntent({
      kind: 'token.create',
      data: { mapId: map.id, name: chosen.name, position, size, ownerIds: [chosen.ownerId], characterId: chosen.id },
    });
    setBusy(false);
    onError(refused);
  };

  return (
    <SidebarSection
      id="character-tokens"
      title="Personagem no mapa"
      ariaLabel="Tokens de personagens"
      className="panel"
      badge={<span className="tag">{characters.length}</span>}
      defaultOpen={false}
    >
      <div className="stack">
        <label>
          Personagem
          <select
            value={chosen.id}
            onChange={(e) => {
              setCharacterId(e.target.value);
            }}
          >
            {characters.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name} ({state.players[c.ownerId]?.displayName ?? '?'})
              </option>
            ))}
          </select>
        </label>
        {onMap && <p className="hint">Já tem um token neste mapa.</p>}
        <button
          type="button"
          className="draggable-to-map"
          disabled={busy}
          draggable={!busy}
          title="Clique para colocar no centro ou arraste para o mapa"
          onClick={() => void place()}
          onDragStart={(e) => {
            startMapDrag(e.dataTransfer, { kind: 'character', characterId: chosen.id, label: chosen.name });
          }}
          onDragEnd={clearActiveMapDrag}
        >
          Colocar personagem
        </button>
      </div>
    </SidebarSection>
  );
}

function TokenVisionControl({ token, defaultFeet, onError }: { token: Token; defaultFeet: number; onError: (m: string | null) => void }) {
  const saved = token.visionFeet !== null ? String(token.visionFeet) : '';
  const [draft, setDraft] = useState(saved);
  const [lastSaved, setLastSaved] = useState(saved);
  if (saved !== lastSaved) {
    setLastSaved(saved);
    setDraft(saved);
  }

  const commit = (): void => {
    const trimmed = draft.trim();
    if (trimmed === '') {
      if (token.visionFeet !== null) void sendIntent({ kind: 'token.vision', data: { tokenId: token.id, visionFeet: null } }).then(onError);
      return;
    }
    const parsed = Math.round(Number(trimmed));
    if (!Number.isFinite(parsed) || parsed < MIN_VISION_FEET || parsed > MAX_VISION_FEET) {
      setDraft(token.visionFeet !== null ? String(token.visionFeet) : '');
      return;
    }
    if (parsed !== token.visionFeet) void sendIntent({ kind: 'token.vision', data: { tokenId: token.id, visionFeet: parsed } }).then(onError);
  };

  return (
    <label>
      Visão do token (pés, vazio = padrão {defaultFeet})
      <input
        type="number"
        min={MIN_VISION_FEET}
        max={MAX_VISION_FEET}
        step={5}
        placeholder={`Padrão (${defaultFeet})`}
        value={draft}
        onChange={(e) => {
          setDraft(e.target.value);
        }}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            commit();
          }
        }}
      />
    </label>
  );
}

export function GmPanel({
  tool,
  view,
  stage,
  selectedId,
  onSelectToken,
  fogTool,
  onFogTool,
  activeViewerMode,
  onSelectViewerMode,
  onOpen3dEditor,
}: {
  tool: TableTool | null;
  view: TableView;
  stage: MapStageHandle | null;
  selectedId: string | null;
  onSelectToken: (id: string | null) => void;
  fogTool: FogTool;
  onFogTool: (tool: FogTool) => void;
  activeViewerMode: MapViewerMode;
  onSelectViewerMode: (mapId: string, mode: MapViewerMode) => void;
  onOpen3dEditor: (map: GameMap | null) => void;
}) {
  const [error, setError] = useState<string | null>(null);
  return (
    <>
      <EncounterComposer view={view} stage={stage} />
      <TreasureComposer view={view} />
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <div className="tool-panel" hidden={tool !== 'maps'}>
        <Maps
          view={view}
          activeViewerMode={activeViewerMode}
          onSelectViewerMode={onSelectViewerMode}
          onError={setError}
          onOpen3dEditor={onOpen3dEditor}
        />
        <FogPanel view={view} fogTool={fogTool} onFogTool={onFogTool} onError={setError} />
      </div>
      <div className="tool-panel" hidden={tool !== 'tokens'}>
        {view.state.activeMapId === null && <p className="hint">Abra um mapa em Mapas para colocar personagens ou monstros.</p>}
        <Tokens view={view} stage={stage} selectedId={selectedId} onSelectToken={onSelectToken} onError={setError} />
      </div>
      <div className="tool-panel" hidden={tool !== 'encounters'}>
        {view.state.activeMapId !== null && (
          <SidebarSection id="save-effect" title="Efeito com salvaguarda" ariaLabel="Efeito com salvaguarda" className="panel" defaultOpen={false}>
            <SaveEffectForm targets={Object.values(view.state.tokens).filter((t) => t.mapId === view.state.activeMapId)} />
          </SidebarSection>
        )}
        <SidebarSection id="encounter" title="Encontro" ariaLabel="Cálculo de encontro" className="panel" defaultOpen={false}>
          <EncounterPanel state={view.state} />
        </SidebarSection>
        <SidebarSection id="treasure" title="Tesouro" className="panel" defaultOpen={false}>
          <TreasurePanel state={view.state} />
        </SidebarSection>
        <SidebarSection id="roll-tables" title="Tabelas aleatórias" className="panel" defaultOpen={false}>
          <RollTables view={view} />
        </SidebarSection>
      </div>
      <div className="tool-panel" hidden={tool !== 'journey'}>
        <RestPanel state={view.state} />
        <DawnPanel />
        <SidebarSection id="travel" title="Viagem" ariaLabel="Viagem" className="panel" defaultOpen={false}>
          <TravelPanel state={view.state} onError={setError} />
        </SidebarSection>
        <h3 className="tool-group">Obstáculos</h3>
        <SidebarSection id="traps" title="Armadilhas" ariaLabel="Armadilhas" className="panel" defaultOpen={false}>
          <TrapPanel state={view.state} onError={setError} />
        </SidebarSection>
        <SidebarSection id="hazards" title="Perigos" ariaLabel="Perigos, ambiente e medo" className="panel" defaultOpen={false}>
          <HazardPanel state={view.state} onError={setError} />
        </SidebarSection>
        <SidebarSection id="afflictions" title="Maldições e contágios" ariaLabel="Maldições e contágios" className="panel" defaultOpen={false}>
          <AfflictionPanel state={view.state} onError={setError} />
        </SidebarSection>
      </div>
    </>
  );
}
