import { canUseSheet } from '../../shared/sheet-access';
import { concentrationMatchesCast, concentrationMatchesLink } from '../../shared/protocol';
import { applyHitPointChange, availableCharges, chargedItem, checkSummonPicks, isConsumed, itemMagicProblems, itemSummon, parseSpellBlockId, spellBlockId, summonView, usedItemName } from 'rules-engine';
import { type ChatEntry, type Combat, type IntentData, type PatchOp, type Role, type SessionCharacter, type SummonOffer, type Token, type TokenSummon, toPointer } from '../../shared/protocol';
import { inventoryEntry } from './characters';
import { joinCombat, ordered } from './combat';
import { type SessionContext, notAllowed, violation } from './context';
import { requireNotCountered } from './counterspell';
import { spendUseCharges } from './item-charges';
import { createToken, removeToken } from './map-tokens';
import { spendMonsterUse } from './monsters';
import { putSpellEffects } from './spell-effects';
import { endConcentration } from './vitality';

/**
 * Criaturas invocadas (nota 0119). Quem invoca põe os tokens no mapa, dentro
 * do alcance; o token nasce do bloco do compêndio, com o dono do personagem
 * como dono, e entra no combate (logo depois de quem invocou, ou com a
 * própria iniciativa). Sai ao ser dispensado, a 0 PV (as que somem) ou com a
 * Concentração de quem invocou. Funções do executor da sessão (`HostSession`).
 */

/** Quem invoca: um personagem (pelo token dele no mapa) ou um monstro (nota 0120), com os donos das criaturas. */
interface Summoner {
  by: TokenSummon['by'];
  name: string;
  ownerIds: string[];
  token: (mapId: string) => Token | undefined;
  character?: SessionCharacter | undefined;
}

/** De onde vem a invocação: a oferta, quem invoca, o nome e a chave da fonte, e o que gastar. */
interface Source {
  offer: SummonOffer;
  summoner: Summoner;
  name: string;
  key: string;
  /** A Concentração que mantém as criaturas: a da magia conjurada, ou a que o item começa. */
  concentration?: { spellId: string; castingId?: string | undefined; start?: string } | undefined;
  entryOf?: string | undefined;
  /** O gasto do item (cargas, unidade), feito depois das conferências. */
  spend: () => PatchOp[];
}

export function placeSummons(ctx: SessionContext, playerId: string, role: Role, data: IntentData<'summon.place'>): PatchOp[] {
  const { from } = data;
  const source = 'entryId' in from ? fromCast(ctx, playerId, role, from.entryId) : 'instanceId' in from ? fromItem(ctx, playerId, role, from.characterId, from.instanceId) : fromMonster(ctx, role, from.tokenId, from.actionId);
  const { offer, summoner } = source;
  const map = ctx.map(data.mapId);
  const own = summoner.token(map.id);
  if (!own) throw violation(`Ponha um token de ${summoner.name} neste mapa para invocar`);

  // As criaturas: o bloco dentro da magia (nota 0126), ou as do compêndio, escolhidas (e conferidas pelo motor) ou sorteadas pelo Host.
  const notes: string[] = [];
  const selection = offer.block ? { picks: blockPicks(source, offer.block, data), die: undefined } : compendiumPicks(ctx, source, data, notes);
  const picked = selection.picks;
  const ids = picked.map((p) => p.monsterId);
  const sharedOps = offer.block ? sharedResistance(ctx, playerId, source, offer.block, data, own) : [];
  // No máximo tantas ao mesmo tempo (os sete Specters; nota 0120).
  const active = Object.values(ctx.current.tokens).filter((t) => t.summon?.key === source.key && sameSummoner(t.summon.by, summoner.by));
  if (offer.maxActive !== undefined && active.length + ids.length > offer.maxActive) throw violation(`${summoner.name}: no máximo ${offer.maxActive} de ${source.name} ao mesmo tempo`);
  const summon: TokenSummon = {
    by: summoner.by,
    source: source.name.slice(0, 100),
    key: source.key,
    ...(source.concentration ? { concentration: { spellId: source.concentration.spellId, ...(source.concentration.castingId !== undefined ? { castingId: source.concentration.castingId } : {}) } } : {}),
    ...(offer.vanish ? { vanish: true as const } : {}),
    ...(offer.duration !== undefined ? { duration: offer.duration } : {}),
    ...(offer.withSummoner ? { withSummoner: true as const } : {}),
  };
  const created: Token[] = [];
  const steps: (() => PatchOp[])[] = data.picks.map((pick, i) => () => {
    const option = picked[i];
    if (!option) throw violation('Criatura fora das opções desta invocação');
    const made = createToken(ctx, { mapId: map.id, name: numbered(option.name, picked.map((p) => p.name), i), position: pick.at, size: option.size, monsterId: option.monsterId, ownerIds: summoner.ownerIds }, summon);
    const distance = ctx.distanceBetween(own, made.token);
    if (distance === undefined || distance > offer.range) throw violation(`${option.name} precisa aparecer a até ${offer.range} ft de ${summoner.name}`);
    created.push(made.token);
    return made.ops;
  });
  // Uma de cada vez (Find Familiar): a anterior da mesma fonte sai.
  const replaced = offer.unique ? active : [];
  const first: PatchOp[] = [...replaced.flatMap((t) => ended(ctx, playerId, t, 'replaced')), ...source.spend(), ...sharedOps];
  if (source.concentration?.start !== undefined && summoner.character) first.push(...concentrateOnItem(ctx, playerId, summoner.character, source.concentration.spellId, source.concentration.start, source.concentration.castingId));
  const ops = ctx.inSequence(first, [
    ...steps,
    () => joinSummoner(ctx, playerId, offer.initiative, own, created),
    () => [
      ctx.appendChat({
        kind: 'summoned',
        ...ctx.entryBase(playerId),
        ...(source.entryOf !== undefined ? { entryOf: source.entryOf } : {}),
        ...('characterId' in summoner.by ? { characterId: summoner.by.characterId } : { tokenId: summoner.by.tokenId }),
        summonerName: summoner.name,
        sourceName: source.name.slice(0, 100),
        creatures: created.map((t) => ({ tokenId: t.id, name: t.name })),
        ...(selection.die ? { randomDraw: { sourceTokenId: own.id, die: selection.die, ...(own.hidden ? { gmOnly: true as const } : {}) } } : {}),
        notes: [...notes, ...(offer.duration !== undefined ? [`Duração: ${offer.duration}`] : [])].slice(0, 50),
      }),
    ],
  ]);
  return ops;
}

