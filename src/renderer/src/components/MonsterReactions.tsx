import { RollOutcome } from './RollOutcome';
import { type ReactNode, useEffect, useState } from 'react';
import type { MonsterReaction } from 'rules-engine/schemas';
import type { ChatEntry, Role, SessionState, Token } from '../../../shared/protocol';
import { sendIntent } from '../store/table';
import { counterOpen } from './Counterspell';

/**
 * Reações dos monstros (nota 0095): Parry, Shield, Protection, Riposte,
 * Burst of Ingenuity, por botão na entrada do chat, para o mestre (e quem
 * controla o token). O Host confere alcance, usos e a Reação da rodada; aqui é
 * só para não oferecer o que não cabe na entrada.
 */

interface Viewer {
  playerId: string;
  role: Role;
}

export interface MonsterReactionOption {
  actionId: string;
  name: string;
  reaction: MonsterReaction;
}

/** As reações de cada bloco do compêndio, carregadas uma vez por monstro. */
const loaded = new Map<string, MonsterReactionOption[]>();
const loading = new Set<string>();

/** As reações dos blocos dos monstros que quem olha controla, por `monsterId`. */
export function useMonsterReactions(state: SessionState, viewer: Viewer): ReadonlyMap<string, MonsterReactionOption[]> {
  const [, setVersion] = useState(0);
  const ids = [
    ...new Set(
      Object.values(state.tokens)
        .filter((t) => t.characterId === null && t.monsterId !== null && (viewer.role === 'gm' || t.ownerIds.includes(viewer.playerId)))
        .flatMap((t) => { const id = t.form?.monsterId ?? t.monsterId; return id !== null ? [id] : []; }),
    ),
  ].sort();
  const key = ids.join(',');
  useEffect(() => {
    let alive = true;
    for (const id of key === '' ? [] : key.split(',')) {
      if (loaded.has(id) || loading.has(id)) continue;
      loading.add(id);
      void window.vtt.monsterBlock(id).then((r) => {
        loading.delete(id);
        const actions = r.ok && r.value ? r.value.creature.actions : [];
        loaded.set(
          id,
          actions.flatMap((a) => (a.kind === 'text' && a.reaction ? [{ actionId: a.id, name: a.name, reaction: a.reaction }] : [])),
        );
        if (alive) setVersion((v) => v + 1);
      });
    }
    return () => {
      alive = false;
    };
  }, [key]);
  return loaded;
}

/** O token que fez a rolagem da entrada (o alvo da salvaguarda, ou o personagem da rolagem da ficha). */
function rollerOf(entry: ChatEntry, state: SessionState, targetTokenId: string | undefined): Token | undefined {
  if (entry.kind === 'save_roll' && targetTokenId !== undefined) return state.tokens[targetTokenId];
  if (entry.kind === 'd20_roll' && (entry.target.kind === 'ability' || entry.target.kind === 'skill' || entry.target.kind === 'tool' || entry.target.kind === 'save')) {
    return Object.values(state.tokens).find((t) => t.characterId === entry.characterId && t.mapId === state.activeMapId);
  }
  return undefined;
}

/** Se a reação cabe na entrada para este token (o Host confere o resto). */
function fits(option: MonsterReactionOption, token: Token, entry: ChatEntry, state: SessionState, targetTokenId: string | undefined): boolean {
  const { reaction } = option;
  if (reaction.trigger === 'roll') {
    const roller = rollerOf(entry, state, targetTokenId);
    return roller !== undefined && roller.mapId === token.mapId;
  }
  // Counterspell (nota 0138): na magia de outra criatura que ainda não teve efeito.
  if (entry.kind === 'spell_cast') return reaction.counterspell === true && targetTokenId === undefined && entry.tokenId !== token.id && counterOpen(state, entry);
  if (entry.kind !== 'attack_roll' || !entry.hit || targetTokenId !== undefined) return false;
  if (reaction.trigger === 'ally_hit') {
    const target = state.tokens[entry.targetTokenId];
    return target !== undefined && target.id !== token.id && target.mapId === token.mapId;
  }
  if (entry.targetTokenId !== token.id) return false;
  return reaction.trigger === 'hit' || entry.range !== 'ranged';
}

