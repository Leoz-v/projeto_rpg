import { availableUses, CONDITION_NAME, d20StepNotes, damagePartsOf, effectiveConditions, inspirationRollOf, reduceDamage, rollD20, rollDice, saveDamage, type SheetRollReaction } from 'rules-engine';
import { type ChatEntry, type IntentData, type PatchOp, type Role, type Token, sameSpellLink, type SpellLink, type SpellZoneCast, toPointer } from '../../shared/protocol';
import { saveOf, targetOf } from './attacks';
import { type SessionContext, violation } from './context';
import { undoFormFromSave } from './forms';
import { flipRepeatToFailure, undoRepeatFailure } from './repeat-saves';
import { addPendingSave, settleSave } from './legendary';
import { worthProposing, zeroHpFlipped } from './monster-damage';
import { hasLegendaryResistance } from './monsters';
import { pendingDamage, proposalOp } from './proposals';
import { changeResource } from './resources';
import { ConditionLedger, liftConditions } from './spell-effects';
import { redactEntry } from './visibility';
import { recordedDiceTerms } from './damage-playback';
import { modifierDiceFields, recordedSheetDiceTerms } from './d20-playback';
import { inCombat } from './vitality';

/**
 * Usos na rolagem de outra criatura (notas 0090 e 0091): Cutting Words,
 * Improve Fate e Countercharm, usados depois, na entrada já resolvida do chat,
 * enquanto a consequência ainda está pendente. O Host refaz a conta: o ataque
 * que passa a errar tira a proposta de dano; o dano cortado muda as
 * propostas; a salvaguarda que passa a salvar desfaz o que a falha impôs, e a
 * que passa a falhar aplica a falha.
 */

const withoutChat = (ops: PatchOp[]): PatchOp[] => ops.filter((op) => !op.path.startsWith('/chat/'));

type Roll = 'attack' | 'check' | 'save' | 'damage';

/** Uma mudança por rolagem e parte (e alvo, na salvaguarda): por um personagem ou pela reação de um monstro (nota 0095). */
export function alreadyChanged(ctx: SessionContext, entryId: string, part: 'roll' | 'damage', targetTokenId: string | undefined): boolean {
  return ctx.current.chat.some(
    (e) =>
      (e.kind === 'roll_reaction' && e.entryOf === entryId && e.part === part && e.target?.tokenId === targetTokenId) ||
      (e.kind === 'monster_reaction' && part === 'roll' && e.entryOf === entryId && (targetTokenId === undefined || e.target?.tokenId === targetTokenId)) ||
      // O Shield de um personagem (nota 0141).
      (e.kind === 'spell_reaction' && part === 'roll' && e.entryOf === entryId),
  );
}
type SaveEntry = Extract<ChatEntry, { kind: 'save_roll' }>;

