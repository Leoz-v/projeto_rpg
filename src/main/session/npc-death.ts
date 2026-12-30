import { shapeShiftOf, creatureD20, d20StepNotes, rollD20, currentHitPoints, deathAfterDamage, NO_DEATH_SAVES, resolveDeathSave, shouldApplyZeroHpExhaustion, stabilized, withoutDependents, type DeathSaveState, type HitPointResult } from 'rules-engine';
import { MAX_EXHAUSTION_LEVEL, type IntentData, type PatchOp, type Role, type SessionState, type Token, toPointer } from '../../shared/protocol';
import { type SessionContext, notAllowed, violation } from './context';
import { modifierDiceFields, recordedSheetDiceTerms } from './d20-playback';
import { tokenEquipmentRollEffects } from './token-block';
import { monsterTraitRoll } from './monster-traits';
import { deathBurst } from './monster-auras';
import { endTokenConcentration } from './monster-concentration';
import { campaignHomebrewRules } from './homebrew-rules';

export function independentNpc(token: Token): boolean {
  return !!token.monsterId && token.characterId === null && token.summon === null && token.hp !== null;
}

function saveState(token: Token, state: DeathSaveState): PatchOp[] {
  return [
    { op: 'add', path: toPointer('tokens', token.id, 'npcDeathSaves'), value: state },
    ...(state.dead === token.dead ? [] : [{ op: 'replace' as const, path: toPointer('tokens', token.id, 'dead'), value: state.dead }]),
  ];
}

/** Dano segue as mesmas regras de 0 PV dos personagens. O resultado já inclui
 * PV temporários; proteções contra cair a 0 PV são resolvidas antes. */
export function npcDeathDamage(ctx: SessionContext, playerId: string, token: Token, result: HitPointResult, critical: boolean): PatchOp[] {
  if (!token.npcDeathSaves) return [];
  const next = deathAfterDamage(token.npcDeathSaves, result, critical);
  if (next.event === 'none') return [];
  let state = next.state;
  const extraOps: PatchOp[] = [];
  if (result.droppedToZero && !state.dead) {
    const rules = campaignHomebrewRules(ctx);
    const inCombat = ctx.current.combat?.combatants.some((c) => c.tokenId === token.id) === true;
    const immune = ctx.creatureOf(token)?.defenses.conditionImmunities.some((c) => c.condition === 'exhaustion') === true;
    if (rules.zeroHpExhaustionAppliesToNpcs && shouldApplyZeroHpExhaustion(rules.zeroHpExhaustion, inCombat) && !immune && token.conditions.exhaustion < MAX_EXHAUSTION_LEVEL) {
      const from = token.conditions.exhaustion;
      const to = Math.min(MAX_EXHAUSTION_LEVEL, from + 1);
      extraOps.push(
        { op: 'replace', path: toPointer('tokens', token.id, 'conditions'), value: { ...token.conditions, exhaustion: to } },
        ctx.appendChat({
          kind: 'condition_changed',
          ...ctx.entryBase(playerId),
          target: { tokenId: token.id },
          targetName: token.name,
          change: { kind: 'exhaustion', from, to },
          notes: [
            'Regra da mesa: caiu a 0 PV (+1 Exaustão)',
            ...(to >= MAX_EXHAUSTION_LEVEL ? [`Exaustão ${MAX_EXHAUSTION_LEVEL}: ${token.name} morre (SRD)`] : []),
          ],
        }),
      );
      if (to >= MAX_EXHAUSTION_LEVEL) state = { ...state, dead: true, stable: false };
    }
  }
  return [...saveState(token, state), ...extraOps, ...(state.dead && !token.dead ? deathBurst(ctx, playerId, token) : [])];
}

export function configureNpcDeath(ctx: SessionContext, data: IntentData<'monster.death_saves'>): PatchOp[] {
  const token = ctx.token(data.tokenId);
  if (!independentNpc(token) || !token.hp || token.form || token.shift) throw violation('Salvaguardas indisponíveis para este token');
  const block = ctx.blockOf(token);
  if (data.enabled && block && shapeShiftOf(block)?.shift.atZeroHp !== undefined) throw violation('Este PdM tem uma transformação própria a 0 PV');
  if (ctx.current.combat) throw violation('Altere o tipo de PdM fora do combate');
  if (token.dead || currentHitPoints(token.hp.max, token.hp) === 0) throw violation('O PdM precisa estar vivo e ter PV');
  if (data.enabled === (token.npcDeathSaves !== undefined)) return [];
  return data.enabled ? saveState(token, NO_DEATH_SAVES) : [{ op: 'remove', path: toPointer('tokens', token.id, 'npcDeathSaves') }];
}

function requireDying(token: Token): DeathSaveState {
  if (!independentNpc(token) || !token.hp || !token.npcDeathSaves || token.dead || currentHitPoints(token.hp.max, token.hp) !== 0) {
    throw violation('Salvaguarda contra a Morte indisponível');
  }
  return token.npcDeathSaves;
}

