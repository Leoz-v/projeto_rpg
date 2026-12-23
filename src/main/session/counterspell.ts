import { abilityCheckD20, type DerivedSheet, d20StepNotes, rollD20, COUNTERSPELL, COUNTERSPELL_ID, counterable, counterRefundsSlot, counterspellCheckDc } from 'rules-engine';
import { type Ability, spellReactionProfile } from 'rules-engine/schemas';
import { concentrationMatchesCast, type ChatEntry, type PatchOp, type PendingSave, type Token } from '../../shared/protocol';
import { effectiveCastLevel } from '../../shared/counterspell';
import { modifierDiceFields, recordedSheetDiceTerms } from './d20-playback';
import { transferredAdvantage } from './roll-advantage';
import { rollSaves } from './attacks';
import { type SessionContext, violation } from './context';
import { endTokenConcentration } from './monster-concentration';
import { changeSpellSlot } from './spell-slots';
import { endConcentration } from './vitality';
import { reactionSourceVisible } from './visibility';

/**
 * Counterspell (nota 0138): a Reação contra uma magia conjurada, de um
 * personagem (`spell.cast` com `counter`) ou de um monstro (a Protective Magic,
 * por `monster.react`). Vale enquanto nenhuma parte da magia foi usada (a
 * escolha do usuário: sem janela forçada, a mesa combina a pausa). O perfil por
 * salvaguarda devolve o espaço se a magia for anulada. O perfil por círculo
 * (nota 0325) preserva os gastos e só rola contra uma magia de círculo maior.
 * Ambos encerram a Concentração na magia anulada. Funções do executor da sessão
 * (`HostSession`), sobre o `SessionContext`.
 */

type CastEntry = Extract<ChatEntry, { kind: 'spell_cast' }>;
type Counter = NonNullable<PendingSave['counter']>;

/** Quem conjurou a magia da entrada, pelo token no mapa (o do personagem no mapa ativo). */
function casterToken(ctx: SessionContext, entry: CastEntry): Token | undefined {
  if (entry.tokenId !== undefined) return ctx.current.tokens[entry.tokenId];
  const tokens = Object.values(ctx.current.tokens).filter((t) => t.characterId === entry.characterId);
  return tokens.find((t) => t.mapId === ctx.current.activeMapId) ?? tokens[0];
}

/** A magia já fez alguma coisa: uma parte usada, criaturas invocadas ou uma forma dada. */
function castUsed(ctx: SessionContext, entry: CastEntry): boolean {
  const { id } = entry;
  const inChat = ctx.current.chat.some(
    (e) => ('spellOf' in e && e.spellOf?.entryId === id) || (e.kind === 'summoned' && e.entryOf === id) || (e.kind === 'save_roll' && e.failure?.form?.entryId === id),
  );
  const formOf = (form: { source: { featureId: string } | { entryId: string } } | null | undefined): boolean => form !== null && form !== undefined && 'entryId' in form.source && form.source.entryId === id;
  return inChat || Object.values(ctx.current.tokens).some((t) => formOf(t.form)) || Object.values(ctx.current.characters).some((c) => formOf(c.form));
}

/** A magia foi anulada, ou a salvaguarda do Counterspell ainda espera (Resistência Lendária, inspiração). */
export function counterState(ctx: SessionContext, entryId: string): 'countered' | 'pending' | undefined {
  if (ctx.current.chat.some((e) => e.kind === 'spell_countered' && e.entryOf === entryId)) return 'countered';
  return Object.values(ctx.current.pendingSaves).some((p) => p.counter?.entryId === entryId) ? 'pending' : undefined;
}

/** Barra o uso de uma magia anulada (ou à espera da salvaguarda do Counterspell). */
export function requireNotCountered(ctx: SessionContext, entryId: string): void {
  const state = counterState(ctx, entryId);
  if (state === 'countered') throw violation('A magia foi anulada pelo Counterspell');
  if (state === 'pending') throw violation('Aguardando a salvaguarda do Counterspell');
}

/**
 * Confere a magia que vai ser anulada, antes de gastar a Reação: a entrada
 * `spell_cast` sem uso e de outra criatura (componentes no perfil por salvaguarda),
 * no mapa, a até 60 ft de quem anula (sem a distância, nota para a mesa).
 */