export function reactToRoll(ctx: SessionContext, playerId: string, role: Role, data: IntentData<'roll.react'>): PatchOp[] {
  const { character, sheet } = ctx.sheetOf(playerId, role, data.characterId);
  const use = sheet.rollReactions.find((r) => r.id === data.featureId);
  if (!use) throw violation('Este uso não está na ficha');
  const resource = use.resourceId !== undefined ? sheet.resources.find((r) => r.id === use.resourceId) : undefined;
  if (use.resourceId !== undefined && (!resource || availableUses(resource.max, character.resourcesSpent, resource.id) < 1)) throw violation(`${use.name}: sem usos`);
  if (character.deathSaves.dead) throw violation(`${character.name} está morto`);
  if (use.reaction && effectiveConditions(character.conditions.active.map((c) => c.condition)).has('incapacitated')) throw violation(`${character.name} está Incapacitado: sem Reação`);

  const entry = ctx.current.chat.find((e) => e.id === data.entryId);
  if (!entry) throw violation('A rolagem não está mais no chat');
  if (redactEntry(entry, { playerId, role }, ctx.current.tokens).kind === 'hidden_roll') throw violation('Você não vê esta rolagem');
  const saveTarget = entry.kind === 'save_roll' && data.part === 'roll' ? data.targetTokenId : undefined;
  if (alreadyChanged(ctx, entry.id, data.part, saveTarget)) throw violation('Esta rolagem já foi mudada');
  if (use.apply === 'subtract' && data.sign === 'bonus') throw violation(`${use.name} só subtrai`);
  if (use.apply === 'choose' && data.sign === undefined) throw violation(`${use.name}: escolha somar ou subtrair`);
  if (use.apply === 'reroll' && data.sign !== undefined) throw violation(`${use.name} rola de novo, sem somar nem subtrair`);

  const combat = ctx.current.combat;
  const fighting = use.reaction && combat !== null && inCombat(ctx, character.id) ? combat : undefined;
  if (fighting?.usedReactions?.some((r) => r.characterId === character.id)) throw violation(`${character.name} já usou a Reação: ela volta no início do próximo turno`);

  const kind = rollKind(entry, data.part);
  if (!kind) throw violation(data.part === 'roll' ? 'Esta rolagem não tem um d20 para mudar' : 'Esta rolagem não tem dano para mudar');
  if (!use.rolls.includes(kind)) throw violation(`${use.name} não vale nesta rolagem`);

  const changed: Changed =
    entry.kind === 'save_roll' && data.part === 'roll'
      ? changeSave(ctx, playerId, entry, data.targetTokenId, use, data.sign)
      : withDice(ctx, use, data.sign, (value) => (data.part === 'roll' ? changeD20(ctx, entry, value, use.apply) : changeDamage(ctx, entry, value)));
  const notes = [...changed.notes];
  if (use.note !== undefined) notes.push(use.note);
  if (use.reaction && !fighting) notes.push('Fora do combate: confiram se a Reação já foi usada nesta rodada');

  const ops: PatchOp[] = [
    ctx.appendChat({
      kind: 'roll_reaction',
      ...ctx.entryBase(playerId),
      entryOf: entry.id,
      part: data.part,
      ...(changed.target ? { target: changed.target } : {}),
      ...(changed.reroll ? { reroll: changed.reroll } : {}),
      characterId: character.id,
      characterName: character.name,
      featureName: use.name.slice(0, 100),
      visibility: 'visibility' in entry ? entry.visibility : 'public',
      dice: changed.dice,
      rolled: changed.rolled,
      ...(changed.diceTerms ? { diceTerms: changed.diceTerms } : {}),
      ...(changed.modifierDice ? { modifierDice: changed.modifierDice } : {}),
      value: changed.value,
      before: changed.before,
      after: changed.after,
      notes: notes.map((n) => n.slice(0, 200)).slice(0, 50),
    }),
    ...(resource ? withoutChat(changeResource(ctx, playerId, role, { kind: 'resource.spend', data: { characterId: character.id, resourceId: resource.id, amount: 1 } })) : []),
    ...changed.ops,
  ];
  if (fighting) ops.push(ctx.replaceCombat({ ...fighting, usedReactions: [...(fighting.usedReactions ?? []), { characterId: character.id, round: fighting.round }] }));
  return ops;
}

/** Que tipo de rolagem a parte da entrada é, ou `undefined` se não há o que mudar. */
function rollKind(entry: ChatEntry, part: 'roll' | 'damage'): Roll | undefined {
  if (part === 'roll') {
    if (entry.kind === 'attack_roll') return 'attack';
    if (entry.kind === 'd20_roll') return inspirationRollOf(entry.target);
    if (entry.kind === 'save_roll') return 'save';
    return undefined;
  }
  if (entry.kind === 'attack_roll' || entry.kind === 'save_roll') return entry.damage ? 'damage' : undefined;
  if (entry.kind === 'damage_roll' || entry.kind === 'spell_damage' || entry.kind === 'mastery_damage') return 'damage';
  return undefined;
}

