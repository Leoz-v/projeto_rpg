import { clampExhaustionCauses, CONDITION_NAME, nextTurnRound, type TurnExpiry, withoutDependents } from 'rules-engine';
import { applyPatch, type ChatEntry, type ConditionState, type TableCondition, type Intent, type IntentData, type PatchOp, type Role, type SessionCharacter, type Token, MAX_EXHAUSTION_LEVEL, toPointer } from '../../shared/protocol';
import { type SessionContext, violation, notAllowed } from './context';
import { endTokenConcentration, tokenConcentrationBreaks } from './monster-concentration';
import { recordExploredOps } from './fog';
import { concentrationBreaks, deathStateEntry } from './vitality';

/** Condições, Exaustão e durações por turno (notas 0040 e 0042). Funções do executor da sessão (`HostSession`), sobre o `SessionContext`. */

/**
 * Onde ficam as condições do alvo: no personagem (também quando o alvo é o
 * token dele) ou no próprio token. Quem pode: o mestre, o dono do personagem
 * e os donos do token, como nos PV.
 */
export function conditionHolder(
  ctx: SessionContext,
  playerId: string,
  role: Role,
  target: IntentData<'condition.add'>['target'],
): { path: string; state: ConditionState; name: string; immune: ReadonlySet<string>; logTarget: { characterId: string } | { tokenId: string } } {
  let character: SessionCharacter | undefined;
  if ('characterId' in target) {
    character = ctx.ownCharacter(playerId, role, target.characterId);
  } else {
    const token = ctx.token(target.tokenId);
    if (token.characterId !== null) {
      const linked = ctx.current.characters[token.characterId];
      if (!linked) throw violation('Personagem do token não encontrado');
      if (role !== 'gm' && !ctx.controls(playerId, token)) throw notAllowed('Você não controla este token');
      character = linked;
    } else {
      if (role !== 'gm' && !token.ownerIds.includes(playerId)) throw notAllowed('Você não controla este token');
      const defenses = ctx.creatureOf(token)?.defenses;
      // Do bloco, e as que vêm das condições (Petrificado é imune a Envenenado).
      const immune = new Set<string>(defenses ? defenses.conditionImmunities.map((c) => c.condition) : ctx.conditionsOf(token).conditions.has('petrified') ? ['poisoned'] : []);
      return { path: toPointer('tokens', token.id, 'conditions'), state: token.conditions, name: token.name, immune, logTarget: { tokenId: token.id } };
    }
  }
  const sheet = ctx.deps.characterSheet(character);
  const immune = new Set<string>(sheet ? sheet.defenses.conditionImmunities.map((c) => c.condition) : []);
  return { path: toPointer('characters', character.id, 'conditions'), state: character.conditions, name: character.name, immune, logTarget: { characterId: character.id } };
}

/**
 * Depois de mudar as condições de alguém: a Exaustão 6 (`exhaustion`, o nível
 * novo) mata (no personagem, o estado das Salvaguardas contra a Morte
 * registra a morte; no token, marca `dead`), e Incapacitado ou morto
 * termina a Concentração. Também usada pelos perigos (nota 0132).
 */
export function conditionAftermath(ctx: SessionContext, playerId: string, logTarget: { characterId: string } | { tokenId: string }, state: ConditionState, exhaustion: number | undefined): PatchOp[] {
  const ops: PatchOp[] = [];
  const character = 'characterId' in logTarget ? ctx.current.characters[logTarget.characterId] : undefined;
  let deathSaves = character?.deathSaves;
  if (character && exhaustion !== undefined && exhaustion >= MAX_EXHAUSTION_LEVEL && !character.deathSaves.dead) {
    deathSaves = { ...character.deathSaves, dead: true };
    ops.push({ op: 'replace', path: toPointer('characters', character.id, 'deathSaves'), value: deathSaves });
    ops.push(deathStateEntry(ctx, playerId, character, 'exhaustion', deathSaves, [`Exaustão ${MAX_EXHAUSTION_LEVEL}: morto`]));
  } else if ('tokenId' in logTarget && exhaustion !== undefined && exhaustion >= MAX_EXHAUSTION_LEVEL) {
    const token = ctx.current.tokens[logTarget.tokenId];
    if (token && !token.dead) ops.push({ op: 'replace', path: toPointer('tokens', token.id, 'dead'), value: true });
    if (token) ops.push(...endTokenConcentration(ctx, playerId, token, 'dead', state));
  }
  // Incapacitado (ou o que o inclui) ou morto: a Concentração termina.
  if ('tokenId' in logTarget) ops.push(...tokenConcentrationBreaks(ctx, playerId, ctx.token(logTarget.tokenId), state));
  if (character && deathSaves) ops.push(...concentrationBreaks(ctx, playerId, character, state, deathSaves));
  return ops;
}