export function counterTarget(ctx: SessionContext, entryId: string, by: { token: Token | undefined; characterId?: string | undefined; requiresSight?: boolean; abilityCheck?: boolean }): { entry: CastEntry; caster: Token; notes: string[] } {
  const entry = ctx.current.chat.find((e): e is CastEntry => e.id === entryId && e.kind === 'spell_cast');
  if (!entry) throw violation('Magia não encontrada no chat');
  if (entry.counter || entry.spellId === COUNTERSPELL_ID) throw violation('O Counterspell já foi resolvido');
  const spell = entry.spellId !== undefined ? ctx.deps.spell(entry.spellId) : undefined;
  if (spell?.reaction?.kind === 'successful_roll_interrupt') throw violation('A nova rolagem já foi resolvida');
  if (spell?.reaction?.kind === 'damage_interception') throw violation('A interceptação já foi resolvida');
  if (spell && spellReactionProfile(spell)?.kind === 'counterspell') throw violation('O Counterspell já foi resolvido');
  if (by.abilityCheck && ctx.current.chat.some(e => e.kind === 'spell_cast' && e.characterId === by.characterId && e.counter?.entryId === entryId)) {
    throw violation('Você já tentou interromper esta conjuração');
  }
  if (!by.abilityCheck && spell && !counterable(spell)) throw violation(`${entry.spellName} não tem componentes: não dá para anular`);
  requireNotCountered(ctx, entry.id);
  if (castUsed(ctx, entry)) throw violation(`${entry.spellName} já teve efeito: tarde para o Counterspell`);
  const caster = casterToken(ctx, entry);
  if (by.requiresSight && (!caster || !by.token || by.token.mapId !== ctx.current.activeMapId ||
      !reactionSourceVisible(ctx.current, by.token, caster, ctx.vision))) {
    throw violation('A origem da conjuração precisa estar visível e ao alcance');
  }
  if (!caster) throw violation(`${entry.characterName} precisa estar no mapa para a salvaguarda`);
  const self = (by.token !== undefined && by.token.id === caster.id) || (by.characterId !== undefined && entry.characterId === by.characterId);
  if (self) throw violation('Não dá para anular a própria magia');
  const notes: string[] = [];
  const distance = by.token && by.token.mapId === caster.mapId ? ctx.distanceBetween(by.token, caster) : undefined;
  if (by.requiresSight && distance === undefined) throw violation('Distância da conjuração indisponível');
  if (distance === undefined) notes.push(`Confiram: ${caster.name} a até ${COUNTERSPELL.range} ft, à vista`);
  else if (distance > COUNTERSPELL.range) throw violation(`${caster.name} está a mais de ${COUNTERSPELL.range} ft`);
  return { entry, caster, notes };
}

/**
 * A salvaguarda de Constituição de quem conjurou, contra a CD `dc` de quem
 * anula (`by`). Uma salvaguarda contra magia: valem a Magic Resistance e a
 * Resistência Lendária (que faz a falha esperar o mestre).
 */
export function counterSave(ctx: SessionContext, playerId: string, target: { entry: CastEntry; caster: Token }, by: string, dc: number): PatchOp[] {
  const counter: Counter = { entryId: target.entry.id, by: by.slice(0, 100) };
  const saves = rollSaves(ctx, playerId, {
    actorName: by,
    effect: { name: `Counterspell: ${target.entry.spellName}`.slice(0, 100), ability: COUNTERSPELL.ability, dc, damage: [], onSuccess: 'none', conditions: [] },
    targets: [target.caster],
    against: { source: 'spell' },
    visibility: 'public',
    pending: { counter },
  });
  const [failed] = saves.failed;
  return failed ? [...saves.ops, ...applyCounter(ctx, playerId, counter, saves.entryId)] : saves.ops;
}

/** Regra por círculo. O teste é de quem interrompe e mantém os custos da
 * magia original. A baixa da Vantagem usa o combate após o gasto da Reação. */
