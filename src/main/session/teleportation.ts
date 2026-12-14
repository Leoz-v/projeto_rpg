import {
  computeMapLightGrid, computeTokenVisionGrid,
  type PatchOp, type Point, type Role, type Token,
  toPointer,
} from '../../shared/protocol';
import { teleportDestinationProblem, teleportMapSight, terrainTeleportLandingIssue, terrainTeleportDestinationVisible, TELEPORT_LANDING_MESSAGES } from '../../shared/teleportation';
import { type SessionContext, notAllowed, violation } from './context';
import { recordExploredOps } from './fog';
import { riderOf } from './mounts';
import { zoneSavesOnEnter } from './spell-zones';
import { trapsOnMove } from './traps';

export type TeleportPolicy = { distanceFeet: number; requiresSight: boolean; requiresUnoccupiedSpace: true };

/** Host-only movement primitive. The calling spell/item/feature must first
 * authorize the ability, its resource cost, subject and use timing. This
 * primitive independently enforces token control and destination legality. */
export function teleportToken(ctx: SessionContext, playerId: string, role: Role, token: Token, destination: Point, policy: TeleportPolicy): PatchOp[] {
  if (role !== 'gm' && !ctx.controls(playerId, token)) throw notAllowed('Você não controla este token');
  const map = ctx.map(token.mapId);
  if (token.dead) throw violation('Token derrotado não pode se teleportar');
  if (token.mounted || riderOf(ctx.current, token.id)) throw violation('Teleporte automático sem montaria');
  const scene = map.scene3d !== null ? ctx.sceneGeometry.sceneFor(map) : undefined;
  const hf = scene?.heightfield;
  if (map.scene3d !== null && (!hf || !scene?.terrainTeleportSupported)) {
    throw violation('Teleporte 3D requer geometria de colisão atualizada e sem líquidos; salve o mapa no editor ou resolva manualmente');
  }
  if ((!hf && token.elevation !== 0) || token.elevation < 0) throw violation('Camada ou elevação de origem não suportada');
  const tokens = Object.values(ctx.current.tokens);
  const problem = hf
    ? terrainTeleportLandingIssue(map, hf, token, destination, tokens, policy.distanceFeet, scene?.teleportModels ?? [])
    : teleportDestinationProblem(map, token, destination, tokens, policy.distanceFeet);
  if (problem === 'range') throw violation(TELEPORT_LANDING_MESSAGES.range);
  if (problem === 'bounds') throw violation(TELEPORT_LANDING_MESSAGES.bounds);
  if (problem !== undefined) throw violation(role==='gm'&&problem!=='blocked'
    ? TELEPORT_LANDING_MESSAGES[problem] : 'Destino indisponível: espaço ou apoio bloqueado');
  if(policy.requiresSight&&!map.fog.autoEnabled){
    if(teleportMapSight(map,token,destination)!==true)throw violation('Destino fora da área revelada');
  } else if (policy.requiresSight) {
    const profile = ctx.vision.profileFor(ctx.current, token, map);
    const light = computeMapLightGrid(map, tokens, hf ? { heightfield: hf, bakedPropLights: scene?.bakedPropLights ?? [] } : undefined);
    const visible = hf
      ? terrainTeleportDestinationVisible(map, hf, token, destination, profile, light, scene?.teleportModels ?? [])
      : teleportMapSight(map, token, destination, computeTokenVisionGrid(map, token, profile, light));
    if (!visible) {
      throw violation('Destino sem visão confirmada pelo conjurador');
    }
  }
  const moved = { ...token, position: destination, elevation: 0 };
  const ops: PatchOp[] = [{ op: 'replace', path: toPointer('tokens', token.id, 'position'), value: destination }];
  if (token.elevation !== 0) ops.push({ op: 'replace', path: toPointer('tokens', token.id, 'elevation'), value: 0 });
  const charOwner = token.characterId !== null ? ctx.current.characters[token.characterId]?.ownerId : undefined;
  const owners = charOwner !== undefined && !token.ownerIds.includes(charOwner) ? [...token.ownerIds, charOwner] : token.ownerIds;
  ops.push(...recordExploredOps(ctx, map, tokens.map(t => t.id === token.id ? moved : t), owners.length ? owners : [token.id]));
  // Both helpers test entering the destination footprint, not crossing a route.
  return ctx.inSequence(ops, [
    () => trapsOnMove(ctx, playerId, map, moved, token.position),
    ...(ctx.current.combat ? [() => zoneSavesOnEnter(ctx, playerId, token)] : []),
  ]);
}
