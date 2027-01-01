import type { Size } from 'rules-engine/schemas';
import type { TableView } from '../../../shared/ipc';
import type { GameMap, Point } from '../../../shared/protocol';
import { placeToken, tokenSide } from '../canvas/geometry';
import { sendIntent } from '../store/table';
import { nextTokenName } from '../../../shared/token-name';

/**
 * Arrastar personagens e NPCs/monstros da interface diretamente para o mapa
 * (2D ou 3D). O payload vai no `DataTransfer` com um MIME próprio e também num
 * estado em memória para mostrar o rótulo de prévia durante o `dragover`
 * (quando o navegador restringe `dataTransfer.getData`).
 */

export const MAP_DRAG_MIME = 'application/x-vtt-map-token';

export type MapDragPayload =
  | { kind: 'npc'; tokenId: string; label: string }
  | {
      kind: 'character';
      characterId: string;
      label: string;
    }
  | {
      kind: 'monster';
      monsterId: string;
      name: string;
      size: Size;
      /** Somente o arraste de uma entrada real do Compêndio autoriza o destino de composição. */
      source?: 'compendium';
      /** Nome personalizado já preenchido no formulário; se ausente, numera a partir de `name`. */
      customName?: string;
      hpMax?: number;
      image?: string;
      ownerIds?: string[];
    }
  | {
      kind: 'custom';
      name: string;
      size: Size;
      hpMax?: number;
      image?: string;
      ownerIds?: string[];
    };

const VALID_SIZES: ReadonlySet<string> = new Set<Size>(['tiny', 'small', 'medium', 'large', 'huge', 'gargantuan']);

function isSize(value: unknown): value is Size {
  return typeof value === 'string' && VALID_SIZES.has(value);
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === 'string');
}

export function mapDragLabel(payload: MapDragPayload): string {
  if (payload.kind === 'character' || payload.kind === 'npc') return payload.label;
  if (payload.kind === 'monster') return payload.customName?.trim() || payload.name;
  return payload.name;
}

export function serializeMapDragPayload(payload: MapDragPayload): string {
  return JSON.stringify(payload);
}

export function parseMapDragPayload(raw: string): MapDragPayload | null {
  if (!raw) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (typeof parsed !== 'object' || parsed === null) return null;
  const obj = parsed as Record<string, unknown>;
  if (obj['kind'] === 'npc') {
    if (typeof obj['tokenId'] !== 'string' || typeof obj['label'] !== 'string') return null;
    return { kind: 'npc', tokenId: obj['tokenId'], label: obj['label'] };
  }
  if (obj['kind'] === 'character') {
    if (typeof obj['characterId'] !== 'string' || typeof obj['label'] !== 'string') return null;
    return { kind: 'character', characterId: obj['characterId'], label: obj['label'] };
  }
  if (obj['kind'] === 'monster') {
    if (typeof obj['monsterId'] !== 'string' || typeof obj['name'] !== 'string' || !isSize(obj['size'])) return null;
    const result: Extract<MapDragPayload, { kind: 'monster' }> = {
      kind: 'monster',
      monsterId: obj['monsterId'],
      name: obj['name'],
      size: obj['size'],
      ...(obj['source'] === 'compendium' ? {source:'compendium'} : {}),
    };
    if (typeof obj['customName'] === 'string' && obj['customName'].trim() !== '') result.customName = obj['customName'].trim();
    if (typeof obj['hpMax'] === 'number' && Number.isInteger(obj['hpMax']) && obj['hpMax'] >= 1) result.hpMax = obj['hpMax'];
    if (typeof obj['image'] === 'string' && obj['image'] !== '') result.image = obj['image'];
    if (isStringArray(obj['ownerIds']) && obj['ownerIds'].length > 0) result.ownerIds = obj['ownerIds'];
    return result;
  }
  if (obj['kind'] === 'custom') {
    if (typeof obj['name'] !== 'string' || obj['name'].trim() === '' || !isSize(obj['size'])) return null;
    const result: Extract<MapDragPayload, { kind: 'custom' }> = {
      kind: 'custom',
      name: obj['name'].trim(),
      size: obj['size'],
    };
    if (typeof obj['hpMax'] === 'number' && Number.isInteger(obj['hpMax']) && obj['hpMax'] >= 1) result.hpMax = obj['hpMax'];
    if (typeof obj['image'] === 'string' && obj['image'] !== '') result.image = obj['image'];
    if (isStringArray(obj['ownerIds']) && obj['ownerIds'].length > 0) result.ownerIds = obj['ownerIds'];
    return result;
  }
  return null;
}

let activeDrag: MapDragPayload | null = null;

export function getActiveMapDrag(): MapDragPayload | null {
  return activeDrag;
}

export function clearActiveMapDrag(): void {
  activeDrag = null;
}

export function startMapDrag(dataTransfer: DataTransfer, payload: MapDragPayload): void {
  activeDrag = payload;
  dataTransfer.effectAllowed = payload.kind === 'npc' ? 'move' : 'copy';
  dataTransfer.setData(MAP_DRAG_MIME, serializeMapDragPayload(payload));
  dataTransfer.setData('text/plain', mapDragLabel(payload));
}

export type CompendiumCreatureDrag = Extract<MapDragPayload,{kind:'monster'}> & {source:'compendium'};

