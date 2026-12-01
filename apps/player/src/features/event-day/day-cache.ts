/**
 * The day, saved on the phone each time it loads, so the answer ("Court 7,
 * 10:40 AM") shows without signal, marked with the time it was last good
 * ("Showing 10:32 AM"). Saved under the event's id and its link name, so a
 * notification's link finds what the Play card saved.
 */
import { clockText } from "./day-model";
import type { EventSnapshot, PlayerEventDay } from "./types";

export const DAY_CACHE_VERSION = 1;
/** A saved day is for the day itself: older than this it is not shown. */
export const DAY_CACHE_MAX_AGE_MS = 36 * 60 * 60_000;

export interface DayCacheEnvelope {
  readonly v: typeof DAY_CACHE_VERSION;
  /** When the answer was last good (ISO). */
  readonly savedAt: string;
  readonly day?: PlayerEventDay;
  readonly snapshot?: EventSnapshot;
}

export interface KeyValueStore {
  readonly getItem: (key: string) => Promise<string | null>;
  readonly setItem: (key: string, value: string) => Promise<void>;
  readonly removeItem: (key: string) => Promise<void>;
}

/** Whose day: `me`, or the junior's person id. */
export function dayCacheKey(target: string, personId?: string): string {
  return `duna.live.day.v${DAY_CACHE_VERSION}:${target}:${personId ?? "me"}`;
}

export function parseDayCache(
  raw: string | null,
  nowMs: number,
): DayCacheEnvelope | null {
  if (!raw) return null;
  try {
    const value = JSON.parse(raw) as Partial<DayCacheEnvelope> | null;
    if (!value || value.v !== DAY_CACHE_VERSION) return null;
    if (typeof value.savedAt !== "string") return null;
    const saved = Date.parse(value.savedAt);
    if (!Number.isFinite(saved) || nowMs - saved > DAY_CACHE_MAX_AGE_MS)
      return null;
    if (!value.day && !value.snapshot) return null;
    return value as DayCacheEnvelope;
  } catch {
    return null;
  }
}

export async function loadDayCache(
  store: KeyValueStore,
  target: string,
  personId: string | undefined,
  nowMs: number,
): Promise<DayCacheEnvelope | null> {
  const key = dayCacheKey(target, personId);
  const found = parseDayCache(
    await store.getItem(key).catch(() => null),
    nowMs,
  );
  if (!found) await store.removeItem(key).catch(() => undefined);
  return found;
}

/** Saves the answer under every name the event is opened by. */
export async function saveDayCache(
  store: KeyValueStore,
  input: {
    readonly day?: PlayerEventDay;
    readonly snapshot?: EventSnapshot;
    readonly personId?: string;
    readonly now: Date;
  },
): Promise<void> {
  const event = input.day?.event ?? input.snapshot?.event;
  if (!event) return;
  const envelope: DayCacheEnvelope = {
    v: DAY_CACHE_VERSION,
    savedAt: input.now.toISOString(),
    ...(input.day ? { day: input.day } : {}),
    ...(input.snapshot ? { snapshot: input.snapshot } : {}),
  };
  const body = JSON.stringify(envelope);
  await Promise.all(
    [event.id, event.slug].map((target) =>
      store
        .setItem(dayCacheKey(target, input.personId), body)
        .catch(() => undefined),
    ),
  );
}

/** "10:32 AM": when the saved answer was last good, in the event's time. */
export function showingAsOf(envelope: DayCacheEnvelope): string {
  const timezone =
    envelope.day?.event.timezone ?? envelope.snapshot?.event.timezone ?? "UTC";
  return clockText(envelope.savedAt, timezone);
}
