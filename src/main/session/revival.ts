import { currentHitPoints, NO_DEATH_SAVES, revivedHp, reviveProblem, stabilized } from 'rules-engine';
import { type ChatEntry, MAX_ADJUSTMENTS, type PatchOp, type SessionAdjustment, type SpellEffectPart, type Token, toPointer } from '../../shared/protocol';
import { endAllAfflictions } from './afflictions';
import { type SessionContext, violation } from './context';
import { ConditionLedger, liftConditions } from './spell-effects';

/**
 * De volta da morte (nota 0139): a parte `revive` de uma magia. Estabilizar
 * (Spare the Dying) deixa Estável o personagem com 0 PV; reviver (Revivify,
 * Raise Dead, Resurrection, True Resurrection) devolve o morto com os PV da
 * magia, sem Inconsciente e com as salvaguardas zeradas, tira as condições
 * da parte e, com `penalty`, põe o ajuste da penalidade nos Testes d20, que
 * cai a cada descanso longo. O prazo da morte fica como nota para a mesa.
 * Funções do executor da sessão (`HostSession`), sobre o `SessionContext`.
 */

type RevivePart = Extract<SpellEffectPart, { kind: 'revive' }>;

export function applyRevive(
  ctx: SessionContext,
  playerId: string,
  options: { casterName: string; label: string; spellName: string; spellOf: { entryId: string; part: number }; part: RevivePart; targets: Token[] },
): PatchOp[] {
  const { part, label } = options;
  const ledger = new ConditionLedger(ctx);
  const ops: PatchOp[] = [];
  const results: Extract<ChatEntry, { kind: 'spell_applied' }>['results'] = [];
  for (const target of options.targets) {
    const notes: string[] = part.diedWithin !== undefined ? [`Confiram: morreu há no máximo ${part.diedWithin}`] : [];
    const character = target.characterId !== null ? ctx.current.characters[target.characterId] : undefined;
    if (character) {
      const sheet = ctx.deps.characterSheet(character);
      if (!sheet) throw violation(`${character.name} ainda não tem ficha`);
      const max = sheet.hpMax.total;
      const problem = reviveProblem(part.mode, { currentHp: currentHitPoints(max, character.hp), dead: character.deathSaves.dead });
      if (problem !== undefined) throw violation(`${character.name} ${problem}`);
      if (part.mode === 'stabilize') {
        ops.push({ op: 'replace', path: toPointer('characters', character.id, 'deathSaves'), value: stabilized(character.deathSaves) });
        notes.push('Estável');
      } else {
        const hp = revivedHp(part.hp ?? 1, max);
        ops.push(
          { op: 'replace', path: toPointer('characters', character.id, 'hp'), value: { damage: max - hp, temp: 0 } },
          { op: 'replace', path: toPointer('characters', character.id, 'deathSaves'), value: NO_DEATH_SAVES },
        );
        notes.push(`Volta com ${hp} PV`);
        if (part.penalty !== undefined) {
          if (character.adjustments.length >= MAX_ADJUSTMENTS) throw violation(`${character.name} já tem ajustes demais`);
          const penalty = { id: ctx.deps.newId(), name: `${options.spellName}: de volta dos mortos`.slice(0, 100), effects: [{ type: 'd20_penalty' as const, value: part.penalty, wanes: 'long_rest' as const }] };
          ops.push({ op: 'replace', path: toPointer('characters', character.id, 'adjustments'), value: [...character.adjustments, penalty] });
          notes.push(`-${part.penalty} nos Testes d20 (cai 1 a cada descanso longo)`);
        }
      }
    } else {
      // Um monstro com 0 PV está morto (nota 0047): só reviver.
      if (!target.hp) throw violation(`${target.name} não tem PV definidos: o mestre aplica`);
      const problem = reviveProblem(part.mode, { currentHp: currentHitPoints(target.hp.max, target.hp), dead: target.dead });
      if (problem !== undefined) throw violation(`${target.name} ${problem}`);
      if (part.mode === 'stabilize') {
        if (!target.npcDeathSaves) throw violation('O monstro com 0 PV está morto');
        ops.push({ op: 'replace', path: toPointer('tokens', target.id, 'npcDeathSaves'), value: stabilized(target.npcDeathSaves) });
        results.push({ targetTokenId: target.id, targetName: target.name, notes: ['Estável'] });
        continue;
      }
      const hp = revivedHp(part.hp ?? 1, target.hp.max);
      ops.push(
        { op: 'replace', path: toPointer('tokens', target.id, 'hp'), value: { max: target.hp.max, damage: target.hp.max - hp, temp: 0 } },
        { op: 'replace', path: toPointer('tokens', target.id, 'dead'), value: false },
      );
      notes.push(`Volta com ${hp} PV`);
      if (part.penalty !== undefined) notes.push(`-${part.penalty} nos Testes d20: o mestre aplica no monstro`);
    }
    if (part.mode === 'revive') {
      const lifted = liftConditions(ctx, playerId, ledger, target, ['unconscious', ...part.endConditions], label);
      ops.push(...lifted.ops);
      notes.push(...lifted.notes);
      if (part.endAfflictions) ops.push(...endAllAfflictions(ctx, playerId, ledger, target, `Acabou com ${options.spellName}`));
    }
    results.push({ targetTokenId: target.id, targetName: target.name, notes: notes.map((n) => n.slice(0, 200)).slice(0, 50) });
  }
  return [ctx.appendChat({ kind: 'spell_applied', ...ctx.entryBase(playerId), spellOf: options.spellOf, casterName: options.casterName, label, results }), ...ops];
}

/**
 * Death Ward (nota 0139): o primeiro efeito `death_ward` nos ajustes do
 * personagem ou nos efeitos do token. Quem cai a 0 PV fica com os PV dele, e
 * o efeito acaba (`ops`: tira o ajuste e registra no chat).
 */
export function deathWard(
  ctx: SessionContext,
  holder: { characterId: string; name: string; list: readonly SessionAdjustment[] } | { tokenId: string; name: string; list: readonly SessionAdjustment[] },
): { hp: number; ops: (playerId: string) => PatchOp[] } | undefined {
  const adjustment = holder.list.find((a) => a.effects.some((e) => e.type === 'death_ward'));
  const effect = adjustment?.effects.find((e) => e.type === 'death_ward');
  if (!adjustment || effect?.type !== 'death_ward') return undefined;
  const path = 'characterId' in holder ? toPointer('characters', holder.characterId, 'adjustments') : toPointer('tokens', holder.tokenId, 'spellEffects');
  const who = 'characterId' in holder ? { characterId: holder.characterId } : { tokenId: holder.tokenId };
  return {
    hp: effect.hp,
    ops: (playerId) => [
      { op: 'replace', path, value: holder.list.filter((a) => a.id !== adjustment.id) },
      ctx.appendChat({ kind: 'spell_effect_ended', ...ctx.entryBase(playerId), ...who, characterName: holder.name, effectName: adjustment.name.slice(0, 100), reason: 'triggered' }),
    ],
  };
}
