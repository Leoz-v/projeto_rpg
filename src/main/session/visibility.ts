import { canReadNpc, canReadSheet, canUseSheet } from '../../shared/sheet-access';
import { NO_SPELL_SLOTS_SPENT } from 'rules-engine';
import { EMPTY_INVENTORY } from './context';
import { playerMapEffects } from './map-effects';
import {
  DEFAULT_VISION_PROFILE,
  DETECTION_LEVELS,
  type TargetDetectionResult,
  type TargetVisionActor,
  type VisionProfile,
} from 'rules-engine/vision';
import {
  AreaTemplateSchema,
  type AreaTemplate,
  type ChatEntry,
  ChatEntrySchema,
  publicTrayRoll,
  CHAT_WINDOW,
  type Combat,
  CombatSchema,
  computeMapLightGrid,
  decodeFogBits,
  evaluateTokenDetectionByPlayer,
  type GameMap,
  type MapFog,
  MapFogSchema,
  type MapLightGrid,
  MapSchema,
  type PatchOp,
  resolveActiveLightSources,
  type Role,
  type SessionCharacter,
  type SessionState,
  type Token,
  TokenSchema,
  toPointer,
  NO_MONSTER_USES,
  type WallSegment,
} from '../../shared/protocol';
import { createSessionVisionResolver, type Scene3dVisionData, type SessionVisionResolver } from './vision';

/**
 * Visibilidade por cliente (docs/network-protocol.md, seção 2.12): o mestre vê
 * tudo. Para os outros jogadores:
 * - a rolagem secreta vira `hidden_roll` na mesma posição (quem rolou sempre vê a própria);
 * - os PV de tokens que não são personagens (monstros) chegam como `null`,
 *   a menos que o jogador seja dono do token; os usos limitados (`uses`), vazios;
 * - as filas de combate são filtradas pela detecção de cada jogador;
 * - a iniciativa de tokens que não são personagens só chega ao mestre e aos
 *   donos do token: a ordem do combate é de todos, o valor não;
 * - em `maps[id].fog.explored`, cada jogador só recebe a própria entrada;
 * - tokens ocultos pelo mestre (`hidden: true`) nunca chegam a jogadores, nem
 *   na ordem do combate, nem nas entradas do log (nota 0071);
 * - tokens que o jogador não controla só chegam quando percebidos pelo jogador
 *   (fora da névoa manual e, com névoa automática ativa, respeitando alcance da ficha,
 *   luz efetiva, sentidos como Darkvision/Blindsight/Tremorsense/Truesight e oclusão).
 */

export interface Viewer {
  playerId: string;
  role: Role;
}

const FALLBACK_VISION = createSessionVisionResolver({
  characterSheet: () => undefined,
  creature: () => undefined,
});

interface MapVisionContext {
  /** Tudo de que a detecção neste mapa depende: enquanto for igual, o contexto vale. */
  readonly map: GameMap;
  readonly tokens: readonly Token[];
  readonly characters: SessionState['characters'];
  readonly content: SessionState['content'];
  readonly compendiumPackages: SessionState['compendiumPackages'];
  readonly scene: Scene3dVisionData | undefined;

  readonly lightGrid?: MapLightGrid;
  readonly manualFogBits: Uint8Array;
  readonly profiles: Map<string, VisionProfile>;
  readonly targets: Map<string, TargetVisionActor>;
  readonly observerIdsByPlayer: Map<string, ReadonlySet<string>>;
  /** Por jogador e token; as prévias por um só observador não entram. */
  readonly detectionsByPlayer: Map<string, Map<string, TargetDetectionResult>>;
}

/** Os campos de uma entrada do log que citam tokens, sejam quais forem os tipos. */
interface EntryRefs {
  id: string;
  tokenId?: string | undefined;
  targetTokenId?: string | undefined;
  target?: unknown;
  attackerName?: string | undefined;
  casterName?: string | undefined;
  actorName?: string | undefined;
  sourceName?: string | undefined;
  results?: readonly { tokenId?: string | undefined; targetTokenId?: string }[] | undefined;
}

const ACTOR_FIELDS = ['attackerName', 'casterName', 'actorName', 'sourceName'] as const;
const UNKNOWN_ACTOR = 'Desconhecido';

function targetIds(refs: Omit<EntryRefs, 'id'>): string[] {
  const target = refs.target;
  const nested = typeof target === 'object' && target !== null && 'tokenId' in target && typeof target.tokenId === 'string' ? [target.tokenId] : [];
  return [refs.tokenId, refs.targetTokenId, ...nested].filter((id) => id !== undefined);
}

/**
 * Marca as entradas novas do log que citam um token oculto (nota 0071). Vale o
 * momento em que aconteceram: revelar depois não expõe o que já passou, e
 * esconder depois não apaga o que já foi visto. Tokens de personagem ficam de
 * fora: os personagens são vistos por todos.
 */
export function concealEntries(ops: readonly PatchOp[], tokens: SessionState['tokens']): PatchOp[] {
  const hidden = Object.values(tokens).filter((t) => t.hidden && t.characterId === null);
  if (hidden.length === 0) return [...ops];
  return ops.map((op): PatchOp => {
    if (op.op !== 'add' || !op.path.startsWith('/chat/')) return op;
    const parsed = ChatEntrySchema.safeParse(op.value);
    if (!parsed.success) return op;
    const refs: EntryRefs = parsed.data;
    const ids = new Set([...targetIds(refs), ...(refs.results ?? []).flatMap(targetIds)]);
    // Quem age só vem pelo nome: na dúvida (um token visível de mesmo nome), esconde.
    const actors = new Set(ACTOR_FIELDS.map((f) => refs[f]));
    const concealed = hidden.filter((t) => ids.has(t.id) || actors.has(t.name)).map((t) => ({ tokenId: t.id, name: t.name }));
    return concealed.length > 0 ? { ...op, value: { ...parsed.data, concealed } } : op;
  });
}

/** A entrada sem os tokens ocultos: some se o alvo é um deles; quem age fica "Desconhecido". */
function withoutConcealed(entry: ChatEntry): ChatEntry {
  const { concealed, ...rest } = entry;
  if (!concealed) return entry;
  const ids = new Set(concealed.map((c) => c.tokenId));
  const names = new Set(concealed.map((c) => c.name));
  const silent: ChatEntry = { kind: 'hidden_roll', id: entry.id, at: entry.at, authorId: entry.authorId, silent: true };
  const refs: EntryRefs = rest;
  if (targetIds(refs).some((id) => ids.has(id))) return silent;
  const results = refs.results?.filter((r) => !targetIds(r).some((id) => ids.has(id)));
  if (results?.length === 0) return silent;
  const masked = Object.fromEntries(ACTOR_FIELDS.flatMap((f) => (names.has(refs[f] ?? '') ? [[f, UNKNOWN_ACTOR]] : [])));
  const visible = ChatEntrySchema.safeParse({ ...rest, ...masked, ...(results ? { results } : {}) });
  return visible.success ? visible.data : silent;
}

function withoutRecordedDiceTerms<T extends { diceTerms?: unknown }>(group: T): T {
  if (group.diceTerms === undefined) return group;
  const copy = { ...group };
  delete copy.diceTerms;
  return copy;
}