interface Changed {
  dice: string;
  rolled: number[];
  /** O que mudou no total (no `reroll`, o total novo menos o antigo). */
  value: number;
  before: number;
  after: number;
  ops: PatchOp[];
  notes: string[];
  target?: { tokenId: string; name: string; before: boolean; after: boolean };
  diceTerms?: Extract<ChatEntry, { kind: 'roll_reaction' }>['diceTerms'];
  modifierDice?: Extract<ChatEntry, { kind: 'roll_reaction' }>['modifierDice'];
  reroll?: { mode: 'normal' | 'advantage' | 'disadvantage'; natural: number };
}

/** Rola os dados do uso e aplica o valor, com o sinal. */
function withDice(ctx: SessionContext, use: Pick<SheetRollReaction, 'name' | 'dice'>, sign: 'bonus' | 'penalty' | undefined, apply: (value: number) => Omit<Changed, 'dice' | 'rolled' | 'value'>): Changed {
  if (use.dice === undefined) throw violation(`${use.name} só vale numa salvaguarda que falhou`);
  const rolled = rollDice(use.dice, ctx.deps.rng);
  const value = sign === 'bonus' ? rolled.total : -rolled.total;
  const terms = recordedDiceTerms(rolled.expression, rolled.rolls).diceTerms;
  const diceTerms = sign === 'bonus' ? terms : terms?.map(term => ({ ...term, sign: term.sign === -1 ? 1 as const : -1 as const }));
  return { dice: use.dice, rolled: rolled.rolls.map((r) => r.value), value, ...apply(value), ...(diceTerms ? { diceTerms } : {}) };
}

/** O d20 com o valor: no ataque, o Host confere de novo contra a CA do alvo (o 20 e o 1 naturais continuam valendo). */
function changeD20(ctx: SessionContext, entry: ChatEntry, value: number, apply: SheetRollReaction['apply']): Omit<Changed, 'dice' | 'rolled' | 'value'> {
  if (entry.kind === 'd20_roll') return { before: entry.total, after: entry.total + value, ops: [], notes: ['A mesa julga o resultado'] };
  if (entry.kind !== 'attack_roll') throw violation('Esta rolagem não tem um d20 para mudar');
  // Subtrair só muda um acerto (Cutting Words: "succeeds on an attack roll").
  if (apply === 'subtract' && !entry.hit) throw violation('Só depois de um acerto');
  const target = ctx.current.tokens[entry.targetTokenId];
  if (!target) throw violation('O alvo não está mais no mapa');
  const after = entry.total + value;
  return { before: entry.total, after, ...recheckAttack(ctx, entry, after, targetOf(ctx, target).ac) };
}

type AttackEntry = Extract<ChatEntry, { kind: 'attack_roll' }>;

/**
 * O ataque conferido de novo com outro total ou outra CA (o 20 e o 1 naturais
 * continuam valendo): o acerto que passa a errar tira a proposta de dano
 * pendente. Também nas reações dos monstros (Parry; nota 0095).
 */
export function recheckAttack(ctx: SessionContext, entry: AttackEntry, total: number, ac: number): { hits: boolean; ops: PatchOp[]; notes: string[] } {
  const hits = entry.natural === 20 ? true : entry.natural === 1 ? false : total >= ac;
  const ops: PatchOp[] = [];
  const notes: string[] = [];
  if (entry.hit && !hits) {
    const proposalId = entry.damage?.proposalId;
    if (proposalId !== undefined && ctx.current.proposals[proposalId]) {
      ops.push({ op: 'remove', path: toPointer('proposals', proposalId) });
      notes.push('Agora erra: o dano proposto saiu');
    } else notes.push(entry.damage ? 'Agora erra: o dano já foi aplicado ou descartado, o mestre desfaz' : 'Agora erra');
    if (entry.mastery || entry.spellOf) notes.push('O que o acerto já fez fica com o mestre');
  } else if (!entry.hit && hits) {
    notes.push('Agora acerta: o mestre rola e aplica o dano');
  } else notes.push(hits ? (entry.natural === 20 ? 'Continua acertando (20 natural)' : 'Continua acertando') : entry.natural === 1 ? 'Continua errando (1 natural)' : 'Continua errando');
  return { hits, ops, notes };
}