/** The encounter accepts only this renderer's active Compendium drag, never
 * external serialized data or a custom/character/token preset dragged to the map. */
export function activeCompendiumCreatureDrag(dataTransfer:DataTransfer|null):CompendiumCreatureDrag|null {
  const active=getActiveMapDrag();
  return active?.kind==='monster' && active.source==='compendium' && dataTransfer?.types.includes(MAP_DRAG_MIME)
    ? {...active,source:'compendium'} : null;
}

export function consumeCompendiumCreatureDrag(dataTransfer:DataTransfer|null):CompendiumCreatureDrag|null {
  const active=activeCompendiumCreatureDrag(dataTransfer);
  const payload=dataTransfer?parseMapDragPayload(dataTransfer.getData(MAP_DRAG_MIME)):null;
  if(!active||payload?.kind!=='monster'||payload.source!=='compendium'||payload.monsterId!==active.monsterId||payload.size!==active.size||payload.name!==active.name)return null;
  clearActiveMapDrag();
  return active;
}

export function hasMapDrag(dataTransfer: DataTransfer | null): boolean {
  if (activeDrag !== null) return true;
  if (!dataTransfer) return false;
  return Array.from(dataTransfer.types).includes(MAP_DRAG_MIME);
}

export function readMapDrag(dataTransfer: DataTransfer | null): MapDragPayload | null {
  const fromTransfer = dataTransfer ? parseMapDragPayload(dataTransfer.getData(MAP_DRAG_MIME)) : null;
  const payload = fromTransfer ?? activeDrag;
  activeDrag = null;
  return payload;
}

/**
 * Calcula a posição final (canto superior esquerdo) para colocar um token
 * centralizado no ponto `worldCenter` onde o mestre soltou no mapa.
 */
export function computeDropPosition(
  worldCenter: Point,
  size: Size,
  map: Pick<GameMap, 'width' | 'height'>,
  snapToGrid = true,
): Point {
  const half = tokenSide(size) / 2;
  return placeToken({ x: worldCenter.x - half, y: worldCenter.y - half }, size, map, snapToGrid);
}

/**
 * Executa a criação do token no Host ao soltar um personagem ou NPC no mapa.
 * Retorna mensagem de recusa do Host (ou `null` em caso de sucesso).
 */
export async function dropTokenOnMap(
  payload: MapDragPayload,
  worldCenter: Point,
  map: GameMap,
  state: TableView['state'],
  snapToGrid = true,
): Promise<string | null> {
  if (payload.kind === 'npc') {
    const id = payload.tokenId;
    const stored = state.storedNpcs?.[id];
    const npc = stored ?? state.tokens[id];
    if (!npc?.monsterId || npc.characterId || npc.summon) return 'NPC indisponível.';
    const position = computeDropPosition(worldCenter, npc.size, map, snapToGrid);
    if (stored) return sendIntent({ kind: 'sheet.place', data: { id, mapId: map.id, position } });
    if (npc.mapId !== map.id) return 'Guarde o NPC antes de mudar de mapa.';
    return sendIntent({ kind: 'token.move', data: { tokenId: id, to: position, mode: 'drag' } });
  }
  if (payload.kind === 'character') {
    const character = state.characters[payload.characterId];
    if (!character) return null;
    const sheet = await window.vtt.characterSheet(character.id);
    const size: Size = (sheet.ok ? sheet.value.sheet?.size : undefined) ?? 'medium';
    const position = computeDropPosition(worldCenter, size, map, snapToGrid);
    return sendIntent({
      kind: 'token.create',
      data: {
        mapId: map.id,
        name: character.name,
        position,
        size,
        ownerIds: [character.ownerId],
        characterId: character.id,
      },
    });
  }

  const namesOnMap = Object.values(state.tokens)
    .filter((t) => t.mapId === map.id)
    .map((t) => t.name);

  if (payload.kind === 'monster') {
    const chosenName = payload.customName && !namesOnMap.includes(payload.customName)
      ? payload.customName
      : nextTokenName(payload.name, namesOnMap);
    const position = computeDropPosition(worldCenter, payload.size, map, snapToGrid);
    return sendIntent({
      kind: 'token.create',
      data: {
        mapId: map.id,
        name: chosenName,
        position,
        size: payload.size,
        monsterId: payload.monsterId,
        ...(payload.image ? { image: payload.image } : {}),
        ...(payload.ownerIds && payload.ownerIds.length > 0 ? { ownerIds: payload.ownerIds } : {}),
        ...(payload.hpMax !== undefined ? { hpMax: payload.hpMax } : {}),
      },
    });
  }

  const name = namesOnMap.includes(payload.name) ? nextTokenName(payload.name, namesOnMap) : payload.name;
  const position = computeDropPosition(worldCenter, payload.size, map, snapToGrid);
  return sendIntent({
    kind: 'token.create',
    data: {
      mapId: map.id,
      name,
      position,
      size: payload.size,
      ...(payload.image ? { image: payload.image } : {}),
      ...(payload.ownerIds && payload.ownerIds.length > 0 ? { ownerIds: payload.ownerIds } : {}),
      ...(payload.hpMax !== undefined ? { hpMax: payload.hpMax } : {}),
    },
  });
}
