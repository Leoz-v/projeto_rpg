import { singleTest } from './roll-advantage';
import { modifierDiceFields, recordedSheetDiceTerms } from './d20-playback';
import { concentrationDc, d20StepNotes, effectiveConditions, rollD20 } from 'rules-engine';
import { type ChatEntry, type ConditionState, type PatchOp, type Token, type IntentData, toPointer } from '../../shared/protocol';
import { saveOf } from './attacks';
import { type SessionContext, violation } from './context';
import { addPendingSave } from './legendary';
import { hasLegendaryResistance } from './monsters';
import { liftSpellConditions } from './spell-effects';

/** Concentração dos monstros (nota 0068), com as regras da dos personagens (nota 0045). Funções do executor da sessão (`HostSession`), sobre o `SessionContext`. */

/** Passa a se concentrar na magia; a anterior termina. Uma nova conjuração sempre substitui a anterior. */
export function concentrateToken(ctx: SessionContext, playerId: string, token: Token, spell: { id: string; name: string }, castingId: string): PatchOp[] {
  if (effectiveConditions(token.conditions.active.map((c) => c.condition)).has('incapacitated')) throw violation(`${token.name} está Incapacitado`);
  const name = spell.name.slice(0, 100);
  return [
    ...endTokenConcentration(ctx, playerId, token, 'replaced'),
    { op: 'replace', path: toPointer('tokens', token.id, 'concentration'), value: { spellId: spell.id, name, castingId } },
    ctx.appendChat({ kind: 'concentration', ...ctx.entryBase(playerId), tokenId: token.id, characterName: token.name, spellName: name, event: 'started', notes: [] }),
  ];
}

/** Encerra a Concentração e o que a magia mantinha. `own`: as condições do token, se a mesma ação acabou de mudá-las. */
export function endTokenConcentration(
  ctx: SessionContext,
  playerId: string,
  token: Token,
  reason: NonNullable<Extract<ChatEntry, { kind: 'concentration' }>['reason']>,
  own: ConditionState = token.conditions,
  revealWith?: string,
): PatchOp[] {
  if (!token.concentration) return [];
  const { spellId, name, castingId } = token.concentration;
  const base = ctx.entryBase(playerId);
  return [
    { op: 'replace', path: toPointer('tokens', token.id, 'concentration'), value: null },
    ctx.appendChat({ kind: 'concentration', ...base, ...(revealWith ? { revealWith } : {}), tokenId: token.id, characterName: token.name, spellName: name, event: 'ended', reason, notes: [] }),
    ...liftSpellConditions(ctx, playerId, { tokenId: token.id, spellId, ...(castingId !== undefined ? { castingId } : {}) }, name, own, revealWith ? base.id : undefined),
  ];
}

/** Incapacitado (ou o que o inclui) encerra. */
export function tokenConcentrationBreaks(ctx: SessionContext, playerId: string, token: Token, conditions: ConditionState): PatchOp[] {
  if (!token.concentration || !effectiveConditions(conditions.active.map((c) => c.condition)).has('incapacitated')) return [];
  return endTokenConcentration(ctx, playerId, token, 'incapacitated', conditions);
}

/** Dano num monstro concentrado: com 0 PV, a Concentração termina; senão, salvaguarda de Constituição. */
export function tokenDamaged(ctx: SessionContext, playerId: string, token: Token, hp: { max: number; damage: number }, damage: number): PatchOp[] {
  if (!token.concentration || damage <= 0) return [];
  if (hp.damage >= hp.max) return endTokenConcentration(ctx, playerId, token, token.npcDeathSaves ? 'incapacitated' : 'dead');
  // Sem bloco, não há salvaguarda a rolar: o mestre decide.
  if (!ctx.creatureOf(token)) return [];
  return rollTokenConcentration(ctx, playerId, token, concentrationDc(damage));
}

/** Salvaguarda manual com a mesma resolução do dano automático. */
export function rollTokenConcentration(ctx: SessionContext, playerId: string, token: Token, dc: number, mode: IntentData<'monster.concentration_check'>['mode'] = 'normal'): PatchOp[] {
  if (!token.concentration || !ctx.creatureOf(token)) throw violation('Concentração indisponível');
  const { roll: save, ops } = singleTest(ctx, token,
    saveOf(ctx, token, 'con', undefined, { advantage: mode === 'advantage', disadvantage: mode === 'disadvantage' }));
  const result = rollD20({ ...save.input, dc }, ctx.deps.rng);
  const success = result.success === true;
  const base = ctx.entryBase(playerId);
  // Com Resistência Lendária, a falha espera o mestre (nota 0069).
  const waits = !success && hasLegendaryResistance(ctx, token);
  return [
    ...ops,
    ctx.appendChat({
      kind: 'concentration_save',
      ...base,
      tokenId: token.id,
      characterName: token.name,
      spellName: token.concentration.name,
      dc,
      mode: save.input.mode,
      dice: result.dice,
      ...modifierDiceFields(result.steps),
      ...recordedSheetDiceTerms(result, save.input.mode),
      natural: result.natural,
      modifier: save.input.modifier,
      total: result.total,
      success,
      advantage: save.advantage,
      disadvantage: save.disadvantage,
      notes: [...d20StepNotes(result.steps), ...save.reminders].slice(0, 50),
    }),
    ...(waits
      ? [
          addPendingSave({
            id: ctx.deps.newId(),
            entryId: base.id,
            targetTokenId: token.id,
            targetName: token.name,
            label: `Concentração: ${token.concentration.name}`.slice(0, 100),
            concentration: token.concentration.spellId,
            ...(token.concentration.castingId !== undefined ? { concentrationCastingId: token.concentration.castingId } : {}),
          }),
        ]
      : success
        ? []
        : endTokenConcentration(ctx, playerId, token, 'failed_save', undefined, base.id)),
  ];
}