export function rollNpcDeath(ctx: SessionContext, playerId: string, token: Token): PatchOp[] {
  const state = requireDying(token);
  if (state.stable) throw violation('O PdM está Estável');
  const target = { kind: 'save' as const, deathSave: true };
  const derived = creatureD20({ label: 'Salvaguarda contra a Morte', modifier: 0 }, ctx.conditionsOf(token), target, {},
    [...token.spellEffects, ...tokenEquipmentRollEffects(ctx.blockOf(token), token, id => ctx.deps.item(id), 'save')], monsterTraitRoll(ctx, token, target));
  const rolled = rollD20(derived.input, ctx.deps.rng);
  const result = resolveDeathSave(state, { total: rolled.total, natural1: rolled.fumble, natural20: rolled.critical });
  const hp = token.hp;
  if (!hp) return [];
  const revived = result.outcome === 'revived';
  const next = revived ? NO_DEATH_SAVES : result.state;
  const note = revived ? 'recupera 1 PV' : next.dead ? 'morto' : next.stable ? 'Estável' : result.outcome === 'two_failures' ? 'duas falhas' : result.outcome === 'success' ? 'sucesso' : 'falha';
  return [
    ctx.appendChat({
      kind: 'npc_d20_roll', ...ctx.entryBase(playerId), tokenId: token.id, actorName: token.name,
      target: { kind: 'death_save' }, visibility: 'gm', mode: derived.input.mode, dice: rolled.dice,
      ...modifierDiceFields(rolled.steps), ...recordedSheetDiceTerms(rolled, derived.input.mode),
      natural: rolled.natural, modifier: derived.input.modifier, total: rolled.total, critical: false, fumble: false,
      parts: derived.parts.slice(0, 50).map(part => ({ label: part.label.slice(0, 200), value: part.value })),
      advantage: derived.advantage.slice(0, 50), disadvantage: derived.disadvantage.slice(0, 50),
      notes: [note, ...d20StepNotes(rolled.steps)].slice(0, 50), reminders: derived.reminders.slice(0, 50),
    }),
    ...saveState(token, next),
    ...(revived ? [{ op: 'replace' as const, path: toPointer('tokens', token.id, 'hp'), value: { ...hp, damage: hp.max - 1 } }] : []),
    ...(next.dead ? deathBurst(ctx, playerId, token) : []),
  ];
}

export function manualNpcDeath(ctx: SessionContext, playerId: string, role: Role, data: IntentData<'monster.death_roll'>): PatchOp[] {
  const token = ctx.token(data.tokenId);
  if (role !== 'gm' && !ctx.controls(playerId, token)) throw notAllowed('Você não controla este token');
  if (ctx.current.combat?.combatants.some(c => c.tokenId === token.id)) throw violation('Salvaguarda automática no início do turno');
  return rollNpcDeath(ctx, playerId, token);
}

export function setNpcDeath(ctx: SessionContext, playerId: string, data: IntentData<'monster.death_set'>): PatchOp[] {
  const token = ctx.token(data.tokenId);
  const state = requireDying(token);
  const next = data.failures === 3 ? { ...state, stable: false, dead: true, failures: 3 }
    : data.successes === 3 ? stabilized(state)
    : { ...state, stable: false, successes: data.successes, failures: data.failures };
  return [...saveState(token, next), ...(next.dead ? deathBurst(ctx, playerId, token) : [])];
}

/** Reconcilia cura, ressurreição, edição de PV e morte explícita em todas as
 * rotas da sessão; a condição de 0 PV não pode ser retirada por outra ação.
 * Não processa novamente o dano nem rola dados. */
export function reconcileNpcDeath(ctx: SessionContext, playerId: string, before: SessionState): PatchOp[] {
  if (ctx.current.tokens === before.tokens) return [];
  const ops: PatchOp[] = [];
  for (const token of Object.values(ctx.current.tokens)) {
    const state = token.npcDeathSaves;
    if (!state || !token.hp || token === before.tokens[token.id]) continue;
    const current = currentHitPoints(token.hp.max, token.hp);
    const previous = before.tokens[token.id];
    const next = token.dead ? { ...state, dead: true, stable: false } : current > 0 || state.dead ? NO_DEATH_SAVES : state;
    if (JSON.stringify(next) !== JSON.stringify(state)) ops.push(...saveState(token, next));
    const down = current === 0 && !token.dead;
    const unconscious = token.conditions.active.some(c => c.condition === 'unconscious');
    const conditions = down && !unconscious ? { ...token.conditions, active: [...token.conditions.active, { condition: 'unconscious' as const }] }
      : !down && unconscious && previous?.npcDeathSaves && previous.hp && currentHitPoints(previous.hp.max, previous.hp) === 0 && current > 0
        ? { ...token.conditions, active: withoutDependents(token.conditions.active.filter(c => c.condition !== 'unconscious')) }
        : token.conditions;
    if (conditions !== token.conditions) ops.push({ op: 'replace', path: toPointer('tokens', token.id, 'conditions'), value: conditions });
    if (down && token.concentration) ops.push(...endTokenConcentration(ctx, playerId, token, 'incapacitated', conditions));
  }
  return ops;
}