export function checkCounter(ctx: SessionContext, playerId: string, target: CastEntry, counterCastId: string,
  caster: { name: string; token: Token; sheet: DerivedSheet; ability: Ability; level: number }) {
  const targetLevel = effectiveCastLevel(target);
  if (targetLevel === undefined) throw violation('O registro não informa o círculo usado na magia alvo');
  const spent = new Set<string>();
  const base = { entryId: target.id, targetLevel };
  function result(): NonNullable<CastEntry['counter']> {
    const dc = counterspellCheckDc(base.targetLevel, caster.level);
    if (dc === undefined) return { ...base, kind: 'automatic' };
    const check = transferredAdvantage(ctx, caster.token.id, abilityCheckD20(caster.sheet, caster.ability), spent);
    const roll = rollD20({ ...check.input, dc }, ctx.deps.rng);
    return {
      ...base, kind: 'ability_check', ability: caster.ability, dc, success: roll.success === true,
      mode: check.input.mode, dice: roll.dice, natural: roll.natural, modifier: check.input.modifier, total: roll.total,
      ...recordedSheetDiceTerms(roll, check.input.mode), ...modifierDiceFields(roll.steps),
      advantage: check.advantage.slice(0, 50), disadvantage: check.disadvantage.slice(0, 50),
      notes: [...d20StepNotes(roll.steps), ...check.reminders].map(n => n.slice(0, 200)).slice(0, 50),
    };
  }
  const record = result();
  const resolve = (): PatchOp[] => {
    const combat = ctx.current.combat;
    const ops = combat && spent.size ? [ctx.replaceCombat({ ...combat, effects: combat.effects.filter(e => !spent.has(e.id)) })] : [];
    if (record.kind === 'ability_check' && !record.success) return ops;
    return ctx.inSequence(ops, [() => finishCounter(ctx, playerId, { entryId: target.id, by: caster.name }, { counterCastId })]);
  };
  return { record, resolve };
}

/**
 * Na falha, a magia se dissipa: a entrada `spell_countered` barra as partes,
 * o espaço de magia volta (só o espaço: usos, cargas e pontos ficam gastos)
 * e a Concentração na magia acaba.
 */
export function applyCounter(ctx: SessionContext, playerId: string, counter: Counter, saveEntryId: string): PatchOp[] {
  return finishCounter(ctx, playerId, counter, { saveEntryId });
}

function finishCounter(ctx: SessionContext, playerId: string, counter: Counter, source: { saveEntryId: string } | { counterCastId: string }): PatchOp[] {
  const revealWith = 'saveEntryId' in source ? source.saveEntryId : source.counterCastId;
  const entry = ctx.current.chat.find((e): e is CastEntry => e.id === counter.entryId && e.kind === 'spell_cast');
  if (!entry || counterState(ctx, entry.id) === 'countered') return [];
  const ops: PatchOp[] = [];
  const notes: string[] = [];
  const character = entry.characterId !== undefined ? ctx.current.characters[entry.characterId] : undefined;
  const { using } = entry;
  if ('counterCastId' in source) notes.push('A anulação mantém os custos da magia original.');
  if ('saveEntryId' in source && character && typeof using === 'object' && 'slot' in using && counterRefundsSlot(using)) {
    // O Host devolve o espaço por quem conjurou; o registro vai na nota, não numa entrada à parte.
    const restored = changeSpellSlot(ctx, playerId, 'gm', { kind: 'spell_slot.restore', data: { characterId: character.id, slot: using.slot } });
    ops.push(...restored.filter((op) => !op.path.startsWith('/chat/')));
    notes.push(using.slot === 'pact' ? 'O Espaço de Pacto não é gasto' : `O espaço de ${using.slot.level}º círculo não é gasto`);
  }
  if (entry.concentration && entry.spellId !== undefined) {
    if (character && concentrationMatchesCast(character.concentration, entry.spellId, entry.id)) ops.push(...endConcentration(ctx, playerId, character, 'countered', [], revealWith));
    const token = entry.tokenId !== undefined ? ctx.current.tokens[entry.tokenId] : undefined;
    if (token && concentrationMatchesCast(token.concentration, entry.spellId, entry.id)) ops.push(...endTokenConcentration(ctx, playerId, token, 'countered', undefined, revealWith));
  }
  return [
    ctx.appendChat({
      kind: 'spell_countered',
      ...ctx.entryBase(playerId),
      entryOf: entry.id,
      ...source,
      casterName: entry.characterName,
      spellName: entry.spellName,
      by: counter.by,
      notes,
    }),
    ...ops,
  ];
}
