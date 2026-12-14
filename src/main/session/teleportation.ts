import {
  computeMapLightGrid, computeTokenVisionGrid,
  type PatchOp, type Point, type Role, type Token,
  toPointer,
} from '../../shared/protocol';
import { teleportDestinationProblem, teleportDestinationVisible } from '../../shared/teleportation';
import { type SessionContext, notAllowed, violation } from './context';
import { recordExploredOps } from './fog';
import { riderOf } from './mounts';
import { zoneSavesOnEnter } from './spell-zones';
import { trapsOnMove } from './traps';

type TeleportPolicy = { distanceFeet: number; requiresSight: boolean; requiresUnoccupiedSpace: true };

/** Host-only: call from a validated spell resolution, never from ordinary token.move. */
export function teleportSelf(ctx: SessionContext, playerId: string, role: Role, token: Token, destination: Point, policy: TeleportPolicy): PatchOp[] {
  if (role !== 'gm' && !ctx.controls(playerId, token)) throw notAllowed('Você não controla este token');
  const map = ctx.map(token.mapId);
  if (token.dead) throw violation('Token derrotado não pode se teleportar');
  // Elevation, layers and mounted links require their own destination resolver.
  if (map.scene3d !== null || token.elevation !== 0 || token.mounted || riderOf(ctx.current, token.id)) {
    throw violation('Teleporte automático disponível apenas em mapa 2D, ao nível do solo e sem montaria');
  }
  const tokens = Object.values(ctx.current.tokens);
  const problem = teleportDestinationProblem(map, token, destination, tokens, policy.distanceFeet);
  if (problem === 'range') throw violation('Destino fora do alcance do teleporte');
  if (problem !== undefined) throw violation('Destino indisponível para teleporte');
  if (policy.requiresSight) {
    const profile = ctx.vision.profileFor(ctx.current, token, map);
    const light = computeMapLightGrid(map, tokens);
    const vision = computeTokenVisionGrid(map, token, profile, light);
    if (!teleportDestinationVisible(map, token, destination, vision)) {
      throw violation('Destino indisponível para teleporte');
    }
  }
  const moved = { ...token, position: destination };
  const ops: PatchOp[] = [{ op: 'replace', path: toPointer('tokens', token.id, 'position'), value: destination }];
  const charOwner = token.characterId !== null ? ctx.current.characters[token.characterId]?.ownerId : undefined;
  const owners = charOwner !== undefined && !token.ownerIds.includes(charOwner) ? [...token.ownerIds, charOwner] : token.ownerIds;
  ops.push(...recordExploredOps(ctx, map, tokens.map(t => t.id === token.id ? moved : t), owners.length ? owners : [token.id]));
  // Both helpers test entering the destination footprint, not crossing a route.
  return ctx.inSequence(ops, [
    () => trapsOnMove(ctx, playerId, map, moved, token.position),
    ...(ctx.current.combat ? [() => zoneSavesOnEnter(ctx, playerId, token)] : []),
  ]);
}
