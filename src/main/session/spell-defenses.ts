import { mirrorImageDiverts, mirrorImageIgnored } from 'rules-engine';
import { type ChatEntry, type PatchOp, type SessionAdjustment, type Token, toPointer, type Visibility } from '../../shared/protocol';
import { rollSaves } from './attacks';
import type { SessionContext } from './context';

/**
 * Defesas de magia (nota 0141): o Mirror Image, que desvia um acerto para
 * uma duplicata, e o Sanctuary, que pede a salvaguarda de quem ataca a
 * criatura protegida. Os efeitos ficam nos ajustes do personagem ou nos
 * efeitos do token. Funções do executor da sessão (`HostSession`), sobre o
 * `SessionContext`.
 */

type Holder = { path: string; list: readonly SessionAdjustment[]; who: { characterId: string } | { tokenId: string }; name: string };

/** Onde ficam os efeitos de magia do token: os ajustes do personagem dele, ou os efeitos do token. */
function holderOf(ctx: SessionContext, token: Token): Holder {
  const character = token.characterId !== null ? ctx.current.characters[token.characterId] : undefined;
  return character
    ? { path: toPointer('characters', character.id, 'adjustments'), list: character.adjustments, who: { characterId: character.id }, name: character.name }
    : { path: toPointer('tokens', token.id, 'spellEffects'), list: token.spellEffects, who: { tokenId: token.id }, name: token.name };
}

/** Tira o ajuste da magia e registra no chat. */
function endEffect(ctx: SessionContext, playerId: string, holder: Holder, adjustment: SessionAdjustment, reason: 'triggered' | 'removed'): PatchOp[] {
  return [
    { op: 'replace', path: holder.path, value: holder.list.filter((a) => a.id !== adjustment.id) },
    ctx.appendChat({ kind: 'spell_effect_ended', ...ctx.entryBase(playerId), ...holder.who, characterName: holder.name, effectName: adjustment.name.slice(0, 100), reason }),
  ];
}

/** Os sentidos de quem ataca: da ficha do personagem, ou do bloco do monstro. */
function sensesOf(ctx: SessionContext, token: Token): string[] {
  const character = token.characterId !== null ? ctx.current.characters[token.characterId] : undefined;
  if (character) return ctx.deps.characterSheet(character)?.senses.map((s) => s.sense) ?? [];
  return (ctx.blockOf(token)?.effects ?? []).flatMap((e) => (e.type === 'grant_sense' ? [e.sense] : []));
}

/**
 * Mirror Image num acerto contra `target`: um d6 por duplicata; com 3 ou
 * mais em algum, a duplicata leva o golpe e some. Quem ataca Cego ou com
 * Blindsight ou Truesight não é enganado. Sem o efeito, `undefined`.
 */
export function mirrorImage(ctx: SessionContext, playerId: string, attacker: Token | undefined, target: Token): { diverted: boolean; ops: PatchOp[]; notes: string[]; dice?: number[] } | undefined {
  const holder = holderOf(ctx, target);
  const adjustment = holder.list.find((a) => a.effects.some((e) => e.type === 'mirror_image'));
  const effect = adjustment?.effects.find((e) => e.type === 'mirror_image');
  if (!adjustment || effect?.type !== 'mirror_image') return undefined;
  if (attacker && mirrorImageIgnored({ blinded: ctx.conditionsOf(attacker).conditions.has('blinded'), senses: sensesOf(ctx, attacker) })) {
    return { diverted: false, ops: [], notes: [`${adjustment.name}: ${attacker.name} não é enganado (Cego, Blindsight ou Truesight)`.slice(0, 200)] };
  }
  const rolls = Array.from({ length: effect.images }, () => ctx.deps.rng.roll(6));
  const diverted = mirrorImageDiverts(rolls, effect.hitOn);
  const left = diverted ? effect.images - 1 : effect.images;
  const note = `Mirror Image: d6 = ${rolls.join(', ')}${diverted ? `, uma duplicata leva o golpe (restam ${left})` : ', acerta o alvo'}`;
  if (!diverted) return { diverted, ops: [], notes: [note], dice: rolls };
  const ops =
    left === 0
      ? endEffect(ctx, playerId, holder, adjustment, 'triggered')
      : [{ op: 'replace' as const, path: holder.path, value: holder.list.map((a) => (a.id === adjustment.id ? { ...a, effects: a.effects.map((e) => (e === effect ? { ...effect, images: left } : e)) } : a)) }];
  return { diverted, ops, notes: [note], dice: rolls };
}

