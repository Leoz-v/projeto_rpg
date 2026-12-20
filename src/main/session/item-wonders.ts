import { recordedDiceTerms } from './damage-playback';
import { CONDITION_NAME, rollDice } from 'rules-engine';
import type { ItemTableRow } from 'rules-engine/schemas';
import { type ChatEntry, type PatchOp, type Token, toPointer } from '../../shared/protocol';
import { rollSaves } from './attacks';
import { untilNextTurn } from './conditions';
import type { SessionContext } from './context';
import { endTokenConcentration } from './monster-concentration';
import { ConditionLedger, imposeConditions } from './spell-effects';
import { deathStateEntry, endConcentration } from './vitality';

/**
 * O que a revisão dos itens com o mestre automatizou (nota 0147): destruir a
 * criatura (a fenda dos talismãs, a Mace of Disruption), a tabela da Wand of
 * Wonder, a supressão do Cloak of Displacement e a salvaguarda depois do dano
 * da Mace of Disruption. Funções do executor da sessão (`HostSession`), sobre
 * o `SessionContext`.
 */

/** Destrói a criatura: 0 PV e morta (o personagem, com o registro da morte; o monstro, com `dead`). */
export function destroyCreature(ctx: SessionContext, playerId: string, target: Token, source: string): PatchOp[] {
  const token = ctx.current.tokens[target.id];
  if (!token) return [];
  const note = `${source}: destruído`.slice(0, 200);
  const character = token.characterId !== null ? ctx.current.characters[token.characterId] : undefined;
  if (character) {
    if (character.deathSaves.dead) return [];
    const sheet = ctx.deps.characterSheet(character);
    const deathSaves = { ...character.deathSaves, dead: true };
    return [
      ...(sheet ? [{ op: 'replace' as const, path: toPointer('characters', character.id, 'hp'), value: { damage: sheet.hpMax.total, temp: 0 } }] : []),
      { op: 'replace', path: toPointer('characters', character.id, 'deathSaves'), value: deathSaves },
      deathStateEntry(ctx, playerId, character, 'destroyed', deathSaves, [note]),
      ...(character.concentration ? endConcentration(ctx, playerId, character, 'dead') : []),
    ];
  }
  if (token.dead) return [];
  const left = token.hp ? Math.max(0, token.hp.max - token.hp.damage) : 0;
  return [
    ...(token.hp ? [{ op: 'replace' as const, path: toPointer('tokens', token.id, 'hp'), value: { max: token.hp.max, damage: token.hp.max, temp: 0 } }] : []),
    { op: 'replace', path: toPointer('tokens', token.id, 'dead'), value: true },
    ctx.appendChat({ kind: 'damage_applied', ...ctx.entryBase(playerId), targetTokenId: token.id, targetName: token.name, amount: left, notes: [note] }),
    ...endTokenConcentration(ctx, playerId, token, 'dead'),
  ];
}

/** Rola na tabela do item (Wand of Wonder): a linha e, se ela tiver, a sub-rolagem. */
export function rollItemTable(ctx: SessionContext, dice: string, rows: readonly ItemTableRow[]): NonNullable<Extract<ChatEntry, { kind: 'item_used' }>['table']> | undefined {
  const result = rollDice(dice, ctx.deps.rng);
  const roll = result.total;
  const row = rows.find((r) => roll >= r.min && roll <= r.max);
  if (!row) return undefined;
  const subResult = row.sub ? rollDice(row.sub.dice, ctx.deps.rng) : undefined;
  const subRoll = subResult?.total;
  const subRow = row.sub && subRoll !== undefined ? row.sub.rows.find((r) => subRoll >= r.min && subRoll <= r.max) : undefined;
  const faces = ({ expression, rolls }: typeof result) => rolls.length > 0 && rolls.length <= 200
    ? { rolls, ...recordedDiceTerms(expression, rolls) } : {};
  return {
    roll, text: row.text, ...faces(result),
    ...(subResult && subRow ? { sub: { roll: subResult.total, text: subRow.text, ...faces(subResult) } } : {}),
  };
}

/** A criatura não tem Deslocamento: Agarrada, Impedida, Paralisada, Petrificada, Atordoada ou Inconsciente. */
const SPEED_ZERO = ['grappled', 'restrained', 'paralyzed', 'petrified', 'stunned', 'unconscious'] as const;