export function MonsterReactionActions({
  entry,
  state,
  viewer,
  monsters,
  targetTokenId,
}: {
  entry: ChatEntry;
  state: SessionState;
  viewer: Viewer;
  monsters: ReadonlyMap<string, MonsterReactionOption[]>;
  /** Na salvaguarda forçada, o alvo. */
  targetTokenId?: string;
}) {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  if (monsters.size === 0) return null;
  // Uma mudança por rolagem (e alvo): por um personagem ou por um monstro.
  const changed = state.chat.some(
    (e) =>
      (e.kind === 'monster_reaction' && e.entryOf === entry.id && (targetTokenId === undefined || e.target?.tokenId === targetTokenId)) ||
      (e.kind === 'roll_reaction' && e.entryOf === entry.id && e.part === 'roll' && e.target?.tokenId === targetTokenId),
  );
  if (changed) return null;
  const used = new Set(state.combat?.usedReactions?.flatMap((r) => (r.tokenId !== undefined ? [r.tokenId] : [])) ?? []);
  const options = Object.values(state.tokens)
    .filter((t) => t.characterId === null && t.monsterId !== null && !t.dead && !used.has(t.id) && (viewer.role === 'gm' || t.ownerIds.includes(viewer.playerId)))
    .flatMap((token) => (monsters.get(token.form?.monsterId ?? token.monsterId ?? '') ?? []).filter((o) => fits(o, token, entry, state, targetTokenId)).map((option) => ({ token, option })));
  if (options.length === 0) return null;
  const send = (tokenId: string, actionId: string): void => {
    setBusy(true);
    void sendIntent({ kind: 'monster.react', data: { tokenId, actionId, entryId: entry.id, ...(targetTokenId !== undefined ? { targetTokenId } : {}) } }).then((refused) => {
      setBusy(false);
      setError(refused);
    });
  };
  const effect = (r: MonsterReaction): string => (entry.kind === 'spell_cast' ? 'Counterspell' : r.acBonus !== undefined ? `+${r.acBonus} CA` : r.rollBonus !== undefined ? `+${r.rollBonus}` : 'reagir');
  return (
    <div className="proposal">
      {options.map(({ token, option }) => (
        <button key={`${token.id}-${option.actionId}`} type="button" className="secondary small" title={entry.kind === 'spell_cast' ? undefined : option.reaction.note} disabled={busy} onClick={() => { send(token.id, option.actionId); }}>
          {option.name} ({token.name}): {effect(option.reaction)}
        </button>
      ))}
      {error && <p className="error">{error}</p>}
    </div>
  );
}

export function MonsterReactionBody({ entry, header }: { entry: Extract<ChatEntry, { kind: 'monster_reaction' }>; header: ReactNode }) {
  return (
    <li className={`entry roll${entry.visibility === 'gm' ? ' secret' : ''}`}>
      {header}
      <p>
        <span className="roll-label">{entry.actionName}</span> · {entry.monsterName}
        {entry.target && entry.target.name !== entry.monsterName ? ` (${entry.target.name})` : ''}
        {entry.hit && <RollOutcome success={entry.hit.after}>{entry.hit.after ? 'continua acertando' : 'agora erra'}</RollOutcome>}
        {entry.visibility === 'gm' && <span className="tag">secreta</span>}
      </p>
      {entry.notes.map((n, i) => (
        <p key={i} className="hint">
          {n}
        </p>
      ))}
    </li>
  );
}

/** Efeito direto de uma ação de monstro (nota 0097): War Cry, Shimmering Shield, Swallow. */
export function MonsterActionBody({ entry, header }: { entry: Extract<ChatEntry, { kind: 'monster_action' }>; header: ReactNode }) {
  return (
    <li className="entry roll">
      {header}
      <p>
        <span className="roll-label">{entry.actionName}</span> · {entry.monsterName}
        {entry.target ? ` → ${entry.target.name}` : ''}
      </p>
      {entry.tempHp && (
        <p className="roll-result">
          <code>{entry.tempHp.dice}</code>
          {entry.tempHp.rolls.map((r, i) => (
            <span key={i} className="die">
              {r.value}
            </span>
          ))}
          <span className="total">= {entry.tempHp.total} <small>PV temporários</small></span>
        </p>
      )}
      {entry.notes.map((n, i) => (
        <p key={i} className="hint">
          {n}
        </p>
      ))}
    </li>
  );
}
