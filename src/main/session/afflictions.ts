import {
  type Ability,
  type Affliction,
  type AfflictionState,
  afflictionRestRules,
  catchesAffliction,
  type DerivedSheet,
  d20StepNotes,
  fightAffliction,
  laughterOver,
  rollD20,
  rollDice,
  healingBlocked,
  sheetD20,
  symptomatic,
} from 'rules-engine';
import { footprintInArea, placeArea } from 'rules-engine/areas';
import { type ChatEntry, type ConditionState, type CreatureTarget, type IntentData, type PatchOp, type Role, type SessionCharacter, type SessionState, type Token, toPointer } from '../../shared/protocol';
import { rollSaves } from './attacks';
import { conditionHolder, withAfflictions, withCauses, withGuard } from './conditions';
import { sessionCompendium } from './content';
import { type SessionContext, violation } from './context';
import { gainExhaustion } from './hazards';
import { createEnvironmentRollBudget, recordDice } from './environment-rolls';
import { applyItemFailure } from './items';
import { ConditionLedger, imposeConditions, liftConditions } from './spell-effects';
import { footprintOf } from './templates';

/**
 * Maldições e contágios (nota 0133): o mestre expõe os personagens e o Host
 * rola; o contágio fica nas condições do personagem, com a incubação contada
 * no amanhecer, as salvaguardas para combater no descanso longo e ao
 * amanhecer, o riso da Cackle Fever ao sofrer dano, o contágio que se espalha
 * no início do turno e o demônio que assume num 1 natural. Funções do
 * executor da sessão.
 */

const ABILITY_SHORT = { str: 'FOR', dex: 'DES', con: 'CON', int: 'INT', wis: 'SAB', cha: 'CAR' } as const;

export function afflictionOf(ctx: SessionContext, id: string): Affliction {
  const affliction = findAffliction(ctx, id);
  if (!affliction) throw violation('Maldição ou contágio não encontrado no compêndio');
  return affliction;
}

/** Do SRD ou publicada na campanha (nota 0243). */
const findAffliction = (ctx: SessionContext, id: string): Affliction | undefined => sessionCompendium(ctx).afflictions.find((a) => a.id === id);

type Entry = Extract<ChatEntry, { kind: 'affliction' }>;

function entry(ctx: SessionContext, playerId: string, character: SessionCharacter, affliction: Affliction, event: Entry['event'], notes: readonly string[], roll?: Entry['roll']): PatchOp {
  return ctx.appendChat({
    kind: 'affliction',
    ...ctx.entryBase(playerId),
    characterId: character.id,
    characterName: character.name,
    afflictionName: affliction.name.slice(0, 100),
    event,
    ...(roll ? { roll } : {}),
    notes: notes.slice(0, 50).map((n) => n.slice(0, 200)),
  });
}

/** O token do personagem: no mapa ativo, ou em qualquer mapa. */
export function characterToken(ctx: SessionContext, characterId: string): Token | undefined {
  const tokens = Object.values(ctx.current.tokens).filter((t) => t.characterId === characterId);
  return tokens.find((t) => t.mapId === ctx.current.activeMapId) ?? tokens[0];
}

/** O estado deste contágio no personagem, pelo livro-razão. */
function stateIn(conditions: ConditionState, id: string): AfflictionState | undefined {
  return conditions.afflictions?.find((a) => a.id === id);
}

/** Troca (ou tira, com `undefined`) o estado deste contágio. */
function replaced(conditions: ConditionState, id: string, next: AfflictionState | undefined): ConditionState {
  const list = conditions.afflictions ?? [];
  const at = list.findIndex((a) => a.id === id);
  const kept = list.filter((a) => a.id !== id);
  if (!next) return withAfflictions(conditions, kept);
  return withAfflictions(conditions, at < 0 ? [...list, next] : list.map((a) => (a.id === id ? next : a)));
}

/** Uma salvaguarda rolada pelo Host para o personagem, sem esperar ninguém (combater, recuperar, o demônio). */
function ownSave(ctx: SessionContext, sheet: DerivedSheet, save: { ability: Ability; dc: number }, advantage: boolean): { success: boolean; note: string; roll?: Entry['roll'] } {
  const roll = sheetD20(sheet, { kind: 'save', ability: save.ability }, advantage ? { advantage: true } : {});
  if (!roll) return { success: false, note: 'Sem a salvaguarda na ficha' };
  const recorded = recordDice(ctx.deps.rng);
  const result = rollD20({ ...roll.input, dc: save.dc }, recorded.rng);
  const playback = createEnvironmentRollBudget().roll({ rolls: recorded.rolls, total: result.total });
  const success = result.success === true;
  const how = roll.input.mode === 'advantage' ? ' (Vantagem)' : roll.input.mode === 'disadvantage' ? ' (Desvantagem)' : '';
  const steps = d20StepNotes(result.steps);
  return { success, ...(playback ? { roll: playback } : {}), note: `${ABILITY_SHORT[save.ability]} ${result.total} contra CD ${save.dc}${how}: ${success ? 'sucesso' : 'falha'}${steps.length > 0 ? ` (${steps.join('; ')})` : ''}` };
}

