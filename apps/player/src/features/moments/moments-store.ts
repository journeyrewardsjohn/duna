/**
 * Which moments this device has shown, and which "seen" marks still have to
 * reach the server. The device's own set is what stops a moment replaying
 * while offline; the server's ledger (`player.moments.markSeen`) is what
 * stops it on another device. If the store cannot be read nothing is shown
 * automatically (a celebration is never replayed because storage failed).
 */
import AsyncStorage from "@react-native-async-storage/async-storage";
import { parseKeys, withKeys } from "./moments-model";

const SEEN_KEY = "duna.player.moments.seen.v1";
const UNSENT_KEY = "duna.player.moments.unsent.v1";

let seen: string[] | null = null;
let unsent: string[] = [];
let hydrating: Promise<boolean> | undefined;

/** Reads the device's record once. False: it could not be read. */
export function hydrateMoments(): Promise<boolean> {
  hydrating ??= (async () => {
    try {
      const [storedSeen, storedUnsent] = await Promise.all([
        AsyncStorage.getItem(SEEN_KEY),
        AsyncStorage.getItem(UNSENT_KEY),
      ]);
      seen = parseKeys(storedSeen);
      unsent = parseKeys(storedUnsent);
      return true;
    } catch {
      hydrating = undefined;
      return false;
    }
  })();
  return hydrating;
}

/** The device's record has been read: "not seen" can be trusted. */
export function momentsHydrated(): boolean {
  return seen !== null;
}

export function seenMoments(): ReadonlySet<string> {
  return new Set(seen ?? []);
}

export function unsentMoments(): readonly string[] {
  return unsent;
}

const save = (key: string, value: readonly string[]) =>
  AsyncStorage.setItem(key, JSON.stringify(value)).catch(() => undefined);

/** Shown on this device: never again here, and owed to the server. */
export function rememberMoments(keys: readonly string[]) {
  seen = withKeys(seen ?? [], keys);
  unsent = withKeys(unsent, keys, 50);
  void save(SEEN_KEY, seen);
  void save(UNSENT_KEY, unsent);
}

/** The server has these now. */
export function settleMoments(keys: readonly string[]) {
  unsent = unsent.filter((key) => !keys.includes(key));
  void save(UNSENT_KEY, unsent);
}
