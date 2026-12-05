import { MOUNT_FALL_DC, mountMovementCost, mountProblem, spaceSquares } from 'rules-engine';
import { type IntentData, type PatchOp, type Point, type Role, type SessionState, type Token, toPointer, WORLD_UNITS_PER_CELL } from '../../shared/protocol';
import { rollSaves } from './attacks';
import { ordered } from './combat';
import { notAllowed, type SessionContext, violation } from './context';
import { ConditionLedger, imposeConditions } from './spell-effects';

/**
 * Combate montado e debaixo d'água (nota 0136): montar liga quem monta à
 * montaria (os dois andam juntos; a controlada age na iniciativa de quem
 * monta); cair da montaria quando um dos dois fica Caído; e marcar os tokens
 * submersos. Funções do executor da sessão.
 */

/** Quem monta fica no meio do espaço da montaria. */
function seat(rider: Token, mount: Token): Point {
  const offset = ((spaceSquares(mount.size) - spaceSquares(rider.size)) / 2) * WORLD_UNITS_PER_CELL;
  return { x: mount.position.x + offset, y: mount.position.y + offset };
}

/** O token que monta esta montaria, se houver. */
export function riderOf(state: Pick<SessionState, 'tokens'>, mountId: string): Token | undefined {
  return Object.values(state.tokens).find((t) => t.mounted?.tokenId === mountId);
}

/** O Deslocamento de caminhada do token: o da ficha ou o do bloco. */
function walkSpeed(ctx: SessionContext, token: Token): number | undefined {
  if (token.characterId !== null) {
    const character = ctx.current.characters[token.characterId];
    return character ? ctx.deps.characterSheet(character)?.speed.walk.total : undefined;
  }
  return ctx.blockOf(token)?.speed.walk;
}

function mountEntry(ctx: SessionContext, playerId: string, rider: Token, mount: Token | undefined, event: 'mounted' | 'dismounted' | 'fell', notes: readonly string[]): PatchOp {
  return ctx.appendChat({ kind: 'mount', ...ctx.entryBase(playerId), riderName: rider.name, mountName: mount?.name ?? 'montaria', event, notes: notes.slice(0, 50).map((n) => n.slice(0, 200)) });
}

/**
 * Monta: o mestre, ou quem controla os dois tokens. O Host confere o tamanho,
 * os 5 ft e que ninguém está montado ali; quem monta vai para o meio da
 * montaria, e a controlada passa para a iniciativa de quem monta.
 */
export function mountToken(ctx: SessionContext, playerId: string, role: Role, data: IntentData<'token.mount'>): PatchOp[] {
  const rider = ctx.token(data.riderTokenId);
  const mount = ctx.token(data.mountTokenId);
  if (role !== 'gm' && !(ctx.controls(playerId, rider) && ctx.controls(playerId, mount))) throw notAllowed('Só o mestre, ou quem controla os dois tokens, monta');
  if (rider.id === mount.id) throw violation('Um token não monta em si mesmo');
  if (rider.mapId !== mount.mapId) throw violation('Os dois tokens precisam estar no mesmo mapa');
  if (rider.mounted) throw violation(`${rider.name} já está montado`);
  if (mount.mounted) throw violation(`${mount.name} está montado em outra criatura`);
  if (riderOf(ctx.current, rider.id)) throw violation(`${rider.name} é montaria de outra criatura`);
  const other = riderOf(ctx.current, mount.id);
  if (other) throw violation(`${other.name} já está montado em ${mount.name}`);
  const problem = mountProblem(rider.size, mount.size);
  if (problem !== undefined) throw violation(problem);
  const distance = ctx.distanceBetween(rider, mount);
  if (distance !== undefined && distance > 5) throw violation(`${mount.name} precisa estar a até 5 ft de ${rider.name}`);
  const speed = walkSpeed(ctx, rider);
  const notes = [
    ...(speed !== undefined ? [`Custa ${mountMovementCost(speed)} ft de movimento (metade do Deslocamento)`] : ['Custa metade do Deslocamento']),
    data.controlled
      ? 'Montaria controlada: age na iniciativa de quem monta, só com Dash, Disengage ou Dodge, e anda como quem monta mandar'
      : 'Montaria independente: fica na iniciativa dela e age como quiser',
    'A montaria precisa aceitar quem monta e, para ser controlada, ser treinada para isso (o mestre confere)',
  ];
  const ops: PatchOp[] = [
    { op: 'replace', path: toPointer('tokens', rider.id, 'mounted'), value: { tokenId: mount.id, controlled: data.controlled } },
    { op: 'replace', path: toPointer('tokens', rider.id, 'position'), value: seat(rider, mount) },
  ];
  // A controlada passa a agir logo depois de quem monta, na mesma iniciativa.
  const combat = ctx.current.combat;
  const leader = combat?.combatants.find((c) => c.tokenId === rider.id);
  if (combat && leader && data.controlled && combat.combatants.some((c) => c.tokenId === mount.id)) {
    const combatants = combat.combatants.map((c) => (c.tokenId === mount.id ? { ...c, initiative: leader.initiative, modifier: leader.modifier, follows: rider.id } : c));
    const order = ordered(ctx, combatants, combat.combatants[combat.turn]?.tokenId);
    ops.push(ctx.replaceCombat({ ...combat, combatants: order.combatants, turn: order.turn }));
    notes.push(`${mount.name} agora age logo depois de ${rider.name}`);
  }
  return [...ops, mountEntry(ctx, playerId, rider, mount, 'mounted', notes)];
}

