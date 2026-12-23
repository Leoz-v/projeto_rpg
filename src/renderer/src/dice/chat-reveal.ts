import type { ChatEntry, Combatant } from '../../../shared/protocol';

const revealDeadlineMs = 8_000;

export interface DicePlaybackJob {
  entryId: string;
  done: Promise<unknown>;
}

function links(entry: ChatEntry): readonly (string | undefined)[] {
  if ('revealWith' in entry && entry.revealWith) return [entry.revealWith];
  if (entry.kind === 'spell_countered') return [entry.counterCastId ?? entry.saveEntryId];
  if (entry.kind === 'legendary_resistance') return [entry.saveEntryId];
  return [
    'spellOf' in entry ? entry.spellOf?.entryId : undefined,
    'entryOf' in entry ? entry.entryOf : undefined,
    'masteryOf' in entry ? entry.masteryOf : undefined,
    'attackOf' in entry ? entry.attackOf : undefined,
    'rerollOf' in entry ? entry.rerollOf : undefined,
    entry.kind === 'trait_damage' ? entry.of : undefined,
  ];
}

export interface InitiativeBefore {
  order: readonly string[];
  showCurrent: boolean;
}

export interface InitiativeReveal extends InitiativeBefore {
  tokens: ReadonlySet<string>;
}

/** Preserve display order only; use the latest objects and never restore a removed row. */
export function initiativeRoster(combatants: Combatant[], mask: InitiativeReveal | null): Combatant[] {
  if (!mask) return combatants;
  const rank = new Map(mask.order.map((id, index) => [id, index]));
  return [...combatants].sort((a, b) =>
    (rank.get(a.tokenId) ?? rank.size) - (rank.get(b.tokenId) ?? rank.size) || a.tokenId.localeCompare(b.tokenId));
}

interface Hold {
  ids: Set<string>;
  initiativeTokens: readonly string[];
  timer: ReturnType<typeof setTimeout>;
}

/** Local presentation only: never changes the authoritative chat entries or their visibility. */
export function createDiceChatReveal(deadline = revealDeadlineMs) {
  const active = new Set<Hold>();
  const listeners = new Set<() => void>();
  let pending: ReadonlySet<string> = new Set();
  let initiative: InitiativeReveal | null = null;

  function publish(): void {
    pending = new Set([...active].flatMap((hold) => [...hold.ids]));
    const tokens = new Set([...active].flatMap((hold) => hold.initiativeTokens));
    initiative = tokens.size && initiative ? { ...initiative, tokens } : null;
    for (const listener of listeners) listener();
  }

  function release(hold: Hold): void {
    if (!active.delete(hold)) return;
    clearTimeout(hold.timer);
    publish();
  }

  return {
    snapshot: () => pending,
    initiativeSnapshot: () => initiative,
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    observe(entries: readonly ChatEntry[], jobs: readonly DicePlaybackJob[], before?: InitiativeBefore): void {
      const initiativeEntries = new Map(entries.flatMap((entry) =>
        entry.kind === 'initiative_roll' ? [[entry.id, entry.results] as const] : []));
      const neighbors = new Map(entries
        .filter((entry) => entry.kind !== 'hidden_roll' && entry.kind !== 'message')
        .map((entry) => [entry.id, new Set<string>()]));
      const external = new Map<string, Set<Hold>>();
      for (const entry of entries) {
        const adjacent = neighbors.get(entry.id);
        if (!adjacent) continue;
        for (const ref of links(entry)) {
          if (!ref || ref === entry.id) continue;
          const other = neighbors.get(ref);
          if (other) {
            adjacent.add(ref);
            other.add(entry.id);
          } else if (pending.has(ref)) {
            external.set(entry.id, new Set([
              ...(external.get(entry.id) ?? []),
              ...[...active].filter((hold) => hold.ids.has(ref)),
            ]));
          }
        }
      }
      const visited = new Set<string>();
      let changed = false;
      for (const id of neighbors.keys()) {
        if (visited.has(id)) continue;
        const stack = [id];
        const linked = new Set<string>();
        const inherited = new Set<Hold>();
        for (const current of stack) {
          if (visited.has(current)) continue;
          visited.add(current);
          linked.add(current);
          for (const neighbor of neighbors.get(current) ?? []) stack.push(neighbor);
          for (const hold of external.get(current) ?? []) inherited.add(hold);
        }
        // Late companions inherit an active wait, but cannot prolong the earlier roll.
        for (const hold of inherited) {
          for (const member of linked) hold.ids.add(member);
          changed = true;
        }
        const playback = jobs.filter((job) => linked.has(job.entryId));
        if (!playback.length) continue;
        const initiativeTokens = playback.flatMap((job) => initiativeEntries.get(job.entryId)?.map((result) => result.tokenId) ?? []);
        if (initiativeTokens.length && before && !initiative) {
          initiative = { ...before, tokens: new Set() };
        }
        const hold: Hold = { ids: linked, initiativeTokens, timer: setTimeout(() => { release(hold); }, deadline) };
        active.add(hold);
        changed = true;
        void Promise.allSettled(playback.map((job) => job.done)).then(() => { release(hold); });
      }
      if (changed) publish();
    },
    clearInitiative(): void {
      if (!initiative) return;
      initiative = null;
      for (const hold of active) hold.initiativeTokens = [];
      publish();
    },
    clear(): void {
      if (!active.size) return;
      for (const hold of active) clearTimeout(hold.timer);
      active.clear();
      publish();
    },
  };
}

export type DiceChatReveal = ReturnType<typeof createDiceChatReveal>;