/** Uma criatura escolhida: o bloco (o id), o nome e o tamanho do token. */
interface Picked {
  monsterId: string;
  name: string;
  size: Token['size'];
}

// Dados com representação na bandeja 3D dentro do limite de opções da oferta.
const DRAW_DIE_SIDES = new Set([2, 3, 4, 5, 6, 7, 8, 10, 12, 14, 16, 20, 24, 30]);

/** As do compêndio: escolhidas e conferidas pelo motor, ou sorteadas pelo Host (Bag of Tricks). */
function compendiumPicks(ctx: SessionContext, source: Source, data: IntentData<'summon.place'>, notes: string[]): { picks: Picked[]; die?: { sides: number; value: number } } {
  const { offer } = source;
  let die: { sides: number; value: number } | undefined;
  if (data.shared !== undefined) throw violation(`${source.name} não dá Resistência a quem invoca`);
  const ids = data.picks.map((pick) => {
    if (pick.variant !== undefined) throw violation(`${source.name} não tem variantes`);
    if (offer.random) {
      if (pick.monsterId !== undefined) throw violation(`${source.name} sorteia a criatura`);
      const sides = offer.options.length;
      const value = ctx.deps.rng.roll(sides);
      const option = offer.options[value - 1];
      if (!option) throw violation('Sorteio sem criatura');
      if (DRAW_DIE_SIDES.has(sides)) die = { sides, value };
      notes.push(`Sorteio (d${sides}): ${option.name}`);
      return option.monsterId;
    }
    if (pick.monsterId === undefined) throw violation('Escolha a criatura');
    return pick.monsterId;
  });
  if (offer.random && ids.length > 1) throw violation(`${source.name}: uma criatura por uso`);
  const checked = checkSummonPicks(offer.options, ids);
  if (!checked.ok) throw violation(checked.error);
  const picks = ids.map((id) => {
    const option = offer.options.find((o) => o.monsterId === id);
    if (!option) throw violation('Criatura fora das opções desta invocação');
    return { monsterId: option.monsterId, name: option.name, size: option.size };
  });
  return { picks, ...(die ? { die } : {}) };
}

type BlockOffer = NonNullable<SummonOffer['block']>;

/**
 * O bloco dentro da magia (nota 0126): a variante de cada criatura e quantas
 * cabem (um número, ou o modificador do atributo de conjuração somando os
 * pesos: Animate Objects). O token aponta para o bloco montado com os
 * números de quem conjurou.
 */
