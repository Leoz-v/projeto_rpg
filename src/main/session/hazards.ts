import {
  abilityModifier,
  applyDamage,
  damageNotes,
  d20StepNotes,
  type ExhaustionCause,
  fallDice,
  type Hazard,
  hazardDc,
  rollActionDamage,
  rollD20,
  rollDice,
  sheetD20,
  SKILL_ABILITY,
  type Skill,
} from 'rules-engine';
import { type ChatEntry, type ConditionState, type IntentData, MAX_EXHAUSTION_LEVEL, type PatchOp, type Role, type Token } from '../../shared/protocol';
import { rollSaves, targetOf } from './attacks';
import { createEnvironmentRollBudget } from './environment-rolls';
import { conditionAftermath, conditionHolder, withCauses, withOngoing } from './conditions';
import { sessionCompendium } from './content';
import { type SessionContext, violation } from './context';
import { applyItemFailure } from './items';
import { worthProposing } from './monster-damage';
import { proposalOp } from './proposals';
import { ConditionLedger, imposeConditions } from './spell-effects';

/**
 * Perigos, ambiente e medo (nota 0132): o mestre aplica um perigo do catálogo
 * nos tokens marcados, e o Host rola a salvaguarda (com o dano, as condições e
 * a Exaustão na falha), o dano da queda ou começa um perigo que dura turnos
 * (em chamas, sufocando). A Exaustão de algumas causas fica presa até a causa
 * acabar. Funções do executor da sessão.
 */

const ONGOING_NAME = { burning: 'Em chamas', suffocating: 'Sufocando' } as const;
const CAUSE_NAME: Record<ExhaustionCause, string> = { dehydration: 'desidratação', malnutrition: 'desnutrição', suffocation: 'sufocamento', contagion: 'doença' };

/** As causas sem `cause`. */
const withoutCause = (from: ConditionState['exhaustionFrom'], cause: ExhaustionCause): ConditionState['exhaustionFrom'] =>
  from ? Object.fromEntries(Object.entries(from).filter(([k]) => k !== cause)) : undefined;

export function hazardOf(ctx: SessionContext, hazardId: string): Hazard {
  const hazard = sessionCompendium(ctx).hazards.find((h) => h.id === hazardId);
  if (!hazard) throw violation('Perigo não encontrado no compêndio');
  return hazard;
}

/**
 * Um nível de Exaustão no alvo, preso à causa `cause` quando há. Imune, só a
 * nota. No nível 6, morre (como no `exhaustion.set`).
 */
export function gainExhaustion(ctx: SessionContext, playerId: string, ledger: ConditionLedger, target: Token, cause: ExhaustionCause | undefined, source: string): { ops: PatchOp[]; notes: string[] } {
  const holder = ledger.holder(target);
  if (!holder) return { ops: [], notes: ['Personagem do token não encontrado'] };
  if (holder.immune.has('exhaustion')) return { ops: [], notes: [`${holder.name}: imune a Exaustão`] };
  const from = holder.state.exhaustion;
  if (from >= MAX_EXHAUSTION_LEVEL) return { ops: [], notes: [`${holder.name} já está com Exaustão ${MAX_EXHAUSTION_LEVEL}`] };
  const to = from + 1;
  const causes = cause ? { ...holder.state.exhaustionFrom, [cause]: (holder.state.exhaustionFrom?.[cause] ?? 0) + 1 } : holder.state.exhaustionFrom;
  const state = withCauses({ ...holder.state, exhaustion: to }, causes);
  ledger.set(holder.path, state);
  const notes = [`${holder.name}: Exaustão ${from} → ${to}${cause ? ` (${CAUSE_NAME[cause]})` : ''}`];
  return {
    ops: [
      { op: 'replace', path: holder.path, value: state },
      ctx.appendChat({ kind: 'condition_changed', ...ctx.entryBase(playerId), target: holder.logTarget, targetName: holder.name, change: { kind: 'exhaustion', from, to }, notes: [source.slice(0, 200)] }),
      ...conditionAftermath(ctx, playerId, holder.logTarget, state, to),
    ],
    notes,
  };
}

