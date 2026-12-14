import { useState } from 'react';
import type { ChatEntry, SessionState, SpellSlotRef } from '../../../shared/protocol';
import { sendIntent } from '../store/table';
import { useSlotCasters, type Viewer } from './Counterspell';

type DamageEvent = Extract<ChatEntry, { kind: 'damage_applied' }>;

/** Source IDs are intentionally not projected to players. Offers are advisory;
 * the Host checks attribution, sight, distance and the reaction window. */
export function DamageRetaliationActions({ entry, state, viewer }: { entry: DamageEvent; state: SessionState; viewer: Viewer }) {
  const casters = useSlotCasters(state, viewer, 'damage_retaliation');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const victim = state.tokens[entry.targetTokenId];
  const used = new Set(state.combat?.usedReactions?.map(r => r.characterId) ?? []);
  const options = casters.filter(c => c.characterId === victim?.characterId && !used.has(c.characterId));
  if (entry.amount <= 0 || !options.length || (viewer.role === 'gm' && !entry.damageSource) ||
      state.chat.some(e => e.kind === 'spell_reaction' && e.entryOf === entry.id)) return null;
  const send = (characterId: string, spellId: string, slot: SpellSlotRef) => {
    setBusy(true);
    void sendIntent({ kind: 'spell.cast', data: { characterId, spellId, using: { slot }, trigger: { entryId: entry.id } } }).then(refused => {
      setBusy(false);
      setError(refused);
    });
  };
  return <div className="proposal">
    {options.flatMap(c => c.slots.map(s => <button key={`${c.characterId}-${c.spellId}-${s.label}`} type="button" className="secondary small"
      disabled={busy} title="Reação ao dano confirmado; o Host confere a origem, a visão e o alcance" onClick={() => {send(c.characterId, c.spellId, s.slot);}}>
      {c.spellName} ({c.name}, {s.label})
    </button>))}
    {error && <p className="error">{error}</p>}
  </div>;
}