function blockPicks(source: Source, block: BlockOffer, data: IntentData<'summon.place'>): Picked[] {
  const params = block.params;
  if (!params) throw violation(`${source.name}: faltam os números de quem conjurou`);
  const picks = data.picks.map((pick) => {
    if (pick.monsterId !== undefined) throw violation(`${source.name} usa o bloco da magia`);
    if (block.variants.length === 0) {
      if (pick.variant !== undefined) throw violation(`${source.name} não tem variantes`);
      return { variant: undefined, name: block.name, size: block.size, weight: 1 };
    }
    const variant = block.variants.find((v) => v.id === pick.variant);
    if (!variant) throw violation(`Escolha ${block.variants.map((v) => v.name).join(', ')}`);
    return { variant: variant.id, name: `${block.name} (${variant.name})`, size: variant.size, weight: variant.weight };
  });
  if (block.count === 'ability_modifier') {
    const limit = Math.max(1, params.abilityModifier);
    const used = picks.reduce((sum, p) => sum + p.weight, 0);
    if (used > limit) throw violation(`${source.name}: até ${limit} (Médio ou menor conta 1, Grande 2, Enorme 3); escolhidos ${used}`);
  } else if (picks.length > block.count) throw violation(`${source.name}: no máximo ${block.count} criatura(s)`);
  return picks.map((p) => ({ monsterId: spellBlockId({ spellId: source.key, variantId: p.variant, ...params }), name: p.name.slice(0, 100), size: p.size }));
}

/** Shared Resistances (nota 0126): quem conjura escolhe uma das Resistências do bloco e a ganha enquanto a magia durar. */
function sharedResistance(ctx: SessionContext, playerId: string, source: Source, block: BlockOffer, data: IntentData<'summon.place'>, own: Token): PatchOp[] {
  const choices = block.sharedResistances;
  if (!choices) {
    if (data.shared !== undefined) throw violation(`${source.name} não dá Resistência a quem invoca`);
    return [];
  }
  if (data.shared === undefined || !choices.includes(data.shared)) throw violation('Escolha uma das Resistências do bloco para quem conjura');
  if (!('characterId' in source.summoner.by)) return [];
  const link = { characterId: source.summoner.by.characterId, spellId: source.key };
  return putSpellEffects(ctx, { name: `Shared Resistances (${source.name})`.slice(0, 100), effects: [{ type: 'resistance', damageType: data.shared }], link, targets: [own], playerId }).ops;
}

/**
 * Life Bond (nota 0126): quando o personagem recupera PV de uma magia de 1º
 * círculo ou mais, a criatura do bloco com Life Bond dele a até 5 ft
 * recupera o mesmo.
 */
export function lifeBond(ctx: SessionContext, characterId: string, from: Token | undefined, amount: number): { ops: PatchOp[]; notes: string[] } {
  if (amount <= 0 || !from) return { ops: [], notes: [] };
  const ops: PatchOp[] = [];
  const notes: string[] = [];
  for (const token of Object.values(ctx.current.tokens)) {
    const by = token.summon?.by;
    if (!by || !('characterId' in by) || by.characterId !== characterId || token.monsterId === null || !token.hp) continue;
    const params = parseSpellBlockId(token.monsterId);
    if (!params || ctx.deps.spell(params.spellId)?.summon?.block?.lifeBond !== true) continue;
    const distance = ctx.distanceBetween(from, token);
    if (distance === undefined || distance > 5) continue;
    const result = applyHitPointChange(token.hp.max, token.hp, { kind: 'healing', amount });
    if (result.hpChange <= 0) continue;
    ops.push({ op: 'replace', path: toPointer('tokens', token.id, 'hp'), value: { ...token.hp, ...result.state } });
    notes.push(`Life Bond: ${token.name} +${result.hpChange} PV`);
  }
  return { ops, notes };
}

const sameSummoner = (a: TokenSummon['by'], b: TokenSummon['by']): boolean =>
  'characterId' in a ? 'characterId' in b && a.characterId === b.characterId : 'tokenId' in b && a.tokenId === b.tokenId;

/** O personagem invoca pelo token dele no mapa; as criaturas são do dono dele. */
function characterSummoner(ctx: SessionContext, character: SessionCharacter): Summoner {
  return {
    by: { characterId: character.id },
    name: character.name,
    ownerIds: [character.ownerId, ...(character.editorIds ?? [])],
    token: (mapId) => Object.values(ctx.current.tokens).find((t) => t.characterId === character.id && t.mapId === mapId),
    character,
  };
}

