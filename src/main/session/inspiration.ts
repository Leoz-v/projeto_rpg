import { canUseSheet } from '../../shared/sheet-access';
import { type Ability, addInspirationDie, applyOwnUse, availableUses, HEROIC_INSPIRATION, HEROIC_INSPIRATION_ID, inspirationUseless, type D20RollResult, type DerivedSheet, type InspirationRoll, inspirationRollOf, type OwnRoll, type OwnRollResult, type SelfUse, type SheetSelfInspiration, type SourceLabel } from 'rules-engine';
import { type ChatEntry, type IntentData, type PatchOp, type PendingAttack, type PendingInspiration, type RecordedDiceTerm, type Role, type SessionCharacter, type Token, toPointer } from '../../shared/protocol';
import { makeAttack, targetOf } from './attacks';
import { requireCombatTargets } from './combat-targets';
import { notAllowed, type SessionContext, violation } from './context';
import { settleSave } from './legendary';
import { changeResource } from './resources';
import { changeCharges } from './item-charges';
import { applyDeathSave, endConcentration } from './vitality';
import { mergedModifierDice, type ModifierDice } from './d20-playback';
import { recordedDiceTerms } from './damage-playback';

/**
 * Dados de inspiração (nota 0079): Bardic Inspiration guardado por quem
 * recebeu e os usos próprios depois da falha (Peerless Skill, Indomitable,
 * Stroke of Luck, Dark One's Own Luck; nota 0087), usados depois de ver a
 * rolagem. Funções do executor da sessão (`HostSession`), sobre o `SessionContext`.
 */

const withoutChat = (ops: PatchOp[]): PatchOp[] => ops.filter((op) => !op.path.startsWith('/chat/'));

const inspirationSource = (name: string): SourceLabel => ({ kind: 'rule', id: 'inspiration', name });

/** O dado guardado sai do personagem. */
export const clearInspiration = (character: SessionCharacter): PatchOp => ({ op: 'replace', path: toPointer('characters', character.id, 'inspiration'), value: null });

const ABILITY_SHORT: Record<Ability, string> = { str: 'FOR', dex: 'DES', con: 'CON', int: 'INT', wis: 'SAB', cha: 'CAR' };

/**
 * O item ativo que paga o uso com cargas (Ring of Evasion; nota 0116), com
 * cargas bastantes: a linha do inventário da ficha.
 */
function chargedSource(sheet: DerivedSheet, self: SheetSelfInspiration): DerivedSheet['inventory'][number] | undefined {
  const cost = self.itemCharges;
  if (!cost) return undefined;
  return sheet.inventory.find((l) => l.itemId === cost.itemId && l.active && (l.charges?.available ?? 0) >= cost.amount);
}

/** O uso próprio tem com o que pagar: os usos do recurso ou as cargas do item. */
function selfUsable(character: SessionCharacter, sheet: DerivedSheet, self: SheetSelfInspiration): boolean {
  if (self.itemCharges) return chargedSource(sheet, self) !== undefined;
  const resource = sheet.resources.find((r) => r.id === self.resourceId);
  return resource !== undefined && availableUses(resource.max, character.resourcesSpent, resource.id) > 0;
}

/** O uso próprio que vale nesta rolagem, com usos à mão. `ability`: o da salvaguarda, quando se sabe. */
function selfUse(sheet: DerivedSheet, character: SessionCharacter, selfId: string, kind: InspirationRoll, ability?: Ability): SheetSelfInspiration {
  const self = sheet.selfInspirations.find((s) => s.id === selfId);
  if (!self) throw violation(`${character.name} não tem essa característica`);
  if (!self.rolls.includes(kind)) throw violation(`${self.name} não vale nesta rolagem`);
  if (self.ability !== undefined && ability !== undefined && self.ability !== ability) throw violation(`${self.name}: só nas salvaguardas de ${ABILITY_SHORT[self.ability]}`);
  if (!selfUsable(character, sheet, self)) throw violation(self.itemCharges ? `${self.name}: sem cargas` : `${self.name}: sem usos`);
  return self;
}