/** A Exaustão que o contágio prendeu (Cackle Fever) sai com ele. */
function releaseLockedExhaustion(ctx: SessionContext, playerId: string, ledger: ConditionLedger, token: Token, affliction: Affliction): { ops: PatchOp[]; notes: string[] } {
  const holder = ledger.holder(token);
  const locked = holder?.state.exhaustionFrom?.contagion ?? 0;
  if (!holder || affliction.symptoms.exhaustion !== 'locked' || locked === 0) return { ops: [], notes: [] };
  // Outro contágio com a Exaustão presa ainda ativo fica com o seu nível.
  const others = (holder.state.afflictions ?? []).filter((a) => a.id !== affliction.id && symptomatic(a) && findAffliction(ctx, a.id)?.symptoms.exhaustion === 'locked').length;
  const lost = Math.max(0, locked - others);
  if (lost === 0) return { ops: [], notes: [] };
  const from = holder.state.exhaustion;
  const to = Math.max(0, from - lost);
  const causes = { ...holder.state.exhaustionFrom };
  if (locked - lost > 0) causes.contagion = locked - lost;
  else delete causes.contagion;
  const state = withCauses({ ...holder.state, exhaustion: to }, causes);
  ledger.set(holder.path, state);
  return {
    ops: [
      { op: 'replace', path: holder.path, value: state },
      ctx.appendChat({ kind: 'condition_changed', ...ctx.entryBase(playerId), target: holder.logTarget, targetName: holder.name, change: { kind: 'exhaustion', from, to }, notes: [affliction.name.slice(0, 200)] }),
    ],
    notes: [`Exaustão ${from} → ${to}`],
  };
}

/** Os efeitos começam: as condições do contágio e a Exaustão (presa ao contágio, quando é o caso). */
function startSymptoms(ctx: SessionContext, playerId: string, ledger: ConditionLedger, token: Token, affliction: Affliction): { ops: PatchOp[]; notes: string[] } {
  const ops: PatchOp[] = [];
  const notes: string[] = [];
  if (affliction.symptoms.conditions.length > 0) {
    const imposed = imposeConditions(ctx, playerId, ledger, token, affliction.symptoms.conditions, {}, affliction.name);
    ops.push(...imposed.ops);
    notes.push(...imposed.notes);
  }
  if (affliction.symptoms.exhaustion) {
    const gained = gainExhaustion(ctx, playerId, ledger, token, affliction.symptoms.exhaustion === 'locked' ? 'contagion' : undefined, affliction.name);
    ops.push(...gained.ops);
    notes.push(...gained.notes);
  }
  if (affliction.laughter) notes.push(`Com Exaustão, o dano que não seja ${affliction.laughter.except === 'psychic' ? 'Psíquico' : affliction.laughter.except} pede ${ABILITY_SHORT[affliction.laughter.ability]} CD ${affliction.laughter.dc} (o riso)`);
  if (affliction.whileExhausted) notes.push('Com Exaustão: metade da cura dos Dados de Vida; o descanso longo não devolve PV nem tira Exaustão');
  if (affliction.possession) notes.push('Num 1 natural de teste d20, o demônio assume');
  return { ops, notes };
}

/**
 * Pega o contágio (depois da falha, ou sem salvaguarda): com incubação, os
 * efeitos esperam os amanheceres; sem, começam já.
 */
export function infect(ctx: SessionContext, playerId: string, ledger: ConditionLedger, token: Token, affliction: Affliction, notes: string[] = [], from?: string): PatchOp[] {
  const holder = ledger.holder(token);
  if (!holder?.character) return [];
  const { character } = holder;
  if (stateIn(holder.state, affliction.id)) return [];
  const incubation = affliction.incubation !== undefined ? rollDice(affliction.incubation, ctx.deps.rng) : undefined;
  const days = incubation ? Math.max(1, incubation.total) : undefined;
  // Quem amaldiçoou, para acabar quando ele morre (nota 0137).
  const source = from !== undefined && affliction.endsWithSource ? { from } : {};
  const state = replaced(holder.state, affliction.id, { id: affliction.id, ...(days !== undefined ? { incubating: Math.min(30, days) } : {}), ...source });
  ledger.set(holder.path, state);
  const ops: PatchOp[] = [{ op: 'replace', path: holder.path, value: state }];
  if (incubation && days !== undefined) {
    ops.push(entry(ctx, playerId, character, affliction, 'infected', [...notes, `Incubação ${affliction.incubation ?? ''}: os efeitos começam em ${days} dia(s), no amanhecer`], createEnvironmentRollBudget().roll(incubation)));
    return ops;
  }
  const symptoms = startSymptoms(ctx, playerId, ledger, token, affliction);
  ops.push(entry(ctx, playerId, character, affliction, 'infected', [...notes, ...symptoms.notes, ...curseNotes(affliction)]), ...symptoms.ops);
  return ops;
}

/** O que a maldição do monstro faz, para a entrada (nota 0137). */
function curseNotes(affliction: Affliction): string[] {
  const notes: string[] = [];
  if (affliction.noHealing === 'always') notes.push('Não recupera PV');
  if (affliction.noHealing === 'unless_underwater') notes.push("Não recupera PV fora d'água");
  if (affliction.noRest?.includes('short') && affliction.noRest.includes('long')) notes.push('Sem os benefícios dos descansos curto e longo');
  else if (affliction.noRest?.includes('short')) notes.push('Sem os benefícios do descanso curto');
  else if (affliction.noRest?.includes('long')) notes.push('Sem os benefícios do descanso longo');
  if (affliction.maxHpLoss !== undefined) notes.push(`Os PV máximos caem ${affliction.maxHpLoss} a cada amanhecer`);
  if (affliction.endsAtDawn) notes.push(`Acaba no próximo amanhecer${affliction.endsWithSource ? ' ou quando o monstro morrer' : ''}`);
  return [...notes, ...affliction.notes];
}

const snake = (name: string): string => name.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');

/** A maldição da ação ou do traço do monstro (`key`: o id ou o nome), se houver. */
export function monsterCurseOf(ctx: SessionContext, monster: Token, key: string): Affliction | undefined {
  const id = ctx.blockOf(monster)?.id ?? monster.monsterId;
  return id === null ? undefined : sessionCompendium(ctx).afflictions.find((a) => a.source?.monsters.includes(id) === true && (a.source.actionId === key || a.source.actionId === snake(key)));
}

/**
 * A maldição do monstro no acerto ou na falha (nota 0137): só personagens
 * pegam (como os contágios, nota 0133); num monstro, uma nota ao mestre.
 */