/** A ação de um monstro que cria criaturas (Animate Trees, Create Specter; nota 0120): só o mestre, com o uso da ação. */
function fromMonster(ctx: SessionContext, role: Role, tokenId: string, actionId: string): Source {
  ctx.requireGm(role);
  const token = ctx.token(tokenId);
  const action = ctx.blockOf(token)?.actions.find((a) => a.id === actionId);
  if (action?.kind !== 'text' || !action.summon) throw violation('Ação que cria criaturas não encontrada no bloco do monstro');
  if (token.dead) throw violation(`${token.name} está morto`);
  const { summon } = action;
  return {
    offer: summonView(summon, (id) => ctx.deps.creature(id)),
    summoner: { by: { tokenId: token.id }, name: token.name, ownerIds: token.ownerIds, token: (mapId) => (token.mapId === mapId ? token : undefined) },
    name: action.name,
    key: action.id,
    spend: () => spendMonsterUse(ctx, token, action.id),
  };
}

/** "Skeleton 2" quando a mesma criatura vem mais de uma vez. */
function numbered(name: string, ids: readonly string[], index: number): string {
  const same = ids.filter((id) => id === ids[index]).length;
  if (same < 2) return name;
  return `${name} ${ids.slice(0, index + 1).filter((id) => id === ids[index]).length}`.slice(0, 100);
}

/** A magia conjurada (nota 0119): uma invocação por conjuração, com a Concentração dela ainda de pé. */
function fromCast(ctx: SessionContext, playerId: string, role: Role, entryId: string): Source {
  const entry = ctx.current.chat.find((e) => e.id === entryId);
  if (entry?.kind !== 'spell_cast' || !entry.summon) throw violation('Magia que invoca não encontrada no chat');
  requireNotCountered(ctx, entry.id);
  if (entry.characterId === undefined) throw violation('Só personagens invocam por magia, por enquanto');
  const character = ctx.ownCharacter(playerId, role, entry.characterId);
  if (ctx.current.chat.some((e) => e.kind === 'summoned' && e.entryOf === entry.id)) throw violation('As criaturas desta magia já foram invocadas');
  const { summon } = entry;
  if (entry.concentration && !concentrationMatchesCast(character.concentration, summon.spellId, entry.id)) throw violation(`${character.name} não está mais concentrado em ${entry.spellName}`);
  return {
    offer: summon,
    summoner: characterSummoner(ctx, character),
    name: entry.spellName,
    key: summon.spellId,
    ...(entry.concentration ? { concentration: { spellId: summon.spellId, ...(character.concentration?.castingId !== undefined ? { castingId: entry.id } : {}) } } : {}),
    entryOf: entry.id,
    spend: () => [],
  };
}

/** O item no inventário (nota 0119): sintonizado se exige; gasta uma carga ou uma unidade. */
function fromItem(ctx: SessionContext, playerId: string, role: Role, characterId: string, instanceId: string): Source {
  const character = ctx.ownCharacter(playerId, role, characterId);
  const { entry, index } = inventoryEntry(ctx, character, instanceId);
  const item = ctx.deps.item(entry.itemId);
  const summon = item ? itemSummon(item, entry.variantId) : undefined;
  if (item?.kind !== 'magic_item' || !summon) throw violation('Este item não invoca criaturas');
  const problems = item.attunement && !entry.attuned ? itemMagicProblems(item, entry) : [];
  if (problems.length > 0) throw violation(problems.join('; '));
  const charged = chargedItem(item);
  if (charged && availableCharges(charged.max, entry) < 1) throw violation(`${item.name} não tem usos agora`);
  const name = usedItemName(item, entry.variantId);
  const consumed = isConsumed(item);
  return {
    offer: summonView(summon, (id) => ctx.deps.creature(id)),
    summoner: characterSummoner(ctx, character),
    name,
    key: item.id,
    ...(summon.concentration ? { concentration: { spellId: item.id, start: name, castingId: ctx.deps.newId() } } : {}),
    spend: () => {
      const path = toPointer('characters', character.id, 'inventory', 'items', String(index));
      const unit: PatchOp[] = consumed ? [entry.quantity > 1 ? { op: 'replace', path: `${path}/quantity`, value: entry.quantity - 1 } : { op: 'remove', path }] : [];
      return [...(charged ? spendUseCharges(ctx, playerId, character, instanceId, 1) : []), ...unit];
    },
  };
}