/** O Sanctuary do token, com a CD posta ao aplicar. */
function sanctuaryOf(ctx: SessionContext, token: Token): { holder: Holder; adjustment: SessionAdjustment; dc: number } | undefined {
  const holder = holderOf(ctx, token);
  for (const adjustment of holder.list) {
    const effect = adjustment.effects.find((e) => e.type === 'sanctuary');
    if (effect?.type === 'sanctuary' && effect.dc !== undefined) return { holder, adjustment, dc: effect.dc };
  }
  return undefined;
}

type SpellOf = Extract<ChatEntry, { kind: 'save_roll' }>['spellOf'];

/**
 * Quem ataca (ou mira com uma magia de dano) a criatura com Sanctuary faz a
 * salvaguarda de SAB. `passed`: segue; na falha, perde o ataque (escolhe
 * outro alvo). Sem token de quem ataca, ou sem o efeito, segue sem rolar.
 */
export function sanctuaryCheck(ctx: SessionContext, playerId: string, attacker: Token | undefined, target: Token, visibility: Visibility, spellOf?: SpellOf): { passed: boolean; ops: PatchOp[] } {
  const sanctuary = attacker && attacker.id !== target.id ? sanctuaryOf(ctx, target) : undefined;
  if (!attacker || !sanctuary) return { passed: true, ops: [] };
  const saves = rollSaves(ctx, playerId, {
    actorName: target.name,
    effect: { name: `Sanctuary: atacar ${target.name}`.slice(0, 100), ability: 'wis', dc: sanctuary.dc, damage: [], onSuccess: 'none', conditions: [] },
    targets: [attacker],
    against: { source: 'spell' },
    visibility,
    ...(spellOf ? { spellOfOnFailure: spellOf } : {}),
  });
  return { passed: saves.succeeded.length > 0, ops: saves.ops };
}

/** Uma salvaguarda por criatura, mesmo com vários projéteis. A última pode encerrar a parte instantânea. */
export function resolveAgainstSanctuary(
  ctx: SessionContext,
  playerId: string,
  casterOn: (mapId: string) => Token | undefined,
  targets: Token[],
  spellOf: SpellOf,
  resolve: (remaining: Token[]) => PatchOp[],
): PatchOp[] {
  const distinct = new Map(targets.map(target => [target.id, target]));
  const lost = new Set<string>();
  const saves: PatchOp[] = [];
  for (const target of distinct.values()) {
    const lastTarget = lost.size === distinct.size - 1;
    const check = sanctuaryCheck(ctx, playerId, casterOn(target.mapId), target, 'public', lastTarget ? spellOf : undefined);
    saves.push(...check.ops);
    if (!check.passed) lost.add(target.id);
  }
  if (saves.length === 0) return resolve(targets);
  if (lost.size === distinct.size) return saves;
  return ctx.inSequence(saves, [() => resolve(targets.filter(target => !lost.has(target.id)))]);
}

/** A criatura protegida que ataca ou conjura perde o Sanctuary. */
export function sanctuaryBroken(ctx: SessionContext, playerId: string, token: Token | undefined): PatchOp[] {
  const sanctuary = token ? sanctuaryOf(ctx, token) : undefined;
  return sanctuary ? endEffect(ctx, playerId, sanctuary.holder, sanctuary.adjustment, 'removed') : [];
}

/** A CD de quem conjura entra no efeito ao aplicar: o Sanctuary e a Holy Aura (notas 0141 e 0142). */
export const withSpellDc = <T extends { type: string }>(effects: readonly T[], dc: number): T[] => effects.map((e) => (e.type === 'sanctuary' || e.type === 'hit_retaliation' ? { ...e, dc } : e));