type UselessRoll = Parameters<typeof inspirationUseless>[0];

/**
 * Há o que usar nesta rolagem que falhou: o dado guardado, ou um uso próprio
 * com usos, que consiga mudar o resultado (`roll`; `death`: Salvaguarda
 * contra a Morte, em que o 1 natural só se salva mudando o d20; nota 0087).
 */
export function canInspire(character: SessionCharacter, sheet: DerivedSheet, kind: InspirationRoll, roll?: UselessRoll, death = false, ability?: Ability): boolean {
  const helps = (use: SelfUse): boolean => roll === undefined || inspirationUseless(roll, death ? 'death' : kind, use) === undefined;
  if (character.inspiration && helps('die')) return true;
  if (character.heroicInspiration && helps('reroll')) return true;
  // Um uso só de um atributo (Ring of Evasion: Destreza) espera só nas salvaguardas dele.
  return sheet.selfInspirations.some((s) => s.rolls.includes(kind) && (s.ability === undefined || s.ability === ability) && selfUsable(character, sheet, s) && helps(s.use));
}

/** O que se usa depois da falha: o dado guardado ou um uso próprio, com o gasto. */
interface Taken {
  name: string;
  giverName?: string | undefined;
  use: SelfUse;
  /** O uso próprio, se é um (para o `keepOnFailure` do Peerless Skill). */
  self?: SheetSelfInspiration | undefined;
  /** O dado somado, no uso `die`. */
  dice?: string | undefined;
  apply: (roll: OwnRoll) => OwnRollResult;
  /** Gasta o uso ou tira o dado guardado. */
  spend: () => PatchOp[];
}

function take(ctx: SessionContext, playerId: string, role: Role, character: SessionCharacter, sheet: DerivedSheet, selfId: string | undefined, kind: InspirationRoll, ability?: Ability): Taken {
  // A Inspiração Heroica: rola de novo, e sai do personagem (nota 0112).
  if (selfId === HEROIC_INSPIRATION_ID) {
    if (!character.heroicInspiration) throw violation(`${character.name} não tem Inspiração Heroica`);
    return {
      name: HEROIC_INSPIRATION.name,
      use: 'reroll',
      self: HEROIC_INSPIRATION,
      apply: (roll) => applyOwnUse(roll, HEROIC_INSPIRATION, ctx.deps.rng),
      spend: () => [{ op: 'replace', path: toPointer('characters', character.id, 'heroicInspiration'), value: false }],
    };
  }
  if (selfId !== undefined) {
    const self = selfUse(sheet, character, selfId, kind, ability);
    const line = chargedSource(sheet, self);
    const resourceId = self.resourceId;
    return {
      name: self.name,
      use: self.use,
      self,
      dice: self.dice,
      apply: (roll) => applyOwnUse(roll, self, ctx.deps.rng),
      // As cargas do item (com o registro delas) ou um uso do recurso.
      spend: () =>
        line && self.itemCharges
          ? changeCharges(ctx, playerId, 'gm', { characterId: character.id, instanceId: line.instanceId, change: 'spend', amount: self.itemCharges.amount })
          : resourceId !== undefined
            ? withoutChat(changeResource(ctx, playerId, role, { kind: 'resource.spend', data: { characterId: character.id, resourceId } }))
            : [],
    };
  }
  const held = character.inspiration;
  if (!held) throw violation(`${character.name} não tem dado de inspiração`);
  return {
    name: held.name,
    giverName: held.giverName,
    use: 'die',
    dice: held.dice,
    apply: (roll) => applyOwnUse(roll, { use: 'die', dice: held.dice, bonus: 0 }, ctx.deps.rng),
    spend: () => [clearInspiration(character)],
  };
}