/** O dano menos o valor: nas propostas pendentes da entrada, cada uma pelas defesas do alvo; numa rolagem solta, o total. */
function changeDamage(ctx: SessionContext, entry: ChatEntry, value: number): Omit<Changed, 'dice' | 'rolled' | 'value'> {
  if (entry.kind === 'damage_roll') return { before: entry.total, after: Math.max(0, entry.total + value), ops: [], notes: [] };
  const pending = Object.values(ctx.current.proposals).filter((p) => p.entryId === entry.id);
  if (pending.length === 0) throw violation('O dano já foi aplicado ou descartado');
  let before = 0;
  let after = 0;
  const ops: PatchOp[] = pending.map((p): PatchOp => {
    const reduced = reduceDamage(p.amount, p.parts, -value);
    before += p.amount;
    after += reduced.total;
    return { op: 'replace', path: toPointer('proposals', p.id), value: { ...p, amount: reduced.total, parts: reduced.parts } };
  });
  return { before, after, ops, notes: pending.length > 1 ? [`Em ${pending.length} alvos, pelas defesas de cada um`] : [] };
}

/**
 * A salvaguarda forçada de um alvo (nota 0091): com o valor (Improve Fate) ou
 * rolada de novo (Countercharm), contra a CD. Se o resultado vira, o Host
 * desfaz a falha (condições marcadas com a entrada, efeitos da magia, dano do
 * sucesso) ou a aplica (com a Resistência Lendária, ela espera o mestre).
 */
export function changeSave(
  ctx: SessionContext,
  playerId: string,
  entry: SaveEntry,
  tokenId: string | undefined,
  use: Pick<SheetRollReaction, 'name' | 'apply' | 'advantage' | 'against' | 'dice'>,
  sign: 'bonus' | 'penalty' | undefined,
  /** Um valor fixo no lugar dos dados (Burst of Ingenuity; nota 0095). */
  fixed?: number,
): Changed {
  if (tokenId === undefined) throw violation('Escolha o alvo da salvaguarda');
  const result = entry.results.find((r) => r.targetTokenId === tokenId);
  if (!result) throw violation('Este alvo não fez esta salvaguarda');
  const token = ctx.current.tokens[tokenId];
  if (!token) throw violation('O alvo não está mais no mapa');
  if (Object.values(ctx.current.pendingSaves).some((p) => p.entryId === entry.id && p.targetTokenId === token.id)) throw violation('A falha ainda espera o mestre (Resistência Lendária)');
  if (Object.values(ctx.current.pendingInspirations).some((p) => p.wait.kind === 'save' && p.wait.save.entryId === entry.id && p.wait.save.targetTokenId === token.id)) {
    throw violation(`A falha ainda espera ${token.name} decidir a inspiração`);
  }
  if (ctx.current.chat.some((e) => e.kind === 'legendary_resistance' && e.saveEntryId === entry.id && e.tokenId === token.id && e.used)) throw violation('A Resistência Lendária já decidiu esta salvaguarda');
  // O dado de inspiração que já mudou a salvaguarda vale como o resultado atual.
  const inspired = token.characterId !== null ? ctx.current.chat.find((e) => e.kind === 'inspiration_roll' && e.entryOf === entry.id && e.characterId === token.characterId) : undefined;
  const current = inspired?.kind === 'inspiration_roll' && inspired.success !== undefined ? { total: inspired.total, success: inspired.success } : { total: result.total, success: result.success };
  if (use.against && !entry.conditions.some((c) => use.against?.includes(c))) {
    throw violation(`${use.name}: só contra efeitos que impõem ${use.against.map((c) => CONDITION_NAME[c]).join(' ou ')}`);
  }

  let after: { total: number; success: boolean };
  let rolled: Pick<Changed, 'dice' | 'rolled' | 'value' | 'reroll' | 'diceTerms' | 'modifierDice'>;
  const notes: string[] = [];
  if (use.apply === 'reroll') {
    if (current.success) throw violation('Só depois de uma falha');
    const declared = { ...entry.declared, ...(use.advantage ? { advantage: true } : {}) };
    const save = saveOf(ctx, token, entry.ability, entry.against, declared);
    const roll = rollD20({ ...save.input, dc: entry.dc }, ctx.deps.rng);
    after = { total: roll.total, success: roll.success === true };
    rolled = { dice: '1d20', rolled: roll.dice, value: roll.total - current.total, reroll: { mode: save.input.mode, natural: roll.natural }, ...recordedSheetDiceTerms(roll, save.input.mode), ...modifierDiceFields(roll.steps) };
    notes.push(...d20StepNotes(roll.steps));
  } else {
    if (use.apply === 'subtract' && !current.success) throw violation('Só depois de um sucesso');
    const dice = fixed !== undefined ? { dice: `+${fixed}`, rolled: [], value: fixed } : withDice(ctx, use, sign, () => ({ before: 0, after: 0, ops: [], notes: [] }));
    const total = current.total + dice.value;
    // A falha automática (Paralisado em FOR e DES) e o sucesso automático valem do mesmo jeito.
    const { input } = saveOf(ctx, token, entry.ability, entry.against, entry.declared);
    const success = input.autoFail?.[0] !== undefined ? false : input.rules?.some((r) => r.rule === 'auto_success') === true ? true : total >= entry.dc;
    after = { total, success };
    rolled = { dice: dice.dice, rolled: dice.rolled, value: dice.value, ...('diceTerms' in dice && dice.diceTerms ? { diceTerms: dice.diceTerms } : {}) };
  }

  const target = { tokenId: token.id, name: token.name, before: current.success, after: after.success };
  const base = { ...rolled, before: current.total, after: after.total, target };
  notes.push(`${token.name}: CD ${entry.dc}, ${after.success ? (current.success ? 'continua salvando' : 'agora salva') : current.success ? 'agora falha' : 'continua falhando'}`);
  if (after.success === current.success) return { ...base, ops: [], notes };
  const flipped = after.success ? undoFailure(ctx, playerId, entry, token, use.name) : applyFailure(ctx, playerId, entry, token);
  return { ...base, ops: flipped.ops, notes: [...notes, ...flipped.notes] };
}

