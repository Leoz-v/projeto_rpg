import { createHash } from 'node:crypto';
import { spaceSquares } from 'rules-engine';
import {
  type ChatEntry,
  defaultMapFog,
  defaultMapLighting,
  extractDefaultLightingFrom3dMapDocument,
  extractPropLightsFrom3dMapDocument,
  extractWallsFrom3dMapDocument,
  type GameMap,
  type IntentData,
  isMovementBlocked,
  isSurfaceHole,
  type MapLightingConfig,
  NO_CONDITIONS,
  type PatchOp,
  type Role,
  sampleHeightFeet,
  type Token,
  type TokenSummon,
  toPointer,
  type WallSegment,
  WORLD_UNITS_PER_CELL,
} from '../../shared/protocol';
import { type SessionContext, violation, notAllowed } from './context';
import { sniffImageMime } from '../assets/store';
import { glbProblem } from '../assets/glb';
import { rollChatDice } from './custom-dice';
import { recordExploredOps } from './fog';
import { targetVisibilityFor } from './visibility';
import { leaveCombat } from './combat';
import { dropInspirationWaits } from './inspiration';
import { dropPendingSaves } from './legendary';
import { removeTokenLights } from './lights';
import { endTokenConcentration } from './monster-concentration';
import { mountedMoveProblem, mountPartnerMove, riderOf } from './mounts';
import { concentrationBreaks, deathStateEntry } from './vitality';
import { trapsOnMove } from './traps';
import { zoneSavesOnEnter } from './spell-zones';
import { requireElevatedSupport, requireVerticalMove } from './token-elevation';

/** Mapas, tokens e rolagens livres do chat. Funções do executor da sessão (`HostSession`), sobre o `SessionContext`. */

export function roll(ctx: SessionContext, playerId: string, data: IntentData<'dice.roll'>): Extract<ChatEntry, { kind: 'roll' }> {
  const result = rollChatDice(data.formula, ctx.current.customDiceTerms ?? [], ctx.deps.rng, ctx.current.worldDiceDesigns);
  return {
    kind: 'roll',
    ...ctx.entryBase(playerId),
    formula: data.formula,
    ...(data.label !== undefined ? { label: data.label } : {}),
    visibility: data.visibility,
    rolls: result.rolls,
    diceTerms: result.diceTerms,
    total: result.total,
  };
}

function readScene3dJson(ctx: SessionContext, scene3d: string | undefined): unknown {
  if (scene3d === undefined || !ctx.deps.readAsset) return undefined;
  const bytes = ctx.deps.readAsset(scene3d);
  if (!bytes) return undefined;
  try {
    const doc: unknown = JSON.parse(bytes.toString('utf8'));
    ctx.sceneGeometry.prime(scene3d, doc);
    return doc;
  } catch {
    return undefined;
  }
}

function extractBakedWalls(ctx: SessionContext, sceneDoc: unknown): WallSegment[] {
  if (sceneDoc === undefined) return [];
  return extractWallsFrom3dMapDocument(sceneDoc, () => ctx.deps.newId(), ctx.deps.resolve3dAssetMetrics);
}

const MAX_STEP_UP_FEET = 4.0;

function controlledToken(ctx: SessionContext, playerId: string, role: Role, tokenId: string): Token {
  const token = ctx.token(tokenId);
  if (role !== 'gm' && !token.ownerIds.includes(playerId)) throw notAllowed('Você não controla este token');
  return token;
}

export function moveTokenRoute(ctx: SessionContext, playerId: string, role: Role, data: IntentData<'token.route'>): PatchOp[] {
  const { tokenId, mapId, from, waypoints } = data;
  const token = controlledToken(ctx, playerId, role, tokenId);
  if (token.mapId !== mapId || ctx.current.activeMapId !== mapId || token.position.x !== from.x || token.position.y !== from.y) {
    throw violation('O mapa ou a posição inicial mudou. Planeje a rota novamente.');
  }
  // Cada trecho vê a posição e os efeitos do anterior. Só se confirma o conjunto.
  return ctx.inSequence([], waypoints.map(to => () => moveToken(ctx, playerId, role, { tokenId, to, mode: 'walk' })));
}