export function curseFromMonster(ctx: SessionContext, playerId: string, monster: Token, key: string, target: Token, label: string): PatchOp[] {
  const affliction = monsterCurseOf(ctx, monster, key);
  if (!affliction) return [];
  if (target.characterId === null) {
    return [ctx.appendChat({ kind: 'hazard_applied', ...ctx.entryBase(playerId), hazardName: affliction.name.slice(0, 100), results: [], notes: [`${target.name}: amaldiçoado (o mestre conduz nos monstros)`] })];
  }
  return infect(ctx, playerId, new ConditionLedger(ctx), target, affliction, [label.slice(0, 200)], monster.id);
}

/** A maldição que impede a cura do personagem (nota 0137): o nome dela, ou `undefined`. */
export function curseBlocksHealing(ctx: SessionContext, character: SessionCharacter): string | undefined {
  const list = (character.conditions.afflictions ?? []).flatMap((state) => {
    const affliction = findAffliction(ctx, state.id);
    return affliction ? [{ affliction, state }] : [];
  });
  const underwater = Object.values(ctx.current.tokens).some((t) => t.characterId === character.id && t.underwater);
  return healingBlocked(list, underwater);
}

/** O que a falha faz, também quando esperou a inspiração (nota 0080): pega o contágio ou começa a rir. */
export function afflictionFromSave(ctx: SessionContext, playerId: string, failure: { id: string; event: 'infect' | 'laugh' }, token: Token): PatchOp[] {
  const affliction = findAffliction(ctx, failure.id);
  if (!affliction) return [];
  const ledger = new ConditionLedger(ctx);
  if (failure.event === 'infect') return infect(ctx, playerId, ledger, token, affliction);
  return startLaughing(ctx, ledger, token, affliction);
}

function startLaughing(ctx: SessionContext, ledger: ConditionLedger, token: Token, affliction: Affliction): PatchOp[] {
  const holder = ledger.holder(token);
  const current = holder ? stateIn(holder.state, affliction.id) : undefined;
  if (!holder || !current) return [];
  const round = ctx.current.combat?.round;
  const state = replaced(holder.state, affliction.id, { ...current, laughing: round !== undefined ? { round } : {} });
  ledger.set(holder.path, state);
  return [{ op: 'replace', path: holder.path, value: state }];
}

/** Quem os tokens marcados expõem: só personagens (escolha do usuário); os outros ficam numa nota. */
function exposed(ctx: SessionContext, ledger: ConditionLedger, targets: readonly Token[], affliction: Affliction, from?: string): { rolling: Token[]; notes: string[] } {
  const rolling: Token[] = [];
  const notes: string[] = [];
  for (const target of targets) {
    const holder = ledger.holder(target);
    if (!holder?.character) {
      notes.push(`${target.name}: só personagens pegam (o mestre conduz nos monstros)`);
      continue;
    }
    const sheet = ctx.deps.characterSheet(holder.character);
    const catches = catchesAffliction(affliction, { speciesId: sheet?.speciesId, afflictions: holder.state.afflictions, guard: holder.state.afflictionGuard }, from);
    if (catches === 'species') notes.push(`${holder.name}: a espécie é imune`);
    else if (catches === 'immune') notes.push(`${holder.name}: imune (venceu o contágio)`);
    else if (catches === 'has') notes.push(`${holder.name}: já tem`);
    else if (catches === 'resisted') notes.push(`${holder.name}: resistiu a este infectado (até o amanhecer)`);
    else rolling.push(target);
  }
  return { rolling, notes };
}

/** A salvaguarda de quem é exposto, rolada pelo Host (com a inspiração, como as outras); na falha, pega. */
function exposeWithSave(ctx: SessionContext, playerId: string, ledger: ConditionLedger, targets: Token[], affliction: Affliction, save: { ability: Ability; dc: number }, actorName: string): { ops: PatchOp[]; succeeded: Token[] } {
  const saves = rollSaves(ctx, playerId, {
    actorName,
    effect: { name: affliction.name, ability: save.ability, dc: save.dc, damage: [], onSuccess: 'none', conditions: [] },
    targets,
    against: undefined,
    visibility: 'public',
    pending: { affliction: { id: affliction.id, event: 'infect' } },
  });
  const ops = [...saves.ops];
  for (const target of saves.failed) ops.push(...infect(ctx, playerId, ledger, target, affliction));
  return { ops, succeeded: saves.succeeded };
}

/** O mestre expõe os personagens dos tokens marcados (nota 0133). */
export function applyAffliction(ctx: SessionContext, playerId: string, role: Role, data: IntentData<'affliction.apply'>): PatchOp[] {
  ctx.requireGm(role);
  const affliction = afflictionOf(ctx, data.afflictionId);
  if (new Set(data.targetTokenIds).size !== data.targetTokenIds.length) throw violation('Alvo repetido');
  const targets = data.targetTokenIds.map((id) => ctx.token(id));
  const ledger = new ConditionLedger(ctx);
  const { rolling, notes } = exposed(ctx, ledger, targets, affliction);
  const ops: PatchOp[] = [];
  if (notes.length > 0) ops.push(ctx.appendChat({ kind: 'hazard_applied', ...ctx.entryBase(playerId), hazardName: affliction.name.slice(0, 100), results: [], notes: notes.slice(0, 50) }));
  if (rolling.length === 0) return ops;
  // Sem salvaguarda própria (a maldição do acerto de um monstro; nota 0137), pega direto.
  const infection = affliction.infection;
  if (data.noSave || !infection) {
    for (const target of rolling) ops.push(...infect(ctx, playerId, ledger, target, affliction, ['Sem salvaguarda (o mestre)']));
    return ops;
  }
  ops.push(...exposeWithSave(ctx, playerId, ledger, rolling, affliction, { ...infection, dc: data.dc ?? infection.dc }, affliction.name).ops);
  return ops;
}