/** O que o uso fez, para as notas: "+4 (1d6)", "rolou de novo, 15 (+9)", "o d20 vira 20". */
function usedNote(taken: Taken, result: OwnRollResult): string {
  if (taken.use === 'twenty') return `${taken.name}: o d20 vira 20 (sem os efeitos do 20 natural)`;
  if (taken.use === 'hit') return `${taken.name}: o ataque acerta`;
  if (taken.use === 'succeed') return `${taken.name}: a salvaguarda passa`;
  if (taken.use === 'reroll') return `${taken.name}: rolou de novo, ${String(result.value)}${taken.self && taken.self.bonus !== 0 ? ` (+${String(taken.self.bonus)})` : ''}`;
  return `${taken.name}${taken.giverName !== undefined ? ` (${taken.giverName})` : ''}: +${String(result.value)} (${result.expression})`;
}

/** Na entrada `inspiration_roll`: o uso que não soma um dado. */
const effectOf = (use: Exclude<SelfUse, 'hit'>): { effect?: 'reroll' | 'twenty' } => (use === 'reroll' || use === 'twenty' ? { effect: use } : {});

type InspirationDice = NonNullable<Extract<ChatEntry, { kind: 'inspiration_roll' }>['recordedDice']>;

function inspirationDiceFields(result: OwnRollResult, mode: OwnRoll['mode']): { recordedDice?: InspirationDice; diceTerms?: RecordedDiceTerm[] } {
  if (result.dice.length > 0) {
    const kept = result.dice.indexOf(result.value);
    const recordedDice: InspirationDice = result.dice.map((value, index) => ({
      sides: 20, value, ...(kept >= 0 && index !== kept ? { discarded: true } : {}),
    }));
    const expectedCount = mode === 'normal' ? 1 : 2;
    if (kept < 0 || recordedDice.length !== expectedCount) return { recordedDice };
    return { recordedDice, diceTerms: [{
      sides: 20, count: recordedDice.length, total: result.value,
      ...(mode === 'normal' ? {} : { keep: mode === 'advantage' ? 'kh1' : 'kl1' }),
      results: result.dice.map((face, index) => ({ face, status: index === kept ? 'kept' : 'discarded' })),
    }] };
  }
  if (result.faces?.length && result.faces.length <= 200) {
    return { recordedDice: result.faces, ...recordedDiceTerms(result.expression, result.faces) };
  }
  return {};
}

/** Usa o dado ou o uso próprio numa rolagem da ficha (`d20_roll`): o total novo vai no chat; quem julga o resultado é a mesa. */
export function useInspiration(ctx: SessionContext, playerId: string, role: Role, data: IntentData<'inspiration.use'>): PatchOp[] {
  const { character, sheet } = ctx.sheetOf(playerId, role, data.characterId);
  const entry = ctx.current.chat.find((e) => e.id === data.entryId);
  if (entry?.kind !== 'd20_roll' || entry.characterId !== character.id) throw violation('Rolagem da ficha não encontrada no chat');
  if (ctx.current.chat.some((e) => e.kind === 'inspiration_roll' && e.entryOf === entry.id)) throw violation('Esta rolagem já recebeu um dado de inspiração');
  const kind = inspirationRollOf(entry.target);
  const taken = take(ctx, playerId, role, character, sheet, data.selfId, kind);
  const useless = inspirationUseless({ steps: [], critical: entry.critical, fumble: entry.fumble }, entry.target.kind === 'death_save' ? 'death' : kind, taken.use);
  if (useless !== undefined) throw violation(useless);
  // Acertar só vale num ataque contra um alvo, que o Host julga (Peerless Aim; nota 0105).
  if (taken.use === 'hit') throw violation(`${taken.name}: só num ataque contra um alvo`);
  const use = taken.use;
  const result = taken.apply({ mode: entry.mode, natural: entry.natural, total: entry.total });
  const notes = [
    ...(taken.use === 'die' ? [] : [usedNote(taken, result)]),
    ...(taken.self?.keepOnFailure === true ? [`Se ainda falhar, o uso de ${taken.name} não é gasto: devolva pela ficha`] : []),
  ];
  return [
    ctx.appendChat({
      kind: 'inspiration_roll',
      ...ctx.entryBase(playerId),
      entryOf: entry.id,
      characterId: character.id,
      characterName: character.name,
      featureName: taken.name.slice(0, 100),
      ...(taken.giverName !== undefined ? { giverName: taken.giverName } : {}),
      visibility: entry.visibility,
      dice: result.expression,
      ...inspirationDiceFields(result, entry.mode),
      value: result.value,
      total: result.total,
      ...effectOf(use),
      notes,
    }),
    ...taken.spend(),
  ];
}

