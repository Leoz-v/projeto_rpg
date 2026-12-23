import { type SheetD20, d20Mode } from 'rules-engine';
import type { ChatEntry, PatchOp, SessionCharacter, Token } from '../../shared/protocol';
import { sheetToken } from '../../shared/roll-interruption';
import type { SessionContext } from './context';

export function transferredAdvantage<T extends SheetD20>(ctx: SessionContext, tokenId: string | undefined, roll: T, spent?: Set<string>): T {
  const effect = ctx.current.combat?.effects.find(e => e.kind === 'roll_advantage' && e.targetTokenId === tokenId && !spent?.has(e.id));
  if (!effect) return roll;
  spent?.add(effect.id);
  return { ...roll, input: { ...roll.input, mode: d20Mode(true, roll.disadvantage.length > 0) },
    advantage: [...roll.advantage, 'Vantagem transferida'].slice(0, 50) };
}

/** A baixa acompanha a publicação, inclusive nos pedidos, grupos e dados manuais. */
export function postChecks(ctx: SessionContext, entries: Extract<ChatEntry, { kind: 'd20_roll' | 'npc_d20_roll' }>[]): PatchOp[] {
  const ops = entries.map(entry => ctx.appendChat(entry));
  const combat = ctx.current.combat;
  if (!combat?.effects.some(e => e.kind === 'roll_advantage')) return ops;
  const spent = new Set(entries.filter(e => e.target.kind !== 'death_save').map(e =>
    e.kind === 'npc_d20_roll' ? e.tokenId : sheetToken(ctx.current, e.characterId)?.id));
  const effects = combat.effects.filter(e => e.kind !== 'roll_advantage' || !spent.has(e.targetTokenId));
  if (effects.length !== combat.effects.length) ops.push(ctx.replaceCombat({ ...combat, effects }));
  return ops;
}

/** Salvaguardas e testes executados por uma ação com consequências próprias. */
export function singleTest<T extends SheetD20>(ctx: SessionContext, actor: Token | SessionCharacter, base: T) {
  const tokenId = 'characterId' in actor ? actor.id : sheetToken(ctx.current, actor.id)?.id;
  const spent = new Set<string>();
  const roll = transferredAdvantage(ctx, tokenId, base, spent);
  const combat = ctx.current.combat;
  const ops = combat && spent.size ? [ctx.replaceCombat({ ...combat, effects: combat.effects.filter(e => !spent.has(e.id)) })] : [];
  return { roll, ops };
}