/** Acaba no personagem: tira o estado, as condições dos efeitos, a Exaustão presa e o riso; venceu, fica imune. */
function endOn(ctx: SessionContext, playerId: string, ledger: ConditionLedger, token: Token, affliction: Affliction, why: string, immune = false): PatchOp[] {
  const holder = ledger.holder(token);
  const current = holder ? stateIn(holder.state, affliction.id) : undefined;
  if (!holder?.character || !current) return [];
  const { character } = holder;
  const ops: PatchOp[] = [];
  const notes = [why];
  const lifting = [...(symptomatic(current) && !current.suppressed ? affliction.symptoms.conditions : []), ...(current.laughing && affliction.laughter ? [affliction.laughter.condition] : [])];
  if (lifting.length > 0) {
    const lifted = liftConditions(ctx, playerId, ledger, token, lifting, affliction.name);
    ops.push(...lifted.ops);
    notes.push(...lifted.notes);
  }
  if (symptomatic(current)) {
    const released = releaseLockedExhaustion(ctx, playerId, ledger, token, affliction);
    ops.push(...released.ops);
    notes.push(...released.notes);
  }
  const after = ledger.holder(token);
  if (!after) return ops;
  let state = replaced(after.state, affliction.id, undefined);
  if (immune) {
    state = withGuard(state, [...(state.afflictionGuard ?? []).filter((g) => g.id !== affliction.id), { id: affliction.id }]);
    notes.push(`Imune a ${affliction.name}`);
  }
  ledger.set(after.path, state);
  ops.push({ op: 'replace', path: after.path, value: state }, entry(ctx, playerId, character, affliction, 'ended', notes));
  return ops;
}

/** O alvo do botão: o personagem e o token dele (com a permissão das condições: o mestre e o dono). */
function targetCharacter(ctx: SessionContext, playerId: string, role: Role, target: CreatureTarget): { character: SessionCharacter; token: Token } {
  conditionHolder(ctx, playerId, role, target);
  const token = 'tokenId' in target ? ctx.token(target.tokenId) : characterToken(ctx, target.characterId);
  const characterId = 'characterId' in target ? target.characterId : token?.characterId;
  const character = characterId ? ctx.current.characters[characterId] : undefined;
  if (!character) throw violation('Maldições e contágios só ficam nos personagens');
  if (!token) throw violation('O personagem não tem token na mesa');
  return { character, token };
}

/** Acaba pela magia (o mestre e o dono) ou pelo mestre (nota 0133). */
export function endAffliction(ctx: SessionContext, playerId: string, role: Role, data: IntentData<'affliction.end'>): PatchOp[] {
  const { character, token } = targetCharacter(ctx, playerId, role, data.target);
  const affliction = afflictionOf(ctx, data.afflictionId);
  if (!stateIn(character.conditions, affliction.id)) throw violation(`${character.name} não tem ${affliction.name}`);
  if (data.spellId === undefined) {
    ctx.requireGm(role);
    return endOn(ctx, playerId, new ConditionLedger(ctx), token, affliction, 'O mestre acabou');
  }
  if (!affliction.endedBy.includes(data.spellId)) throw violation(`Esta magia não acaba com ${affliction.name}`);
  const spell = sessionCompendium(ctx).spells.find((s) => s.id === data.spellId);
  return endOn(ctx, playerId, new ConditionLedger(ctx), token, affliction, `Acabou com ${spell?.name ?? data.spellId}`);
}

/** As magias que acabam com os contágios do alvo, na cura que tira condições (o Heal; nota 0133). */
export function endAfflictionsBySpell(ctx: SessionContext, playerId: string, ledger: ConditionLedger, token: Token, spellId: string, spellName: string): PatchOp[] {
  const holder = ledger.holder(token);
  if (!holder?.character) return [];
  return (holder.state.afflictions ?? []).flatMap((a) => {
    const affliction = findAffliction(ctx, a.id);
    return affliction?.endedBy.includes(spellId) ? endOn(ctx, playerId, ledger, token, affliction, `Acabou com ${spellName}`) : [];
  });
}

/** A pomada (Sight Rot) ou os dias de recuperação (nota 0133). */
export function careForAffliction(ctx: SessionContext, playerId: string, role: Role, data: IntentData<'affliction.care'>): PatchOp[] {
  const { character, token } = targetCharacter(ctx, playerId, role, data.target);
  const affliction = afflictionOf(ctx, data.afflictionId);
  const ledger = new ConditionLedger(ctx);
  const holder = ledger.holder(token);
  const current = holder ? stateIn(holder.state, affliction.id) : undefined;
  if (!holder || !current) throw violation(`${character.name} não tem ${affliction.name}`);
  if (data.care === 'recuperate') {
    ctx.requireGm(role);
    const { recuperation } = affliction;
    if (!recuperation) throw violation(`${affliction.name} não tem recuperação`);
    const sheet = ctx.deps.characterSheet(character);
    if (!sheet) throw violation('O personagem ainda não tem ficha');
    const save = ownSave(ctx, sheet, recuperation, false);
    const notes = [`${recuperation.days} dias de recuperação`, save.note];
    if (!save.success) return [entry(ctx, playerId, character, affliction, 'care', notes, save.roll)];
    const state = replaced(holder.state, affliction.id, { ...current, advantage: true });
    notes.push('Vantagem para combater o contágio até o próximo amanhecer');
    return [{ op: 'replace', path: holder.path, value: state }, entry(ctx, playerId, character, affliction, 'care', notes, save.roll)];
  }
  const { ointment } = affliction;
  if (!ointment) throw violation(`${affliction.name} não se trata com pomada`);
  if (current.suppressed) throw violation('Já suprimido até o próximo amanhecer');
  const doses = (current.doses ?? 0) + 1;
  const tool = sessionCompendium(ctx).items.find((i) => i.id === ointment.tool)?.name ?? ointment.tool;
  if (doses >= ointment.doses) return endOn(ctx, playerId, ledger, token, affliction, `Pomada (${tool}): ${doses} dose(s), o contágio acaba`);
  const ops: PatchOp[] = [];
  const notes = [`Pomada (${tool}): dose ${doses} de ${ointment.doses}, suprimido até o próximo amanhecer`];
  if (symptomatic(current) && affliction.symptoms.conditions.length > 0) {
    const lifted = liftConditions(ctx, playerId, ledger, token, affliction.symptoms.conditions, affliction.name);
    ops.push(...lifted.ops);
    notes.push(...lifted.notes);
  }
  const after = ledger.holder(token) ?? holder;
  const state = replaced(after.state, affliction.id, { ...current, suppressed: true, doses });
  ledger.set(after.path, state);
  return [...ops, { op: 'replace', path: after.path, value: state }, entry(ctx, playerId, character, affliction, 'care', notes)];
}