/** O item mantido com Concentração (Ring of Djinni Summoning): a anterior termina. */
function concentrateOnItem(ctx: SessionContext, playerId: string, character: SessionCharacter, key: string, name: string, castingId?: string): PatchOp[] {
  return [
    ...(character.concentration ? endConcentration(ctx, playerId, character, 'replaced') : []),
    { op: 'replace', path: toPointer('characters', character.id, 'concentration'), value: { spellId: key, name: name.slice(0, 100), ...(castingId !== undefined ? { castingId } : {}) } },
    ctx.appendChat({ kind: 'concentration', ...ctx.entryBase(playerId), characterId: character.id, characterName: character.name, spellName: name.slice(0, 100), event: 'started', notes: [] }),
  ];
}

/**
 * No combate, com quem invocou nele: logo depois dele, na mesma iniciativa
 * (`after`), ou com a iniciativa rolada pelo Host (`own`).
 */
export function joinSummoner(ctx: SessionContext, playerId: string, initiative: SummonOffer['initiative'], own: Token, created: readonly Token[]): PatchOp[] {
  const combat = ctx.current.combat;
  const leader = combat?.combatants.find((c) => c.tokenId === own.id);
  if (!combat || !leader || created.length === 0) return [];
  if (initiative === 'own') return joinCombat(ctx, playerId, { tokenIds: created.map((t) => t.id) });
  const combatants: Combat['combatants'] = [...combat.combatants, ...created.map((t) => ({ tokenId: t.id, initiative: leader.initiative, modifier: leader.modifier, follows: own.id }))];
  const order = ordered(ctx, combatants, combat.combatants[combat.turn]?.tokenId);
  return [ctx.replaceCombat({ ...combat, combatants: order.combatants, turn: order.turn })];
}

/** O mestre, o dono do token ou quem invocou dispensa a criatura. */
export function dismissSummon(ctx: SessionContext, playerId: string, role: Role, data: IntentData<'summon.dismiss'>): PatchOp[] {
  const token = ctx.token(data.tokenId);
  if (!token.summon) throw violation(`${token.name} não é uma criatura invocada`);
  const by = token.summon.by;
  const summoner = 'characterId' in by ? canUseSheet(ctx.current.characters[by.characterId], playerId) : ctx.current.tokens[by.tokenId]?.ownerIds.includes(playerId) === true;
  if (role !== 'gm' && !ctx.controls(playerId, token) && !summoner) throw notAllowed('Só o mestre ou quem controla a criatura a dispensa');
  return ended(ctx, playerId, token, 'dismissed');
}

/** Tira a criatura invocada e anota por quê. */
function ended(ctx: SessionContext, playerId: string, token: Token, reason: Extract<ChatEntry, { kind: 'summon_ended' }>['reason']): PatchOp[] {
  return [...removeToken(ctx, playerId, token), ctx.appendChat({ kind: 'summon_ended', ...ctx.entryBase(playerId), name: token.name, sourceName: token.summon?.source ?? token.name, reason })];
}

/**
 * Depois de cada mudança (nota 0119): as criaturas que somem a 0 PV, e as
 * mantidas por uma Concentração que acabou (ou trocou de magia), saem da mesa.
 * Avalia o estado atual do contexto (`commit` roda dentro de `inSequence`).
 */
export function endedSummons(ctx: SessionContext, playerId: string): PatchOp[] {
  const over: { token: Token; reason: 'zero_hp' | 'concentration' | 'summoner_gone' }[] = [];
  for (const token of Object.values(ctx.current.tokens)) {
    const summon = token.summon;
    if (!summon) continue;
    if (summon.vanish && token.hp && token.hp.damage >= token.hp.max) over.push({ token, reason: 'zero_hp' });
    else if (summon.concentration && !concentrationMatchesLink(concentrationOf(ctx, summon), summon.concentration)) over.push({ token, reason: 'concentration' });
    else if (summon.withSummoner && summonerGone(ctx, summon.by)) over.push({ token, reason: 'summoner_gone' });
  }
  if (over.length === 0) return [];
  return ctx.inSequence(
    [],
    over.map(({ token, reason }) => () => ended(ctx, playerId, ctx.token(token.id), reason)),
  );
}

/** Quem invocou morreu ou saiu da mesa (nota 0120). */
function summonerGone(ctx: SessionContext, by: TokenSummon['by']): boolean {
  if ('characterId' in by) {
    const character = ctx.current.characters[by.characterId];
    return !character || character.deathSaves.dead;
  }
  const token = ctx.current.tokens[by.tokenId];
  return !token || token.dead;
}

/** A magia em que quem invocou se concentra agora, se ainda está na mesa. */
function concentrationOf(ctx: SessionContext, summon: TokenSummon) {
  const by = summon.by;
  if ('characterId' in by) return ctx.current.characters[by.characterId]?.concentration;
  return ctx.current.tokens[by.tokenId]?.concentration;
}