export function moveToken(ctx: SessionContext, playerId: string, role: Role, data: IntentData<'token.move'>): PatchOp[] {
  const token = controlledToken(ctx, playerId, role, data.tokenId);
  const map = ctx.map(token.mapId);
  ctx.requireInside(map, data.to, token.size);
  // Montado (nota 0136): a montaria independente se move sozinha; os outros andam juntos.
  const riding = mountedMoveProblem(ctx, token);
  if (riding !== undefined && role !== 'gm') throw violation(riding);
  const along = mountPartnerMove(ctx, token, data.to);
  if (along) ctx.requireInside(map, along.to, along.partner.size);
  const partner: PatchOp[] = along ? [{ op: 'replace', path: toPointer('tokens', along.partner.id, 'position'), value: along.to }] : [];
  // Players can never ignore collision/height; GM can only ignore when dragging (not when walking via WASD/arrows).
  const enforceCollision = role !== 'gm' || data.mode === 'walk';
  if (enforceCollision) {
    const mount = token.mounted ? along?.partner : undefined;
    if (role !== 'gm' || map.scene3d !== null) {
      requireElevatedSupport(ctx, map, mount ?? token, mount && along ? along.to : data.to);
    }
    const side = spaceSquares(token.size);
    const fromCenter = {
      x: token.position.x / WORLD_UNITS_PER_CELL + side * 0.5,
      y: token.position.y / WORLD_UNITS_PER_CELL + side * 0.5,
    };
    const toCenter = {
      x: data.to.x / WORLD_UNITS_PER_CELL + side * 0.5,
      y: data.to.y / WORLD_UNITS_PER_CELL + side * 0.5,
    };
    if (map.walls.length > 0 && isMovementBlocked(fromCenter, toCenter, map.walls, 'surface') !== null) {
      throw violation('Movimento bloqueado por parede ou porta fechada');
    }
    if (map.scene3d !== null) {
      const hf = ctx.sceneGeometry.sceneFor(map).heightfield;
      if (hf) {
        const fromFeet = sampleHeightFeet(hf, fromCenter.x, fromCenter.y, 'surface') + token.elevation;
        const maxReachableFeet = fromFeet + MAX_STEP_UP_FEET + 1e-4;
        const distCells = Math.hypot(toCenter.x - fromCenter.x, toCenter.y - fromCenter.y);
        const steps = Math.max(2, Math.ceil(distCells * 4));
        for (let i = 1; i <= steps; i++) {
          const t = i / steps;
          const sx = fromCenter.x + (toCenter.x - fromCenter.x) * t;
          const sy = fromCenter.y + (toCenter.y - fromCenter.y) * t;
          if (isSurfaceHole(hf, sx, sy)) continue;
          if (sampleHeightFeet(hf, sx, sy, 'surface') > maxReachableFeet) {
            throw violation('Local muito alto para alcançar a partir da altura atual');
          }
        }
      }
    }
  }
  const ops: PatchOp[] = [{ op: 'replace', path: toPointer('tokens', token.id, 'position'), value: data.to }, ...partner];
  const nextTokens = Object.values(ctx.current.tokens).map((t) => (t.id === token.id ? { ...t, position: data.to } : t));
  const charOwner = token.characterId !== null ? ctx.current.characters[token.characterId]?.ownerId : undefined;
  const targetOwners = charOwner !== undefined && !token.ownerIds.includes(charOwner) ? [...token.ownerIds, charOwner] : token.ownerIds;
  ops.push(...recordExploredOps(ctx, map, nextTokens, targetOwners.length > 0 ? targetOwners : [token.id]));
  // As áreas de magia em que o token (e a montaria junto) entrou, no combate (Sleet Storm; nota 0146), também quando o mestre arrasta.
  const zones = ctx.current.combat ? [() => zoneSavesOnEnter(ctx, playerId, token), ...(along ? [() => zoneSavesOnEnter(ctx, playerId, along.partner)] : [])] : [];
  // As armadilhas escondidas em que o token entrou disparam (nota 0128); o mestre arrastando reposiciona sem disparar.
  const traps =
    enforceCollision && map.traps.length > 0
      ? [
          () => {
            const moved = ctx.current.tokens[token.id];
            const now = ctx.current.maps[map.id];
            return moved && now ? trapsOnMove(ctx, playerId, now, moved, token.position) : [];
          },
        ]
      : [];
  if (traps.length === 0 && zones.length === 0) return ops;
  return ctx.inSequence(ops, [...traps, ...zones]);
}