export function redactEntry(
  original: ChatEntry, viewer: Viewer, tokens: SessionState['tokens'],
  seesEnvironmentTarget: (id: string) => boolean = () => false,
  ownsCharacter: (id: string) => boolean = () => false,
  sourceById?: (id: string) => ChatEntry | undefined,
): ChatEntry {
  let entry = viewer.role === 'gm' ? original : withoutConcealed(original);
  // O que o mestre prepara não chega nem como aviso: a entrada só ocupa o lugar no log.
  if ((entry.kind === 'encounter_generated' || entry.kind === 'treasure_generated') && viewer.role !== 'gm') return { kind: 'hidden_roll', id: entry.id, at: entry.at, authorId: entry.authorId, silent: true };
  if (entry.kind === 'roll' && entry.tableOutcome && viewer.role !== 'gm') {
    entry = { ...entry };
    delete entry.tableOutcome;
  }
  const seesPreciseTarget = (id: string): boolean => {
    const target = tokens[id];
    return (target !== undefined && (seesTokenHp(target, viewer) || (target.characterId !== null && ownsCharacter(target.characterId))))
      || seesEnvironmentTarget(id);
  };
  const visibleHpCause = (id: string, target: { characterId: string } | { tokenId: string }): boolean => {
    const source = sourceById?.(id);
    if (!source || (source.kind !== 'damage_applied' && source.kind !== 'spell_applied'
      && source.kind !== 'death_save' && source.kind !== 'zero_hp')) return false;
    const shown = redactEntry(source, viewer, tokens, seesEnvironmentTarget, ownsCharacter, sourceById);
    const sameTarget = (tokenId: string): boolean => {
      if ('tokenId' in target) return target.tokenId === tokenId && seesPreciseTarget(tokenId);
      const token = tokens[tokenId];
      return token ? token.characterId === target.characterId && seesPreciseTarget(tokenId) : tokenId === target.characterId;
    };
    if (shown.kind === 'damage_applied') return shown.revealWith !== undefined && sameTarget(shown.targetTokenId);
    if (shown.kind === 'spell_applied') return shown.casterName !== UNKNOWN_ACTOR
      && shown.healing !== undefined && shown.healing.rollUnused !== true && shown.healing.rolls.length > 0
      && shown.results.some(result => sameTarget(result.targetTokenId));
    if (!('characterId' in target)) return false;
    return (shown.kind === 'death_save' && shown.outcome === 'revived' && shown.characterId === target.characterId)
      || (shown.kind === 'zero_hp' && shown.save?.success === true && shown.characterId === target.characterId);
  };
  const visibleConcentrationEnd = (id: string): boolean => {
    const parent = sourceById?.(id);
    if (parent?.kind !== 'concentration' || parent.event !== 'ended' || !parent.revealWith) return false;
    const shown = redactEntry(parent, viewer, tokens, seesEnvironmentTarget, ownsCharacter, sourceById);
    return shown.kind === 'concentration' && shown.revealWith !== undefined;
  };
  if (viewer.role !== 'gm') {
    if (entry.kind === 'dawn') return { ...entry, items: entry.items.map(({ roll, ...item }) =>
      roll && ownsCharacter(item.characterId) ? { ...item, roll } : item) };
    if (entry.kind === 'spell_applied' && entry.results.some(result => result.hpMaxRoll)) {
      entry = { ...entry, results: entry.results.map(({ hpMaxRoll, ...result }) => {
        const token = tokens[result.targetTokenId];
        const ownsTarget = token && (seesTokenHp(token, viewer) || (token.characterId !== null && ownsCharacter(token.characterId)));
        return hpMaxRoll && (ownsTarget || seesEnvironmentTarget(result.targetTokenId)) ? { ...result, hpMaxRoll } : result;
      }) };
    }
    if (entry.kind === 'spell_cast' && entry.slotRefundDie && (!entry.characterId || !ownsCharacter(entry.characterId))) {
      entry = { ...entry };
      delete entry.slotRefundDie;
    }
    if (entry.kind === 'summoned' && entry.randomDraw) {
      const source = entry.entryOf ? sourceById?.(entry.entryOf) : undefined;
      const parentVisible = !entry.entryOf || (source?.kind === 'spell_cast'
        && (!source.tokenId || seesEnvironmentTarget(source.tokenId))
        && redactEntry(source, viewer, tokens, seesEnvironmentTarget, ownsCharacter).kind === 'spell_cast');
      const ids = [entry.randomDraw.sourceTokenId, ...entry.creatures.map(creature => creature.tokenId)];
      if (entry.randomDraw.gmOnly || !parentVisible
        || ids.some(id => !seesEnvironmentTarget(id) || original.concealed?.some(token => token.tokenId === id))) {
        entry = { ...entry };
        delete entry.randomDraw;
      }
    }
    const seesDefenseRoll = seesPreciseTarget;
    if (entry.kind === 'spell_applied' && entry.healing?.diceTerms
      && (entry.casterName === UNKNOWN_ACTOR || entry.results.some(result => !seesDefenseRoll(result.targetTokenId))
        || (original.kind === 'spell_applied' && original.results.length !== entry.results.length))) {
      entry = { ...entry, healing: withoutRecordedDiceTerms(entry.healing) };
    }
    if (entry.kind === 'inspiration_roll' && entry.rollTargetTokenId) {
      const { rollTargetTokenId, ...shown } = entry;
      if (!ownsCharacter(entry.characterId) && !seesDefenseRoll(rollTargetTokenId)) {
        delete shown.recordedDice;
        delete shown.diceTerms;
      }
      entry = shown;
    }
    if (entry.kind === 'npc_d20_roll' && (entry.modifierDice || entry.diceTerms) && !seesDefenseRoll(entry.tokenId)) {
      const npcRoll = withoutRecordedDiceTerms({ ...entry });
      delete npcRoll.modifierDice;
      entry = npcRoll;
    }
    if (entry.kind === 'concentration_save' && (entry.modifierDice || entry.diceTerms)
      && entry.tokenId && !seesDefenseRoll(entry.tokenId)) {
      const concentration = withoutRecordedDiceTerms({ ...entry });
      delete concentration.modifierDice;
      entry = concentration;
    }
    if ((entry.kind === 'npc_d20_roll' || entry.kind === 'attack_roll') && entry.diceFinish) {
      const source = entry.kind === 'npc_d20_roll' ? entry.tokenId : entry.attackerTokenId;
      if (source && (original.concealed?.some(token => token.tokenId === source) || !seesDefenseRoll(source))) {
        entry = { ...entry };
        delete entry.diceFinish;
      }
    }
    // A aparência da arma diria quem atacou.
    if (entry.kind === 'attack_roll' && entry.mapEffect && entry.attackerName === UNKNOWN_ACTOR) {
      entry = { ...entry };
      delete entry.mapEffect;
    }
    if (entry.kind === 'attack_roll' && (entry.modifierDice || entry.diceTerms)) {
      const source = entry.attackerTokenId;
      if ((source && (original.concealed?.some(token => token.tokenId === source) || !seesDefenseRoll(source)))
        || (entry.attackerName === UNKNOWN_ACTOR && original.concealed?.length)) {
        entry = { ...entry };
        delete entry.modifierDice;
        delete entry.diceTerms;
      }
    }
    if ((entry.kind === 'npc_d20_roll' || entry.kind === 'attack_roll') && entry.diceStyles) {
      const source = entry.kind === 'npc_d20_roll' ? entry.tokenId : entry.attackerTokenId;
      if ((source && (!seesEnvironmentTarget(source) || original.concealed?.some(token => token.tokenId === source)))
        || (entry.kind === 'attack_roll' && entry.attackerName === UNKNOWN_ACTOR)) {
        entry = { ...entry };
        delete entry.diceStyles;
      }
    }
    if (entry.kind === 'save_roll' && entry.results.some(result => result.modifierDice || result.diceFinish || result.diceTerms || result.diceStyles)) {
      entry = { ...entry, results: entry.results.map(({ modifierDice, diceFinish, diceTerms, diceStyles, ...result }) =>
        seesDefenseRoll(result.targetTokenId)
          ? { ...result, ...(modifierDice ? { modifierDice } : {}), ...(diceFinish ? { diceFinish } : {}), ...(diceTerms ? { diceTerms } : {}),
            ...(diceStyles && seesEnvironmentTarget(result.targetTokenId) ? { diceStyles } : {}) }
          : result) };
    }
    if (entry.kind === 'attack_roll' && entry.damage) {
      const source = entry.attackerTokenId;
      if ((source && (original.concealed?.some(token => token.tokenId === source) || !seesDefenseRoll(source)))
        || (entry.attackerName === UNKNOWN_ACTOR && original.concealed?.length) || !seesDefenseRoll(entry.targetTokenId)) {
        const { discardedWeaponRoll, ...damage } = entry.damage;
        entry = { ...entry, damage: { ...damage, groups: damage.groups.map(withoutRecordedDiceTerms),
          ...(discardedWeaponRoll ? { discardedWeaponRoll: withoutRecordedDiceTerms(discardedWeaponRoll) } : {}) } };
      }
    }
    if (entry.kind === 'save_roll' && entry.damage && entry.actorName === UNKNOWN_ACTOR) {
      entry = { ...entry, damage: { ...entry.damage, groups: entry.damage.groups.map(withoutRecordedDiceTerms) } };
    }
    if (entry.kind === 'trait_damage' && (entry.group.diceTerms || entry.more?.some(group => group.diceTerms))
      && (entry.sourceName === UNKNOWN_ACTOR || !seesPreciseTarget(entry.sourceTokenId)
        || !entry.results.some(result => seesPreciseTarget(result.targetTokenId)))) {
      entry = { ...entry, group: withoutRecordedDiceTerms(entry.group),
        ...(entry.more ? { more: entry.more.map(withoutRecordedDiceTerms) } : {}) };
    }
    if (entry.kind === 'spell_damage') {
      const casterVisible = entry.casterName !== UNKNOWN_ACTOR;
      entry = { ...entry, results: entry.results.map(result => casterVisible && seesDefenseRoll(result.targetTokenId)
        ? result : { ...result, groups: result.groups.map(withoutRecordedDiceTerms) }) };
    }
    if (entry.kind === 'initiative_roll') {
      entry = { ...entry, results: entry.results.map(result => {
        if (seesDefenseRoll(result.tokenId)) {
          if (!result.diceStyles || seesEnvironmentTarget(result.tokenId)) return result;
          const shown = { ...result };
          delete shown.diceStyles;
          return shown;
        }
        const redacted = withoutRecordedDiceTerms({ ...result });
        delete redacted.diceFinish;
        delete redacted.diceStyles;
        return redacted;
      }) };
    }
    if (entry.kind === 'attack_roll' && (entry.mirrorDice || entry.reflectionDie) && !seesDefenseRoll(entry.targetTokenId)) {
      entry = { ...entry };
      delete entry.mirrorDice;
      delete entry.reflectionDie;
    }
    if (entry.kind === 'attack_roll' && (entry.damage?.penaltyRolls || entry.damage?.discardedWeaponRoll)) {
      const source = entry.attackerTokenId;
      if (!source || original.concealed?.some(token => token.tokenId === source) || !seesDefenseRoll(source)) {
        const damage = { ...entry.damage };
        delete damage.penaltyRolls;
        delete damage.discardedWeaponRoll;
        entry = { ...entry, damage };
      }
    }
    if (entry.kind === 'spell_damage' && entry.results.some(result => result.reflectionDie)) {
      entry = { ...entry, results: entry.results.map(({ reflectionDie, ...result }) =>
        reflectionDie && seesDefenseRoll(result.targetTokenId) ? { ...result, reflectionDie } : result) };
    }
    if (entry.kind === 'spell_cast' && entry.itemChargeRoll) {
      const token = entry.tokenId ? tokens[entry.tokenId] : undefined;
      if (!token || !seesTokenHp(token, viewer)) {
        entry = { ...entry };
        delete entry.itemChargeRoll;
      }
    }
    const seesMonsterRoll = (id: string): boolean => {
      const token = tokens[id];
      return (token !== undefined && seesTokenHp(token, viewer)) || seesEnvironmentTarget(id);
    };
    if (entry.kind === 'turn_trigger' && entry.items.some(item => item.roll) && !seesMonsterRoll(entry.tokenId)) {
      entry = { ...entry, items: entry.items.map(item => {
        const copy = { ...item };
        delete copy.roll;
        return copy;
      }) };
    }
    if (entry.kind === 'monster_action' && entry.scrollRoll) {
      if (!seesMonsterRoll(entry.tokenId)) {
        entry = { ...entry };
        delete entry.scrollRoll;
      }
    }
    if (entry.kind === 'metamagic_roll' && entry.diceTerms && entry.targets.some(target => !seesDefenseRoll(target.tokenId))) {
      entry = withoutRecordedDiceTerms(entry);
    }
    if (entry.kind === 'damage_reaction' && entry.roll?.diceTerms && !seesDefenseRoll(entry.targetTokenId)) {
      entry = { ...entry, roll: withoutRecordedDiceTerms(entry.roll) };
    }
    if (entry.kind === 'roll_reaction' && entry.target && !seesDefenseRoll(entry.target.tokenId)) {
      const reaction = withoutRecordedDiceTerms({ ...entry });
      delete reaction.modifierDice;
      entry = reaction;
    }
    if (entry.kind === 'monster_action' && entry.tempHp?.diceTerms
      && (!seesMonsterRoll(entry.tokenId) || (entry.target !== undefined && !seesPreciseTarget(entry.target.tokenId)))) {
      entry = { ...entry, tempHp: withoutRecordedDiceTerms(entry.tempHp) };
    }
    if (entry.kind === 'monster_action' && entry.healingRoll) {
      const source = entry.tokenId;
      if (original.concealed?.some(token => token.tokenId === source) || !seesMonsterRoll(source)) {
        entry = { ...entry };
        delete entry.healingRoll;
      }
    }
    if (entry.kind === 'affliction' && entry.roll && !ownsCharacter(entry.characterId)) {
      entry = { ...entry };
      delete entry.roll;
    }
  }
  if (viewer.role !== 'gm' && (entry.kind === 'damage_applied' || entry.kind === 'spell_applied') && entry.revealWith) {
    const source = sourceById?.(entry.revealWith);
    const projected = source && source.kind !== 'damage_applied' && source.kind !== 'spell_applied' && source.kind !== 'condition_changed'
      ? redactEntry(source, viewer, tokens, seesEnvironmentTarget, ownsCharacter)
      : undefined;
    const seesTarget = seesPreciseTarget;
    let visibleCause = false;
    if (projected && projected.kind !== 'hidden_roll') {
      const refs: EntryRefs = projected;
      const pinnedTargets = [...targetIds(refs), ...(refs.results ?? []).flatMap(targetIds)];
      const visibleActor = ACTOR_FIELDS.every(field => refs[field] !== UNKNOWN_ACTOR)
        && (projected.kind !== 'attack_roll' || !projected.attackerTokenId || seesTarget(projected.attackerTokenId));
      if (entry.kind === 'damage_applied') {
        visibleCause = visibleActor && pinnedTargets.includes(entry.targetTokenId) && seesTarget(entry.targetTokenId);
      } else if (projected.kind === 'attack_roll') {
        visibleCause = visibleActor && seesTarget(projected.targetTokenId)
          && entry.casterName !== UNKNOWN_ACTOR
          && projected.spellOf?.entryId === entry.spellOf.entryId && projected.spellOf.part === entry.spellOf.part
          && entry.results.every(result => seesTarget(result.targetTokenId));
      }
    }
    if (!visibleCause) {
      entry = { ...entry };
      delete entry.revealWith;
    }
  }
  if (viewer.role !== 'gm' && entry.kind === 'concentration' && entry.revealWith !== undefined) {
    const { tokenId, characterId, revealWith } = entry;
    const source = sourceById?.(revealWith);
    const projected = source?.kind === 'concentration_save' || source?.kind === 'inspiration_roll' || source?.kind === 'save_roll'
      ? redactEntry(source, viewer, tokens, seesEnvironmentTarget, ownsCharacter)
      : undefined;
    const sameTarget = (id: string): boolean => tokenId === id || (characterId !== undefined && tokens[id]?.characterId === characterId);
    const matches = projected?.kind === 'concentration_save'
      ? (tokenId !== undefined ? projected.tokenId === tokenId : characterId !== undefined && projected.characterId === characterId)
      : projected?.kind === 'inspiration_roll'
        ? characterId !== undefined && projected.characterId === characterId
        : projected?.kind === 'save_roll' && projected.actorName !== UNKNOWN_ACTOR
          && projected.results.some(result => sameTarget(result.targetTokenId) && seesPreciseTarget(result.targetTokenId));
    const holder = tokenId !== undefined ? { tokenId } : characterId !== undefined ? { characterId } : undefined;
    if ((!matches && (!holder || !visibleHpCause(revealWith, holder))) || (tokenId !== undefined && !seesPreciseTarget(tokenId))) {
      entry = { ...entry };
      delete entry.revealWith;
    }
  }
  if (viewer.role !== 'gm' && entry.kind === 'spell_effect_ended' && entry.revealWith !== undefined
    && ((entry.tokenId !== undefined && !seesPreciseTarget(entry.tokenId)) || !visibleConcentrationEnd(entry.revealWith))) {
    entry = { ...entry };
    delete entry.revealWith;
  }
  if (viewer.role !== 'gm' && entry.kind === 'death_state' && entry.revealWith !== undefined
    && !visibleHpCause(entry.revealWith, { characterId: entry.characterId })) {
    entry = { ...entry };
    delete entry.revealWith;
  }
  if (viewer.role !== 'gm' && entry.kind === 'condition_changed' && entry.revealWith !== undefined) {
    // A condition can be public while the attack or one target's save is hidden.
    const { revealWith, target } = entry;
    const source = sourceById?.(revealWith);
    const projected = source?.kind === 'attack_roll' || source?.kind === 'save_roll'
      ? redactEntry(source, viewer, tokens, seesEnvironmentTarget, ownsCharacter)
      : undefined;
    const sameTarget = (id: string): boolean =>
      'tokenId' in target ? target.tokenId === id : tokens[id]?.characterId === target.characterId;
    const linkedConcentration = entry.change.kind === 'removed'
      && ('characterId' in target || seesPreciseTarget(target.tokenId))
      && visibleConcentrationEnd(revealWith);
    const visibleCause = linkedConcentration || visibleHpCause(revealWith, target) || (projected?.kind === 'attack_roll'
      ? projected.attackerName !== UNKNOWN_ACTOR && sameTarget(projected.targetTokenId)
      : projected?.kind === 'save_roll' && projected.actorName !== UNKNOWN_ACTOR
        && projected.results.some(result => sameTarget(result.targetTokenId)));
    if (!visibleCause) {
      entry = { ...entry };
      delete entry.revealWith;
    }
  }
  if (viewer.role !== 'gm' && (entry.kind === 'trap_triggered' || entry.kind === 'hazard_applied')) {
    const hiddenTrap = entry.kind === 'trap_triggered' && entry.hidden;
    const { setupRoll, ...publicEntry } = entry;
    const result = {
      ...publicEntry,
      results: entry.results.map(({ damageRoll, checkRoll, ...rest }) =>
        !hiddenTrap && (damageRoll || checkRoll) && seesEnvironmentTarget(rest.targetTokenId)
          ? { ...rest, ...(damageRoll ? { damageRoll } : {}), ...(checkRoll ? { checkRoll } : {}) } : rest
      ),
    };
    if (setupRoll && !hiddenTrap && (setupRoll.targetTokenIds?.every(seesEnvironmentTarget) ?? true)
      && !original.concealed?.length) {
      return { ...result, setupRoll: { rolls: setupRoll.rolls, total: setupRoll.total } };
    }
    return result;
  }
  if (viewer.role !== 'gm' && entry.kind === 'damage_applied' && entry.damageSource) {
    entry = { ...entry };
    delete entry.damageSource;
  }
  if (viewer.role !== 'gm' && entry.kind === 'save_roll' && entry.failure?.item?.origin) {
    const item = { ...entry.failure.item };
    delete item.origin;
    entry = { ...entry, failure: { ...entry.failure, item } };
  }
  if (viewer.role !== 'gm' && entry.kind === 'save_roll' && entry.failure?.spell?.zone) {
    const spell = { ...entry.failure.spell };
    delete spell.zone;
    entry = { ...entry, failure: { ...entry.failure, spell } };
  }
  if (entry.kind === 'initiative_roll') {
    if (viewer.role === 'gm') return entry;
    return { ...entry, results: entry.results.filter((r) => seesInitiative(tokens[r.tokenId], viewer)) };
  }
  if (entry.kind === 'npc_hit_die' || entry.kind === 'recharge_roll' || (entry.kind === 'monster_action' && entry.privateInventory)) {
    const token = tokens[entry.tokenId];
    if (viewer.role === 'gm' || (token && seesTokenHp(token, viewer))) return entry;
    return { kind: 'hidden_roll', id: entry.id, at: entry.at, authorId: entry.authorId };
  }
  const secret =
    entry.kind === 'roll' ||
    entry.kind === 'd20_roll' ||
    entry.kind === 'npc_d20_roll' ||
    entry.kind === 'damage_roll' ||
    entry.kind === 'attack_roll' ||
    entry.kind === 'save_roll' ||
    entry.kind === 'mastery_damage' ||
    entry.kind === 'trait_damage' ||
    entry.kind === 'inspiration_roll' ||
    entry.kind === 'roll_reaction' ||
    entry.kind === 'metamagic_roll' ||
    entry.kind === 'monster_reaction'
      ? entry.visibility === 'gm'
      : false;
  if (viewer.role === 'gm' || !secret || entry.authorId === viewer.playerId) return entry;
  return { kind: 'hidden_roll', id: entry.id, at: entry.at, authorId: entry.authorId };
}