/** O estado com as causas da Exaustão (sem o campo, quando não sobra nenhuma). */
export function withCauses(state: ConditionState, causes: ConditionState['exhaustionFrom']): ConditionState {
  const rest: ConditionState = { ...state };
  delete rest.exhaustionFrom;
  if (causes && Object.keys(causes).length > 0) rest.exhaustionFrom = causes;
  return rest;
}

/** O estado com os perigos que duram turnos (sem o campo, quando não sobra nenhum; nota 0132). */
export function withOngoing(state: ConditionState, ongoing: NonNullable<ConditionState['ongoing']>): ConditionState {
  const rest: ConditionState = { ...state };
  delete rest.ongoing;
  if (ongoing.length > 0) rest.ongoing = ongoing;
  return rest;
}

/** O estado com as maldições e os contágios (sem o campo, quando não sobra nenhum; nota 0133). */
export function withAfflictions(state: ConditionState, afflictions: NonNullable<ConditionState['afflictions']>): ConditionState {
  const rest: ConditionState = { ...state };
  delete rest.afflictions;
  if (afflictions.length > 0) rest.afflictions = afflictions;
  return rest;
}

/** O estado com as proteções contra os contágios (sem o campo, quando não sobra nenhuma; nota 0133). */
export function withGuard(state: ConditionState, guard: NonNullable<ConditionState['afflictionGuard']>): ConditionState {
  const rest: ConditionState = { ...state };
  delete rest.afflictionGuard;
  if (guard.length > 0) rest.afflictionGuard = guard;
  return rest;
}

/** Notas das condições que saíram junto com `condition`. */
function endedTogether(before: ConditionState['active'], after: ConditionState['active'], condition: TableCondition): string[] {
  return before.filter((c) => c.condition !== condition && !after.some((a) => a.condition === c.condition)).map((c) => `Também acabou: ${CONDITION_NAME[c.condition]}`);
}

export function changeConditions(ctx: SessionContext, playerId: string, role: Role, intent: Extract<Intent, { kind: 'condition.add' | 'condition.remove' | 'exhaustion.set' }>): PatchOp[] {
  const holder = conditionHolder(ctx, playerId, role, intent.data.target);
  const notes: string[] = [];
  /** Imune: o jogador é recusado; o mestre aplica mesmo assim (override), e o log registra. */
  const checkImmunity = (condition: TableCondition | 'exhaustion'): void => {
    if (!holder.immune.has(condition)) return;
    const message = `${holder.name} é imune a ${CONDITION_NAME[condition]}`;
    if (role !== 'gm') throw violation(message);
    notes.push(`${message} (aplicada pelo mestre)`);
  };
  let state: ConditionState;
  let change: Extract<ChatEntry, { kind: 'condition_changed' }>['change'];
  if (intent.kind === 'exhaustion.set') {
    const { level } = intent.data;
    if (level === holder.state.exhaustion) throw violation(`${holder.name} já está com Exaustão ${level}`);
    if (level > holder.state.exhaustion) checkImmunity('exhaustion');
    if (level >= MAX_EXHAUSTION_LEVEL) notes.push(`Exaustão ${MAX_EXHAUSTION_LEVEL}: ${holder.name} morre (SRD)`);
    // As causas presas (nota 0132) não guardam mais níveis do que sobram.
    state = withCauses({ ...holder.state, exhaustion: level }, clampExhaustionCauses(holder.state.exhaustionFrom, level));
    change = { kind: 'exhaustion', from: holder.state.exhaustion, to: level };
  } else {
    const { condition } = intent.data;
    const has = holder.state.active.some((c) => c.condition === condition);
    if (intent.kind === 'condition.add') {
      if (has) throw violation(`${holder.name} já está ${CONDITION_NAME[condition]}`);
      checkImmunity(condition);
      const until = intent.data.until ? untilNextTurn(ctx, intent.data.until.at, intent.data.until.tokenId) : undefined;
      state = { ...holder.state, active: [...holder.state.active, { condition, ...(until ? { until } : {}) }] };
      change = { kind: 'added', condition };
    } else {
      if (!has) throw violation(`${holder.name} não está ${CONDITION_NAME[condition]}`);
      state = { ...holder.state, active: withoutDependents(holder.state.active.filter((c) => c.condition !== condition)) };
      notes.push(...endedTogether(holder.state.active, state.active, condition));
      change = { kind: 'removed', condition };
    }
  }
  const ops: PatchOp[] = [
    { op: 'replace', path: holder.path, value: state },
    ctx.appendChat({ kind: 'condition_changed', ...ctx.entryBase(playerId), target: holder.logTarget, targetName: holder.name, change, notes }),
  ];
  ops.push(...conditionAftermath(ctx, playerId, holder.logTarget, state, change.kind === 'exhaustion' ? change.to : undefined));
  const character = 'characterId' in holder.logTarget ? ctx.current.characters[holder.logTarget.characterId] : undefined;

  if (intent.kind === 'condition.remove' && (intent.data.condition === 'blinded' || intent.data.condition === 'unconscious')) {
    const tokens = Object.values(ctx.current.tokens).filter((t) =>
      'characterId' in holder.logTarget ? t.characterId === holder.logTarget.characterId : t.id === holder.logTarget.tokenId,
    );
    const mapIds = new Set<string>();
    for (const token of tokens) {
      const map = ctx.current.maps[token.mapId];
      if (map?.fog.autoEnabled && map.fog.rememberExplored) mapIds.add(map.id);
    }
    if (mapIds.size > 0) {
      const nextState = applyPatch(ctx.current, ops);
      const nextTokens = Object.values(nextState.tokens);
      const targetIds = character ? [character.ownerId] : ['tokenId' in holder.logTarget ? holder.logTarget.tokenId : ''];
      for (const mapId of mapIds) {
        const nextMap = nextState.maps[mapId];
        if (nextMap) ops.push(...recordExploredOps(ctx, nextMap, nextTokens, targetIds, nextState));
      }
    }
  }

  return ops;
}