/** Descarta o dado guardado (o dono ou o mestre). */
export function discardInspiration(ctx: SessionContext, playerId: string, role: Role, data: IntentData<'inspiration.discard'>): PatchOp[] {
  const character = ctx.ownCharacter(playerId, role, data.characterId);
  const held = character.inspiration;
  if (!held) throw violation(`${character.name} não tem dado de inspiração`);
  return [
    clearInspiration(character),
    ctx.appendChat({ kind: 'spell_effect_ended', ...ctx.entryBase(playerId), characterId: character.id, characterName: character.name, effectName: held.name.slice(0, 100), reason: 'removed' }),
  ];
}

/** Os dados guardados expiram no fim de um descanso (a hora do texto passou; decisão do usuário, nota 0079). */
export function expireInspirations(ctx: SessionContext): { ops: PatchOp[]; notes: string[] } {
  const holders = Object.values(ctx.current.characters).filter((c) => c.inspiration !== null);
  return {
    ops: holders.map(clearInspiration),
    notes: holders.map((c) => `${c.name}: o dado de ${c.inspiration?.name ?? 'inspiração'} expirou`),
  };
}

const addPendingAttack = (pending: PendingAttack): PatchOp => ({ op: 'add', path: toPointer('pendingAttacks', pending.id), value: pending });

/** O ataque errou e quem atacou tem o que usar: o resultado espera a decisão. */
export function pendingAttack(ctx: SessionContext, pending: Omit<PendingAttack, 'id'>): PatchOp {
  return addPendingAttack({ id: ctx.deps.newId(), ...pending });
}

/**
 * Decide o ataque que esperava: com o dado, o Host o rola e soma ao d20; com
 * o Stroke of Luck, o d20 vira 20 (só o valor, nota 0087). Depois o ataque
 * segue (acerto, dano, maestria) como se fosse agora. Um uso com
 * `keepOnFailure` que continua errando não é gasto.
 */