export function updateToken(ctx: SessionContext, playerId: string, role: Role, data: IntentData<'token.update'>): PatchOp[] {
  const { root, token } = ctx.npcSheet(data.tokenId);
  if (role !== 'gm' && !token.ownerIds.includes(playerId)) throw notAllowed('Você não controla este token');
  if (root === 'storedNpcs' && (data.rotation !== undefined || data.elevation !== undefined || data.look !== undefined || data.miniature !== undefined)) {
    throw violation('Coloque o NPC no mapa para ajustar o token.');
  }
  const ops: PatchOp[] = [];
  if (data.image !== undefined || data.npcPortrait !== undefined) {
    if (role !== 'gm' || token.characterId !== null || token.monsterId === null || token.form || token.shift || token.summon) {
      throw notAllowed('Só o mestre pode editar o retrato de um NPC independente');
    }
    const portrait = token.npcPortrait === undefined ? token.image : token.npcPortrait;
    if (data.image !== undefined && data.expectedImage !== token.image) throw violation('A imagem do token mudou no Host; atualize a ficha');
    if (data.npcPortrait !== undefined && data.expectedNpcPortrait !== portrait) throw violation('O retrato mudou no Host; atualize a ficha');
    for (const image of [data.image, data.npcPortrait]) {
      if (image === undefined || image === null) continue;
      ctx.requireAsset(image);
      const bytes = ctx.deps.readAsset?.(image);
      if (!bytes || !sniffImageMime(bytes)) throw violation('Imagem inválida no Host');
    }
    // Um token sem arte acompanha o retrato até ganhar uma imagem própria.
    // Em fichas antigas, npcPortrait ausente pode significar arte exclusiva do mapa.
    const followsPortrait = token.image === null || token.image === token.npcPortrait;
    const mapImage = data.image !== undefined ? data.image : followsPortrait ? data.npcPortrait : undefined;
    if (mapImage !== undefined && mapImage !== token.image) ops.push({ op: 'replace', path: toPointer(root, token.id, 'image'), value: mapImage });
    if (data.npcPortrait !== undefined && data.npcPortrait !== token.npcPortrait) {
      ops.push({ op: token.npcPortrait === undefined ? 'add' : 'replace', path: toPointer(root, token.id, 'npcPortrait'), value: data.npcPortrait });
    }
  }
  if (data.look !== undefined) {
    const path = toPointer('tokens', token.id, 'look');
    if (data.look !== null) ops.push({ op: token.look === undefined ? 'add' : 'replace', path, value: data.look });
    else if (token.look !== undefined) ops.push({ op: 'remove', path });
  }
  if (data.miniature !== undefined) {
    if (role !== 'gm') throw notAllowed('Só o mestre escolhe a miniatura 3D');
    const path = toPointer('tokens', token.id, 'miniature');
    if (data.miniature !== null) {
      ctx.requireAsset(data.miniature.model);
      const bytes = ctx.deps.readAsset?.(data.miniature.model);
      if (!bytes || glbProblem(bytes) !== null) throw violation('Modelo 3D inválido no Host');
      ops.push({ op: token.miniature === undefined ? 'add' : 'replace', path, value: data.miniature });
    } else if (token.miniature !== undefined) ops.push({ op: 'remove', path });
  }
  if (data.rotation !== undefined) ops.push({ op: 'replace', path: toPointer('tokens', token.id, 'rotation'), value: data.rotation });
  const { elevation, elevationMode } = data;
  if (elevation === undefined || elevation === token.elevation) return ops;
  const map = ctx.map(token.mapId);
  const elevations = new Map([[token.id, elevation]]);
  if (role !== 'gm' || elevationMode !== undefined) {
    if (elevationMode === undefined) throw notAllowed('Escolha voo ou escalada; só o mestre pode reposicionar livremente');
    if (token.mounted) throw violation('Mude a altura usando o token da montaria');
    requireVerticalMove(ctx, map, token, elevation, elevationMode);
    const rider = riderOf(ctx.current, token.id);
    if (rider?.mapId === map.id) {
      const riderElevation = rider.elevation + elevation - token.elevation;
      if (riderElevation < 0 || riderElevation > 1000) throw violation('A elevação de quem monta ficaria fora dos limites');
      elevations.set(rider.id, riderElevation);
    }
  }

  for (const [id, next] of elevations) ops.push({ op: 'replace', path: toPointer('tokens', id, 'elevation'), value: next });
  const nextTokens = Object.values(ctx.current.tokens).map((t) => {
    const next = elevations.get(t.id);
    return next === undefined ? t : { ...t, elevation: next };
  });
  return [...ops, ...recordExploredOps(ctx, map, nextTokens)];
}