/** O dano do alvo na falha e no sucesso, e a proposta pendente; `gone`: havia proposta e ela já saiu (aplicada ou descartada). */
function saveDamageOf(ctx: SessionContext, entry: SaveEntry, token: Token) {
  const result = entry.results.find((r) => r.targetTokenId === token.id);
  if (!entry.damage || !result?.damage) return undefined;
  const existing = Object.values(ctx.current.proposals).find((p) => p.entryId === entry.id && p.targetTokenId === token.id);
  const save = saveOf(ctx, token, entry.ability, entry.against, entry.declared);
  const input = { damage: entry.damage.groups.map((g) => ({ amount: g.total, type: g.type })), onSuccess: entry.onSuccess, defenses: save.defenses, evasion: save.evasion };
  return {
    existing,
    gone: !existing && result.damage.proposalId !== undefined,
    proposalId: existing?.id ?? result.damage.proposalId ?? ctx.deps.newId(),
    failed: saveDamage(input, false, ctx.deps.rng),
    saved: saveDamage(input, true, ctx.deps.rng),
  };
}

/** Troca a proposta pendente pelo dano do novo resultado, com o corte de um Cutting Words já usado no dano da entrada. */
function swapDamage(ctx: SessionContext, entry: SaveEntry, token: Token, success: boolean): { ops: PatchOp[]; notes: string[] } {
  const damage = saveDamageOf(ctx, entry, token);
  if (!damage) return { ops: [], notes: [] };
  if (damage.gone) return { ops: [], notes: [success ? 'O dano da falha já foi aplicado ou descartado: o mestre devolve a diferença' : 'O dano do sucesso já foi aplicado ou descartado: o mestre acerta os PV'] };
  if (damage.existing?.reaction) return { ops: [], notes: [`O dano já teve ${damage.existing.reaction.name}: o mestre acerta o valor`] };
  const chosen = success ? damage.saved : damage.failed;
  let total = chosen.total;
  let parts = damagePartsOf(chosen.instances);
  const cut = ctx.current.chat.find((e) => e.kind === 'roll_reaction' && e.entryOf === entry.id && e.part === 'damage');
  if (cut?.kind === 'roll_reaction') ({ total, parts } = reduceDamage(total, parts, -cut.value));
  const ops: PatchOp[] = damage.existing ? [{ op: 'remove', path: toPointer('proposals', damage.existing.id) }] : [];
  if (worthProposing(ctx, token, { total, parts })) ops.push(proposalOp(damage.proposalId, entry.id, token, { total, parts }));
  return { ops, notes: [`${success ? 'Dano do sucesso' : 'Dano da falha'}: ${total}`] };
}

