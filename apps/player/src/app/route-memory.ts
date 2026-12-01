/**
 * What a route remembers while it is not mounted (M-NAV). A tab's stack
 * keeps its screens mounted, so they need nothing here; a whole-window
 * route (Messages) is unmounted while a match or a booking opened from it
 * shows, and Back must bring it back as it was (the open thread). It keeps
 * that in this store, under its route entry's `nonce` (one per open), and
 * reads it when it mounts again.
 *
 * Pure and in memory only: nothing here outlives the app, and nothing is
 * logged. The store is bounded; the oldest entries leave first.
 */
const LIMIT = 48;

export interface RouteMemory {
  read<T>(nonce: number, slot: string): T | undefined;
  write<T>(nonce: number, slot: string, value: T): void;
  /** Forgets one open of a route (it was closed for good). */
  forget(nonce: number): void;
  readonly size: number;
}

export function createRouteMemory(limit: number = LIMIT): RouteMemory {
  // Insertion order is age: a rewritten key moves to the end.
  const values = new Map<string, unknown>();
  const key = (nonce: number, slot: string) => `${nonce}:${slot}`;
  return {
    read<T>(nonce: number, slot: string) {
      return values.get(key(nonce, slot)) as T | undefined;
    },
    write<T>(nonce: number, slot: string, value: T) {
      const at = key(nonce, slot);
      values.delete(at);
      if (value === undefined) return;
      values.set(at, value);
      while (values.size > limit) {
        const oldest = values.keys().next().value;
        if (oldest === undefined) break;
        values.delete(oldest);
      }
    },
    forget(nonce: number) {
      const prefix = `${nonce}:`;
      for (const at of [...values.keys()])
        if (at.startsWith(prefix)) values.delete(at);
    },
    get size() {
      return values.size;
    },
  };
}

/** The app's one store. */
export const routeMemory = createRouteMemory();