/** Desmonta: o mestre, ou quem controla quem monta. Custa metade do Deslocamento; o token fica onde está (o mestre ou o jogador o move). */
export function dismountToken(ctx: SessionContext, playerId: string, role: Role, data: IntentData<'token.dismount'>): PatchOp[] {
  const rider = ctx.token(data.riderTokenId);
  if (role !== 'gm' && !ctx.controls(playerId, rider)) throw notAllowed('Você não controla este token');
  if (!rider.mounted) throw violation(`${rider.name} não está montado`);
  const mount = ctx.current.tokens[rider.mounted.tokenId];
  const speed = walkSpeed(ctx, rider);
  return [
    { op: 'replace', path: toPointer('tokens', rider.id, 'mounted'), value: null },
    mountEntry(ctx, playerId, rider, mount, 'dismounted', [speed !== undefined ? `Custa ${mountMovementCost(speed)} ft de movimento (metade do Deslocamento)` : 'Custa metade do Deslocamento']),
  ];
}

/**
 * Antes de mover: quem monta uma montaria independente não anda sozinho (ela
 * age como quiser). Os outros casos movem os dois.
 */
export function mountedMoveProblem(ctx: SessionContext, token: Token): string | undefined {
  if (token.mounted && !token.mounted.controlled) return `${token.name} monta uma montaria independente: ela se move por conta própria (desmonte para andar)`;
  return undefined;
}

/** Ao mover um token para `to`: o parceiro (quem monta ou a montaria) e para onde ele vai, o mesmo tanto. */
export function mountPartnerMove(ctx: SessionContext, token: Token, to: Point): { partner: Token; to: Point } | undefined {
  const dx = to.x - token.position.x;
  const dy = to.y - token.position.y;
  if (dx === 0 && dy === 0) return undefined;
  const partner = token.mounted ? ctx.current.tokens[token.mounted.tokenId] : riderOf(ctx.current, token.id);
  if (!partner || partner.mapId !== token.mapId) return undefined;
  return { partner, to: { x: partner.position.x + dx, y: partner.position.y + dy } };
}

/** Caído no estado: as condições do personagem do token ou as do próprio token. */
function proneIn(state: Pick<SessionState, 'characters'>, token: Token): boolean {
  const conditions = token.characterId !== null ? state.characters[token.characterId]?.conditions : token.conditions;
  return conditions?.active.some((c) => c.condition === 'prone') ?? false;
}

/**
 * Depois de cada mudança: a montaria que saiu da mesa larga quem monta; e
 * quem monta ou a montaria que acabou de ficar Caído faz a salvaguarda de
 * Destreza CD 10, ou cai, Caído, a até 5 ft da montaria.
 */
export function mountAftermath(ctx: SessionContext, playerId: string, before: SessionState): PatchOp[] {
  const ops: PatchOp[] = [];
  const ledger = new ConditionLedger(ctx);
  for (const rider of Object.values(ctx.current.tokens)) {
    if (!rider.mounted) continue;
    const mount = ctx.current.tokens[rider.mounted.tokenId];
    if (!mount || mount.mapId !== rider.mapId) {
      ops.push({ op: 'replace', path: toPointer('tokens', rider.id, 'mounted'), value: null }, mountEntry(ctx, playerId, rider, mount, 'dismounted', ['A montaria saiu da mesa']));
      continue;
    }
    const riderBefore = before.tokens[rider.id];
    const mountBefore = before.tokens[mount.id];
    if (!riderBefore?.mounted || !mountBefore) continue;
    const fallen = [rider, mount].filter((t, i) => proneIn(ctx.current, t) && !proneIn(before, i === 0 ? riderBefore : mountBefore));
    if (fallen.length === 0) continue;
    const name = 'Cair da montaria';
    const saves = rollSaves(ctx, playerId, {
      actorName: name,
      effect: { name, ability: 'dex', dc: MOUNT_FALL_DC, damage: [], onSuccess: 'none', conditions: [] },
      targets: [rider],
      against: undefined,
      visibility: 'public',
    });
    ops.push(...saves.ops);
    if (saves.failed.some((t) => t.id === rider.id)) {
      ops.push({ op: 'replace', path: toPointer('tokens', rider.id, 'mounted'), value: null });
      if (!proneIn(ctx.current, rider)) ops.push(...imposeConditions(ctx, playerId, ledger, rider, ['prone'], {}, name).ops);
      ops.push(mountEntry(ctx, playerId, rider, mount, 'fell', [`${fallen.map((t) => t.name).join(' e ')} ficou Caído`, 'Cai Caído num espaço livre a até 5 ft da montaria (mova o token)']));
    }
  }
  return ops;
}

/** O mestre marca ou desmarca os tokens debaixo d'água. */
export function setUnderwater(ctx: SessionContext, data: IntentData<'token.underwater'>): PatchOp[] {
  return [...new Set(data.tokenIds)].map((id) => ({ op: 'replace', path: toPointer('tokens', ctx.token(id).id, 'underwater'), value: data.underwater }));
}
