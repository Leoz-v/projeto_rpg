import { type ReactNode, useEffect, useState } from 'react';
import type { SheetRollReaction } from 'rules-engine/damage-reactions';
import { inspirationRollOf } from 'rules-engine/inspiration';
import { availableUses } from 'rules-engine/resources';
import type { ChatEntry, Role, SessionState } from '../../../shared/protocol';
import { sendIntent } from '../store/table';

/**
 * Usos na rolagem de outra criatura (nota 0090): Cutting Words e Improve
 * Fate, por botão na entrada do chat, para quem controla o personagem que os
 * tem (e o mestre). O Host confere tudo; aqui é só para não oferecer o que ele
 * recusaria.
 */

interface Viewer {
  playerId: string;
  role: Role;
}

/** Um personagem de quem olha, com os usos que ainda têm recurso. */
export interface RollReactor {
  characterId: string;
  name: string;
  uses: SheetRollReaction[];
}

/** Os personagens que quem olha controla e que têm usos à mão (pela ficha calculada no processo main). */
export function useRollReactors(state: SessionState, viewer: Viewer): RollReactor[] {
  const [found, setFound] = useState<RollReactor[]>([]);
  const mine = Object.values(state.characters).filter((c) => viewer.role === 'gm' || c.ownerId === viewer.playerId);
  // A ficha muda com as escolhas, os ajustes e o inventário: qualquer um deles pede a ficha de novo.
  const key = JSON.stringify(mine.map((c) => [c.id, c.name, c.resourcesSpent, c.steps, c.baseScores, c.adjustments.map((a) => a.id), c.inventory.items.length]));
  useEffect(() => {
    let alive = true;
    const list = JSON.parse(key) as [string, string, Record<string, number>, ...unknown[]][];
    void Promise.all(
      list.map(async ([id, name, spent]) => {
        const result = await window.vtt.characterSheet(id);
        const sheet = result.ok ? result.value.sheet : null;
        const uses = (sheet?.rollReactions ?? []).filter((u) => {
          const resource = sheet?.resources.find((r) => r.id === u.resourceId);
          return resource !== undefined && availableUses(resource.max, spent, resource.id) > 0;
        });
        return { characterId: id, name, uses };
      }),
    ).then((all) => {
      if (alive) setFound(all.filter((r) => r.uses.length > 0));
    });
    return () => {
      alive = false;
    };
  }, [key]);
  return found;
}

type Roll = 'attack' | 'check' | 'save' | 'damage';

/** O tipo da rolagem da parte e se ainda há o que mudar nela (a proposta pendente, ou uma rolagem recente). */
function target(entry: ChatEntry, part: 'roll' | 'damage', state: SessionState, recent: boolean): Roll | undefined {
  const pending = (id: string | undefined): boolean => id !== undefined && id in state.proposals;
  const fromEntry = Object.values(state.proposals).some((p) => p.entryId === entry.id);
  if (part === 'roll') {
    if (entry.kind === 'attack_roll') return (entry.hit ? pending(entry.damage?.proposalId) || (!entry.damage && recent) : recent) ? 'attack' : undefined;
    if (entry.kind === 'd20_roll') return recent ? inspirationRollOf(entry.target) : undefined;
    return undefined;
  }
  if (entry.kind === 'damage_roll') return recent ? 'damage' : undefined;
  if (entry.kind === 'attack_roll' || entry.kind === 'save_roll' || entry.kind === 'spell_damage' || entry.kind === 'mastery_damage') return fromEntry ? 'damage' : undefined;
  return undefined;
}

export function RollReactionActions({ entry, part, state, reactors, recent }: { entry: ChatEntry; part: 'roll' | 'damage'; state: SessionState; reactors: RollReactor[]; recent: boolean }) {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  if (reactors.length === 0) return null;
  if (state.chat.some((e) => e.kind === 'roll_reaction' && e.entryOf === entry.id && e.part === part)) return null;
  const kind = target(entry, part, state, recent);
  if (!kind) return null;
  const options = reactors.flatMap((r) =>
    r.uses.filter((u) => u.rolls.includes(kind) && !(u.apply === 'subtract' && part === 'roll' && entry.kind === 'attack_roll' && !entry.hit)).map((u) => ({ reactor: r, use: u })),
  );
  if (options.length === 0) return null;
  const send = (characterId: string, featureId: string, sign?: 'bonus' | 'penalty'): void => {
    setBusy(true);
    void sendIntent({ kind: 'roll.react', data: { characterId, featureId, entryId: entry.id, part, ...(sign ? { sign } : {}) } }).then((refused) => {
      setBusy(false);
      setError(refused);
    });
  };
  const label = (name: string, who: string): string => (reactors.length > 1 ? `${name} (${who})` : name);
  return (
    <div className="proposal">
      {options.map(({ reactor, use }) =>
        use.apply === 'subtract' ? (
          <button key={`${reactor.characterId}-${use.id}`} type="button" className="secondary small" title={use.note} disabled={busy} onClick={() => { send(reactor.characterId, use.id); }}>
            {label(use.name, reactor.name)}: −{use.dice}
            {part === 'damage' ? ' no dano' : ''}
          </button>
        ) : (
          <span key={`${reactor.characterId}-${use.id}`}>
            <button type="button" className="secondary small" title={use.note} disabled={busy} onClick={() => { send(reactor.characterId, use.id, 'bonus'); }}>
              {label(use.name, reactor.name)}: +{use.dice}
            </button>
            <button type="button" className="secondary small" title={use.note} disabled={busy} onClick={() => { send(reactor.characterId, use.id, 'penalty'); }}>
              −{use.dice}
            </button>
          </span>
        ),
      )}
      {error && <p className="error">{error}</p>}
    </div>
  );
}

export function RollReactionBody({ entry, header }: { entry: Extract<ChatEntry, { kind: 'roll_reaction' }>; header: ReactNode }) {
  return (
    <li className={`entry roll${entry.visibility === 'gm' ? ' secret' : ''}`}>
      {header}
      <p>
        <span className="roll-label">{entry.featureName}</span> · {entry.characterName} {entry.part === 'damage' ? 'no dano' : 'no d20'}
      </p>
      <p className="roll-result">
        <span className="roll-label">{entry.dice}</span>
        {entry.rolled.map((v, i) => (
          <span key={i} className="die">
            {v}
          </span>
        ))}
        <span className="modifier">{entry.value >= 0 ? `+${entry.value}` : `−${-entry.value}`}</span>
        <span className="total">
          {entry.before} → {entry.after}
        </span>
      </p>
      {entry.notes.map((n, i) => (
        <p key={i} className="hint">
          {n}
        </p>
      ))}
    </li>
  );
}