/** Duração até o início ou o fim do próximo turno do combatente (precisa de combate com ele). */
export function untilNextTurn(ctx: SessionContext, at: TurnExpiry['at'], tokenId: string): TurnExpiry {
  const combat = ctx.current.combat;
  if (!combat) throw violation('Duração por turno só com combate em andamento');
  const index = combat.combatants.findIndex((c) => c.tokenId === tokenId);
  if (index < 0) throw violation('A duração precisa de um combatente do combate');
  return { at, tokenId, round: nextTurnRound(combat, index) };
}

/**
 * O alvo sofreu dano: saem as condições que acabam com dano (Turn Undead,
 * Abjure Foes; nota 0082), menos as do uso que causou este dano (`root`, o
 * Sear Undead do mesmo Turn Undead). `prior`: as operações da mesma mudança,
 * para partir das condições já mudadas (Inconsciente ao cair a 0 PV).
 */
export function damageEndsConditions(ctx: SessionContext, playerId: string, token: Token | undefined, characterId: string | undefined, root: string | undefined, prior: readonly PatchOp[], revealWith?: string): PatchOp[] {
  const character = characterId !== undefined ? ctx.current.characters[characterId] : token?.characterId != null ? ctx.current.characters[token.characterId] : undefined;
  let path: string;
  let state: ConditionState;
  let name: string;
  let logTarget: { characterId: string } | { tokenId: string };
  if (character) {
    path = toPointer('characters', character.id, 'conditions');
    state = character.conditions;
    name = character.name;
    logTarget = { characterId: character.id };
  } else if (token) {
    path = toPointer('tokens', token.id, 'conditions');
    state = token.conditions;
    name = token.name;
    logTarget = { tokenId: token.id };
  } else return [];
  const changed = [...prior].reverse().find((op) => op.op === 'replace' && op.path === path);
  if (changed && hasValue(changed)) state = changed.value as ConditionState;
  const ended = state.active.filter((c) => c.endsOnDamage !== undefined && c.endsOnDamage.entryId !== root);
  if (ended.length === 0) return [];
  const gone = new Set(ended.map((c) => c.condition));
  const kept = state.active.filter((c) => !gone.has(c.condition) && !(c.with !== undefined && gone.has(c.with)));
  const removed = state.active.filter((c) => !kept.includes(c));
  return [
    { op: 'replace', path, value: { ...state, active: kept } },
    ...removed.map((c) => ctx.appendChat({ kind: 'condition_changed', ...ctx.entryBase(playerId), target: logTarget, targetName: name, change: { kind: 'removed', condition: c.condition }, ...(revealWith ? { revealWith } : {}), notes: ['Sofreu dano'] })),
  ];
}

const hasValue = (op: PatchOp): op is Extract<PatchOp, { value: unknown }> => 'value' in op;