/** Define a lista de tokens mirados por um jogador na sessão (nota 0122). */
export function setPlayerTargets(ctx: SessionContext, playerId: string, role: Role, data: IntentData<'token.target'>): PatchOp[] {
  const isVisible = targetVisibilityFor(ctx.current, { playerId, role }, ctx.vision);
  for (const tokenId of data.tokenIds) {
    if (role === 'gm') ctx.token(tokenId);
    else if (!isVisible(tokenId)) throw notAllowed('Token não está visível');
  }
  const prev = ctx.current.targets[playerId];
  if (data.tokenIds.length === 0) {
    return prev !== undefined ? [{ op: 'remove', path: toPointer('targets', playerId) }] : [];
  }
  if (prev !== undefined && prev.length === data.tokenIds.length && prev.every((id, i) => id === data.tokenIds[i])) {
    return [];
  }
  return [{ op: prev !== undefined ? 'replace' : 'add', path: toPointer('targets', playerId), value: [...data.tokenIds] }];
}

function clearTokenFromTargets(ctx: SessionContext, tokenId: string): PatchOp[] {
  const ops: PatchOp[] = [];
  for (const [pid, ids] of Object.entries(ctx.current.targets)) {
    if (!ids.includes(tokenId)) continue;
    const next = ids.filter((id) => id !== tokenId);
    if (next.length === 0) {
      ops.push({ op: 'remove', path: toPointer('targets', pid) });
    } else {
      ops.push({ op: 'replace', path: toPointer('targets', pid), value: next });
    }
  }
  return ops;
}

export function createMap(ctx: SessionContext, data: IntentData<'map.create'>): PatchOp[] {
  ctx.requireAsset(data.background);
  ctx.requireAsset(data.scene3d);
  if (data.cellPx !== undefined && data.background === undefined) throw violation('Tamanho de célula em pixels exige imagem de fundo');
  const offsetX = data.gridOffsetX ?? 0;
  const offsetY = data.gridOffsetY ?? 0;
  if ((offsetX !== 0 || offsetY !== 0) && data.cellPx === undefined) {
    throw violation('Deslocamento do grid exige imagem de fundo calibrada');
  }
  if (data.scene3d !== undefined && (data.background !== undefined || data.cellPx !== undefined || offsetX !== 0 || offsetY !== 0)) {
    throw violation('Mapa 3D não usa imagem de fundo 2D');
  }
  const sceneDoc = readScene3dJson(ctx, data.scene3d);
  const map: GameMap = {
    id: ctx.deps.newId(),
    name: data.name,
    width: data.width,
    height: data.height,
    background: data.background ?? null,
    cellPx: data.cellPx ?? null,
    ...(offsetX !== 0 ? { gridOffsetX: offsetX } : {}),
    ...(offsetY !== 0 ? { gridOffsetY: offsetY } : {}),
    scene3d: data.scene3d ?? null,
    fog: defaultMapFog(data.width, data.height),
    walls: extractBakedWalls(ctx, sceneDoc),
    lighting: sceneDoc !== undefined ? extractDefaultLightingFrom3dMapDocument(sceneDoc) : defaultMapLighting(),
    lights: [],
    propLightOverrides: {},
    traps: [],
    pins: [],
  };
  const ops: PatchOp[] = [{ op: 'add', path: toPointer('maps', map.id), value: map }];
  if (ctx.current.activeMapId === null) ops.push({ op: 'replace', path: '/activeMapId', value: map.id });
  return ops;
}

function sameMapLighting(a: MapLightingConfig, b: MapLightingConfig): boolean {
  return a.environment === b.environment && a.timeOfDay === b.timeOfDay && a.ambientOverride === b.ambientOverride;
}

