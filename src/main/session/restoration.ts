import { applyHitPointChange, drainedHealing, exhaustionAfterCure } from 'rules-engine';
import { type ChatEntry, type PatchOp, type SessionAdjustment, type SpellEffectPart, type Token, toPointer } from '../../shared/protocol';
import { endCurses, MAX_HP_CURSE_ADJUSTMENT } from './afflictions';
import { type SessionContext, violation } from './context';
import { ConditionLedger, liftConditions } from './spell-effects';
import { changeCharacterHp } from './vitality';

/**
 * Cura e restauração (nota 0140): a parte `cure` (Lesser e Greater
 * Restoration, Remove Curse) e o Vampiric Touch, que devolve a quem conjurou
 * metade do dano aplicado. A cura máxima, a dividida e os PV máximos do
 * Heroes' Feast ficam na cura e no bônus de magia (`spell-effects`).
 * Funções do executor da sessão (`HostSession`), sobre o `SessionContext`.
 */

type CurePart = Extract<SpellEffectPart, { kind: 'cure' }>;

/** Reduz os PV máximos: o ajuste só com `flat_bonus` negativo em `hp_max`, fora de magia e de característica (a maldição da múmia). */
const reducesHpMax = (a: SessionAdjustment): boolean =>
  a.spell === undefined && a.feature === undefined && a.effects.every((e) => e.type === 'flat_bonus' && e.target === 'hp_max' && typeof e.value === 'number' && e.value < 0);

export function applyCure(
  ctx: SessionContext,
  playerId: string,
  options: { casterName: string; label: string; spellName: string; spellOf: { entryId: string; part: number }; part: CurePart; option: number | undefined; targets: Token[] },
): PatchOp[] {
  const { part, label } = options;
  const index = options.option ?? (part.options.length === 1 ? 0 : undefined);
  const chosen = index !== undefined ? part.options[index] : undefined;
  if (!chosen) throw violation('Escolha o que a magia acaba');
  const ledger = new ConditionLedger(ctx);
  const ops: PatchOp[] = [];
  const results: Extract<ChatEntry, { kind: 'spell_applied' }>['results'] = [];
  for (const target of options.targets) {
    const notes: string[] = [];
    const character = target.characterId !== null ? ctx.current.characters[target.characterId] : undefined;
    if (chosen.conditions) {
      const lifted = liftConditions(ctx, playerId, ledger, target, chosen.conditions, label);
      ops.push(...lifted.ops);
      notes.push(...(lifted.notes.length > 0 ? lifted.notes : [`Sem ${chosen.label}`]));
    }
    if (chosen.exhaustion !== undefined) {
      const holder = ledger.holder(target);
      const current = holder?.state.exhaustion ?? 0;
      if (!holder || current === 0) notes.push('Sem Exaustão');
      else {
        const level = exhaustionAfterCure(current, chosen.exhaustion);
        const state = { ...holder.state, exhaustion: level };
        ledger.set(holder.path, state);
        ops.push({ op: 'replace', path: holder.path, value: state });
        notes.push(`Exaustão ${current} → ${level}`);
      }
    }
    if (chosen.curses) {
      if (!character) notes.push('As maldições de um monstro ficam com o mestre');
      else {
        const ended = endCurses(ctx, playerId, ledger, target, chosen.curses, `Acabou com ${options.spellName}`);
        ops.push(...ended.ops);
        notes.push(ended.ended === 0 ? 'Sem maldição' : `${ended.ended} maldição(ões) acabou(aram)`);
        if (ended.left > 0) notes.push(`Ainda ${ended.left} maldição(ões): outra conjuração acaba com a próxima`);
      }
      notes.push('A sintonização com um item amaldiçoado fica com o mestre');
    }
    if (chosen.hpMax) {
      const gone = character ? character.adjustments.filter(reducesHpMax) : [];
      if (!character) notes.push('Os PV máximos de um monstro ficam com o mestre');
      else if (gone.length === 0) notes.push('Sem redução dos PV máximos');
      else {
        ops.push({ op: 'replace', path: toPointer('characters', character.id, 'adjustments'), value: character.adjustments.filter((a) => !gone.includes(a)) });
        notes.push(`Os PV máximos voltam (${gone.map((a) => a.name).join(', ')})`.slice(0, 200));
        if (gone.some((a) => a.name === MAX_HP_CURSE_ADJUSTMENT)) notes.push('Com a maldição ainda ativa, o próximo amanhecer tira PV máximos de novo');
      }
    }
    results.push({ targetTokenId: target.id, targetName: target.name, notes: notes.map((n) => n.slice(0, 200)).slice(0, 50) });
  }
  return [ctx.appendChat({ kind: 'spell_applied', ...ctx.entryBase(playerId), spellOf: options.spellOf, casterName: options.casterName, label: `${label}: ${chosen.label}`.slice(0, 100), results }), ...ops];
}

/**
 * Vampiric Touch (nota 0140): ao aplicar o dano de um ataque da parte com
 * `drain`, quem conjurou recupera metade do que o alvo sofreu (o valor
 * aplicado, depois das defesas e do que o mestre mudou).
 */
export function drainOnDamage(ctx: SessionContext, playerId: string, sourceEntryId: string, dealt: number): PatchOp[] {
  const source = ctx.current.chat.find((e) => e.id === sourceEntryId);
  if (source?.kind !== 'attack_roll' || !source.spellOf) return [];
  const { spellOf } = source;
  const cast = ctx.current.chat.find((e) => e.id === spellOf.entryId);
  if (cast?.kind !== 'spell_cast') return [];
  const part = cast.effect?.parts[spellOf.part];
  if (part?.kind !== 'attack' || part.drain !== 'half') return [];
  const amount = drainedHealing(dealt);
  if (amount <= 0) return [];
  const label = `${cast.spellName}: metade do dano`.slice(0, 100);
  const entry = (name: string, tokenId: string, notes: string[]): PatchOp =>
    ctx.appendChat({ kind: 'spell_applied', ...ctx.entryBase(playerId), spellOf, revealWith: source.id, casterName: cast.characterName, label, results: [{ targetTokenId: tokenId, targetName: name, notes }] });
  if (cast.characterId !== undefined) {
    const character = ctx.current.characters[cast.characterId];
    const sheet = character ? ctx.deps.characterSheet(character) : undefined;
    const token = Object.values(ctx.current.tokens).find((t) => t.characterId === cast.characterId);
    if (!character || !sheet || !token || character.deathSaves.dead) return [];
    const healed = changeCharacterHp(ctx, playerId, character, sheet, { kind: 'healing', amount });
    return [entry(character.name, token.id, [`+${healed.result.hpChange} PV`]), ...healed.ops];
  }
  const token = cast.tokenId !== undefined ? ctx.current.tokens[cast.tokenId] : undefined;
  if (!token?.hp || token.dead) return [];
  const result = applyHitPointChange(token.hp.max, token.hp, { kind: 'healing', amount });
  return [
    entry(token.name, token.id, [`+${result.hpChange} PV`]),
    { op: 'replace', path: toPointer('tokens', token.id, 'hp'), value: { max: token.hp.max, ...result.state } },
  ];
}