/**
 * Uma salvaguarda para combater: o sucesso acumula ou acaba, a falha (e o
 * sucesso, nos passos de Exaustão) mexe na Exaustão. Usada no descanso longo
 * e ao amanhecer.
 */
function fight(ctx: SessionContext, playerId: string, ledger: ConditionLedger, token: Token, affliction: Affliction, why: string): PatchOp[] {
  const holder = ledger.holder(token);
  const current = holder ? stateIn(holder.state, affliction.id) : undefined;
  const sheet = holder?.character ? ctx.deps.characterSheet(holder.character) : undefined;
  if (!holder?.character || !current || !sheet || !affliction.fight || !symptomatic(current)) return [];
  const { character } = holder;
  const save = ownSave(ctx, sheet, affliction.fight, current.advantage === true);
  const outcome = fightAffliction(affliction.fight, current, save.success, holder.state.exhaustion);
  const notes = [why, save.note];
  const ops: PatchOp[] = [];
  if (outcome.exhaustion === 1) {
    const gained = gainExhaustion(ctx, playerId, ledger, token, undefined, affliction.name);
    ops.push(...gained.ops);
    notes.push(...gained.notes);
  } else if (outcome.exhaustion === -1) {
    const now = ledger.holder(token) ?? holder;
    const from = now.state.exhaustion;
    const state: ConditionState = { ...now.state, exhaustion: Math.max(0, from - 1) };
    ledger.set(now.path, state);
    ops.push(
      { op: 'replace', path: now.path, value: state },
      ctx.appendChat({ kind: 'condition_changed', ...ctx.entryBase(playerId), target: now.logTarget, targetName: now.name, change: { kind: 'exhaustion', from, to: state.exhaustion }, notes: [affliction.name.slice(0, 200)] }),
    );
    notes.push(`Exaustão ${from} → ${state.exhaustion}`);
  }
  if (outcome.ends) {
    ops.push(entry(ctx, playerId, character, affliction, 'fight', notes, save.roll));
    ops.push(...endOn(ctx, playerId, ledger, token, affliction, affliction.fight.successes !== undefined && affliction.fight.successes > 1 ? `${affliction.fight.successes} sucessos` : 'Venceu', outcome.immune));
    return ops;
  }
  if (outcome.successes !== undefined && affliction.fight.successes !== undefined) notes.push(`Sucessos: ${outcome.successes} de ${affliction.fight.successes}`);
  const after = ledger.holder(token) ?? holder;
  const next: AfflictionState = { ...current };
  if (outcome.successes !== undefined) next.successes = outcome.successes;
  const state = replaced(after.state, affliction.id, next);
  ledger.set(after.path, state);
  ops.push({ op: 'replace', path: after.path, value: state }, entry(ctx, playerId, character, affliction, 'fight', notes, save.roll));
  return ops;
}

/** O que os contágios do personagem mudam no descanso (Sewer Plague). */
export function restRules(ctx: SessionContext, character: SessionCharacter): ReturnType<typeof afflictionRestRules> {
  const list = (character.conditions.afflictions ?? []).flatMap((state) => {
    const affliction = findAffliction(ctx, state.id);
    return affliction ? [{ affliction, state }] : [];
  });
  return afflictionRestRules(list, character.conditions.exhaustion);
}

/** No fim do descanso longo: as salvaguardas para combater (Cackle Fever, a possessão). */
export function afflictionsAfterLongRest(ctx: SessionContext, playerId: string, character: SessionCharacter): PatchOp[] {
  const token = characterToken(ctx, character.id);
  if (!token) return [];
  const ledger = new ConditionLedger(ctx);
  return (character.conditions.afflictions ?? []).flatMap((a) => {
    const affliction = findAffliction(ctx, a.id);
    return affliction?.fight?.at === 'long_rest' ? fight(ctx, playerId, ledger, token, affliction, 'Fim do descanso longo') : [];
  });
}

/** O ajuste que guarda os PV máximos perdidos para a maldição (nota 0137). */
export const MAX_HP_CURSE_ADJUSTMENT = 'Maldição: PV máximos';

/** No fim do descanso longo, sem maldição que tire PV máximos, eles voltam (a da múmia: só depois de ela acabar). */
export function maxHpBackAfterLongRest(ctx: SessionContext, character: SessionCharacter): { ops: PatchOp[]; note?: string } {
  const index = character.adjustments.findIndex((a) => !a.gmManual && a.name === MAX_HP_CURSE_ADJUSTMENT);
  if (index < 0) return { ops: [] };
  if ((character.conditions.afflictions ?? []).some((a) => findAffliction(ctx, a.id)?.maxHpLoss !== undefined)) return { ops: [] };
  return { ops: [{ op: 'remove', path: toPointer('characters', character.id, 'adjustments', String(index)) }], note: 'os PV máximos tirados pela maldição' };
}