export function updateMap(ctx: SessionContext, data: IntentData<'map.update'>): PatchOp[] {
  const map = ctx.map(data.mapId);
  const nextBackground = data.background !== undefined ? data.background : map.background;
  const nextScene3d = data.scene3d !== undefined ? data.scene3d : map.scene3d;
  if (data.scene3d !== undefined) {
    if (nextBackground !== null) throw violation('Não é possível definir cena 3D em um mapa 2D com imagem de fundo');
    ctx.requireAsset(data.scene3d);
  }
  if (data.background !== undefined && data.background !== null) {
    if (nextScene3d !== null) throw violation('Mapa 3D não usa imagem de fundo 2D');
    ctx.requireAsset(data.background);
  }
  const nextCellPx = data.cellPx !== undefined ? data.cellPx : nextBackground === null ? null : map.cellPx;
  if (nextCellPx !== null && nextBackground === null) {
    throw violation('Tamanho de célula em pixels exige imagem de fundo');
  }
  if (nextScene3d !== null && (nextCellPx !== null || (data.gridOffsetX !== undefined && data.gridOffsetX !== 0) || (data.gridOffsetY !== undefined && data.gridOffsetY !== 0))) {
    throw violation('Mapa 3D não usa imagem de fundo 2D');
  }
  const nextOffsetX = nextCellPx === null ? 0 : (data.gridOffsetX ?? map.gridOffsetX ?? 0);
  const nextOffsetY = nextCellPx === null ? 0 : (data.gridOffsetY ?? map.gridOffsetY ?? 0);
  if (((data.gridOffsetX !== undefined && data.gridOffsetX !== 0) || (data.gridOffsetY !== undefined && data.gridOffsetY !== 0)) && nextCellPx === null) {
    throw violation('Deslocamento do grid exige imagem de fundo calibrada');
  }
  const nextWidth = data.width ?? map.width;
  const nextHeight = data.height ?? map.height;
  const resized = nextWidth !== map.width || nextHeight !== map.height;
  if (resized) {
    const maxWorldX = nextWidth * WORLD_UNITS_PER_CELL;
    const maxWorldY = nextHeight * WORLD_UNITS_PER_CELL;
    if (map.pins.some(pin => pin.position.x >= maxWorldX || pin.position.y >= maxWorldY)) {
      throw violation('Remova os marcadores fora dos novos limites do mapa antes de reduzir o tamanho');
    }
    for (const token of Object.values(ctx.current.tokens)) {
      if (token.mapId !== map.id) continue;
      const side = spaceSquares(token.size) * WORLD_UNITS_PER_CELL;
      if (token.position.x + side > maxWorldX || token.position.y + side > maxWorldY) {
        throw violation('Mova ou remova os tokens fora dos novos limites do mapa antes de reduzir o tamanho');
      }
    }
  }
  const ops: PatchOp[] = [];
  if (data.name !== undefined) ops.push({ op: 'replace', path: toPointer('maps', map.id, 'name'), value: data.name });
  if (data.width !== undefined) ops.push({ op: 'replace', path: toPointer('maps', map.id, 'width'), value: data.width });
  if (data.height !== undefined) ops.push({ op: 'replace', path: toPointer('maps', map.id, 'height'), value: data.height });
  if (nextBackground !== map.background) ops.push({ op: 'replace', path: toPointer('maps', map.id, 'background'), value: nextBackground });
  if (nextCellPx !== map.cellPx) ops.push({ op: 'replace', path: toPointer('maps', map.id, 'cellPx'), value: nextCellPx });
  if (nextOffsetX !== (map.gridOffsetX ?? 0)) {
    if (nextOffsetX === 0) {
      ops.push({ op: 'remove', path: toPointer('maps', map.id, 'gridOffsetX') });
    } else {
      ops.push({ op: map.gridOffsetX === undefined ? 'add' : 'replace', path: toPointer('maps', map.id, 'gridOffsetX'), value: nextOffsetX });
    }
  }
  if (nextOffsetY !== (map.gridOffsetY ?? 0)) {
    if (nextOffsetY === 0) {
      ops.push({ op: 'remove', path: toPointer('maps', map.id, 'gridOffsetY') });
    } else {
      ops.push({ op: map.gridOffsetY === undefined ? 'add' : 'replace', path: toPointer('maps', map.id, 'gridOffsetY'), value: nextOffsetY });
    }
  }
  if (data.scene3d !== undefined) ops.push({ op: 'replace', path: toPointer('maps', map.id, 'scene3d'), value: data.scene3d });
  if (resized) {
    const fresh = defaultMapFog(nextWidth, nextHeight);
    ops.push({
      op: 'replace',
      path: toPointer('maps', map.id, 'fog'),
      value: { ...fresh, autoEnabled: map.fog.autoEnabled, visionFeet: map.fog.visionFeet, rememberExplored: map.fog.rememberExplored },
    });
    const keptLights = map.lights.filter((light) =>
      light.attach.kind !== 'point' ||
      (light.attach.x >= 0 && light.attach.x <= nextWidth && light.attach.y >= 0 && light.attach.y <= nextHeight),
    );
    if (keptLights.length !== map.lights.length) {
      ops.push({ op: 'replace', path: toPointer('maps', map.id, 'lights'), value: keptLights });
    }
    const keptTraps = map.traps.filter((trap) => trap.x + trap.size <= nextWidth && trap.y + trap.size <= nextHeight);
    if (keptTraps.length !== map.traps.length) {
      ops.push({ op: 'replace', path: toPointer('maps', map.id, 'traps'), value: keptTraps });
    }
    if (data.scene3d === undefined) {
      const keptWalls = map.walls.filter((w) => w.x1 <= nextWidth && w.x2 <= nextWidth && w.y1 <= nextHeight && w.y2 <= nextHeight);
      if (keptWalls.length !== map.walls.length) {
        ops.push({ op: 'replace', path: toPointer('maps', map.id, 'walls'), value: keptWalls });
      }
    }
    for (const template of Object.values(ctx.current.templates)) {
      if (template.mapId !== map.id) continue;
      if (template.at.x > nextWidth || template.at.y > nextHeight) {
        ops.push({ op: 'remove', path: toPointer('templates', template.id) });
      }
    }
  }
  if (data.scene3d !== undefined) {
    const sceneChanged = data.scene3d !== map.scene3d;
    const prevSceneDoc = sceneChanged && map.scene3d !== null ? readScene3dJson(ctx, map.scene3d) : undefined;
    const sceneDoc = readScene3dJson(ctx, data.scene3d);
    const manualWalls = map.walls.filter((w) => w.source === 'manual' && w.x1 <= nextWidth && w.x2 <= nextWidth && w.y1 <= nextHeight && w.y2 <= nextHeight);
    const bakedWalls = extractBakedWalls(ctx, sceneDoc);
    ops.push({ op: 'replace', path: toPointer('maps', map.id, 'walls'), value: [...manualWalls, ...bakedWalls] });
    if (sceneChanged && sceneDoc !== undefined) {
      const nextLighting = extractDefaultLightingFrom3dMapDocument(sceneDoc);
      const prevDefaultLighting = prevSceneDoc !== undefined ? extractDefaultLightingFrom3dMapDocument(prevSceneDoc) : undefined;
      if ((prevDefaultLighting === undefined || !sameMapLighting(prevDefaultLighting, nextLighting)) && !sameMapLighting(map.lighting, nextLighting)) {
        ops.push({ op: 'replace', path: toPointer('maps', map.id, 'lighting'), value: nextLighting });
      }
    }
    if (sceneDoc !== undefined) {
      const validPropLightIds = new Set(extractPropLightsFrom3dMapDocument(sceneDoc).map((p) => p.id));
      const overrideEntries = Object.entries(map.propLightOverrides);
      const keptOverrides = overrideEntries.filter(([id]) => validPropLightIds.has(id));
      if (keptOverrides.length !== overrideEntries.length) {
        ops.push({ op: 'replace', path: toPointer('maps', map.id, 'propLightOverrides'), value: Object.fromEntries(keptOverrides) });
      }
      if (map.propLightSettings !== undefined) {
        const settingsEntries = Object.entries(map.propLightSettings);
        const keptSettings = settingsEntries.filter(([id]) => validPropLightIds.has(id));
        if (keptSettings.length === 0) {
          ops.push({ op: 'remove', path: toPointer('maps', map.id, 'propLightSettings') });
        } else if (keptSettings.length !== settingsEntries.length) {
          ops.push({ op: 'replace', path: toPointer('maps', map.id, 'propLightSettings'), value: Object.fromEntries(keptSettings) });
        }
      }
    } else if (sceneChanged) {
      if (Object.keys(map.propLightOverrides).length > 0) {
        ops.push({ op: 'replace', path: toPointer('maps', map.id, 'propLightOverrides'), value: {} });
      }
      if (map.propLightSettings !== undefined) {
        ops.push({ op: 'remove', path: toPointer('maps', map.id, 'propLightSettings') });
      }
    }
  } else if (resized) {
    const kept = map.walls.filter((w) => w.x1 <= nextWidth && w.x2 <= nextWidth && w.y1 <= nextHeight && w.y2 <= nextHeight);
    if (kept.length !== map.walls.length) {
      ops.push({ op: 'replace', path: toPointer('maps', map.id, 'walls'), value: kept });
    }
  }
  return ops;
}

