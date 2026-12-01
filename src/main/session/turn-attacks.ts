import type { AttackUse, Combat, SessionCharacter } from '../../shared/protocol';
import type { SessionContext } from './context';

/**
 * Os ataques do turno no combate (nota 0104): o Host conta os ataques da ação
 * Attack do personagem da vez e avisa quando passa do que o Extra Attack e o
 * Action Surge permitem, sem bloquear (escolha do usuário).
 */

type TurnAttacks = NonNullable<Combat['turnAttacks']>;

/** O token do personagem que está no combate, se houver. */
function combatTokenOf(ctx: SessionContext, combat: Combat, characterId: string): string | undefined {
  return combat.combatants.find((c) => ctx.current.tokens[c.tokenId]?.characterId === characterId)?.tokenId;
}

/** O registro do turno do personagem, se é a vez dele no combate; um novo se o turno anotado já passou. */
function turnOf(ctx: SessionContext, combat: Combat, characterId: string): TurnAttacks | undefined {
  const turnTokenId = combat.combatants[combat.turn]?.tokenId;
  if (turnTokenId === undefined || combatTokenOf(ctx, combat, characterId) !== turnTokenId) return undefined;
  const current = combat.turnAttacks;
  if (current?.characterId === characterId && current.round === combat.round && current.turnTokenId === turnTokenId) return current;
  return { characterId, round: combat.round, turnTokenId, attacks: 0, actions: 1, light: false };
}

/**
 * Conta um ataque do personagem no turno dele. Fora do combate, fora do
 * próprio turno ou de outra fonte (`other`), não conta. `perAction`: os
 * ataques por ação Attack com esta arma.
 */
export function countAttack(
  ctx: SessionContext,
  character: SessionCharacter,
  use: AttackUse,
  perAction: number,
): { turnAttacks?: TurnAttacks | undefined; notes: string[]; reminders: string[] } {
  const combat = ctx.current.combat;
  const turn = combat && use !== 'other' ? turnOf(ctx, combat, character.id) : undefined;
  if (!turn) return { notes: use === 'light' ? ['Ataque extra (Light), Ação Bônus'] : [], reminders: [] };
  if (use === 'light') {
    const reminders = [
      ...(turn.light ? ['Segundo ataque extra da Light no turno: confiram'] : []),
      ...(turn.attacks === 0 ? ['O ataque extra da Light vem depois da ação Attack com outra arma Light: confiram'] : []),
    ];
    return { turnAttacks: { ...turn, light: true }, notes: ['Ataque extra (Light), Ação Bônus'], reminders };
  }
  const attacks = turn.attacks + 1;
  const limit = perAction * turn.actions;
  return {
    turnAttacks: { ...turn, attacks },
    notes: [`Ação Attack: ataque ${attacks} de ${limit}`],
    reminders: attacks > limit ? [`Passou dos ataques da ação Attack (${attacks} de ${limit}): confiram`] : [],
  };
}

/** Mais uma ação no turno (Action Surge): no combate, na vez do personagem, a ação Attack conta de novo. */
export function addAction(ctx: SessionContext, character: SessionCharacter, name: string): { turnAttacks?: TurnAttacks | undefined; note: string } {
  const combat = ctx.current.combat;
  const turn = combat ? turnOf(ctx, combat, character.id) : undefined;
  if (!turn) return { note: `${name}: mais uma ação neste turno (fora da vez no combate, fica com a mesa)` };
  const actions = Math.min(10, turn.actions + 1);
  return { turnAttacks: { ...turn, actions }, note: `${name}: mais uma ação neste turno (${actions} ações)` };
}