/** O jogador vê os PV deste token (mestre, dono do token; tokens de personagem não têm PV próprios). */
export function seesTokenHp(token: Pick<Token, 'ownerIds' | 'readerIds'>, viewer: Viewer): boolean {
  return viewer.role === 'gm' || canReadNpc(token, viewer.playerId);
}

/** O jogador vê o valor da iniciativa deste token: personagens, e os tokens em que vê os PV. Token que saiu do mapa: não. */
export function seesInitiative(token: Pick<Token, 'ownerIds' | 'characterId'> | undefined, viewer: Viewer): boolean {
  if (viewer.role === 'gm') return true;
  return token !== undefined && (token.characterId !== null || seesTokenHp(token, viewer));
}

function redactCombat(
  combat: Combat | null,
  viewer: Viewer,
  tokens: SessionState['tokens'],
  isPreciseVisible?: (tokenId: string) => boolean,
): Combat | null {
  if (!combat || viewer.role === 'gm') return combat;
  const concealed = new Set(combat.combatants.filter(c => c.hidden).map(c => c.tokenId));
  const isHidden = (id: string): boolean => {
    if (concealed.has(id)) return true;
    const token = tokens[id];
    if (token?.hidden === true) return true;
    // Combat Tracker `vision-5e`: só exibe combatentes com detecção PRECISE (combat-tracker.mjs).
    if (isPreciseVisible && token && !isPreciseVisible(id)) return true;
    return false;
  };
  if (combat.options?.hideFirst && combat.round === 1) {
    for (const [index, c] of combat.combatants.entries()) {
      const token = tokens[c.tokenId];
      const visible = c.revealed || (!combat.preparing && index === combat.turn);
      if ((c.placeholder || (token && !token.characterId && !token.ownerIds.length)) && !visible) concealed.add(c.tokenId);
    }
  }
  const visible = combat.combatants.filter((c) => !isHidden(c.tokenId));
  if (visible.length === 0) return null;
  const current = combat.combatants[combat.turn]?.tokenId;
  const turn = visible.findIndex((c) => c.tokenId === current);
  // O que cada um já usou no turno é conta do Host (e cita o token da vez, que pode ser oculto).
  const shown = { ...combat };
  delete shown.usedRiders;
  delete shown.zoneSaves;
  if (combat.options?.shareParty) shown.options = { shareParty: true };
  else delete shown.options;
  if (shown.ping && !visible.some(c => c.tokenId === shown.ping?.tokenId)) delete shown.ping;
  if (shown.events) shown.events = shown.events.filter(event => !event.hidden);
  return {
    ...shown,
    turn: Math.max(0, turn),
    ...(turn < 0 ? { hiddenTurn: true } : {}),
    effects: combat.effects.filter((e) => !isHidden(e.sourceTokenId) && !isHidden(e.targetTokenId)),
    combatants: visible.map(c => {
      const copy = { ...c };
      delete copy.surprised;
      delete copy.placeholder;
      if (copy.follows && isHidden(copy.follows)) delete copy.follows;
      if ((!c.event || c.placeholder) && !combat.options?.shareInitiative && !seesInitiative(tokens[c.tokenId], viewer)) {
        copy.initiative = null;
        copy.modifier = null;
      }
      return copy;
    }),
  };
}

function redactToken(token: Token, viewer: Viewer, detection?: TargetDetectionResult): Token {
  // Nem o dono do PdM pode consultar a lealdade: é uma nota do mestre.
  if (viewer.role !== 'gm' && token.npcLoyalty !== undefined) {
    token = { ...token };
    delete token.npcLoyalty;
  }
  if (!seesTokenHp(token, viewer) || (viewer.role !== 'gm' && detection?.level === DETECTION_LEVELS.IMPRECISE)) {
    token = { ...token };
    delete token.folder;
    delete token.readerIds;
    delete token.npcHitDiceSpent;
    delete token.npcPortrait;
    if (token.npcJournal !== undefined) token.npcJournal = token.npcJournal.filter(entry => entry.visibility === 'shared');
    delete token.npcBiography;
    delete token.npcDeathSaves;
    delete token.npcInventory;
  }
  if (viewer.role !== 'gm' && detection && detection.level === DETECTION_LEVELS.IMPRECISE) {
    token = { ...token };
    delete token.look;
    delete token.miniature;
    delete token.diceFinish;
    delete token.diceStyles;
    delete token.npcPublicBiography;
    delete token.npcJournal;
    return {
      ...token,
      name: UNKNOWN_ACTOR,
      image: null,
      monsterId: null,
      characterId: null,
      hp: null,
      uses: NO_MONSTER_USES,
      conditions: { active: [], exhaustion: 0 },
      spellEffects: [],
      concentration: null,
      detectionLevel: 'imprecise',
      ...(detection.filters.length > 0 ? { detectionFilters: [...detection.filters] } : {}),
    };
  }
  const base = seesTokenHp(token, viewer) ? token : { ...token, hp: null, uses: NO_MONSTER_USES };
  if (viewer.role !== 'gm' && detection && detection.filters.length > 0) {
    return {
      ...base,
      detectionLevel: 'precise',
      detectionFilters: [...detection.filters],
    };
  }
  return base;
}