/** Um token novo (o do mestre, ou uma criatura invocada com `summon`; nota 0119). */
export function createToken(ctx: SessionContext, data: IntentData<'token.create'>, summon: TokenSummon | null = null, hidden = false): { token: Token; ops: PatchOp[] } {
  const map = ctx.map(data.mapId);
  ctx.requireInside(map, data.position, data.size);
  if (data.monsterId !== undefined && !ctx.deps.monsterExists(data.monsterId)) throw violation('Monstro não encontrado no compêndio');
  ctx.requireAsset(data.image);
  let ownerIds = [...new Set(data.ownerIds ?? [])];
  if (ownerIds.some((id) => ctx.current.players[id] === undefined)) throw violation('Dono do token não está na mesa');
  const linkedCharacter = data.characterId !== undefined ? ctx.current.characters[data.characterId] : undefined;
  if (data.characterId !== undefined && linkedCharacter === undefined) throw violation('Personagem não encontrado');
  if (linkedCharacter && linkedCharacter.editorIds !== undefined) {
    ownerIds = [linkedCharacter.ownerId, ...linkedCharacter.editorIds];
  }
  const token = buildToken(ctx, data, ownerIds, hidden, summon);
  return { token, ops: placeTokenOps(ctx, token) };
}

export function buildToken(ctx: SessionContext, data: IntentData<'token.create'>, ownerIds: string[], hidden: boolean, summon: TokenSummon | null): Token {
  const linkedCharacter = data.characterId ? ctx.current.characters[data.characterId] : undefined;
  // PV próprios só para tokens que não são personagem: os informados, ou a média do monstro.
  const hpMax = data.characterId !== undefined ? undefined : (data.hpMax ?? (data.monsterId !== undefined ? ctx.deps.monsterHpMax(data.monsterId) : undefined));
  const id = ctx.deps.newId();
  const artwork = data.monsterId !== undefined && data.characterId === undefined && data.image === undefined
    ? ctx.deps.packageArtwork?.(ctx.current, 'creature', data.monsterId) : undefined;
  // Variantes de origem (inclusive pesos por repetição) escolhidas pelo Host,
  // derivadas do UUID do token para não consumir a sequência de dados de jogo.
  const variants = (artwork?.variants ?? []).filter(hash => ctx.deps.assetExists(hash));
  const variant = variants.length ? variants[createHash('sha256').update(id).digest().readUInt32BE(0) % variants.length] : undefined;
  const defaultToken = variant ?? (artwork?.token && ctx.deps.assetExists(artwork.token) ? artwork.token : undefined)
    ?? (artwork?.image && ctx.deps.assetExists(artwork.image) ? artwork.image : undefined);
  const portrait = artwork?.image && ctx.deps.assetExists(artwork.image) ? artwork.image : undefined;
  const image = data.image ?? linkedCharacter?.portrait ?? defaultToken ?? null;
  // A mesma imagem já ajustada em outro token da campanha não precisa ser ajustada de novo (nota 0394).
  const look = image === null ? undefined : Object.values(ctx.current.tokens).findLast((t) => t.image === image && t.look !== undefined)?.look;
  // A miniatura acompanha a criatura: o mesmo personagem ou monstro já a tem em outro token (nota 0397).
  const { characterId, monsterId } = data;
  const miniature = characterId === undefined && monsterId === undefined ? undefined
    : Object.values(ctx.current.tokens).findLast((t) => t.miniature !== undefined &&
      (characterId !== undefined ? t.characterId === characterId : t.characterId === null && t.monsterId === monsterId))?.miniature;
  const token: Token = {
    id,
    mapId: data.mapId,
    name: data.name,
    position: data.position,
    size: data.size,
    monsterId: data.monsterId ?? null,
    image,
    ...(look ? { look } : {}),
    ...(miniature ? { miniature } : {}),
    ...(portrait ? { npcPortrait: portrait } : {}),
    ownerIds,
    ...(data.characterId === undefined && data.monsterId !== undefined ? { npcJournal: [], npcBiography: {} } : {}),
    characterId: data.characterId ?? null,
    hp: hpMax !== undefined ? { max: hpMax, damage: 0, temp: 0 } : null,
    conditions: NO_CONDITIONS,
    spellEffects: [],
    uses: { spent: {}, lair: false },
    concentration: null,
    visionFeet: null,
    visionMode: null,
    visionStatuses: [],
    rotation: 0,
    elevation: 0,
    hidden,
    dead: false,
    summon,
    form: null,
    shift: null,
    mounted: null,
    underwater: false,
    resized: null,
  };
  return token;
}

