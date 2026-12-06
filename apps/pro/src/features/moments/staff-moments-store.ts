/**
 * Which staff moments this device has shown, and which "seen" marks still
 * have to reach the server (`operator.moments.markSeen`). If the store
 * cannot be read, no note is shown automatically.
 */
import AsyncStorage from "@react-native-async-storage/async-storage";
import { parseKeys, withKeys } from "./staff-moments-model";

const SEEN_KEY = "duna.pro.moments.seen.v1";
const UNSENT_KEY = "duna.pro.moments.unsent.v1";

let seen: string[] | null = null;
let unsent: string[] = [];
let hydrating: Promise<boolean> | undefined;

export function hydrateStaffMoments(): Promise<boolean> {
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

export const seenStaffMoments = (): ReadonlySet<string> => new Set(seen ?? []);
export const unsentStaffMoments = (): readonly string[] => unsent;

const save = (key: string, value: readonly string[]) =>
  AsyncStorage.setItem(key, JSON.stringify(value)).catch(() => undefined);

export function rememberStaffMoments(keys: readonly string[]) {
  seen = withKeys(seen ?? [], keys);
  unsent = withKeys(unsent, keys, 50);
  void save(SEEN_KEY, seen);
  void save(UNSENT_KEY, unsent);
}

export function settleStaffMoments(keys: readonly string[]) {
  unsent = unsent.filter((key) => !keys.includes(key));
  void save(UNSENT_KEY, unsent);
}