/** Os PV máximos que a maldição tira no amanhecer (nota 0137): o ajuste com o total perdido. */
function loseMaxHp(ctx: SessionContext, character: SessionCharacter, lost: number): PatchOp {
  const effects = [{ type: 'flat_bonus' as const, target: 'hp_max' as const, value: -lost }];
  const index = character.adjustments.findIndex((a) => !a.gmManual && a.name === MAX_HP_CURSE_ADJUSTMENT);
  const existing = character.adjustments[index];
  return existing
    ? { op: 'replace', path: toPointer('characters', character.id, 'adjustments', String(index)), value: { ...existing, effects } }
    : { op: 'add', path: toPointer('characters', character.id, 'adjustments', '-'), value: { id: ctx.deps.newId(), name: MAX_HP_CURSE_ADJUSTMENT, effects } };
}

/** Depois de cada mudança: a maldição que acaba com o monstro que a pôs (Restless Touch) acaba se ele morreu ou saiu da mesa. */
export function cursesOfGoneSources(ctx: SessionContext, playerId: string): PatchOp[] {
  const ops: PatchOp[] = [];
  for (const character of Object.values(ctx.current.characters)) {
    for (const a of character.conditions.afflictions ?? []) {
      if (a.from === undefined) continue;
      const source = ctx.current.tokens[a.from];
      if (source && !source.dead) continue;
      const affliction = findAffliction(ctx, a.id);
      const token = characterToken(ctx, character.id);
      if (!affliction || !token) continue;
      ops.push(...endOn(ctx, playerId, new ConditionLedger(ctx), token, affliction, 'O monstro que amaldiçoou morreu'));
    }
  }
  return ops;
}

/**
 * Ao amanhecer: a incubação desconta um dia (no zero, os efeitos começam);
 * as salvaguardas do amanhecer (Sewer Plague); a pomada e a Vantagem da
 * recuperação acabam; quem resistiu a um infectado volta a poder pegar.
 */
export function afflictionsAtDawn(ctx: SessionContext, playerId: string): PatchOp[] {
  const ops: PatchOp[] = [];
  const ledger = new ConditionLedger(ctx);
  for (const character of Object.values(ctx.current.characters)) {
    const { afflictions = [], afflictionGuard = [] } = character.conditions;
    if (afflictions.length === 0 && afflictionGuard.every((g) => g.from === undefined)) continue;
    const token = characterToken(ctx, character.id);
    const path = toPointer('characters', character.id, 'conditions');
    if (!token) {
      // Sem token, só o relógio: a incubação e as proteções.
      const ticked = withGuard(
        withAfflictions(character.conditions, afflictions.map((a) => ({ ...a, ...(a.incubating !== undefined && a.incubating > 1 ? { incubating: a.incubating - 1 } : {}) }))),
        afflictionGuard.filter((g) => g.from === undefined),
      );
      if (JSON.stringify(ticked) !== JSON.stringify(character.conditions)) ops.push({ op: 'replace', path, value: ticked });
      continue;
    }
    for (const a of afflictions) {
      const affliction = findAffliction(ctx, a.id);
      const holder = ledger.holder(token);
      const current = holder ? stateIn(holder.state, a.id) : undefined;
      if (!affliction || !holder || !current) continue;
      if (current.incubating !== undefined) {
        if (current.incubating > 1) {
          const state = replaced(holder.state, a.id, { ...current, incubating: current.incubating - 1 });
          ledger.set(holder.path, state);
          ops.push({ op: 'replace', path: holder.path, value: state });
          continue;
        }
        const started: AfflictionState = { ...current };
        delete started.incubating;
        const state = replaced(holder.state, a.id, started);
        ledger.set(holder.path, state);
        ops.push({ op: 'replace', path: holder.path, value: state });
        const symptoms = startSymptoms(ctx, playerId, ledger, token, affliction);
        ops.push(entry(ctx, playerId, character, affliction, 'symptoms', ['Fim da incubação: os efeitos começam', ...symptoms.notes]), ...symptoms.ops);
        continue;
      }
      // As maldições dos monstros (nota 0137): a de 24 horas acaba; os PV máximos caem.
      if (affliction.endsAtDawn) {
        ops.push(...endOn(ctx, playerId, ledger, token, affliction, 'Passaram as 24 horas'));
        continue;
      }
      if (affliction.maxHpLoss !== undefined) {
        const result = rollDice(affliction.maxHpLoss, ctx.deps.rng);
        const roll = Math.max(0, result.total);
        const lost = Math.min(10000, (current.maxHpLost ?? 0) + roll);
        const state = replaced(holder.state, a.id, { ...current, maxHpLost: lost });
        ledger.set(holder.path, state);
        ops.push({ op: 'replace', path: holder.path, value: state }, loseMaxHp(ctx, character, lost), entry(ctx, playerId, character, affliction, 'symptoms', [`Os PV máximos caem ${roll} (${affliction.maxHpLoss}); ${lost} no total`], createEnvironmentRollBudget().roll(result)));
      }
      if (affliction.fight?.at === 'dawn') ops.push(...fight(ctx, playerId, ledger, token, affliction, 'Amanhecer'));
      // A pomada e a Vantagem da recuperação duram até aqui.
      const now = ledger.holder(token);
      const after = now ? stateIn(now.state, a.id) : undefined;
      if (!now || !after || (!after.suppressed && !after.advantage)) continue;
      const next: AfflictionState = { ...after };
      delete next.suppressed;
      delete next.advantage;
      const state = replaced(now.state, a.id, next);
      ledger.set(now.path, state);
      ops.push({ op: 'replace', path: now.path, value: state });
      if (after.suppressed && affliction.symptoms.conditions.length > 0) {
        const back = imposeConditions(ctx, playerId, ledger, token, affliction.symptoms.conditions, {}, affliction.name);
        ops.push(...back.ops, entry(ctx, playerId, character, affliction, 'symptoms', ['A pomada perdeu o efeito', ...back.notes]));
      }
    }
    const holder = ledger.holder(token);
    if (holder?.state.afflictionGuard?.some((g) => g.from !== undefined)) {
      const state = withGuard(holder.state, holder.state.afflictionGuard.filter((g) => g.from === undefined));
      ledger.set(holder.path, state);
      ops.push({ op: 'replace', path: holder.path, value: state });
    }
  }
  return ops;
}