/** O bônus do token num teste de perícia: o da ficha ou o do bloco (sem perícia, o modificador do atributo). */
function skillCheck(ctx: SessionContext, token: Token, skill: Skill): { modifier: number; mode: 'normal' | 'advantage' | 'disadvantage' } | undefined {
  if (token.characterId !== null) {
    const character = ctx.current.characters[token.characterId];
    const sheet = character ? ctx.deps.characterSheet(character) : undefined;
    const d20 = sheet ? sheetD20(sheet, { kind: 'skill', skill }) : undefined;
    return d20 ? { modifier: d20.input.modifier, mode: d20.input.mode } : undefined;
  }
  const creature = ctx.blockOf(token);
  return creature ? { modifier: creature.skills[skill] ?? abilityModifier(creature.abilities[SKILL_ABILITY[skill]]), mode: 'normal' } : undefined;
}

/** O deslocamento de natação do token (a ficha ou o bloco). */
export function swims(ctx: SessionContext, token: Token): boolean {
  if (token.characterId !== null) {
    const character = ctx.current.characters[token.characterId];
    const sheet = character ? ctx.deps.characterSheet(character) : undefined;
    return (sheet?.speed.swim.total ?? 0) > 0;
  }
  return (ctx.blockOf(token)?.speed.swim ?? 0) > 0;
}

/** Veste armadura média ou pesada (só os personagens: o bloco do monstro não diz). */
function heavilyArmored(ctx: SessionContext, token: Token): boolean {
  if (token.characterId === null) return false;
  const character = ctx.current.characters[token.characterId];
  const sheet = character ? ctx.deps.characterSheet(character) : undefined;
  return (sheet?.inventory ?? []).some((line) => {
    if (!line.equipped || line.kind !== 'armor') return false;
    const item = ctx.deps.item(line.itemId);
    return item?.kind === 'armor' && (item.category === 'medium' || item.category === 'heavy');
  });
}

/** Resiste ou é imune ao tipo de dano (o frio e o calor extremos passam sozinhos). */
function resists(ctx: SessionContext, token: Token, type: string): boolean {
  const { defenses } = targetOf(ctx, token);
  return defenses.resistances.some((r) => r.damageType === type) || defenses.damageImmunities.some((i) => i.damageType === type);
}