export function placeTokenOps(ctx: SessionContext, token: Token): PatchOp[] {
  const { ownerIds } = token;
  const map = ctx.map(token.mapId);
  ctx.requireInside(map, token.position, token.size);
  const ops: PatchOp[] = [{ op: 'add', path: toPointer('tokens', token.id), value: token }];
  const charOwner = token.characterId !== null ? ctx.current.characters[token.characterId]?.ownerId : undefined;
  const targetOwners = charOwner !== undefined && !ownerIds.includes(charOwner) ? [...ownerIds, charOwner] : ownerIds;
  ops.push(...recordExploredOps(ctx, map, [...Object.values(ctx.current.tokens), token], targetOwners.length > 0 ? targetOwners : [token.id]));
  return ops;
}

/**
 * Tira o token da mesa: o que a Concentração do monstro mantinha sai com ele
 * (nota 0068), e com ele as salvaguardas e inspirações que esperavam, o lugar
 * no combate e as luzes presas a ele.
 */
export function removeToken(ctx: SessionContext, playerId: string, token: Token): PatchOp[] {
  return [
    ...endTokenConcentration(ctx, playerId, token, 'ended'),
    ...dropPendingSaves(ctx, token.id),
    ...dropInspirationWaits(ctx, { tokenId: token.id }),
    ...clearTokenFromTargets(ctx, token.id),
    { op: 'remove', path: toPointer('tokens', token.id) },
    ...leaveCombat(ctx, playerId, token.id),
    ...removeTokenLights(ctx, token.id),
  ];
}