function redactExplored(explored: MapFog['explored'], playerId: string): MapFog['explored'] {
  const own = explored[playerId];
  return own !== undefined ? { [playerId]: own } : {};
}

function redactFog(fog: MapFog, playerId: string): MapFog {
  return { ...fog, explored: redactExplored(fog.explored, playerId) };
}

/** Remove metadados de uma fonte cujo portador ou conjurador não pode ser identificado. */
function anonymousLight(light: GameMap['lights'][number]): GameMap['lights'][number] {
  const anonymous = { ...light };
  delete anonymous.spell;
  delete anonymous.itemInstanceId;
  return {
    ...anonymous,
    name: light.kind === 'darkness' ? 'Escuridão' : 'Luz',
    ownerId: null,
  };
}

/** Preserva a iluminação sem revelar o portador ou conjurador que o jogador não detecta precisamente. */
function visibleLights(
  map: GameMap,
  state: SessionState,
  viewer: Viewer,
  isPrecise: (tokenId: string) => boolean,
): GameMap['lights'] {
  const { tokens, characters } = state;
  let sources: Map<string, ReturnType<typeof resolveActiveLightSources>[number]> | undefined;
  let preciseCharacters: Set<string> | undefined;
  const canIdentifyCharacter = (characterId: string): boolean => {
    // O jogador conhece as próprias magias, inclusive quando seu personagem não tem token.
    const character = characters[characterId];
    if (!character) return false;
    if (canUseSheet(character, viewer.playerId)) return true;
    // Um token visível em outro mapa não identifica o conjurador neste mapa.
    preciseCharacters ??= new Set(Object.values(tokens).flatMap((token) =>
      token.mapId === map.id && token.characterId && isPrecise(token.id) ? [token.characterId] : [],
    ));
    return preciseCharacters.has(characterId);
  };
  return map.lights.flatMap((light): GameMap['lights'] => {
    // O conjurador pode ser diferente do portador (ou a fonte pode estar fixa no mapa).
    const spell = light.spell;
    const concealedCaster = spell !== undefined && ('tokenId' in spell
      ? !isPrecise(spell.tokenId)
      : !canIdentifyCharacter(spell.characterId));
    const projected = concealedCaster ? anonymousLight(light) : light;
    if (light.attach.kind !== 'token') return [projected];
    const holder = tokens[light.attach.tokenId];
    // Tokens ocultos pelo mestre continuam sem fontes no estado do jogador.
    if (!holder || holder.hidden || holder.mapId !== map.id) return [];
    if (isPrecise(holder.id)) return [projected];

    // Usa a mesma posição/atividade que o solver 2D/3D, inclusive para tokens etéreos.
    sources ??= new Map(resolveActiveLightSources(map, Object.values(tokens)).map((source) => [source.id, source]));
    const source = sources.get(light.id);
    if (!source) return [];

    const anonymous = anonymousLight(light);
    if (anonymous.offset) anonymous.offset = { x: 0, y: 0, elevationFeet: anonymous.offset.elevationFeet };
    return [{
      ...anonymous,
      attach: { kind: 'point', x: source.x, y: source.y },
    }];
  });
}

/** Portas secretas fechadas aparecem como paredes comuns para jogadores (não revelam ícone nem tipo). */
function redactWalls(walls: readonly WallSegment[]): WallSegment[] {
  return walls.map((w) => (w.kind === 'secret_door' && !w.open ? { ...w, kind: 'wall', open: false, locked: false } : w));
}

function redactMap(
  map: GameMap,
  viewer: Viewer,
  state: SessionState,
  isPrecise: (tokenId: string) => boolean,
): GameMap {
  if (viewer.role === 'gm') return map;
  return {
    ...map,
    fog: redactFog(map.fog, viewer.playerId),
    walls: redactWalls(map.walls),
    lights: visibleLights(map, state, viewer, isPrecise),
    // As armadilhas escondidas são só do mestre (nota 0128).
    traps: [],
    pins: map.pins.filter(pin => pin.revealed),
  };
}

/**
 * Contextos de visão já calculados, por resolvedor e por estado: o estado é
 * imutável (cada patch gera outro), então todos os jogadores de um patch usam
 * os mesmos (revisão de 28/11/2026). Entre estados, o contexto de um mapa é
 * reaproveitado enquanto nada do que ele usa mudar (nota 0265).
 */
interface VisionCaches {
  readonly byState: WeakMap<SessionState, Map<string, MapVisionContext>>;
  latest: Map<string, MapVisionContext>;
}

const visionCaches = new WeakMap<SessionVisionResolver, VisionCaches>();

/** Contexto de visão de cada mapa; a grade de luz só existe com névoa automática ativa. */
function visionCacheFor(state: SessionState, vision: SessionVisionResolver): Map<string, MapVisionContext> {
  let caches = visionCaches.get(vision);
  if (!caches) {
    caches = { byState: new WeakMap(), latest: new Map() };
    visionCaches.set(vision, caches);
  }
  const known = caches.byState.get(state);
  if (known) return known;
  const cache = computeVisionCache(state, vision, caches.latest);
  caches.byState.set(state, cache);
  caches.latest = cache;
  return cache;
}

const sameTokens = (a: readonly Token[], b: readonly Token[]): boolean =>
  a.length === b.length && a.every((token, i) => token === b[i]);

function computeVisionCache(
  state: SessionState,
  vision: SessionVisionResolver,
  previous: ReadonlyMap<string, MapVisionContext>,
): Map<string, MapVisionContext> {
  const tokensByMap = new Map<string, Token[]>();
  for (const token of Object.values(state.tokens)) {
    const list = tokensByMap.get(token.mapId);
    if (list) list.push(token);
    else tokensByMap.set(token.mapId, [token]);
  }
  const cache = new Map<string, MapVisionContext>();
  for (const map of Object.values(state.maps)) {
    const tokens = tokensByMap.get(map.id) ?? [];
    // Consultada sempre: a cena de um asset que ainda não chegou pode aparecer depois.
    const scene = map.fog.autoEnabled ? vision.sceneFor(map) : undefined;
    const old = previous.get(map.id);
    if (old?.map === map && old.scene === scene && old.characters === state.characters &&
        old.content === state.content && old.compendiumPackages === state.compendiumPackages && sameTokens(old.tokens, tokens)) {
      cache.set(map.id, old);
      continue;
    }
    cache.set(map.id, {
      map,
      tokens,
      characters: state.characters,
      content: state.content,
      compendiumPackages: state.compendiumPackages,
      scene,
      manualFogBits: decodeFogBits(map.fog.manual, map.width, map.height),
      ...(scene ? {
        lightGrid: computeMapLightGrid(map, tokens, { heightfield: scene.heightfield, bakedPropLights: scene.bakedPropLights }),
      } : {}),
      profiles: new Map(),
      targets: new Map(),
      observerIdsByPlayer: new Map(),
      detectionsByPlayer: new Map(),
    });
  }
  return cache;
}

const GM_PRECISE_RESULT: TargetDetectionResult = {
  visible: true,
  level: DETECTION_LEVELS.PRECISE,
  filters: [],
  matchedModes: [],
};

const HIDDEN_RESULT: TargetDetectionResult = {
  visible: false,
  level: DETECTION_LEVELS.NONE,
  filters: [],
  matchedModes: [],
};

function tokenDetectionInState(
  state: SessionState,
  allTokens: readonly Token[],
  token: Token | undefined,
  viewer: Viewer,
  visionCache: Map<string, MapVisionContext>,
  vision: SessionVisionResolver,
  previewObserverId?: string,
): TargetDetectionResult {
  if (!token) return HIDDEN_RESULT;
  if (viewer.role === 'gm') return GM_PRECISE_RESULT;
  if (token.hidden && token.id !== previewObserverId) return HIDDEN_RESULT;
  const map = state.maps[token.mapId];
  const ctx = map ? visionCache.get(map.id) : undefined;
  if (!ctx || previewObserverId !== undefined) return detectToken(state, allTokens, token, viewer, map, ctx, vision, previewObserverId);

  let detections = ctx.detectionsByPlayer.get(viewer.playerId);
  if (!detections) {
    detections = new Map();
    ctx.detectionsByPlayer.set(viewer.playerId, detections);
  }
  let detection = detections.get(token.id);
  if (!detection) {
    detection = detectToken(state, allTokens, token, viewer, map, ctx, vision);
    detections.set(token.id, detection);
  }
  return detection;
}

function detectToken(
  state: SessionState,
  allTokens: readonly Token[],
  token: Token,
  viewer: Viewer,
  map: GameMap | undefined,
  ctx: MapVisionContext | undefined,
  vision: SessionVisionResolver,
  previewObserverId?: string,
): TargetDetectionResult {
  let observerIds: ReadonlySet<string> | undefined;
  if (previewObserverId !== undefined) {
    observerIds = new Set([previewObserverId]);
  } else if (map) {
    if (ctx) {
      observerIds = ctx.observerIdsByPlayer.get(viewer.playerId);
      if (!observerIds) {
        observerIds = vision.observerIdsFor(state, map, allTokens, viewer.playerId);
        ctx.observerIdsByPlayer.set(viewer.playerId, observerIds);
      }
    } else {
      observerIds = vision.observerIdsFor(state, map, allTokens, viewer.playerId);
    }
  }

  return evaluateTokenDetectionByPlayer(
    map,
    allTokens,
    token,
    (t) => {
      if (!map) return DEFAULT_VISION_PROFILE;
      const fullToken = state.tokens[t.id] ?? (t as Token);
      if (ctx) {
        let cached = ctx.profiles.get(fullToken.id);
        if (!cached) {
          cached = vision.profileFor(state, fullToken, map);
          ctx.profiles.set(fullToken.id, cached);
        }
        return cached;
      }
      return vision.profileFor(state, fullToken, map);
    },
    (t) => observerIds?.has(t.id) ?? false,
    (t) => {
      const fullToken = state.tokens[t.id] ?? (t as Token);
      if (!map) return { id: fullToken.id, statuses: new Set() };
      if (ctx) {
        let cached = ctx.targets.get(fullToken.id);
        if (!cached) {
          cached = vision.targetActorFor(state, fullToken, map);
          ctx.targets.set(fullToken.id, cached);
        }
        return cached;
      }
      return vision.targetActorFor(state, fullToken, map);
    },
    ctx
      ? {
          ...(ctx.lightGrid ? { lightGrid: ctx.lightGrid } : {}),
          manualFogBits: ctx.manualFogBits,
          heightfield: ctx.scene?.heightfield ?? null,
        }
      : undefined,
  );
}

/** Projeta o mapa ativo com a mesma detecção/redação enviada aos jogadores.
 * Prioriza o dono da ficha e depois o primeiro jogador associado.
 * NPCs sem dono mantêm a prévia individual.
 */