/**
 * O riso (Cackle Fever): com os efeitos e Exaustão, o dano que não seja
 * Psíquico pede a salvaguarda; na falha, o dano Psíquico (proposto ao
 * mestre) e Incapacitado.
 */
export function laughterOnDamage(ctx: SessionContext, playerId: string, token: Token, parts: readonly { type: string; amount: number }[]): PatchOp[] {
  const character = token.characterId !== null ? ctx.current.characters[token.characterId] : undefined;
  if (!character || character.deathSaves.dead || character.conditions.exhaustion === 0) return [];
  const ops: PatchOp[] = [];
  for (const a of character.conditions.afflictions ?? []) {
    const affliction = findAffliction(ctx, a.id);
    const laughter = affliction?.laughter;
    if (!affliction || !laughter || !symptomatic(a)) continue;
    // Sem a divisão por tipo (o mestre aplicou à mão), conta como dano comum.
    if (parts.length > 0 && parts.every((p) => p.type === laughter.except || p.amount <= 0)) continue;
    const label = `${affliction.name}: o riso`.slice(0, 100);
    const saves = rollSaves(ctx, playerId, {
      actorName: affliction.name,
      effect: { name: label, ability: laughter.ability, dc: laughter.dc, damage: [laughter.damage], onSuccess: 'none', conditions: [laughter.condition] },
      targets: [token],
      against: undefined,
      visibility: 'public',
      pending: { item: { label, conditions: [laughter.condition] }, affliction: { id: affliction.id, event: 'laugh' } },
    });
    ops.push(...saves.ops);
    if (saves.failed.length > 0) {
      ops.push(...applyItemFailure(ctx, playerId, { label, conditions: [laughter.condition] }, saves.failed, saves.entryId));
      ops.push(...startLaughingAfter(ctx, ops, token, affliction));
    }
  }
  return ops;
}

/** Marca o riso partindo das condições que a falha acabou de pôr. */
function startLaughingAfter(ctx: SessionContext, before: readonly PatchOp[], token: Token, affliction: Affliction): PatchOp[] {
  return ctx.inSequence(before, [() => startLaughing(ctx, new ConditionLedger(ctx), token, affliction)]).slice(before.length);
}

/**
 * No fim do turno do personagem (combate): o riso repete a salvaguarda (e
 * acaba sozinho depois de 1 minuto); o demônio no controle, a salvaguarda
 * para devolver o controle.
 */
export function afflictionsAtTurnEnd(ctx: SessionContext, playerId: string, token: Token): PatchOp[] {
  const character = token.characterId !== null ? ctx.current.characters[token.characterId] : undefined;
  const sheet = character ? ctx.deps.characterSheet(character) : undefined;
  if (!character || !sheet || character.deathSaves.dead) return [];
  const ledger = new ConditionLedger(ctx);
  const ops: PatchOp[] = [];
  const round = ctx.current.combat?.round ?? 1;
  for (const a of character.conditions.afflictions ?? []) {
    const affliction = findAffliction(ctx, a.id);
    if (!affliction) continue;
    if (a.laughing && affliction.laughter) {
      const over = laughterOver(a.laughing.round, round, affliction.laughter.rounds);
      const save = over ? undefined : ownSave(ctx, sheet, affliction.laughter, false);
      if (over || save?.success) {
        const lifted = liftConditions(ctx, playerId, ledger, token, [affliction.laughter.condition], affliction.name);
        const holder = ledger.holder(token);
        const current = holder ? stateIn(holder.state, a.id) : undefined;
        if (holder && current) {
          const next: AfflictionState = { ...current };
          delete next.laughing;
          const state = replaced(holder.state, a.id, next);
          ledger.set(holder.path, state);
          ops.push(...lifted.ops, { op: 'replace', path: holder.path, value: state });
        }
        ops.push(entry(ctx, playerId, character, affliction, 'laughter_ended', [over ? '1 minuto: sucesso automático' : (save?.note ?? ''), ...lifted.notes], save?.roll));
      } else if (save) {
        ops.push(entry(ctx, playerId, character, affliction, 'fight', ['Fim do turno: continua rindo', save.note], save.roll));
      }
    }
    if (a.controlled && affliction.possession) {
      const save = ownSave(ctx, sheet, affliction.possession, false);
      if (!save.success) {
        ops.push(entry(ctx, playerId, character, affliction, 'fight', ['Fim do turno: o demônio continua no controle', save.note], save.roll));
        continue;
      }
      const holder = ledger.holder(token);
      const current = holder ? stateIn(holder.state, a.id) : undefined;
      if (!holder || !current) continue;
      const next: AfflictionState = { ...current };
      delete next.controlled;
      const state = replaced(holder.state, a.id, next);
      ledger.set(holder.path, state);
      ops.push({ op: 'replace', path: holder.path, value: state }, entry(ctx, playerId, character, affliction, 'regained', [save.note], save.roll));
    }
  }
  return ops;
}

/**
 * No início do turno de um personagem (combate): os contágios que se
 * espalham por emanação (Cackle Fever) a partir dos infectados por perto.
 */
export function afflictionsAtTurnStart(ctx: SessionContext, playerId: string, token: Token): PatchOp[] {
  if (token.characterId === null || token.dead) return [];
  const ops: PatchOp[] = [];
  const ledger = new ConditionLedger(ctx);
  for (const source of Object.values(ctx.current.tokens)) {
    if (source.id === token.id || source.characterId === null || source.mapId !== token.mapId || source.dead) continue;
    const carrier = ctx.current.characters[source.characterId];
    for (const a of carrier?.conditions.afflictions ?? []) {
      const affliction = findAffliction(ctx, a.id);
      const spread = affliction?.spread;
      if (!affliction || spread?.kind !== 'emanation') continue;
      const area = placeArea({ shape: 'emanation', radius: spread.radius }, { at: { x: 0, y: 0 }, from: footprintOf(source) });
      if (!footprintInArea(area, footprintOf(token))) continue;
      const { rolling } = exposed(ctx, ledger, [token], affliction, source.id);
      if (rolling.length === 0) continue;
      const exposedNow = exposeWithSave(ctx, playerId, ledger, rolling, affliction, spread, `${affliction.name} (${source.name})`);
      ops.push(...exposedNow.ops);
      for (const target of exposedNow.succeeded) ops.push(...guardFrom(ledger, target, affliction, source.id));
    }
  }
  return ops;
}