export function applyHazard(ctx: SessionContext, playerId: string, role: Role, data: IntentData<'hazard.apply'>): PatchOp[] {
  ctx.requireGm(role);
  const hazard = hazardOf(ctx, data.hazardId);
  if (new Set(data.targetTokenIds).size !== data.targetTokenIds.length) throw violation('Alvo repetido');
  const targets = data.targetTokenIds.map((id) => ctx.token(id));
  const base = ctx.entryBase(playerId);
  const notes: string[] = [];
  const budget = createEnvironmentRollBudget();
  let setupRoll: Extract<ChatEntry, { kind: 'hazard_applied' }>['setupRoll'];
  const entry = (results: Extract<ChatEntry, { kind: 'hazard_applied' }>['results'] = []): PatchOp =>
    ctx.appendChat({ kind: 'hazard_applied', ...base, hazardName: hazard.name.slice(0, 100), results, ...(setupRoll ? { setupRoll } : {}), notes: notes.slice(0, 50).map((n) => n.slice(0, 200)) });
  const ledger = new ConditionLedger(ctx);
  const { apply } = hazard;

  switch (apply.kind) {
    case 'note': {
      if (apply.roll) {
        const dice = rollDice(apply.roll.dice, ctx.deps.rng);
        const rolled = dice.total * apply.roll.times;
        if (budget.take(dice.rolls.length)) setupRoll = { rolls: dice.rolls, total: rolled };
        notes.push(`${apply.roll.dice} × ${apply.roll.times}: ${rolled} ${apply.roll.unit}`);
      }
      notes.push('O mestre conduz pelo texto do perigo');
      return [entry()];
    }
    case 'ongoing': {
      const ops: PatchOp[] = [];
      for (const target of targets) {
        const holder = ledger.holder(target);
        if (!holder) continue;
        if (holder.state.ongoing?.includes(apply.state)) {
          notes.push(`${holder.name} já está ${ONGOING_NAME[apply.state].toLowerCase()}`);
          continue;
        }
        const state: ConditionState = { ...holder.state, ongoing: [...(holder.state.ongoing ?? []), apply.state] };
        ledger.set(holder.path, state);
        ops.push({ op: 'replace', path: holder.path, value: state });
        notes.push(`${holder.name}: ${ONGOING_NAME[apply.state]}`);
      }
      notes.push(apply.state === 'burning' ? '1d4 de fogo no início de cada turno, até apagar' : 'Exaustão no fim de cada turno, até voltar a respirar (aí sai a do sufocamento)');
      return [entry(), ...ops];
    }
    case 'exhaustion': {
      const ops: PatchOp[] = [];
      for (const target of targets) {
        const gained = gainExhaustion(ctx, playerId, ledger, target, apply.cause, hazard.name);
        ops.push(...gained.ops);
        notes.push(...gained.notes);
      }
      return [entry(), ...ops];
    }
    case 'fall': {
      const dice = fallDice(data.feet ?? 0);
      if (!dice) throw violation('A queda precisa de pelo menos 10 ft');
      notes.push(`Queda de ${data.feet ?? 0} ft: ${dice} de concussão`);
      const ops: PatchOp[] = [];
      const proposals: PatchOp[] = [];
      const results = targets.map((target) => {
        const defender = targetOf(ctx, target);
        let groups = rollActionDamage([{ dice, type: 'bludgeoning' }], false, ctx.deps.rng);
        const rawDamage = groups;
        let checkRoll: { dice: number[]; total: number } | undefined;
        // Na água: o melhor dos dois testes; no sucesso, metade do dano.
        if (data.water) {
          const checks = apply.waterCheck.skills.flatMap((skill) => {
            const check = skillCheck(ctx, target, skill);
            return check ? [{ skill, ...check }] : [];
          });
          const best = checks.sort((a, b) => b.modifier - a.modifier)[0];
          if (best) {
            const roll = rollD20({ modifier: best.modifier, mode: best.mode, dc: apply.waterCheck.dc }, ctx.deps.rng);
            if (budget.take(roll.dice.length)) checkRoll = { dice: roll.dice, total: roll.total };
            const success = roll.success === true;
            notes.push(`${target.name}: teste de ${best.skill === 'athletics' ? 'Atletismo' : 'Acrobacia'} ${roll.total} contra CD ${apply.waterCheck.dc}, ${success ? 'metade do dano' : 'falhou'}${d20StepNotes(roll.steps).length > 0 ? ` (${d20StepNotes(roll.steps).join('; ')})` : ''}`);
            if (success) groups = groups.map((g) => ({ ...g, total: Math.floor(g.total / 2) }));
          }
        }
        const applied = applyDamage(defender.defenses, groups.map((g) => ({ amount: g.total, type: g.type })), ctx.deps.rng);
        const proposalId = worthProposing(ctx, target, applied) ? ctx.deps.newId() : undefined;
        if (proposalId !== undefined) proposals.push(proposalOp(proposalId, base.id, target, applied));
        // Caído ao chegar, a menos que não sofra dano.
        if (applied.total > 0) {
          const imposed = imposeConditions(ctx, playerId, ledger, target, ['prone'], {}, hazard.name);
          ops.push(...imposed.ops);
        }
        const damageRoll = budget.damage(rawDamage);
        return { targetTokenId: target.id, targetName: target.name, total: applied.total,
          ...(checkRoll ? { checkRoll } : {}), ...(damageRoll ? { damageRoll } : {}), defenses: [...damageNotes(applied), ...defender.reminders].slice(0, 50), ...(proposalId !== undefined ? { proposalId } : {}) };
      });
      return [entry(results), ...proposals, ...ops];
    }
    case 'save': {
      const dc = data.dc ?? hazardDc(apply, data.repeat ?? 1);
      if (apply.dcStep !== undefined) notes.push(`Vez ${data.repeat ?? 1}: CD ${dc}`);
      const rolling: Token[] = [];
      const armored: Token[] = [];
      for (const target of targets) {
        if (apply.skipSwimmers && swims(ctx, target)) {
          notes.push(`${target.name}: tem deslocamento de natação, não faz a salvaguarda`);
          continue;
        }
        if (apply.autoSucceedResistant && resists(ctx, target, apply.autoSucceedResistant)) {
          notes.push(`${target.name}: passa sozinho (resiste ao dano)`);
          continue;
        }
        (apply.armorDisadvantage && heavilyArmored(ctx, target) ? armored : rolling).push(target);
      }
      if (apply.failNote !== undefined) notes.push(`Na falha: ${apply.failNote}`);
      const ops: PatchOp[] = [entry()];
      const label = hazard.name.slice(0, 100);
      const conditions = apply.conditions;
      const exhaustion = apply.exhaustion ? { label, ...(apply.cause ? { cause: apply.cause } : {}) } : undefined;
      for (const [group, disadvantage] of [[rolling, false], [armored, true]] as const) {
        if (group.length === 0) continue;
        const saves = rollSaves(ctx, playerId, {
          actorName: hazard.name,
          effect: { name: hazard.name, ability: apply.ability, dc, damage: apply.damage, onSuccess: data.halfOnSuccess ? 'half' : apply.onSuccess, conditions },
          targets: [...group],
          against: undefined,
          visibility: 'public',
          ...(disadvantage ? { declared: { disadvantage: true } } : {}),
          pending: { ...(conditions.length > 0 ? { item: { label, conditions } } : {}), ...(exhaustion ? { exhaustion } : {}) },
        });
        ops.push(...saves.ops);
        if (saves.failed.length > 0 && conditions.length > 0) ops.push(...applyItemFailure(ctx, playerId, { label, conditions }, saves.failed, saves.entryId));
        if (exhaustion) for (const target of saves.failed) ops.push(...gainExhaustion(ctx, playerId, ledger, target, exhaustion.cause, hazard.name).ops);
      }
      if (armored.length > 0) notes.push(`Desvantagem com armadura média ou pesada: ${armored.map((t) => t.name).join(', ')}`);
      return ops;
    }
  }
}

