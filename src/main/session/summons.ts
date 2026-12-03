import { availableCharges, chargedItem, checkSummonPicks, isConsumed, itemMagicProblems, itemSummon, summonView, usedItemName } from 'rules-engine';
import { type ChatEntry, type Combat, type IntentData, type PatchOp, type Role, type SessionCharacter, type SummonOffer, type Token, type TokenSummon, toPointer } from '../../shared/protocol';
import { inventoryEntry } from './characters';
import { joinCombat, ordered } from './combat';
import { type SessionContext, notAllowed, violation } from './context';
import { spendUseCharges } from './item-charges';
import { createToken, removeToken } from './map-tokens';
import { spendMonsterUse } from './monsters';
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
  concentration?: { spellId: string; start?: string } | undefined;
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

  // As criaturas: escolhidas (e conferidas pelo motor) ou sorteadas pelo Host.
  const notes: string[] = [];
  const ids = data.picks.map((pick) => {
    if (offer.random) {
      if (pick.monsterId !== undefined) throw violation(`${source.name} sorteia a criatura`);
      const option = offer.options[ctx.deps.rng.roll(offer.options.length) - 1];
      if (!option) throw violation('Sorteio sem criatura');
      notes.push(`Sorteio (d${offer.options.length}): ${option.name}`);
      return option.monsterId;
    }
    if (pick.monsterId === undefined) throw violation('Escolha a criatura');
    return pick.monsterId;
  });
  if (offer.random && ids.length > 1) throw violation(`${source.name}: uma criatura por uso`);
  const checked = checkSummonPicks(offer.options, ids);
  if (!checked.ok) throw violation(checked.error);

  // No máximo tantas ao mesmo tempo (os sete Specters; nota 0120).
  const active = Object.values(ctx.current.tokens).filter((t) => t.summon?.key === source.key && sameSummoner(t.summon.by, summoner.by));
  if (offer.maxActive !== undefined && active.length + ids.length > offer.maxActive) throw violation(`${summoner.name}: no máximo ${offer.maxActive} de ${source.name} ao mesmo tempo`);
  const summon: TokenSummon = {
    by: summoner.by,
    source: source.name.slice(0, 100),
    key: source.key,
    ...(source.concentration ? { concentration: { spellId: source.concentration.spellId } } : {}),
    ...(offer.vanish ? { vanish: true as const } : {}),
    ...(offer.duration !== undefined ? { duration: offer.duration } : {}),
    ...(offer.withSummoner ? { withSummoner: true as const } : {}),
  };
  const created: Token[] = [];
  const steps: (() => PatchOp[])[] = data.picks.map((pick, i) => () => {
    const option = offer.options.find((o) => o.monsterId === ids[i]);
    if (!option) throw violation('Criatura fora das opções desta invocação');
    const made = createToken(ctx, { mapId: map.id, name: numbered(option.name, ids, i), position: pick.at, size: option.size, monsterId: option.monsterId, ownerIds: summoner.ownerIds }, summon);
    const distance = ctx.distanceBetween(own, made.token);
    if (distance === undefined || distance > offer.range) throw violation(`${option.name} precisa aparecer a até ${offer.range} ft de ${summoner.name}`);
    created.push(made.token);
    return made.ops;
  });
  // Uma de cada vez (Find Familiar): a anterior da mesma fonte sai.
  const replaced = offer.unique ? active : [];
  const first: PatchOp[] = [...replaced.flatMap((t) => ended(ctx, playerId, t, 'replaced')), ...source.spend()];
  if (source.concentration?.start !== undefined && summoner.character) first.push(...concentrateOnItem(ctx, playerId, summoner.character, source.concentration.spellId, source.concentration.start));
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
        notes: [...notes, ...(offer.duration !== undefined ? [`Duração: ${offer.duration}`] : [])].slice(0, 50),
      }),
    ],
  ]);
  return ops;
}

const sameSummoner = (a: TokenSummon['by'], b: TokenSummon['by']): boolean =>
  'characterId' in a ? 'characterId' in b && a.characterId === b.characterId : 'tokenId' in b && a.tokenId === b.tokenId;

/** O personagem invoca pelo token dele no mapa; as criaturas são do dono dele. */
function characterSummoner(ctx: SessionContext, character: SessionCharacter): Summoner {
  return {
    by: { characterId: character.id },
    name: character.name,
    ownerIds: [character.ownerId],
    token: (mapId) => Object.values(ctx.current.tokens).find((t) => t.characterId === character.id && t.mapId === mapId),
    character,
  };
}

/** A ação de um monstro que cria criaturas (Animate Trees, Create Specter; nota 0120): só o mestre, com o uso da ação. */
function fromMonster(ctx: SessionContext, role: Role, tokenId: string, actionId: string): Source {
  ctx.requireGm(role);
  const token = ctx.token(tokenId);
  const action = token.monsterId !== null ? ctx.deps.creature(token.monsterId)?.actions.find((a) => a.id === actionId) : undefined;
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
  if (entry.characterId === undefined) throw violation('Só personagens invocam por magia, por enquanto');
  const character = ctx.ownCharacter(playerId, role, entry.characterId);
  if (ctx.current.chat.some((e) => e.kind === 'summoned' && e.entryOf === entry.id)) throw violation('As criaturas desta magia já foram invocadas');
  const { summon } = entry;
  if (entry.concentration && character.concentration?.spellId !== summon.spellId) throw violation(`${character.name} não está mais concentrado em ${entry.spellName}`);
  return {
    offer: summon,
    summoner: characterSummoner(ctx, character),
    name: entry.spellName,
    key: summon.spellId,
    ...(entry.concentration ? { concentration: { spellId: summon.spellId } } : {}),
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
    ...(summon.concentration ? { concentration: { spellId: item.id, start: name } } : {}),
    spend: () => {
      const path = toPointer('characters', character.id, 'inventory', 'items', String(index));
      const unit: PatchOp[] = consumed ? [entry.quantity > 1 ? { op: 'replace', path: `${path}/quantity`, value: entry.quantity - 1 } : { op: 'remove', path }] : [];
      return [...(charged ? spendUseCharges(ctx, playerId, character, instanceId, 1) : []), ...unit];
    },
  };
}

/** O item mantido com Concentração (Ring of Djinni Summoning): a anterior termina. */
function concentrateOnItem(ctx: SessionContext, playerId: string, character: SessionCharacter, key: string, name: string): PatchOp[] {
  return [
    ...(character.concentration ? endConcentration(ctx, playerId, character, 'replaced') : []),
    { op: 'replace', path: toPointer('characters', character.id, 'concentration'), value: { spellId: key, name: name.slice(0, 100) } },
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
  const summoner = 'characterId' in by ? ctx.current.characters[by.characterId]?.ownerId === playerId : ctx.current.tokens[by.tokenId]?.ownerIds.includes(playerId) === true;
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
    else if (summon.concentration && concentrationOf(ctx, summon) !== summon.concentration.spellId) over.push({ token, reason: 'concentration' });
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
function concentrationOf(ctx: SessionContext, summon: TokenSummon): string | undefined {
  const by = summon.by;
  if ('characterId' in by) return ctx.current.characters[by.characterId]?.concentration?.spellId;
  return ctx.current.tokens[by.tokenId]?.concentration?.spellId;
}