/** No sucesso, não pega daquele infectado até o próximo amanhecer. */
function guardFrom(ledger: ConditionLedger, token: Token, affliction: Affliction, from: string): PatchOp[] {
  const holder = ledger.holder(token);
  if (!holder) return [];
  const state = withGuard(holder.state, [...(holder.state.afflictionGuard ?? []), { id: affliction.id, from }].slice(-50));
  ledger.set(holder.path, state);
  return [{ op: 'replace', path: holder.path, value: state }];
}

/** Os d20 das entradas novas: quem rolou (personagem ou token) e o natural. */
function naturals(value: ChatEntry): { characterId?: string; tokenId?: string; natural: number }[] {
  const out: { characterId?: string; tokenId?: string; natural: number }[] = [];
  const record = value as unknown as Record<string, unknown>;
  // A iniciativa é um teste de Destreza; a salvaguarda contra a morte, uma salvaguarda.
  const characterId = typeof record.characterId === 'string' ? record.characterId : undefined;
  if (typeof record.natural === 'number' && characterId !== undefined) out.push({ characterId, natural: record.natural });
  // O ataque traz o token de quem atacou.
  if (typeof record.natural === 'number' && characterId === undefined && typeof record.attackerTokenId === 'string') out.push({ tokenId: record.attackerTokenId, natural: record.natural });
  if (Array.isArray(record.results)) {
    for (const r of record.results as Record<string, unknown>[]) {
      const tokenId = typeof r.targetTokenId === 'string' ? r.targetTokenId : typeof r.tokenId === 'string' ? r.tokenId : undefined;
      if (typeof r.natural === 'number' && tokenId !== undefined) out.push({ tokenId, natural: r.natural });
    }
  }
  return out;
}

/**
 * A possessão (nota 0133): depois de cada mudança, um 1 natural num teste d20
 * de quem está possuído põe o demônio no controle.
 */
export function possessionSeizes(ctx: SessionContext, playerId: string, before: SessionState, raw: readonly PatchOp[]): PatchOp[] {
  // Só quem já estava possuído antes desta mudança: o 1 da salvaguarda que trouxe o demônio não conta.
  const wasPossessed = (id: string): boolean => before.characters[id]?.conditions.afflictions?.some((a) => findAffliction(ctx, a.id)?.possession !== undefined) === true;
  const possessed = Object.values(ctx.current.characters).filter((c) => wasPossessed(c.id) && c.conditions.afflictions?.some((a) => findAffliction(ctx, a.id)?.possession && !a.controlled));
  if (possessed.length === 0) return [];
  const ones = new Set<string>();
  for (const op of raw) {
    if (op.op !== 'add' || op.path !== '/chat/-') continue;
    for (const n of naturals(op.value as ChatEntry)) {
      if (n.natural !== 1) continue;
      const characterId = n.characterId ?? (n.tokenId !== undefined ? ctx.current.tokens[n.tokenId]?.characterId : null);
      if (typeof characterId === 'string') ones.add(characterId);
    }
  }
  const ops: PatchOp[] = [];
  for (const character of possessed) {
    if (!ones.has(character.id)) continue;
    const path = toPointer('characters', character.id, 'conditions');
    const current = ctx.current.characters[character.id]?.conditions ?? character.conditions;
    let state = current;
    for (const a of current.afflictions ?? []) {
      const affliction = findAffliction(ctx, a.id);
      if (!affliction?.possession || a.controlled) continue;
      state = replaced(state, a.id, { ...a, controlled: true });
      ops.push(entry(ctx, playerId, character, affliction, 'seized', ['1 natural num teste d20: o demônio assume e decide o que a criatura faz', `No fim de cada turno, ${ABILITY_SHORT[affliction.possession.ability]} CD ${affliction.possession.dc} para retomar o controle`]));
    }
    if (state !== current) ops.unshift({ op: 'replace', path, value: state });
  }
  return ops;
}

/** Acaba com todas as maldições e os contágios do personagem do token (True Resurrection; nota 0139). */
export function endAllAfflictions(ctx: SessionContext, playerId: string, ledger: ConditionLedger, token: Token, why: string): PatchOp[] {
  const holder = ledger.holder(token);
  if (!holder?.character) return [];
  return (holder.state.afflictions ?? []).flatMap((a) => {
    const affliction = findAffliction(ctx, a.id);
    return affliction ? endOn(ctx, playerId, ledger, token, affliction, why) : [];
  });
}

/**
 * Acaba com as maldições do personagem do token (nota 0140): `all` (Remove
 * Curse) ou `one`, a primeira delas (Greater Restoration). Os contágios ficam.
 */
export function endCurses(ctx: SessionContext, playerId: string, ledger: ConditionLedger, token: Token, which: 'one' | 'all', why: string): { ops: PatchOp[]; ended: number; left: number } {
  const holder = ledger.holder(token);
  if (!holder?.character) return { ops: [], ended: 0, left: 0 };
  const curses = (holder.state.afflictions ?? []).flatMap((a) => {
    const affliction = findAffliction(ctx, a.id);
    return affliction?.kind === 'curse' ? [affliction] : [];
  });
  const chosen = which === 'all' ? curses : curses.slice(0, 1);
  return { ops: chosen.flatMap((affliction) => endOn(ctx, playerId, ledger, token, affliction, why)), ended: chosen.length, left: curses.length - chosen.length };
}
