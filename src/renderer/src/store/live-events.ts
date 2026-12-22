/** How long a screen has to pick up an event before it counts as old. */
const FRESH_MS = 3000;

/** Short-lived events for the map, kept outside React so batched renders lose none and a new map replays none. */
export function createLiveEvents<T>(limit: number) {
  let last = 0;
  let items: { sequence: number; at: number; event: T }[] = [];
  return {
    sequence: () => last,
    read: (after: number): T[] => {
      const now = performance.now();
      return items.filter((item) => item.sequence > after && now - item.at < FRESH_MS).map((item) => item.event);
    },
    push: (events: readonly T[]): void => {
      if (!events.length) return;
      const at = performance.now();
      items = [...items, ...events.map((event) => ({ sequence: ++last, at, event }))].slice(-limit);
    },
    clear: (): void => { items = []; },
  };
}