/** O efeito do Cloak of Displacement está parado: depois do dano, até o início do próximo turno, ou com Deslocamento 0. */
export function displacementSuppressed(ctx: SessionContext, token: Token): boolean {
  if (ctx.current.combat?.effects.some((e) => e.kind === 'suppressed' && e.targetTokenId === token.id)) return true;
  const conditions = ctx.conditionsOf(token).conditions;
  return SPEED_ZERO.some((c) => conditions.has(c));
}

/** O dano aplicado para o efeito do Cloak of Displacement até o início do próximo turno de quem o veste (no combate). */
export function suppressOnDamage(ctx: SessionContext, tokenId: string): PatchOp[] {
  const combat = ctx.current.combat;
  const token = ctx.current.tokens[tokenId];
  if (!combat || !token || !combat.combatants.some((c) => c.tokenId === token.id)) return [];
  const character = token.characterId !== null ? ctx.current.characters[token.characterId] : undefined;
  const list = character ? (ctx.deps.characterSheet(character)?.attacksAgainst ?? []) : [];
  const suppressible = list.some((a) => a.suppressible === true) || token.spellEffects.some((e) => e.effects.some((x) => x.type === 'attacks_against' && x.suppressible === true));
  if (!suppressible) return [];
  const until = untilNextTurn(ctx, 'turn_start', token.id);
  const effects = [...combat.effects.filter((e) => !(e.kind === 'suppressed' && e.targetTokenId === token.id)), { id: ctx.deps.newId(), kind: 'suppressed' as const, sourceTokenId: token.id, targetTokenId: token.id, until }];
  return [ctx.replaceCombat({ ...combat, effects })];
}

/**
 * A Mace of Disruption depois do dano aplicado: o Fiend ou o Undead com 25
 * PV ou menos rola a salvaguarda; na falha, é destruído; no sucesso,
 * Amedrontado até o fim do próximo turno de quem atacou.
 */
export function afterDamageRiders(ctx: SessionContext, playerId: string, entryId: string, tokenId: string): PatchOp[] {
  const entry = ctx.current.chat.find((e) => e.id === entryId);
  const target = ctx.current.tokens[tokenId];
  if (entry?.kind !== 'attack_roll' || !entry.weapon || !target || target.dead || target.characterId !== null || !target.hp) return [];
  const character = ctx.current.characters[entry.weapon.characterId];
  const instanceId = entry.weapon.instanceId;
  const line = character?.inventory.items.find((i) => i.instanceId === instanceId);
  const item = line ? ctx.deps.item(line.itemId) : undefined;
  const type = ctx.blockOf(target)?.type;
  const left = target.hp.max - target.hp.damage;
  const ops: PatchOp[] = [];
  for (const effect of item?.effects ?? []) {
    if (effect.type !== 'attack_rider' || !effect.afterDamage) continue;
    if (effect.onlyTypes && (type === undefined || !effect.onlyTypes.includes(type))) continue;
    if (left > effect.afterDamage.maxHp) continue;
    const { ability, dc, onSuccess } = effect.afterDamage;
    const label = effect.name.slice(0, 100);
    const attacker = entry.attackerTokenId !== undefined ? ctx.current.tokens[entry.attackerTokenId] : undefined;
    const saves = rollSaves(ctx, playerId, {
      actorName: entry.attackerName,
      effect: { name: label, ability, dc, damage: [], onSuccess: 'none', conditions: [] },
      targets: [target],
      against: undefined,
      visibility: entry.visibility,
      pending: { item: { label, conditions: [], destroy: true } },
    });
    ops.push(...saves.ops);
    if (saves.failed.length > 0) ops.push(...destroyCreature(ctx, playerId, target, label));
    if (saves.succeeded.length > 0 && onSuccess.length > 0) {
      // Até o fim do próximo turno de quem atacou, no combate; sem ele, sem duração.
      const inCombat = attacker && ctx.current.combat?.combatants.some((c) => c.tokenId === attacker.id);
      const timing = inCombat ? { until: untilNextTurn(ctx, 'turn_end', attacker.id), fromSave: saves.entryId } : { fromSave: saves.entryId };
      ops.push(...imposeConditions(ctx, playerId, new ConditionLedger(ctx), target, onSuccess, timing, `${label} (${onSuccess.map((c) => CONDITION_NAME[c]).join(', ')})`).ops);
    }
  }
  return ops;
}
