/**
 * Teams a signed-out visitor pinned at an event (SITE-LIVE). They live on
 * this device only: nothing is sent to Duna and nothing is stored for the
 * visitor on the server. A signed-in person's follows are on the server
 * (`player.live.followTeam`) and bring notices; these never do.
 */

export const PIN_LIMIT = 30;
const PIN_EVENT = "duna:live-pins";

export const pinKey = (slug: string) => `duna.live.pins.${slug}`;

type Store = Pick<Storage, "getItem" | "setItem">;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The pinned team ids of an event, oldest first. Never throws. */
export function readPins(slug: string, store: Store | undefined): string[] {
  try {
    const raw = store?.getItem(pinKey(slug));
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed
          .filter(
            (value): value is string =>
              typeof value === "string" && UUID.test(value),
          )
          .slice(-PIN_LIMIT)
      : [];
  } catch {
    return [];
  }
}

/** Pins or unpins a team; returns the new list. Never throws. */
export function togglePin(
  slug: string,
  teamId: string,
  store: Store | undefined,
): string[] {
  const current = readPins(slug, store);
  const next = current.includes(teamId)
    ? current.filter((id) => id !== teamId)
    : [...current, teamId].slice(-PIN_LIMIT);
  try {
    store?.setItem(pinKey(slug), JSON.stringify(next));
  } catch {
    // Private browsing or a full store: the pin lasts for this page only.
  }
  return next;
}

function storage(): Store | undefined {
  try {
    return typeof window === "undefined" ? undefined : window.localStorage;
  } catch {
    return undefined;
  }
}

let memory: { slug: string; raw: string; value: readonly string[] } | undefined;

/** For `useSyncExternalStore`: the same array until the pins change. */
export function pinsSnapshot(slug: string): readonly string[] {
  const value = readPins(slug, storage());
  const raw = value.join(",");
  if (memory?.slug === slug && memory.raw === raw) return memory.value;
  memory = { slug, raw, value };
  return value;
}

export function subscribePins(notify: () => void): () => void {
  window.addEventListener(PIN_EVENT, notify);
  window.addEventListener("storage", notify);
  return () => {
    window.removeEventListener(PIN_EVENT, notify);
    window.removeEventListener("storage", notify);
  };
}

export function toggleDevicePin(slug: string, teamId: string): string[] {
  const next = togglePin(slug, teamId, storage());
  window.dispatchEvent(new Event(PIN_EVENT));
  return next;
}