export function resolvePendingAttack(ctx: SessionContext, playerId: string, role: Role, data: IntentData<'attack.resolve'>): PatchOp[] {
  const pending = ctx.current.pendingAttacks[data.pendingId];
  if (!pending) throw violation('Ataque não encontrado (já decidido)');
  const character = ctx.current.characters[pending.characterId];
  if (!character) throw violation('Personagem não encontrado');
  if (role !== 'gm' && !canUseSheet(character, playerId) && pending.authorId !== playerId) throw notAllowed('Só quem atacou (ou o mestre) decide');
  requireCombatTargets(ctx, pending.authorId, pending.role, [pending.targetTokenId], { characterId: pending.characterId });
  const ops: PatchOp[] = [{ op: 'remove', path: toPointer('pendingAttacks', pending.id) }];
  let diceTerms = pending.roll.diceTerms;
  let sheetLaunch = pending.sheetLaunch;
  let roll: D20RollResult = { dice: pending.roll.dice, natural: pending.roll.natural, die: pending.roll.die, total: pending.roll.total, critical: false, fumble: pending.roll.natural === 1, steps: [] };
  const notes = [...pending.roll.notes];
  let forcedHit = false;
  if (data.inspiration) {
    const sheet = ctx.deps.characterSheet(character);
    if (!sheet) throw violation('O personagem ainda não tem ficha');
    // Quem atacou pode não ser o dono: o gasto é do personagem, como faria o mestre.
    const taken = take(ctx, playerId, 'gm', character, sheet, data.inspiration.selfId, 'attack');
    const useless = inspirationUseless(roll, 'attack', taken.use);
    if (useless !== undefined) throw violation(useless);
    if (taken.use === 'hit') {
      // Peerless Aim: o erro vira acerto, sem mudar o d20 (nota 0105).
      forcedHit = true;
      notes.push(usedNote(taken, taken.apply({ mode: pending.roll.mode, natural: pending.roll.natural, total: pending.roll.total })));
    } else if (taken.use === 'die') {
      // O dado vira um passo do d20, com a fonte nas notas da rolagem (nota 0079).
      roll = addInspirationDie(roll, taken.dice ?? '0', inspirationSource(taken.giverName !== undefined ? `${taken.name} (${taken.giverName})` : taken.name), ctx.deps.rng);
      const bonus = roll.steps.at(-1);
      if (diceTerms && bonus?.kind === 'bonus_dice' && bonus.faces.length > 0) {
        const added = recordedDiceTerms(bonus.dice, bonus.faces).diceTerms;
        diceTerms = added ? [...diceTerms, ...added] : undefined;
      }
    } else {
      const result = taken.apply({ mode: pending.roll.mode, natural: pending.roll.natural, total: pending.roll.total });
      // Rolar de novo vale como rolagem (o 20 é crítico, o 1 erra); o 20 do Stroke of Luck é só o valor.
      roll = { ...roll, total: result.total, natural: result.natural ?? roll.natural, dice: result.dice.length > 0 ? result.dice : roll.dice, critical: result.natural === 20, fumble: result.natural === 1 };
      const replacement = inspirationDiceFields(result, pending.roll.mode).diceTerms;
      // An automatic replacement is not another throw by the player.
      sheetLaunch = undefined;
      diceTerms = diceTerms && replacement ? [...replacement, ...diceTerms.slice(1)] : undefined;
      notes.push(usedNote(taken, result));
    }
    if (diceTerms && diceTerms.reduce((count, term) => count + term.results.length, 0) > 100) diceTerms = undefined;
    const hit = forcedHit || roll.critical || (!roll.fumble && roll.total >= targetOf(ctx, ctx.token(pending.targetTokenId)).ac);
    if (hit || taken.self?.keepOnFailure !== true) ops.push(...taken.spend());
    else notes.push(`${taken.name}: ainda errou, o uso não foi gasto`);
  }
  const attack = makeAttack(
    ctx,
    pending.authorId,
    pending.role,
    {
      attacker: { characterId: pending.characterId, instanceId: pending.instanceId },
      targetTokenId: pending.targetTokenId,
      visibility: 'public',
      ...(pending.advantage !== undefined ? { advantage: pending.advantage } : {}),
      ...(pending.disadvantage !== undefined ? { disadvantage: pending.disadvantage } : {}),
      ...(pending.riders ? { riders: pending.riders } : {}),
      ...(pending.use !== undefined ? { use: pending.use } : {}),
      ...(pending.damageType !== undefined ? { damageType: pending.damageType } : {}),
      ...(pending.mastery !== undefined ? { mastery: pending.mastery } : {}),
    },
    pending.cleaveOf,
    { roll, notes, ...(pending.roll.modifierDice ? { modifierDice: pending.roll.modifierDice } : {}), ...(diceTerms ? { diceTerms } : {}), ...(forcedHit ? { hit: true } : {}) },
    pending.spellOf,
    undefined,
    sheetLaunch,
  );
  return [...attack, ...ops];
}