/**
 * Acaba um perigo no token (nota 0132): apaga o fogo (rolando no chão fica
 * Caído), volta a respirar (sai a Exaustão do sufocamento), bebe ou come o
 * bastante (a Exaustão volta a sair no descanso). O mestre e quem controla o token.
 */
export function endHazard(ctx: SessionContext, playerId: string, role: Role, data: IntentData<'hazard.end'>): PatchOp[] {
  // Quem pode: como nas condições (o mestre, o dono do personagem, os donos do token).
  conditionHolder(ctx, playerId, role, data.target);
  const token =
    'tokenId' in data.target
      ? ctx.token(data.target.tokenId)
      : (Object.values(ctx.current.tokens).find((t) => 'characterId' in data.target && t.characterId === data.target.characterId && t.mapId === ctx.current.activeMapId) ??
        Object.values(ctx.current.tokens).find((t) => 'characterId' in data.target && t.characterId === data.target.characterId));
  if (!token) throw violation('O personagem não tem token na mesa');
  const ledger = new ConditionLedger(ctx);
  const holder = ledger.holder(token);
  if (!holder) throw violation('Personagem do token não encontrado');
  const notes: string[] = [];
  let state = holder.state;
  let exhaustionChange: { from: number; to: number } | undefined;
  if (data.cause === 'burning' || data.cause === 'suffocating') {
    if (!state.ongoing?.includes(data.cause)) throw violation(`${holder.name} não está ${ONGOING_NAME[data.cause].toLowerCase()}`);
    state = withOngoing(state, state.ongoing.filter((o) => o !== data.cause));
    if (data.cause === 'suffocating') {
      const lost = state.exhaustionFrom?.suffocation ?? 0;
      state = withCauses({ ...state, exhaustion: state.exhaustion - lost }, withoutCause(state.exhaustionFrom, 'suffocation'));
      if (lost > 0) exhaustionChange = { from: holder.state.exhaustion, to: state.exhaustion };
      notes.push(lost > 0 ? `Voltou a respirar: Exaustão −${lost}` : 'Voltou a respirar');
    } else {
      notes.push(data.roll ? 'Rolou no chão e apagou o fogo' : 'O fogo apagou');
    }
  } else {
    const cause = data.cause;
    if (!state.exhaustionFrom?.[cause]) throw violation(`${holder.name} não tem Exaustão presa à ${CAUSE_NAME[cause]}`);
    state = withCauses(state, withoutCause(state.exhaustionFrom, cause));
    notes.push(cause === 'dehydration' ? 'Bebeu o bastante: a Exaustão volta a sair no descanso' : 'Comeu o bastante: a Exaustão volta a sair no descanso');
  }
  ledger.set(holder.path, state);
  const ops: PatchOp[] = [{ op: 'replace', path: holder.path, value: state }];
  ops.push(ctx.appendChat({ kind: 'hazard_applied', ...ctx.entryBase(playerId), hazardName: `${holder.name}: fim do perigo`.slice(0, 100), results: [], notes }));
  if (exhaustionChange) ops.push(ctx.appendChat({ kind: 'condition_changed', ...ctx.entryBase(playerId), target: holder.logTarget, targetName: holder.name, change: { kind: 'exhaustion', ...exhaustionChange }, notes: ['Sufocamento'] }));
  if (data.cause === 'burning' && data.roll) ops.push(...imposeConditions(ctx, playerId, ledger, token, ['prone'], {}, 'Rolou no chão para apagar o fogo').ops);
  return ops;
}