export function previewMapForToken(state: SessionState, tokenId: string, vision: SessionVisionResolver) {
  const observer = state.tokens[tokenId];
  const map = observer && state.maps[observer.mapId];
  if (!observer || !map || map.id !== state.activeMapId) return null;
  const characterOwner = observer.characterId === null ? undefined : state.characters[observer.characterId]?.ownerId;
  const playerId = [characterOwner, ...observer.ownerIds].find((id) => id !== undefined && state.players[id]?.role === 'player') ?? null;
  const viewer: Viewer = { role: 'player', playerId: playerId ?? observer.id };
  const allTokens = Object.values(state.tokens);
  const cache = visionCacheFor(state, vision);
  const detections = new Map<string, TargetDetectionResult>();
  const tokens: Token[] = [];
  for (const token of allTokens) {
    if (token.mapId !== map.id) continue;
    const detection = tokenDetectionInState(state, allTokens, token, viewer, cache, vision, playerId === null ? observer.id : undefined);
    detections.set(token.id, detection);
    if (detection.visible) tokens.push(redactToken(token, viewer, detection));
  }
  const projectedMap = redactMap(map, viewer, state, (id) => detections.get(id)?.level === DETECTION_LEVELS.PRECISE);
  // A prévia individual usa as mesmas chaves de memória registradas em fog.ts.
  // Um NPC atribuído ao GM não possui playerId de jogador, mas sua memória
  // ainda fica sob ownerIds (não sob o ID do token).
  if (playerId === null) {
    const keys = new Set(observer.ownerIds);
    if (characterOwner) keys.add(characterOwner);
    if (keys.size === 0) keys.add(observer.id);
    projectedMap.fog = {
      ...projectedMap.fog,
      explored: Object.fromEntries([...keys].flatMap((key) => {
        const bits = map.fog.explored[key];
        return bits === undefined ? [] : [[key, bits]];
      })),
    };
  }
  return { playerId, map: projectedMap, tokens };
}

/** For a sight-dependent reaction, use only the reacting creature's observer.
 * Manual fog is a GM-adjudicated visibility mode; automatic fog requires
 * precise sight, not hearing, tremorsense or magical detection alone. */
export function reactionSourceVisible(state: SessionState, observer: Token, source: Token, vision: SessionVisionResolver): boolean {
  if (observer.mapId !== source.mapId || source.hidden) return false;
  const map = state.maps[observer.mapId];
  if (!map) return false;
  const detection = tokenDetectionInState(state, Object.values(state.tokens), source,
    { role: 'player', playerId: observer.id }, visionCacheFor(state, vision), vision, observer.id);
  if (detection.level !== DETECTION_LEVELS.PRECISE) return false;
  if (!map.fog.autoEnabled) {
    const profile = vision.profileFor(state, observer, map);
    return !profile.blinded; // GM handles exceptional senses/obstructions in manual mode.
  }
  const sightModes = new Set(['lightPerception', 'basicSight', 'devilsSight', 'seeAll', 'blindsight', 'seeInvisibility', 'witchSight', 'thermalVision', 'etherealSight']);
  return detection.matchedModes.some(mode => sightModes.has(mode));
}

/** A mesma detecção usada nos snapshots e patches, para validar a mira no Host. */
export function targetVisibilityFor(state: SessionState, viewer: Viewer, vision: SessionVisionResolver): (tokenId: string) => boolean {
  const allTokens = Object.values(state.tokens);
  return (tokenId) => {
    const token = state.tokens[tokenId];
    if (!token) return false;
    if (viewer.role === 'gm') return true;
    return tokenDetectionInState(state, allTokens, token, viewer, visionCacheFor(state, vision), vision).visible;
  };
}

/** Limpa alvos que deixaram de ser percebidos pelo jogador que os marcou. */
export function invalidTargetOps(state: SessionState, vision: SessionVisionResolver): PatchOp[] {
  const ops: PatchOp[] = [];
  for (const [playerId, ids] of Object.entries(state.targets)) {
    const role = state.players[playerId]?.role ?? 'player';
    const isVisible = targetVisibilityFor(state, { playerId, role }, vision);
    const kept = ids.filter(isVisible);
    if (kept.length === ids.length) continue;
    const path = toPointer('targets', playerId);
    ops.push(kept.length === 0 ? { op: 'remove', path } : { op: 'replace', path, value: kept });
  }
  return ops;
}

function detectionSignature(det: TargetDetectionResult): string {
  return `${det.level}:${det.filters.join(',')}`;
}

/** O estado que esse cliente pode ver. */
function redactCharacterNotes(character: SessionCharacter, viewer: Viewer): SessionCharacter {
  if (viewer.role === 'gm' || canReadSheet(character, viewer.playerId)) return character;
  // Preserve a identidade e os indicadores de combate públicos, sem a construção e o inventário.
  const publicCharacter: SessionCharacter = {
    id: character.id, ownerId: character.ownerId, name: character.name, portrait: character.portrait,
    baseScores: null, rolledScores: null, steps: [], adjustments: [], inventory: EMPTY_INVENTORY,
    hp: { damage: 0, temp: 0 }, conditions: character.conditions, deathSaves: character.deathSaves,
    concentration: character.concentration, form: character.form, crafting: [], hitDiceSpent: {},
    spellSlotsSpent: NO_SPELL_SLOTS_SPENT, resourcesSpent: {}, heroicInspiration: false, inspiration: null, marks: {},
  };
  if (character.journal !== undefined) publicCharacter.journal = character.journal.filter((entry) => entry.visibility === 'shared');
  return publicCharacter;
}

/** Compara as listas autorizadas, sem transmitir os índices privados do Host. */
function journalOps(
  characterId: string,
  before: SessionCharacter['journal'],
  after: SessionCharacter['journal'],
): PatchOp[] {
  const path = toPointer('characters', characterId, 'journal');
  if (after === undefined) return before === undefined ? [] : [{ op: 'remove', path }];
  if (before === undefined) return [{ op: 'add', path, value: after }];

  const ops: PatchOp[] = [];
  const entries = [...before];
  const ids = new Set(after.map(entry => entry.id));
  for (let i = entries.length - 1; i >= 0; i--) {
    const entry = entries[i];
    if (entry && !ids.has(entry.id)) {
      ops.push({ op: 'remove', path: toPointer('characters', characterId, 'journal', i) });
      entries.splice(i, 1);
    }
  }
  for (const [i, entry] of after.entries()) {
    const entryPath = toPointer('characters', characterId, 'journal', i);
    const current = entries[i];
    if (current?.id !== entry.id) {
      const oldIndex = entries.findIndex(item => item.id === entry.id);
      if (oldIndex !== -1) {
        ops.push({ op: 'remove', path: toPointer('characters', characterId, 'journal', oldIndex) });
        entries.splice(oldIndex, 1);
      }
      ops.push({ op: 'add', path: entryPath, value: entry });
      entries.splice(i, 0, entry);
    } else if (current !== entry && (
      current.revision !== entry.revision || current.updatedAt !== entry.updatedAt ||
      current.title !== entry.title || current.content !== entry.content || current.visibility !== entry.visibility
    )) {
      ops.push({ op: 'replace', path: entryPath, value: entry });
      entries[i] = entry;
    }
  }
  return ops;
}

/** A lista filtrada também remove relações com facções que o jogador não conhece. */
export function visibleFactions(state: SessionState, viewer: Viewer): NonNullable<SessionState['factions']> {
  const factions = state.factions ?? {};
  if (viewer.role === 'gm') return factions;
  const owns = (characterId: string) => canUseSheet(state.characters[characterId], viewer.playerId);
  const visible = Object.values(factions).filter((faction) => {
    const visibility = faction.visibility ?? 'public';
    return visibility === 'public' || (visibility === 'members' && faction.members.some((member) => owns(member.characterId)));
  });
  const ids = new Set(visible.map((faction) => faction.id));
  return Object.fromEntries(visible.map((faction) => [faction.id, {
    ...faction,
    members: faction.memberVisibility === 'self' ? faction.members.filter((member) => owns(member.characterId)) : faction.members,
    relationships: Object.fromEntries(Object.entries(faction.relationships).filter(([id]) => ids.has(id))),
  }]));
}

/** Só as entradas publicadas do catálogo de conteúdo; rascunhos são do mestre (nota 0232). */
function knownCreatures(state: SessionState, viewer: Viewer, precise: (id: string) => boolean): Set<string> {
  const known = new Set<string>();
  for (const token of Object.values(state.storedNpcs ?? {})) {
    if (token.monsterId && !token.hidden && canReadNpc(token, viewer.playerId)) known.add(token.monsterId);
  }
  for (const token of Object.values(state.tokens)) {
    if (!canReadNpc(token, viewer.playerId) || !precise(token.id)) continue;
    if (token.monsterId) known.add(token.monsterId);
    if (token.form) known.add(token.form.monsterId);
  }
  for (const character of Object.values(state.characters)) {
    if (character.form && canReadSheet(character, viewer.playerId)) known.add(character.form.monsterId);
  }
  return known;
}

function publishedCatalog(catalog: SessionState['content'], known: Set<string>): SessionState['content'] {
  if (!catalog) return undefined;
  // Um catálogo vazio, e não ausente: os patches seguintes chegam a /content/<id>.
  return Object.fromEntries(Object.entries(catalog).filter(([, record]) => record.status === 'published' && (record.kind !== 'creature' || known.has(record.definition.id))));
}

/** Um patch do catálogo, para um jogador: rascunhos somem e uma publicação chega como entrada nova. */
function contentOps(op: PatchOp, state: SessionState, prevState: SessionState | undefined, known: () => Set<string>): PatchOp[] {
  const [, root, id, ...rest] = op.path.split('/');
  if (root !== 'content') return [];
  if (id === undefined) {
    if (op.op === 'remove') return [op];
    return [{ op: 'add', path: '/content', value: publishedCatalog(state.content, known()) ?? {} }];
  }
  const now = state.content?.[id];
  const before = prevState?.content?.[id];
  // As criaturas também entram e saem por mudança de acesso ou detecção.
  if (now?.kind === 'creature' || before?.kind === 'creature') return [];
  const visibleNow = now?.status === 'published';
  if (rest.length > 0) return visibleNow && before?.status === 'published' ? [op] : visibleNow ? [{ op: 'add', path: `/content/${id}`, value: now }] : [];
  if (visibleNow) return [{ op: 'add', path: `/content/${id}`, value: now }];
  return before?.status === 'published' ? [{ op: 'remove', path: `/content/${id}` }] : [];
}

function visibleStoredNpc(npc: Token | undefined, viewer: Viewer): Token | undefined {
  if (!npc || npc.hidden || !canReadNpc(npc, viewer.playerId)) return undefined;
  return redactToken(npc, viewer);
}

function visibleSheets(state: SessionState, viewer: Viewer) {
  return Object.fromEntries(Object.entries(state.campaignSheets ?? {}).filter(([, sheet]) => canReadSheet(sheet, viewer.playerId)));
}

function ownSheetPreferences(state: SessionState, playerId: string): NonNullable<SessionState['sheetPreferences']> {
  const record = state.sheetPreferences?.[playerId];
  return record ? { [playerId]: record } : {};
}

