import { aurasOf, footprintInArea, placeArea } from 'rules-engine';
import type { PatchOp, SessionState, Token } from '../../shared/protocol';
import { rollSaves } from './attacks';
import { untilNextTurn } from './conditions';
import type { SessionContext } from './context';
import { traitDamage } from './monster-damage';
import { sideOf, traitsOf } from './monster-traits';
import { ConditionLedger, imposeConditions } from './spell-effects';
import { footprintOf } from './templates';

/**
 * Auras dos monstros (nota 0100), pela distância no mapa (escolha do
 * usuário): o dano em quem está na Emanação no fim do turno do dono (Fire
 * Aura) e a salvaguarda de quem começa o turno dentro dela (Fear Aura,
 * Stench). A Emanação é a do gabarito (`rules-engine/areas`). Funções do
 * executor da sessão (`HostSession`), sobre o `SessionContext`.
 */

/** O token está na Emanação de `radius` ft em volta do dono. */
function inAura(owner: Token, token: Token, radius: number): boolean {
  if (token.id === owner.id || token.mapId !== owner.mapId || token.dead) return false;
  return footprintInArea(placeArea({ shape: 'emanation', radius }, { at: { x: 0, y: 0 }, from: footprintOf(owner) }), footprintOf(token));
}

/** O dano das auras no fim do turno do dono, proposto ao mestre. */
export function auraDamage(ctx: SessionContext, playerId: string, state: SessionState, owner: Token): PatchOp[] {
  if (owner.dead) return [];
  const incapacitated = ctx.conditionsOf(owner).conditions.has('incapacitated');
  return aurasOf(traitsOf(ctx, owner), 'owner_turn_end').flatMap(({ name, aura }) => {
    if (!aura.damage || (aura.notWhileIncapacitated && incapacitated)) return [];
    const targets = Object.values(state.tokens).filter((t) => inAura(owner, t, aura.radius));
    return targets.length > 0 ? traitDamage(ctx, playerId, owner, name, aura.damage, targets, { visibility: 'public' }) : [];
  });
}

/**
 * As salvaguardas das auras no início do turno de quem está dentro: na
 * falha, as condições até o início do próximo turno dele; com
 * `immuneOnSuccess`, quem já salvou contra esta aura deste monstro fica imune.
 */
export function auraSaves(ctx: SessionContext, playerId: string, state: SessionState, tokenId: string): PatchOp[] {
  const target = state.tokens[tokenId];
  if (!target || target.dead) return [];
  const ops: PatchOp[] = [];
  for (const owner of Object.values(state.tokens)) {
    if (owner.characterId !== null || owner.monsterId === null || owner.dead || owner.id === target.id || owner.mapId !== target.mapId) continue;
    const incapacitated = ctx.conditionsOf(owner).conditions.has('incapacitated');
    for (const { name, aura } of aurasOf(traitsOf(ctx, owner), 'turn_start')) {
      if (!aura.save || (aura.notWhileIncapacitated && incapacitated)) continue;
      if (aura.enemiesOnly && sideOf(owner) === sideOf(target)) continue;
      if (!inAura(owner, target, aura.radius)) continue;
      const label = `${name} (${owner.name})`.slice(0, 100);
      if (aura.immuneOnSuccess && ctx.current.chat.some((e) => e.kind === 'save_roll' && e.label === label && e.results.some((r) => r.targetTokenId === target.id && r.success))) continue;
      const conditions = aura.conditions ?? [];
      const saves = rollSaves(ctx, playerId, {
        actorName: owner.name,
        effect: { name: label, ability: aura.save.ability, dc: aura.save.dc, damage: [], onSuccess: 'none', conditions },
        targets: [target],
        against: conditions[0] ? { condition: conditions[0] } : undefined,
        visibility: 'public',
        ...(conditions.length > 0
          ? {
              impose: (t: Token, entryId: string) =>
                imposeConditions(ctx, playerId, new ConditionLedger(ctx), t, conditions, { until: untilNextTurn(ctx, 'turn_start', t.id), by: owner.id, fromSave: entryId }, label),
            }
          : {}),
      });
      ops.push(...saves.ops);
      if (aura.note !== undefined && saves.failed.length > 0) {
        ops.push(ctx.appendChat({ kind: 'turn_trigger', ...ctx.entryBase(playerId), on: 'turn_start', tokenId: target.id, name: target.name, items: [{ source: label, text: aura.note.slice(0, 500) }] }));
      }
    }
  }
  return ops;
}
