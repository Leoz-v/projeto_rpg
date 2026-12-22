import { useContext, useEffect, useRef } from 'react';
import type { TableView } from '../../../shared/ipc';
import { cuesOf, layerCues } from '../canvas/combat-fx';
import type { CombatFxEvent } from '../canvas/combat-fx-events';
import { fxAudio } from '../canvas/fx-sound';
import { DiceChatRevealContext } from '../dice/chat-reveal-context';
import { combatFxSequence, readLiveCombatFx } from '../store/table';

/** Plays live attack and spell effects once their 3D dice have settled, together with the chat text. */
export function useCombatFx(view: TableView, enabled: boolean, sound: boolean, play: (events: readonly CombatFxEvent[]) => void): void {
  const reveal = useContext(DiceChatRevealContext);
  const cursor = useRef(combatFxSequence());
  const waiting = useRef<CombatFxEvent[]>([]);
  useEffect(() => { if (enabled && sound) fxAudio.load(); }, [enabled, sound]);
  const imported = view.state.mapEffects?.sounds;
  useEffect(() => { if (enabled && sound && imported) fxAudio.loadImported(Object.keys(imported)); }, [enabled, sound, imported]);
  useEffect(() => {
    const fresh = readLiveCombatFx(cursor.current);
    cursor.current = combatFxSequence();
    if (!enabled) { waiting.current = []; return; }
    waiting.current.push(...fresh);
    if (sound) fxAudio.prepare(fresh.flatMap((event) => [...Object.values(cuesOf(event)), ...layerCues(event, 0).map(({ cue }) => cue)]));
    const flush = () => {
      if (!waiting.current.length) return;
      const held = reveal?.snapshot();
      const ready = waiting.current.filter((event) => !held?.has(event.entryId));
      if (!ready.length) return;
      waiting.current = waiting.current.filter((event) => held?.has(event.entryId));
      // Nobody saw it happen: do not play it when the window comes back.
      if (!document.hidden) play(ready);
    };
    flush();
    return reveal?.subscribe(flush);
  }, [view, enabled, sound, play, reveal]);
}

/** Leaves on the map element what it has played, for the end-to-end tests. */
export function recordFx(node: HTMLElement | null, shown: readonly { style: string }[] | undefined): void {
  if (node && shown?.length) node.dataset['combatFx'] = [node.dataset['combatFx'], ...shown.map((event) => event.style)].filter(Boolean).join(' ').slice(-200);
}