/** O token ou o personagem saiu: os ataques e as salvaguardas dele (ou contra ele) não têm mais o que decidir. */
export function dropInspirationWaits(ctx: SessionContext, gone: { tokenId?: string; characterId?: string }): PatchOp[] {
  const attacks = Object.values(ctx.current.pendingAttacks)
    .filter((p) => p.targetTokenId === gone.tokenId || p.characterId === gone.characterId)
    .map((p): PatchOp => ({ op: 'remove', path: toPointer('pendingAttacks', p.id) }));
  const saves = Object.values(ctx.current.pendingInspirations)
    .filter((p) => p.characterId === gone.characterId || (p.wait.kind === 'save' && p.wait.save.targetTokenId === gone.tokenId))
    .map((p): PatchOp => ({ op: 'remove', path: toPointer('pendingInspirations', p.id) }));
  // E quem caiu a 0 PV (nota 0089).
  const zero = gone.characterId !== undefined ? Object.fromEntries(Object.entries(ctx.current.pendingZeroHp).filter(([, p]) => p.characterId !== gone.characterId)) : ctx.current.pendingZeroHp;
  const dropped: PatchOp[] = Object.keys(zero).length !== Object.keys(ctx.current.pendingZeroHp).length ? [{ op: 'replace', path: '/pendingZeroHp', value: zero }] : [];
  return [...attacks, ...saves, ...dropped];
}

/** O personagem do token que pode usar algo nesta salvaguarda que falhou (nota 0080). */
export function inspirableHolder(ctx: SessionContext, token: Token, roll: D20RollResult, ability?: Ability): SessionCharacter | undefined {
  const character = token.characterId !== null ? ctx.current.characters[token.characterId] : undefined;
  const sheet = character ? ctx.deps.characterSheet(character) : undefined;
  if (!character || !sheet || !canInspire(character, sheet, 'save', roll, false, ability)) return undefined;
  return character;
}

/** A salvaguarda falhou e o personagem tem o que usar: as consequências esperam. */
export function pendingInspiration(ctx: SessionContext, pending: Omit<PendingInspiration, 'id'>): PatchOp {
  const id = ctx.deps.newId();
  return { op: 'add', path: toPointer('pendingInspirations', id), value: { id, ...pending } };
}

/**
 * Decide a salvaguarda que esperava (nota 0080): com o dado ou o uso próprio,
 * o Host o aplica; contra a CD, vale o sucesso ou a falha. A salvaguarda
 * forçada aplica as consequências como a Resistência Lendária; a de
 * Concentração mantém ou encerra; a contra a Morte entra só agora, no `death_save`.
 */
