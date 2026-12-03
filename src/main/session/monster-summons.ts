import { type DamagePart, limbSevered, severedLimbOf, spaceSquares, splitHalves, splitTriggered } from 'rules-engine';
import { type ChatEntry, type IntentData, type PatchOp, type Role, type SessionState, type Token, toPointer, WORLD_UNITS_PER_CELL } from '../../shared/protocol';
import { ordered } from './combat';
import { type SessionContext, violation } from './context';
import { createToken, removeToken } from './map-tokens';
import { traitsOf } from './monster-traits';
import { joinSummoner } from './summons';

/**
 * Monstros que criam criaturas sem ação de invocar (nota 0120): o Split do
 * Black Pudding e do Ochre Jelly (a Reação, com o botão do mestre na entrada
 * do dano) e o Loathsome Limbs do Troll (automático no fim de cada turno).
 * Funções do executor da sessão (`HostSession`).
 */

/** O uso do Split que o dano disparou, para a entrada `damage_applied`; sem Reação no combate, nada. */
export function splitOffer(ctx: SessionContext, token: Token, before: { max: number; damage: number }, after: { max: number; damage: number }, parts: readonly DamagePart[]): { actionId: string; name: string } | undefined {
  const creature = token.monsterId !== null && token.characterId === null ? ctx.deps.creature(token.monsterId) : undefined;
  const action = creature?.actions.find((a) => a.kind === 'text' && a.split !== undefined);
  if (action?.kind !== 'text' || !action.split) return undefined;
  if (ctx.current.combat?.usedReactions?.some((r) => r.tokenId === token.id)) return undefined;
  return splitTriggered(action.split, token.size, before, after, parts) ? { actionId: action.id, name: action.name.slice(0, 100) } : undefined;
}

/**
 * O mestre divide o monstro (nota 0120): duas criaturas um tamanho menores,
 * com metade dos PV atuais cada, no espaço dele (a segunda ao lado), na
 * iniciativa dele. Gasta a Reação no combate. Uma vez por entrada.
 */
export function splitMonster(ctx: SessionContext, playerId: string, role: Role, data: IntentData<'monster.split'>): PatchOp[] {
  ctx.requireGm(role);
  const entry = ctx.current.chat.find((e) => e.id === data.entryId);
  if (entry?.kind !== 'damage_applied' || !entry.split) throw violation('Este dano não disparou um Split');
  if (ctx.current.chat.some((e) => e.kind === 'summoned' && e.entryOf === entry.id)) throw violation('Este Split já foi usado');
  const token = ctx.current.tokens[entry.targetTokenId];
  if (!token?.hp) throw violation('O monstro não está mais no mapa');
  if (ctx.current.combat?.usedReactions?.some((r) => r.tokenId === token.id)) throw violation(`${token.name} já usou a Reação: ela volta no início do próximo turno`);
  const halves = splitHalves(token.size, token.hp);
  if (!halves) throw violation(`${token.name} não pode se dividir`);
  const map = ctx.map(token.mapId);
  const side = spaceSquares(halves.size) * WORLD_UNITS_PER_CELL;
  // A segunda ao lado da primeira: à direita, ou abaixo, ou à esquerda, dentro do mapa.
  const spots = [
    { x: token.position.x + side, y: token.position.y },
    { x: token.position.x, y: token.position.y + side },
    { x: token.position.x - side, y: token.position.y },
  ];
  const inside = (p: { x: number; y: number }) => p.x >= 0 && p.y >= 0 && p.x + side <= map.width * WORLD_UNITS_PER_CELL && p.y + side <= map.height * WORLD_UNITS_PER_CELL;
  const second = spots.find(inside) ?? token.position;
  const leader = ctx.current.combat?.combatants.find((c) => c.tokenId === token.id);
  const created: Token[] = [];
  const make = (position: Token['position'], suffix: string) => (): PatchOp[] => {
    const made = createToken(ctx, { mapId: map.id, name: `${token.name} ${suffix}`.slice(0, 100), position, size: halves.size, ...(token.monsterId !== null ? { monsterId: token.monsterId } : {}), ownerIds: token.ownerIds, hpMax: halves.hp });
    created.push(made.token);
    // As condições do original ficam nas duas.
    return [...made.ops, { op: 'replace', path: toPointer('tokens', made.token.id, 'conditions'), value: token.conditions }];
  };
  return ctx.inSequence(removeToken(ctx, playerId, token), [
    make(token.position, '(a)'),
    make(second, '(b)'),
    () => {
      // Na iniciativa do original, com a Reação gasta.
      const combat = ctx.current.combat;
      if (!combat || !leader) return [];
      const combatants = [...combat.combatants, ...created.map((t) => ({ tokenId: t.id, initiative: leader.initiative, modifier: leader.modifier }))];
      const order = ordered(ctx, combatants, combat.combatants[combat.turn]?.tokenId);
      const used = [...(combat.usedReactions ?? []), ...created.map((t) => ({ tokenId: t.id, round: combat.round }))];
      return [ctx.replaceCombat({ ...combat, combatants: order.combatants, turn: order.turn, usedReactions: used })];
    },
    () => [
      ctx.appendChat({
        kind: 'summoned',
        ...ctx.entryBase(playerId),
        entryOf: entry.id,
        tokenId: token.id,
        summonerName: token.name,
        sourceName: entry.split?.name ?? 'Split',
        creatures: created.map((t) => ({ tokenId: t.id, name: t.name })),
        notes: [`${halves.hp} PV cada, um tamanho menor`],
      }),
    ],
  ]);
}