/**
 * No combate (nota 0132): em chamas, 1d4 de fogo no início do turno (proposto
 * ao mestre); sufocando, um nível de Exaustão no fim do turno.
 */
export function hazardTurn(ctx: SessionContext, playerId: string, token: Token, on: 'turn_start' | 'turn_end'): PatchOp[] {
  if (token.dead) return [];
  const ledger = new ConditionLedger(ctx);
  const holder = ledger.holder(token);
  const ongoing = holder?.state.ongoing ?? [];
  if (on === 'turn_start' && ongoing.includes('burning')) {
    const defender = targetOf(ctx, token);
    const groups = rollActionDamage([{ dice: '1d4', type: 'fire' }], false, ctx.deps.rng);
    const damageRoll = createEnvironmentRollBudget().damage(groups);
    const applied = applyDamage(defender.defenses, groups.map((g) => ({ amount: g.total, type: g.type })), ctx.deps.rng);
    const base = ctx.entryBase(playerId);
    const proposalId = worthProposing(ctx, token, applied) ? ctx.deps.newId() : undefined;
    return [
      ctx.appendChat({
        kind: 'hazard_applied',
        ...base,
        hazardName: 'Burning',
        results: [{ targetTokenId: token.id, targetName: token.name, total: applied.total, ...(damageRoll ? { damageRoll } : {}), defenses: damageNotes(applied).slice(0, 50), ...(proposalId !== undefined ? { proposalId } : {}) }],
        notes: ['Em chamas: 1d4 de fogo no início do turno'],
      }),
      ...(proposalId !== undefined ? [proposalOp(proposalId, base.id, token, applied)] : []),
    ];
  }
  if (on === 'turn_end' && ongoing.includes('suffocating')) return gainExhaustion(ctx, playerId, ledger, token, 'suffocation', 'Sufocando').ops;
  return [];
}