/** O mestre esconde ou revela um token para os jogadores (seção 2.12, nota 0070). */
export function setTokenHidden(ctx: SessionContext, data: IntentData<'token.hidden'>): PatchOp[] {
  const token = ctx.token(data.tokenId);
  return [{ op: 'replace', path: toPointer('tokens', token.id, 'hidden'), value: data.hidden }];
}

/**
 * O mestre marca ou desmarca um token como morto (override manual, nota 0070).
 * Em um token ligado a personagem, mantém `deathSaves.dead` sincronizado.
 */
export function setTokenDead(ctx: SessionContext, playerId: string, data: IntentData<'token.dead'>): PatchOp[] {
  const token = ctx.token(data.tokenId);
  const ops: PatchOp[] = [{ op: 'replace', path: toPointer('tokens', token.id, 'dead'), value: data.dead }];
  if (token.characterId !== null) {
    const character = ctx.current.characters[token.characterId];
    if (character && character.deathSaves.dead !== data.dead) {
      const deathSaves = { ...character.deathSaves, dead: data.dead };
      ops.push({ op: 'replace', path: toPointer('characters', character.id, 'deathSaves'), value: deathSaves });
      ops.push(deathStateEntry(ctx, playerId, character, 'gm', deathSaves, [data.dead ? 'Marcado como morto pelo mestre' : 'Revivido pelo mestre']));
      ops.push(...concentrationBreaks(ctx, playerId, character, character.conditions, deathSaves));
    }
  } else if (data.dead) {
    ops.push(...endTokenConcentration(ctx, playerId, token, 'dead'));
  }
  return ops;
}