function redactTemplate(template: AreaTemplate, isVisible: (id: string) => boolean): AreaTemplate {
  const shown = { ...template, targets: template.targets.filter(isVisible) };
  delete shown.spellZone;
  if (shown.lifetime) {
    shown.lifetime = shown.lifetime.remainingSeconds !== undefined ? { remainingSeconds: shown.lifetime.remainingSeconds } : {};
  }
  return shown;
}

/** Older pages and snapshots use the same current, viewer-specific redaction. */
export function projectChatPage(state: SessionState, viewer: Viewer, chat: ChatEntry[], vision: SessionVisionResolver): ChatEntry[] {
  if (viewer.role === 'gm') return chat;
  const cache = visionCacheFor(state, vision);
  const tokens = Object.values(state.tokens);
  const precise = new Map<string, boolean>();
  return chat.map(entry => redactEntry(entry, viewer, state.tokens, id => {
    let visible = precise.get(id);
    if (visible === undefined) {
      visible = tokenDetectionInState(state, tokens, state.tokens[id], viewer, cache, vision).level === DETECTION_LEVELS.PRECISE;
      precise.set(id, visible);
    }
    return visible;
  }, id => canUseSheet(state.characters[id], viewer.playerId), id => state.chat.findLast(source => source.id === id)));
}

export function viewOf(
  state: SessionState,
  viewer: Viewer,
  vision: SessionVisionResolver = FALLBACK_VISION,
  chat: SessionState['chat'] = state.chat,
): SessionState {
  const tray = state.pendingTrayRolls?.map(publicTrayRoll);
  if (viewer.role === 'gm') return { ...state, chat, ...(tray ? { pendingTrayRolls: tray } : {}) };
  const visionCache = visionCacheFor(state, vision);
  const allTokens = Object.values(state.tokens);
  const visibleTokens: SessionState['tokens'] = {};
  const detections = new Map<string, TargetDetectionResult>();
  for (const [id, token] of Object.entries(state.tokens)) {
    const det = tokenDetectionInState(state, allTokens, token, viewer, visionCache, vision);
    detections.set(id, det);
    if (det.visible) {
      visibleTokens[id] = redactToken(token, viewer, det);
    }
  }
  const isPreciseForCombat = (tokenId: string): boolean => {
    const tok = state.tokens[tokenId];
    if (!tok) return false;
    const map = state.maps[tok.mapId];
    if (!map?.fog.autoEnabled) return !tok.hidden;
    return detections.get(tokenId)?.level === DETECTION_LEVELS.PRECISE;
  };
  const publicState = { ...state };
  const prompt = rollPrompt(state, viewer.playerId);
  if (prompt) publicState.rollRequest = prompt; else delete publicState.rollRequest;
  const content = publishedCatalog(state.content, knownCreatures(state, viewer, id => detections.get(id)?.level === DETECTION_LEVELS.PRECISE));
  if (content) publicState.content = content; else delete publicState.content;
  if (state.storedNpcs) publicState.storedNpcs = Object.fromEntries(Object.entries(state.storedNpcs).flatMap(([id, npc]) => {
    const visible = visibleStoredNpc(npc, viewer);
    return visible ? [[id, visible]] : [];
  }));
  if (state.campaignSheets) publicState.campaignSheets = visibleSheets(state, viewer);
  delete publicState.rollTables;
  delete publicState.monsterEnvironments;
  return {
    ...publicState,
    ...(tray ? { pendingTrayRolls: tray } : {}),
    chat: chat.map((e) => redactEntry(e, viewer, state.tokens, id => detections.get(id)?.level === DETECTION_LEVELS.PRECISE,
      id => canUseSheet(state.characters[id], viewer.playerId), id => state.chat.findLast(source => source.id === id))),
    maps: Object.fromEntries(Object.entries(state.maps).map(([id, m]) => [id, redactMap(m, viewer, state, (tokenId) => detections.get(tokenId)?.level === DETECTION_LEVELS.PRECISE)])),
    tokens: visibleTokens,
    characters: Object.fromEntries(Object.entries(state.characters).map(([id, character]) => [id, redactCharacterNotes(character, viewer)])),
    ...(state.factions === undefined ? {} : { factions: visibleFactions(state, viewer) }),
    ...(state.sheetPreferences === undefined ? {} : { sheetPreferences: ownSheetPreferences(state, viewer.playerId) }),
    ...(state.encounters === undefined ? {} : { encounters: {} }),
    ...(state.mapEffects === undefined ? {} : { mapEffects: playerMapEffects(state.mapEffects) }),
    ...combatQueuesFor(state, viewer, (id) => detections.get(id)?.level ?? DETECTION_LEVELS.NONE),
    combat: redactCombat(state.combat, viewer, state.tokens, isPreciseForCombat),
    // Os alvos do gabarito: só os tokens que o jogador vê (nota 0099).
    templates: Object.fromEntries(Object.entries(state.templates).map(([id, t]) => [id, redactTemplate(t, (tokenId) => tokenId in visibleTokens)])),
    // Alvos marcados pelos jogadores: só os tokens visíveis (nota 0122).
    targets: redactTargets(state.targets, (tokenId) => tokenId in visibleTokens),
  };
}

function rollPrompt(state: SessionState, playerId: string): SessionState['rollRequest'] {
  const request = state.rollRequest;
  const recipient = request?.recipients.find(r => r.playerId === playerId && r.status === 'pending');
  return request && recipient ? { ...request, recipients: [recipient] } : undefined;
}

function redactTargets(targets: SessionState['targets'], isVisible: (tokenId: string) => boolean): SessionState['targets'] {
  const out: SessionState['targets'] = {};
  for (const [playerId, ids] of Object.entries(targets)) {
    const kept = ids.filter(isVisible);
    if (kept.length > 0) out[playerId] = kept;
  }
  return out;
}

const TEMPLATE_PATH = /^\/templates\/([^/]+)$/;

const COMBAT_QUEUES = ['pendingAttacks', 'pendingSaves', 'pendingInspirations', 'proposals'] as const;

type CombatQueues = Pick<SessionState, (typeof COMBAT_QUEUES)[number]>;

function combatQueuePath(path: string): (typeof COMBAT_QUEUES)[number] | undefined {
  return COMBAT_QUEUES.find((key) => path === `/${key}` || path.startsWith(`/${key}/`));
}

/** Mesma projeção para snapshots e transições. O mestre nunca passa por este filtro. */
function combatQueuesFor(
  state: SessionState,
  viewer: Viewer,
  detectionLevel: (id: string) => TargetDetectionResult['level'],
): CombatQueues {
  const precise = (id: string): boolean => detectionLevel(id) === DETECTION_LEVELS.PRECISE;
  const visibleRolls = new Map<string, boolean>();
  const seesRoll = (id: string): boolean => {
    const cached = visibleRolls.get(id);
    if (cached !== undefined) return cached;
    // A rolagem original pode ter saído da janela enviada ao jogador.
    const source = state.chat.findLast((e) => e.id === id);
    const visible = source !== undefined && redactEntry(source, viewer, state.tokens).kind !== 'hidden_roll';
    visibleRolls.set(id, visible);
    return visible;
  };
  const pendingAttacks: SessionState['pendingAttacks'] = {};
  for (const [id, original] of Object.entries(state.pendingAttacks)) {
    const roll = { ...original.roll };
    delete roll.modifierDice;
    delete roll.diceTerms;
    const attack = { ...original, roll };
    delete attack.sheetLaunch;
    const detected = detectionLevel(attack.targetTokenId);
    if (detected === DETECTION_LEVELS.PRECISE) {
      pendingAttacks[id] = attack;
    } else if (
      detected === DETECTION_LEVELS.IMPRECISE &&
      (attack.authorId === viewer.playerId || canUseSheet(state.characters[attack.characterId], viewer.playerId))
    ) {
      // O jogador ainda decide a inspiração contra o sinal impreciso que já vê no mapa.
      pendingAttacks[id] = { ...attack, targetName: UNKNOWN_ACTOR, roll: { ...attack.roll, notes: [] } };
    }
  }

  const pendingInspirations: SessionState['pendingInspirations'] = {};
  for (const [id, original] of Object.entries(state.pendingInspirations)) {
    const roll = { ...original.roll };
    delete roll.modifierDice;
    delete roll.diceTerms;
    const pending = { ...original, roll };
    if (pending.wait.kind !== 'save') {
      pendingInspirations[id] = pending;
      continue;
    }
    const { save } = pending.wait;
    if (!precise(save.targetTokenId)) continue;
    const privateSource = !seesRoll(save.entryId) || (save.impose !== undefined && !precise(save.impose.actorTokenId)) ||
      (save.item?.until !== undefined && !precise(save.item.until.tokenId));
    if (privateSource && !canUseSheet(state.characters[pending.characterId], viewer.playerId)) continue;
    // A decisão usa só o UUID pendente. As consequências completas ficam no Host.
    const label = privateSource ? 'Salvaguarda' : pending.label;
    pendingInspirations[id] = {
      ...pending,
      label,
      roll: privateSource ? { ...pending.roll, notes: [] } : pending.roll,
      wait: { kind: 'save', save: { entryId: save.entryId, targetTokenId: save.targetTokenId, targetName: save.targetName, label } },
    };
  }

  const proposals = Object.fromEntries(Object.entries(state.proposals).filter(
    ([, proposal]) => precise(proposal.targetTokenId) && seesRoll(proposal.entryId),
  ));

  return { pendingAttacks, pendingSaves: {}, pendingInspirations, proposals };
}

function combatQueueOps(key: (typeof COMBAT_QUEUES)[number], before: CombatQueues, after: CombatQueues): PatchOp[] {
  const ops: PatchOp[] = [];
  const prev = before[key];
  const next = after[key];
  for (const id of Object.keys(prev)) {
    if (!(id in next)) ops.push({ op: 'remove', path: toPointer(key, id) });
  }
  for (const [id, value] of Object.entries(next)) {
    const old = prev[id];
    if (old === undefined) ops.push({ op: 'add', path: toPointer(key, id), value });
    else if (old !== value && JSON.stringify(old) !== JSON.stringify(value)) ops.push({ op: 'replace', path: toPointer(key, id), value });
  }
  return ops;
}

/** `/tokens/<id>/hp` ou `/uses`, ou abaixo: o id do token. */
const TOKEN_HP_PATH = /^\/tokens\/([^/]+)\/(?:hp|uses|npcPortrait|npcHitDiceSpent|npcInventory|npcBiography|npcDeathSaves)(?:\/|$)/;
const TOKEN_PATH = /^\/tokens\/([^/]+)$/;
const TOKEN_ANY_PATH = /^\/tokens\/([^/]+)(?:\/|$)/;
const MAP_PATH = /^\/maps\/([^/]+)$/;
const MAP_WALLS_PATH = /^\/maps\/([^/]+)\/walls$/;
const MAP_PINS_PATH = /^\/maps\/([^/]+)\/pins(?:\/|$)/;
const MAP_TRAPS_PATH = /^\/maps\/([^/]+)\/traps(?:\/|$)/;
const MAP_LIGHTS_PATH = /^\/maps\/([^/]+)\/lights(?:\/|$)/;
const MAP_FOG_PATH = /^\/maps\/([^/]+)\/fog$/;
const MAP_EXPLORED_PATH = /^\/maps\/([^/]+)\/fog\/explored$/;
const MAP_EXPLORED_PLAYER_PATH = /^\/maps\/([^/]+)\/fog\/explored\/([^/]+)$/;