/** Soma o dano por tipo do turno nos monstros com membros decepáveis (Loathsome Limbs; nota 0120). */
export function recordTurnDamage(ctx: SessionContext, token: Token, parts: readonly DamagePart[]): PatchOp[] {
  const combat = ctx.current.combat;
  if (!combat || !severedLimbOf(traitsOf(ctx, token))) return [];
  const turnDamage = [...(combat.turnDamage ?? [])];
  for (const part of parts) {
    if (part.amount <= 0) continue;
    const i = turnDamage.findIndex((d) => d.tokenId === token.id && d.damageType === part.type);
    const before = turnDamage[i];
    if (before) turnDamage[i] = { ...before, amount: before.amount + part.amount };
    else turnDamage.push({ tokenId: token.id, damageType: part.type, amount: part.amount });
  }
  return [ctx.replaceCombat({ ...combat, turnDamage: turnDamage.slice(-200) })];
}

/** O contador de membros perdidos, nos usos do monstro (some ao crescerem de novo). */
const LIMBS = 'severed_limbs';

/**
 * No fim de cada turno (nota 0120): o monstro Sangrando que sofreu o dano do
 * tipo no turno perde um membro. O membro nasce no espaço dele, age logo
 * depois dele, e o monstro ganha 1 nível de Exaustão. O dano do turno zera
 * depois (`advanceTurn`).
 */
export function severLimbs(ctx: SessionContext, playerId: string): PatchOp[] {
  const combat = ctx.current.combat;
  if (!combat?.turnDamage?.length) return [];
  const steps: (() => PatchOp[])[] = [];
  for (const id of new Set(combat.turnDamage.map((d) => d.tokenId))) {
    const token = ctx.current.tokens[id];
    const limb = token ? severedLimbOf(traitsOf(ctx, token)) : undefined;
    if (!token?.hp || !limb) continue;
    const taken = Object.fromEntries(combat.turnDamage.filter((d) => d.tokenId === id).map((d) => [d.damageType, d.amount]));
    if (!limbSevered(limb, token.hp, taken)) continue;
    const creature = ctx.deps.creature(limb.monsterId);
    if (!creature) continue;
    steps.push(() => {
      const current = ctx.token(id);
      const made = createToken(ctx, { mapId: current.mapId, name: creature.name, position: current.position, size: creature.size[0] ?? 'small', monsterId: creature.id, ownerIds: current.ownerIds }, { by: { tokenId: id }, source: limb.name.slice(0, 100), key: LIMBS });
      const from = current.conditions.exhaustion;
      const to = Math.min(6, from + 1);
      const lost = (current.uses.spent[LIMBS] ?? 0) + 1;
      return [
        ...made.ops,
        { op: 'replace', path: toPointer('tokens', id, 'conditions'), value: { ...current.conditions, exhaustion: to } },
        { op: 'replace', path: toPointer('tokens', id, 'uses'), value: { ...current.uses, spent: { ...current.uses.spent, [LIMBS]: lost } } },
        ...joinSummoner(ctx, playerId, 'after', current, [made.token]),
        ctx.appendChat({ kind: 'summoned', ...ctx.entryBase(playerId), tokenId: id, summonerName: current.name, sourceName: limb.name.slice(0, 100), creatures: [{ tokenId: made.token.id, name: made.token.name }], notes: [`${current.name} perdeu um membro: Exaustão ${to}`] }),
      ];
    });
  }
  return steps.length > 0 ? ctx.inSequence([], steps) : [];
}

/**
 * Os membros crescem de novo quando o monstro recupera PV (nota 0120): sai a
 * Exaustão dos membros perdidos. Compara com o estado de antes da mudança.
 */
export function regrowLimbs(ctx: SessionContext, playerId: string, before: SessionState): PatchOp[] {
  const ops: PatchOp[] = [];
  for (const token of Object.values(ctx.current.tokens)) {
    const lost = token.uses.spent[LIMBS] ?? 0;
    const was = before.tokens[token.id]?.hp;
    if (lost === 0 || !token.hp || !was || token.hp.damage >= was.damage) continue;
    const from = token.conditions.exhaustion;
    const to = Math.max(0, from - lost);
    const spent = Object.fromEntries(Object.entries(token.uses.spent).filter(([key]) => key !== LIMBS));
    const entry: ChatEntry = { kind: 'condition_changed', ...ctx.entryBase(playerId), target: { tokenId: token.id }, targetName: token.name, change: { kind: 'exhaustion', from, to }, notes: ['Os membros cresceram de novo'] };
    ops.push(
      { op: 'replace', path: toPointer('tokens', token.id, 'conditions'), value: { ...token.conditions, exhaustion: to } },
      { op: 'replace', path: toPointer('tokens', token.id, 'uses'), value: { ...token.uses, spent } },
      ctx.appendChat(entry),
    );
  }
  return ops;
}
