import { useEffect, useRef } from 'react';
import type { ChatEntry } from '../../../shared/protocol';
import './roll-effects.css';

export function rollEffect(entry: ChatEntry) {
  switch (entry.kind) {
    case 'roll': {
      // A pool with several d20s has no single kept face.
      const dice = entry.rolls.filter(die => die.sides === 20 && !die.custom);
      if (dice.length !== 1) return;
      return dice[0]?.value === 20 ? 'gold' : dice[0]?.value === 1 ? 'fumble' : undefined;
    }
    case 'd20_roll':
    case 'npc_d20_roll':
    case 'attack_roll':
      if (entry.natural === 1) return 'fumble';
      if (entry.natural === 20 || entry.critical) return 'gold';
      return;
    case 'damage_roll':
      return entry.critical ? 'steel' : undefined;
    case 'save_roll':
      return entry.results.some(result => result.success) ? 'save' : undefined;
    case 'concentration_save':
      return entry.success ? 'save' : undefined;
    case 'death_save':
      return entry.outcome === 'success' || entry.outcome === 'revived' ? 'life' : 'death';
    default:
      return;
  }
}

/** Only the live window advances the cursor. History pagination and virtual row
 * remounts must never replay a roll. Held rolls start when playback releases them. */
export function useRollEffects(entries: ChatEntry[], from: number, held: ReadonlySet<string>, visible: boolean) {
  const chat = useRef<HTMLElement>(null);
  const end = from + entries.length;
  const previous = useRef({ end, held });
  useEffect(() => {
    const before = previous.current;
    previous.current = { end, held };
    if (!visible || document.hidden || (before.end === end && before.held === held)) return;
    const effects = new Map<string, string>();
    entries.forEach((entry, index) => {
      if (held.has(entry.id) || (from + index < before.end && !before.held.has(entry.id))) return;
      const effect = rollEffect(entry);
      if (effect) effects.set(entry.id, effect);
    });
    if (!effects.size) return;
    // Wait for the virtual list to measure and scroll to the appended rows.
    requestAnimationFrame(() => {
      if (document.hidden) return;
      chat.current?.querySelectorAll<HTMLElement>('[data-entry-id]').forEach(row => {
        const effect = effects.get(row.dataset['entryId'] ?? '');
        const card = row.querySelector<HTMLElement>(':scope > .entry.roll');
        if (card && effect) card.dataset['rollFx'] = effect;
      });
    });
  }, [entries, end, from, held, visible]);
  return chat;
}