/** A falha que vira sucesso: tira as condições que ela impôs e os efeitos da magia no alvo, e troca o dano. */
function undoFailure(ctx: SessionContext, playerId: string, entry: SaveEntry, token: Token, source: string): { ops: PatchOp[]; notes: string[] } {
  const damage = swapDamage(ctx, entry, token, true);
  const ops = [...damage.ops];
  const notes = [...damage.notes];
  const ledger = new ConditionLedger(ctx);
  const imposed = (ledger.holder(token)?.state.active ?? []).filter((c) => c.fromSave === entry.id).map((c) => c.condition);
  if (imposed.length > 0) {
    const lifted = liftConditions(ctx, playerId, ledger, token, imposed, source);
    ops.push(...lifted.ops);
    notes.push(`Sem ${imposed.map((c) => CONDITION_NAME[c]).join(', ')}`);
  } else if (!entry.failure && entry.conditions.length > 0) {
    notes.push('As condições postas à mão ficam com o mestre');
  }
  const link = entry.failure?.spell ? spellLinkOf(ctx, entry.failure.spell.entryId, entry.failure.spell.zone) : undefined;
  if (link) ops.push(...liftSpellEffects(ctx, playerId, token, link));
  // A forma que a falha pôs (Polymorph; nota 0124).
  if (entry.failure?.form) ops.push(...undoFormFromSave(ctx, playerId, token, entry.id));
  // Undead Fortitude (nota 0094): a falha deixou o monstro a 0 PV; o sucesso o devolve a 1.
  if (entry.failure?.zeroHp) {
    const flipped = zeroHpFlipped(ctx, token, true);
    ops.push(...flipped.ops);
    notes.push(...flipped.notes);
  }
  if (imposed.length > 0) notes.push('O que a condição já encerrou (como a Concentração) fica com o mestre');
  // A magia anulada (nota 0138) fica anulada: o mestre decide (o espaço já voltou).
  if (entry.failure?.counter) notes.push('A magia anulada pelo Counterspell fica com o mestre');
  // A Exaustão de um perigo (nota 0132) fica com o mestre.
  if (entry.failure?.exhaustion) notes.push('A Exaustão da falha fica com o mestre');
  // O contágio que pegou (nota 0133) fica com o mestre (o botão de acabar).
  if (entry.failure?.affliction) notes.push(entry.failure.affliction.event === 'infect' ? 'O contágio da falha fica com o mestre' : 'O riso da falha fica com o mestre');
  // A salvaguarda repetida que agora salva (nota 0144): o que veio dela acaba; com etapas, a falha sai da conta (nota 0145).
  const repeatId = entry.failure?.repeat?.id;
  if (repeatId !== undefined) {
    let undone: string[] = [];
    const after = ctx.inSequence(ops, [
      () => {
        const done = undoRepeatFailure(ctx, playerId, token.id, repeatId);
        undone = done.notes;
        return done.ops;
      },
    ]);
    return { ops: after, notes: [...notes, ...undone] };
  }
  return { ops, notes };
}

/** A falha sem a salvaguarda repetida (o sucesso dela não se desfaz pela espera). */
function withoutRepeat(failure: SaveEntry['failure']): NonNullable<SaveEntry['failure']> {
  return { ...failure, repeat: undefined };
}

