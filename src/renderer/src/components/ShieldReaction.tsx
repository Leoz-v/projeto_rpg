import { RollOutcome } from './RollOutcome';
import { type ReactNode, useState } from 'react';
import type { ChatEntry, SessionState, SpellSlotRef } from '../../../shared/protocol';
import { sendIntent } from '../store/table';
import { useSlotCasters, type Viewer } from './Counterspell';

/**
 * Shield como reação (nota 0141): o botão no ataque que acertou um
 * personagem de quem olha, ou no Magic Missile com dano pendente nele, para
 * quem tem a magia e um espaço. O Host confere a Reação e a rolagem.
 */

type Entry = Extract<ChatEntry, { kind: 'attack_roll' | 'spell_damage' }>;

/** Os tokens de personagem atingidos pela entrada, com dano a evitar. */
function struck(state: SessionState, entry: Entry, negates: readonly string[]): Set<string> {
  // Cada alvo de dano direto pode cancelar apenas suas próprias propostas.
  if (entry.kind === 'attack_roll' && state.chat.some((e) => (e.kind === 'spell_reaction' || e.kind === 'monster_reaction' || (e.kind === 'roll_reaction' && e.part === 'roll')) && e.entryOf === entry.id)) return new Set();
  if (entry.kind === 'attack_roll') return entry.hit && (entry.damage?.proposalId === undefined || entry.damage.proposalId in state.proposals) ? new Set([entry.targetTokenId]) : new Set();
  const cast = state.chat.find((e) => e.id === entry.spellOf.entryId);
  if (cast?.kind !== 'spell_cast' || !cast.effect || !negates.includes(cast.effect.spellId)) return new Set();
  return new Set(entry.results.flatMap((r) => (r.proposalId !== undefined && r.proposalId in state.proposals ? [r.targetTokenId] : [])));
}

export function ShieldActions({ entry, state, viewer }: { entry: Entry; state: SessionState; viewer: Viewer }) {
  const casters = useSlotCasters(state, viewer, 'shield');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const used = new Set(state.combat?.usedReactions?.flatMap((r) => (r.characterId !== undefined ? [r.characterId] : [])) ?? []);
  const options = casters.filter((c) => {
    if (used.has(c.characterId) || c.profile.kind !== 'shield') return false;
    const targets = struck(state, entry, c.profile.negates);
    return Object.values(state.tokens).some((t) => t.characterId === c.characterId && targets.has(t.id));
  });
  if (options.length === 0) return null;
  const send = (characterId: string, spellId: string, slot: SpellSlotRef): void => {
    setBusy(true);
    void sendIntent({ kind: 'spell.cast', data: { characterId, spellId, using: { slot }, trigger: { entryId: entry.id } } }).then((refused) => {
      setBusy(false);
      setError(refused);
    });
  };
  return (
    <div className="proposal">
      {options.flatMap((c) =>
        c.slots.map((s) => (
          <button
            key={`${c.characterId}-${c.spellId}-${s.label}`}
            type="button"
            className="secondary small"
            disabled={busy}
            title={`Reação: ${c.name} conjura Shield com um espaço ${s.label} (+5 na CA até o início do próximo turno)`}
            onClick={() => {
              send(c.characterId, c.spellId, s.slot);
            }}
          >
            {c.spellName} ({c.name}, {s.label})
          </button>
        )),
      )}
      {error && <p className="error">{error}</p>}
    </div>
  );
}

export function SpellReactionBody({ entry, header }: { entry: Extract<ChatEntry, { kind: 'spell_reaction' }>; header: ReactNode }) {
  return (
    <li className="entry roll">
      {header}
      <p>
        <span className="roll-label">{entry.spellName}</span> · {entry.characterName}
        {entry.hit && <RollOutcome success={entry.hit.after}>{entry.hit.after ? 'continua acertando' : 'agora erra'}</RollOutcome>}
      </p>
      {entry.notes.map((n, i) => (
        <p key={i} className="hint">
          {n}
        </p>
      ))}
    </li>
  );
}