export function resolveInspirationSave(ctx: SessionContext, playerId: string, role: Role, data: IntentData<'inspiration.save'>): PatchOp[] {
  const pending = ctx.current.pendingInspirations[data.pendingId];
  if (!pending) throw violation('Salvaguarda não encontrada (já decidida)');
  const character = ctx.ownCharacter(playerId, role, pending.characterId);
  const sheet = ctx.deps.characterSheet(character);
  if (!sheet) throw violation('O personagem ainda não tem ficha');
  const ops: PatchOp[] = [{ op: 'remove', path: toPointer('pendingInspirations', pending.id) }];
  const notes = [...pending.roll.notes];
  const death = pending.wait.kind === 'death';
  let total = pending.roll.total;
  let success = false;
  /** O d20 que vale para o 1 e o 20 naturais (Salvaguarda contra a Morte); o 20 do Stroke of Luck não é natural. */
  let natural: number | undefined = pending.roll.natural;
  let dice = pending.roll.dice;
  let addedDice: ModifierDice | undefined;
  let deathDiceTerms = pending.roll.diceTerms;
  let inspirationEntryId: string | undefined;
  if (data.inspiration) {
    // O atributo da salvaguarda: o da entrada, a CON da Concentração; na Morte, nenhum.
    const wait = pending.wait;
    const saveEntry = wait.kind === 'save' ? ctx.current.chat.find((e) => e.id === wait.save.entryId) : undefined;
    const ability = saveEntry?.kind === 'save_roll' ? saveEntry.ability : wait.kind === 'concentration' ? 'con' : undefined;
    const taken = take(ctx, playerId, role, character, sheet, data.inspiration.selfId, 'save', ability);
    const useless = inspirationUseless({ steps: [], critical: false, fumble: pending.roll.natural === 1 }, death ? 'death' : 'save', taken.use);
    if (useless !== undefined) throw violation(useless);
    const use = taken.use === 'hit' ? undefined : taken.use;
    if (use === undefined) throw violation(`${taken.name}: só numa jogada de ataque`);
    const result = taken.apply(pending.roll);
    ops.push(...taken.spend());
    total = result.total;
    natural = result.natural;
    if (result.dice.length > 0) dice = result.dice;
    if (death) {
      if (result.faces?.length) addedDice = [{ rolls: result.faces, subtract: false }];
      const terms = inspirationDiceFields(result, pending.roll.mode).diceTerms;
      // The original save was never thrown while pending. Its bonus dice still apply, but the replaced d20 does not.
      if (deathDiceTerms?.length && terms?.length) {
        const updated = result.dice.length ? [...terms, ...deathDiceTerms.slice(1)] : [...deathDiceTerms, ...terms];
        deathDiceTerms = updated.reduce((count, term) => count + term.results.length, 0) <= 100 ? updated : undefined;
      } else {
        deathDiceTerms = undefined;
      }
    }
    // Ring of Evasion (nota 0116): a salvaguarda passa, sem mudar o d20.
    success = taken.use === 'succeed' || total >= pending.dc;
    notes.push(usedNote(taken, result));
    const entryOf = pending.wait.kind === 'save' ? pending.wait.save.entryId : pending.wait.kind === 'concentration' ? pending.wait.entryId : undefined;
    if (entryOf !== undefined) {
      const source = ctx.current.chat.find(e => e.id === entryOf);
      const targetTokenId = wait.kind === 'save' ? wait.save.targetTokenId : undefined;
      const concealed = targetTokenId !== undefined && source?.concealed?.some(token => token.tokenId === targetTokenId);
      const secret = !source || (source.kind === 'save_roll' && source.visibility === 'gm') || concealed;
      const base = ctx.entryBase(playerId);
      inspirationEntryId = base.id;
      ops.push(
        ctx.appendChat({
          kind: 'inspiration_roll',
          ...base,
          entryOf,
          characterId: character.id,
          characterName: character.name,
          featureName: taken.name.slice(0, 100),
          ...(taken.giverName !== undefined ? { giverName: taken.giverName } : {}),
          visibility: secret ? 'gm' : 'public',
          dice: result.expression,
          ...inspirationDiceFields(result, pending.roll.mode),
          ...(targetTokenId ? { rollTargetTokenId: targetTokenId } : {}),
          value: result.value,
          total,
          success,
          ...effectOf(use),
          notes: [`${pending.label}: CD ${pending.dc}, ${success ? 'passou' : 'ainda falhou'}`.slice(0, 200)],
        }),
      );
    }
  }
  const { wait } = pending;
  switch (wait.kind) {
    case 'save':
      return [...ops, ...settleSave(ctx, playerId, wait.save, success)];
    case 'concentration':
      // A magia pode ter trocado enquanto a falha esperava.
      return [...ops, ...(!success && character.concentration?.spellId === wait.spellId && character.concentration.castingId === wait.castingId ? endConcentration(ctx, playerId, character, 'failed_save', [], inspirationEntryId ?? wait.entryId) : [])];
    case 'death': {
      // Aceita com o 1 natural, conta duas falhas: só um uso que muda o d20 fazia esperar (nota 0087).
      const { mode, modifier } = pending.roll;
      return [...ops, ...applyDeathSave(ctx, playerId, character, sheet, { mode, dice, natural: natural ?? 20, modifier, total, natural1: natural === 1, natural20: natural === 20,
        ...mergedModifierDice(pending.roll.modifierDice, addedDice),
        ...(deathDiceTerms ? { diceTerms: deathDiceTerms } : {}) }, notes)];
    }
  }
}
