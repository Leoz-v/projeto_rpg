import { isPartyTransferToken, planPartyArrival } from '../../shared/party-transfer';
import { type IntentData, MAX_MAP_LIGHTS, type PatchOp, toPointer } from '../../shared/protocol';
import { type SessionContext, violation } from './context';
import { recordExploredOps } from './fog';

export function transferParty(ctx: SessionContext, data: IntentData<'map.transfer_party'>): PatchOp[] {
  if (ctx.current.combat !== null) throw violation('Encerre o combate antes de transferir o grupo.');
  const { fromMapId, toMapId, arrival, placements } = data;
  if (ctx.current.activeMapId !== fromMapId || fromMapId === toMapId) {
    throw violation('A cena de origem mudou. Planeje a transferência novamente.');
  }
  const from = ctx.map(fromMapId);
  const to = ctx.map(toMapId);
  if (to.scene3d !== null) throw violation('Escolha uma cena 2D como destino.');
  const travelers = placements.map(p => ctx.token(p.tokenId));
  const moving = new Set(travelers.map(t => t.id));
  const tokens = Object.values(ctx.current.tokens);
  if (travelers.some(t => t.mapId !== fromMapId || !isPartyTransferToken(t))) {
    throw violation('Selecione apenas tokens do grupo na cena ativa.');
  }
  if (travelers.some(t => t.mounted !== null) || tokens.some(t => t.mounted && moving.has(t.mounted.tokenId))) {
    throw violation('Desmonte os viajantes antes de transferir o grupo.');
  }
  const plan = planPartyArrival(to, arrival, travelers, tokens.filter(t => t.mapId === toMapId));
  if (!plan || plan.length !== placements.length || plan.some((p, i) => {
    const placement = placements.at(i);
    return placement === undefined || p.tokenId !== placement.tokenId
      || p.position.x !== placement.position.x || p.position.y !== placement.position.y;
  })) {
    throw violation('A prévia de chegada mudou ou não há espaço para o grupo.');
  }
  const moved = new Map(plan.map(p => [p.tokenId, {
    ...ctx.token(p.tokenId),
    position: p.position, mapId: toMapId, elevation: 0, underwater: false,
  }]));
  const attached = from.lights.filter(l => l.attach.kind === 'token' && moving.has(l.attach.tokenId));
  const lights = [...to.lights, ...attached];
  if (lights.length > MAX_MAP_LIGHTS) throw violation('O limite de luzes da cena de destino foi atingido.');
  const ops: PatchOp[] = [...moved.values()].map(token => ({
    op: 'replace', path: toPointer('tokens', token.id), value: token,
  }));
  if (attached.length) {
    const attachedIds = new Set(attached.map(l => l.id));
    ops.push(
      { op: 'replace', path: toPointer('maps', fromMapId, 'lights'), value: from.lights.filter(l => !attachedIds.has(l.id)) },
      { op: 'replace', path: toPointer('maps', toMapId, 'lights'), value: lights },
    );
  }
  ops.push(...recordExploredOps(ctx, { ...to, lights }, tokens.map(t => moved.get(t.id) ?? t)));
  ops.push({ op: 'replace', path: '/activeMapId', value: toMapId });
  return ops;
}