/** O sucesso que vira falha: as consequências da falha, como na Resistência Lendária (que espera o mestre, se o alvo tiver). */
function applyFailure(ctx: SessionContext, playerId: string, entry: SaveEntry, token: Token): { ops: PatchOp[]; notes: string[] } {
  if (hasLegendaryResistance(ctx, token)) {
    const damage = saveDamageOf(ctx, entry, token);
    if (damage?.gone) throw violation('O dano do sucesso já foi aplicado ou descartado: a falha fica com o mestre');
    const ops: PatchOp[] = damage?.existing ? [{ op: 'remove', path: toPointer('proposals', damage.existing.id) }] : [];
    ops.push(
      addPendingSave({
        id: ctx.deps.newId(),
        entryId: entry.id,
        targetTokenId: token.id,
        targetName: token.name,
        label: entry.label,
        ...(damage ? { damage: pendingDamage(damage.proposalId, damage.failed, damage.saved) } : {}),
        ...withoutRepeat(entry.failure),
      }),
    );
    // A salvaguarda repetida que salvou (nota 0145) não volta pela Resistência Lendária: fica com o mestre.
    return { ops, notes: ['Aguardando o mestre (Resistência Lendária)', ...(entry.failure?.repeat ? ['O efeito que a salvaguarda repetida encerrou fica com o mestre'] : [])] };
  }
  const damage = swapDamage(ctx, entry, token, false);
  // O Undead Fortitude (nota 0094) cai aqui, com a nota; o resto da falha, como a aceita.
  // A salvaguarda repetida que salvou (nota 0145): só com etapas o sucesso sai da conta.
  const { zeroHp, repeat, ...failure } = entry.failure ?? {};
  const settled = [...damage.ops, ...settleSave(ctx, playerId, { entryId: entry.id, targetTokenId: token.id, targetName: token.name, label: entry.label, ...failure }, false)];
  const notes = [...damage.notes];
  let ops = settled;
  if (repeat) {
    ops = ctx.inSequence(settled, [
      () => {
        const flipped = flipRepeatToFailure(ctx, playerId, token.id, repeat.id);
        notes.push(...flipped.notes);
        return flipped.ops;
      },
    ]);
  }
  if (zeroHp) {
    const dropped = zeroHpFlipped(ctx, token, false);
    ops.push(...dropped.ops);
    notes.push(...dropped.notes);
  }
  if (!entry.failure && entry.conditions.length > 0) notes.push(`Na falha: ${entry.conditions.map((c) => CONDITION_NAME[c]).join(', ')} (aplicar pelo botão)`);
  return { ops, notes };
}

/** Quem conjurou a magia da entrada `spell_cast` e qual. */
function spellLinkOf(ctx: SessionContext, castEntryId: string, zone?: SpellZoneCast): SpellLink | undefined {
  const source = zone ? undefined : ctx.current.chat.find((e) => e.id === castEntryId);
  const cast = zone ?? (source?.kind === 'spell_cast' ? source : undefined);
  if (!cast?.effect || cast.id !== castEntryId) return undefined;
  const { spellId } = cast.effect;
  if (cast.tokenId !== undefined) return { tokenId: cast.tokenId, spellId };
  return cast.characterId !== undefined ? { characterId: cast.characterId, spellId } : undefined;
}

/** Tira do alvo os efeitos que a falha na magia pôs (nota 0062). */
function liftSpellEffects(ctx: SessionContext, playerId: string, token: Token, link: SpellLink): PatchOp[] {
  const character = token.characterId !== null ? ctx.current.characters[token.characterId] : undefined;
  const list = character ? character.adjustments : token.spellEffects;
  const gone = list.filter((a) => sameSpellLink(a.spell, link));
  const [first] = gone;
  if (!first) return [];
  const path = character ? toPointer('characters', character.id, 'adjustments') : toPointer('tokens', token.id, 'spellEffects');
  const who = character ? { characterId: character.id } : { tokenId: token.id };
  return [
    { op: 'replace', path, value: list.filter((a) => !gone.includes(a)) },
    ctx.appendChat({ kind: 'spell_effect_ended', ...ctx.entryBase(playerId), ...who, characterName: character?.name ?? token.name, effectName: first.name.slice(0, 100), reason: 'removed' }),
  ];
}