/**
 * As operações de um patch que esse cliente pode ver. `state` é o estado
 * depois do patch e `prevState` (quando informado) é o estado imediatamente
 * anterior, usado para emitir `add`/`remove` quando tokens entram ou saem da névoa.
 */
export function opsFor(
  ops: readonly PatchOp[],
  viewer: Viewer,
  state: SessionState,
  prevState?: SessionState,
  vision: SessionVisionResolver = FALLBACK_VISION,
  onChatViewChanged?: () => void,
): PatchOp[] {
  const projectedOps = ops.map(op => op.path === '/pendingTrayRolls' && op.op !== 'remove'
    ? { ...op, value: state.pendingTrayRolls?.map(publicTrayRoll) ?? [] } : op);
  if (viewer.role === 'gm') return projectedOps;

  const nextTokens = Object.values(state.tokens);
  const prevTokens = prevState ? Object.values(prevState.tokens) : nextTokens;
  const nextVision = visionCacheFor(state, vision);
  const prevVision = prevState ? visionCacheFor(prevState, vision) : nextVision;
  // Cada token é conferido várias vezes (nas operações e nas transições): uma conta por patch.
  const detBefore = new Map<string, TargetDetectionResult>();
  const detAfter = new Map<string, TargetDetectionResult>();
  const memoDet = (
    cache: Map<string, TargetDetectionResult>,
    id: string,
    compute: () => TargetDetectionResult,
  ): TargetDetectionResult => {
    const known = cache.get(id);
    if (known !== undefined) return known;
    const value = compute();
    cache.set(id, value);
    return value;
  };
  const getDetBefore = (id: string): TargetDetectionResult =>
    memoDet(detBefore, id, () =>
      prevState
        ? tokenDetectionInState(prevState, prevTokens, prevState.tokens[id], viewer, prevVision, vision)
        : tokenDetectionInState(state, nextTokens, state.tokens[id], viewer, nextVision, vision),
    );
  const getDetAfter = (id: string): TargetDetectionResult =>
    memoDet(detAfter, id, () => tokenDetectionInState(state, nextTokens, state.tokens[id], viewer, nextVision, vision));
  const wasVisible = (id: string): boolean => getDetBefore(id).visible;
  const isVisible = (id: string): boolean => getDetAfter(id).visible;
  const wasPreciseForCombat = (id: string): boolean => {
    const st = prevState ?? state;
    const tok = st.tokens[id];
    if (!tok) return false;
    const map = st.maps[tok.mapId];
    if (!map?.fog.autoEnabled) return !tok.hidden;
    return getDetBefore(id).level === DETECTION_LEVELS.PRECISE;
  };
  const isPreciseForCombat = (id: string): boolean => {
    const tok = state.tokens[id];
    if (!tok) return false;
    const map = state.maps[tok.mapId];
    if (!map?.fog.autoEnabled) return !tok.hidden;
    return getDetAfter(id).level === DETECTION_LEVELS.PRECISE;
  };

  const replacesTokens = projectedOps.some(op => op.path === '/tokens' && op.op !== 'remove');
  let projectedTokenCollection = false;
  const projectedJournals = new Set<string>();
  const knownAfter = () => knownCreatures(state, viewer, id => getDetAfter(id).level === DETECTION_LEVELS.PRECISE);
  const filtered = projectedOps.flatMap((op): PatchOp[] => {
    if (op.path === '/rollRequest' || op.path.startsWith('/rollRequest/')) {
      const before = prevState && rollPrompt(prevState, viewer.playerId);
      const after = rollPrompt(state, viewer.playerId);
      if (after && after.id !== before?.id) return [{ op: 'add', path: '/rollRequest', value: after }];
      return before && !after ? [{ op: 'remove', path: '/rollRequest' }] : [];
    }
    // Nunca transmitir operações brutas de facções (incluindo IDs ocultos).
    if (op.path === '/factions' || op.path.startsWith('/factions/')) return [];
    if (op.path === '/sheetPreferences' || op.path.startsWith('/sheetPreferences/')) return [];
    if (op.path === '/encounters' || op.path.startsWith('/encounters/')) return [];
    if (op.path === '/mapEffects') return [];
    if (op.path === '/monsterEnvironments' || op.path.startsWith('/monsterEnvironments/')) return [];
    if (op.path === '/storedNpcs') {
      const visible = Object.entries(state.storedNpcs ?? {}).flatMap(([id, npc]) => {
        const projected = visibleStoredNpc(npc, viewer);
        return projected ? [[id, projected]] : [];
      });
      return [{ op: 'add', path: '/storedNpcs', value: Object.fromEntries(visible) }];
    }
    if (op.path.startsWith('/storedNpcs/')) {
      const id = op.path.split('/')[2] ?? '';
      const next = visibleStoredNpc(state.storedNpcs?.[id], viewer);
      if (next) return [{ op: 'add', path: toPointer('storedNpcs', id), value: next }];
      return visibleStoredNpc(prevState?.storedNpcs?.[id], viewer) ? [{ op: 'remove', path: toPointer('storedNpcs', id) }] : [];
    }
    if (op.path === '/campaignSheets') {
      return [{ op: 'add', path: '/campaignSheets', value: visibleSheets(state, viewer) }];
    }
    if (op.path.startsWith('/campaignSheets/')) {
      const id = op.path.split('/')[2] ?? '';
      const next = state.campaignSheets?.[id];
      if (next && canReadSheet(next, viewer.playerId)) return [{ op: 'add', path: toPointer('campaignSheets', id), value: next }];
      return canReadSheet(prevState?.campaignSheets?.[id], viewer.playerId) ? [{ op: 'remove', path: toPointer('campaignSheets', id) }] : [];
    }
    if (op.path === '/rollTables' || op.path.startsWith('/rollTables/')) return [];
    if (op.path === '/content' || op.path.startsWith('/content/')) return contentOps(op, state, prevState, knownAfter);
    // Não transmitir a biografia privada nem em um patch de personagem inteiro.
    if (op.path === '/characters' && op.op !== 'remove') {
      return [{ ...op, value: Object.fromEntries(Object.entries(state.characters).map(([id, character]) => [id, redactCharacterNotes(character, viewer)])) }];
    }
    const characterPath = /^\/characters\/([^/]+)(?:\/(.*))?$/.exec(op.path);
    if (characterPath?.[1] !== undefined) {
      const character = state.characters[characterPath[1]];
      const field = characterPath[2];
      if (field === undefined && op.op !== 'remove') {
        return character ? [{ ...op, value: redactCharacterNotes(character, viewer) }] : [];
      }
      if (field === 'biography' || field?.startsWith('biography/')) {
        return canReadSheet(character, viewer.playerId) ? [op] : [];
      }
      if (field === 'journal' || field?.startsWith('journal/')) {
        if (!character) return [];
        if (canReadSheet(character, viewer.playerId)) return [op];
        if (projectedJournals.has(character.id)) return [];
        projectedJournals.add(character.id);
        const after = redactCharacterNotes(character, viewer).journal;
        const beforeCharacter = prevState?.characters[character.id];
        const before = beforeCharacter ? redactCharacterNotes(beforeCharacter, viewer).journal : undefined;
        // Sem estado anterior, mantém o fallback de lista pública.
        return journalOps(character.id, before, after);
      }
      if (field && !canReadSheet(character, viewer.playerId) &&
        !/^(name|portrait|conditions|deathSaves|concentration|form)(?:\/|$)/.test(field)) return [];
    }
    // Com o estado anterior, o combate e os alvos são comparados inteiros no fim: esconder um token também os muda.
    if (prevState && (op.path === '/combat' || op.path === '/targets' || op.path.startsWith('/targets/'))) return [];
    if (!prevState && (op.path === '/targets' || op.path.startsWith('/targets/'))) {
      return [{ op: 'replace', path: '/targets', value: redactTargets(state.targets, isVisible) }];
    }
    if (op.op === 'add' && op.path.startsWith('/chat/')) {
      const entry = ChatEntrySchema.safeParse(op.value);
      return [entry.success ? { ...op, value: redactEntry(entry.data, viewer, state.tokens, id => getDetAfter(id).level === DETECTION_LEVELS.PRECISE,
        id => canUseSheet(state.characters[id], viewer.playerId), id => state.chat.findLast(source => source.id === id)) } : op];
    }
    if (op.path === '/combat' && op.op !== 'remove') {
      const combat = CombatSchema.nullable().safeParse(op.value);
      return [combat.success ? { ...op, value: redactCombat(combat.data, viewer, state.tokens, isPreciseForCombat) } : op];
    }
    // Não repasse valores nem caminhos brutos de itens fora da visão do jogador.
    if (combatQueuePath(op.path) !== undefined) return [];
    if (TEMPLATE_PATH.test(op.path) && op.op !== 'remove') {
      const template = AreaTemplateSchema.safeParse(op.value);
      return [template.success ? { ...op, value: redactTemplate(template.data, isVisible) } : op];
    }

    // Memória de exploração por jogador: só a do próprio viewer passa.
    const exploredPlayer = MAP_EXPLORED_PLAYER_PATH.exec(op.path);
    if (exploredPlayer?.[2] !== undefined) {
      return exploredPlayer[2] === viewer.playerId ? [op] : [];
    }
    if (MAP_EXPLORED_PATH.test(op.path) && op.op !== 'remove') {
      const parsed = MapFogSchema.shape.explored.safeParse(op.value);
      return [parsed.success ? { ...op, value: redactExplored(parsed.data, viewer.playerId) } : op];
    }
    if (MAP_FOG_PATH.test(op.path) && op.op !== 'remove') {
      const parsed = MapFogSchema.safeParse(op.value);
      return [parsed.success ? { ...op, value: redactFog(parsed.data, viewer.playerId) } : op];
    }
    const isPreciseForLights = (id: string): boolean => getDetAfter(id).level === DETECTION_LEVELS.PRECISE;
    if (op.path === '/maps' && op.op !== 'remove') {
      return [{ ...op, value: Object.fromEntries(Object.entries(state.maps).map(([id, map]) => [id, redactMap(map, viewer, state, isPreciseForLights)])) }];
    }
    if (MAP_PATH.test(op.path) && op.op !== 'remove') {
      const parsed = MapSchema.safeParse(op.value);
      return parsed.success ? [{ ...op, value: redactMap(parsed.data, viewer, state, isPreciseForLights) }] : [];
    }
    // As armadilhas escondidas são só do mestre (nota 0128).
    if (MAP_TRAPS_PATH.test(op.path)) return [];
    // Os índices do mestre incluem segredos. Envie apenas a lista pública quando ela mudar.
    const pinMapId = MAP_PINS_PATH.exec(op.path)?.[1];
    if (pinMapId) {
      const after = state.maps[pinMapId]?.pins.filter(pin => pin.revealed);
      if (!after) return [];
      const before = prevState?.maps[pinMapId]?.pins.filter(pin => pin.revealed);
      if (before && JSON.stringify(before) === JSON.stringify(after)) return [];
      return [{ op: 'replace', path: toPointer('maps', pinMapId, 'pins'), value: after }];
    }
    const wallsPath = MAP_WALLS_PATH.exec(op.path);
    if (wallsPath?.[1] !== undefined && op.op !== 'remove') {
      const map = state.maps[wallsPath[1]];
      return map ? [{ ...op, value: redactWalls(map.walls) }] : [];
    }
    // Luzes: a lista projetada substitui operações brutas (inclusive caminhos de anexos).
    const lights = MAP_LIGHTS_PATH.exec(op.path);
    if (lights?.[1] !== undefined) {
      if (prevState) return [];
      const map = state.maps[lights[1]];
      return map ? [{ op: 'replace', path: toPointer('maps', map.id, 'lights'), value: visibleLights(map, state, viewer, isPreciseForLights) }] : [];
    }

    // Uma substituição inteira usa o estado final já projetado. Não duplique
    // patches de membros ou transições depois de entregar a coleção.
    if (replacesTokens && (op.path === '/tokens' || op.path.startsWith('/tokens/'))) {
      if (op.path !== '/tokens' || projectedTokenCollection) return [];
      projectedTokenCollection = true;
      return [{ op: 'replace', path: '/tokens', value: Object.fromEntries(Object.entries(state.tokens).flatMap(([id, token]) =>
        isVisible(id) ? [[id, redactToken(token, viewer, getDetAfter(id))]] : [])) }];
    }
    // O valor da lealdade não acompanha patches parciais nem para o dono.
    if (/^\/tokens\/[^/]+\/npcLoyalty(?:\/|$)/.test(op.path)) return [];
    const tokenAny = TOKEN_ANY_PATH.exec(op.path);
    if (tokenAny?.[1] !== undefined) {
      const tokenId = tokenAny[1];
      const beforeDet = getDetBefore(tokenId);
      const afterDet = getDetAfter(tokenId);
      // Quando temos prevState, transições de visibilidade ou nível/filtros são emitidas abaixo via add/remove/replace.
      if (prevState && (!beforeDet.visible || !afterDet.visible || detectionSignature(beforeDet) !== detectionSignature(afterDet))) {
        return [];
      }
      if (!prevState && !afterDet.visible) return [];
      // Se o token é detectado de forma imprecisa, só mudanças de posição/tamanho chegam (o resto fica oculto).
      if (afterDet.level === DETECTION_LEVELS.IMPRECISE && !TOKEN_PATH.test(op.path)) {
        const isSpatial = op.path.endsWith('/position') || op.path.endsWith('/size') || op.path.endsWith('/elevation');
        if (!isSpatial) return [];
      }
      if (op.op !== 'remove' && TOKEN_PATH.test(op.path)) {
        const token = TokenSchema.safeParse(op.value);
        return [token.success ? { ...op, value: redactToken(token.data, viewer, afterDet) } : op];
      }
      if (/^\/tokens\/[^/]+\/npcJournal(?:\/|$)/.test(op.path)) {
        const token = state.tokens[tokenId];
        if (!token || seesTokenHp(token, viewer)) return [op];
        const journal = token.npcJournal?.filter(entry => entry.visibility === 'shared') ?? [];
        const previous = prevState?.tokens[tokenId]?.npcJournal?.filter(entry => entry.visibility === 'shared');
        if (previous && JSON.stringify(previous) === JSON.stringify(journal)) return [];
        return [{ op: 'add', path: toPointer('tokens', tokenId, 'npcJournal'), value: journal }];
      }
      const hp = TOKEN_HP_PATH.exec(op.path);
      if (hp?.[1] !== undefined) {
        const token = state.tokens[hp[1]];
        return token && seesTokenHp(token, viewer) ? [op] : [];
      }
      return [op];
    }
    return [op];
  });

  if (!ops.some(op => op.path === '/content') && (prevState?.tokens !== state.tokens ||
    prevState.characters !== state.characters || prevState.content !== state.content || prevState.maps !== state.maps ||
    prevState.storedNpcs !== state.storedNpcs)) {
    const ids = new Set([...Object.keys(prevState?.content ?? {}), ...Object.keys(state.content ?? {})]);
    let before: Set<string> | undefined;
    let after: Set<string> | undefined;
    for (const id of ids) {
      const old = prevState?.content?.[id];
      const next = state.content?.[id];
      if (old?.kind !== 'creature' && next?.kind !== 'creature') continue;
      before ??= prevState ? knownCreatures(prevState, viewer, key => getDetBefore(key).level === DETECTION_LEVELS.PRECISE) : new Set();
      after ??= knownAfter();
      const had = old?.status === 'published' && before.has(old.definition.id);
      const has = next?.status === 'published' && after.has(next.definition.id);
      if (has && (!had || next !== old)) filtered.push({ op: 'add', path: toPointer('content', id), value: next });
      if (!has && had) filtered.push({ op: 'remove', path: toPointer('content', id) });
    }
  }
  if (ops.some((op) => op.path === '/sheetPreferences' || op.path.startsWith('/sheetPreferences/'))) {
    const after = ownSheetPreferences(state, viewer.playerId);
    if (!prevState || JSON.stringify(ownSheetPreferences(prevState, viewer.playerId)) !== JSON.stringify(after)) filtered.push({ op: 'add', path: '/sheetPreferences', value: after });
  }
  if (state.mapEffects !== undefined && ops.some((op) => op.path === '/mapEffects')) {
    const after = playerMapEffects(state.mapEffects);
    if (!prevState?.mapEffects || JSON.stringify(playerMapEffects(prevState.mapEffects)) !== JSON.stringify(after)) filtered.push({ op: 'add', path: '/mapEffects', value: after });
  }
  const factionOps = ops.some((op) => op.path === '/factions' || op.path.startsWith('/factions/'));
  if (state.factions !== undefined && (factionOps || (prevState && JSON.stringify(visibleFactions(prevState, viewer)) !== JSON.stringify(visibleFactions(state, viewer))))) {
    const after = visibleFactions(state, viewer);
    if (!prevState || prevState.factions === undefined || JSON.stringify(visibleFactions(prevState, viewer)) !== JSON.stringify(after)) filtered.push({ op: 'add', path: '/factions', value: after });
  }
  const queueChanges = prevState ? undefined : new Set(ops.flatMap((op) => combatQueuePath(op.path) ?? []));
  if (prevState || queueChanges?.size) {
    const after = combatQueuesFor(state, viewer, (id) => getDetAfter(id).level);
    if (prevState) {
      const before = combatQueuesFor(prevState, viewer, (id) => getDetBefore(id).level);
      for (const key of COMBAT_QUEUES) filtered.push(...combatQueueOps(key, before, after));
    } else {
      for (const key of COMBAT_QUEUES) {
        if (queueChanges?.has(key)) filtered.push({ op: 'replace', path: toPointer(key), value: after[key] });
      }
    }
  }
  if (!prevState) return filtered;

  const combatBefore = redactCombat(prevState.combat, viewer, prevState.tokens, wasPreciseForCombat);
  const combatAfter = redactCombat(state.combat, viewer, state.tokens, isPreciseForCombat);
  if (JSON.stringify(combatBefore) !== JSON.stringify(combatAfter)) filtered.push({ op: 'replace', path: '/combat', value: combatAfter });

  const targetsBefore = redactTargets(prevState.targets, wasVisible);
  const targetsAfter = redactTargets(state.targets, isVisible);
  if (JSON.stringify(targetsBefore) !== JSON.stringify(targetsAfter)) filtered.push({ op: 'replace', path: '/targets', value: targetsAfter });

  // Chat, combate e filas não mudam a visão: sem isso, luzes, tokens e o log já enviado continuam iguais.
  if (prevState.tokens === state.tokens && prevState.maps === state.maps &&
      prevState.characters === state.characters && prevState.content === state.content && prevState.compendiumPackages === state.compendiumPackages) return filtered;

  // A projeção muda também com movimento, névoa, sentidos ou oclusão, sem edição da luz.
  for (const map of Object.values(state.maps)) {
    const before = prevState.maps[map.id];
    if (!before) continue;
    const after = visibleLights(map, state, viewer, (id) => getDetAfter(id).level === DETECTION_LEVELS.PRECISE);
    if (JSON.stringify(visibleLights(before, prevState, viewer, (id) => getDetBefore(id).level === DETECTION_LEVELS.PRECISE)) !== JSON.stringify(after)) filtered.push({ op: 'replace', path: toPointer('maps', map.id, 'lights'), value: after });
  }

  let chatVisibilityChanged = false;
  // Emite `add`/`remove`/`replace` para tokens que entraram, saíram ou mudaram de nível/filtros de detecção.
  const allTokenIds = new Set([...Object.keys(prevState.tokens), ...Object.keys(state.tokens)]);
  for (const id of allTokenIds) {
    const before = getDetBefore(id);
    const after = getDetAfter(id);
    const oldToken = prevState.tokens[id];
    const newToken = state.tokens[id];
    if ((before.level === DETECTION_LEVELS.PRECISE) !== (after.level === DETECTION_LEVELS.PRECISE)
      || Boolean(oldToken?.ownerIds.includes(viewer.playerId)) !== Boolean(newToken?.ownerIds.includes(viewer.playerId))
      || oldToken?.characterId !== newToken?.characterId) chatVisibilityChanged = true;
    if (replacesTokens) continue;
    if (!before.visible && after.visible) {
      const token = state.tokens[id];
      if (token) filtered.push({ op: 'add', path: toPointer('tokens', id), value: redactToken(token, viewer, after) });
    } else if (before.visible && !after.visible) {
      filtered.push({ op: 'remove', path: toPointer('tokens', id) });
    } else if (before.visible && after.visible && (detectionSignature(before) !== detectionSignature(after) || (prevState.tokens[id] && state.tokens[id] && seesTokenHp(prevState.tokens[id], viewer) !== seesTokenHp(state.tokens[id], viewer)))) {
      const token = state.tokens[id];
      if (token) filtered.push({ op: 'replace', path: toPointer('tokens', id), value: redactToken(token, viewer, after) });
    }
  }
  if (chatVisibilityChanged || ops.some(op => /^\/characters(?:\/[^/]+(?:\/ownerId)?|)$/.test(op.path)
    && Object.values(prevState.characters).some(character => canUseSheet(character, viewer.playerId) !== canUseSheet(state.characters[character.id], viewer.playerId)))) {
    if (prevState.chat.length > CHAT_WINDOW) onChatViewChanged?.();
    // Replace only older entries still in the current network window. The path uses an absolute chat index.
    // Paginated history is fetched again so transitions don't send the full log or replay animations.
    const start = Math.max(0, state.chat.length - CHAT_WINDOW);
    const end = Math.min(prevState.chat.length, state.chat.length);
    const project = (entry: ChatEntry, s: SessionState, detect: (id: string) => TargetDetectionResult): ChatEntry =>
      redactEntry(entry, viewer, s.tokens, id => detect(id).level === DETECTION_LEVELS.PRECISE,
        id => canUseSheet(s.characters[id], viewer.playerId), id => s.chat.findLast(source => source.id === id));
    for (let index = start; index < end; index += 1) {
      const before = prevState.chat[index];
      const after = state.chat[index];
      if (!before || !after || before.id !== after.id || after.kind === 'message') continue;
      const nextEntry = project(after, state, getDetAfter);
      if (JSON.stringify(project(before, prevState, getDetBefore)) !== JSON.stringify(nextEntry)) {
        filtered.push({ op: 'replace', path: toPointer('chat', index), value: nextEntry });
      }
    }
  }
  return filtered;
}
