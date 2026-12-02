/**
 * What the arrival feature keeps on this device (AsyncStorage). Today's
 * commitments with the club places to watch for, what was already offered,
 * the last ETA sent, and how often the area was sent today. One position is
 * held here while a commitment is near (to tell "travelling" from "standing
 * still") and is removed with the plan; it never leaves the phone.
 */
import type { ArrivalCommitment } from "@duna/api";
import type { EtaReport, GeoPoint, LocationSwitches } from "@duna/core";
import AsyncStorage from "@react-native-async-storage/async-storage";
import type { LocationAsked } from "./arrival-model";

const KEYS = {
  plan: "duna.arrival.plan.v1",
  pending: "duna.arrival.pending.v1",
  asked: "duna.arrival.asked.v1",
  eta: "duna.arrival.eta.v1",
  nearby: "duna.arrival.nearby.v1",
} as const;

export interface ArrivalPlan {
  readonly commitments: readonly ArrivalCommitment[];
  readonly switches: LocationSwitches;
  /** Commitments a check-in was already offered for (`commitmentKey`). */
  readonly prompted: readonly string[];
  readonly savedAt: string;
}

export interface PendingPrompt {
  /** `commitmentKey` of what to offer. */
  readonly key: string;
  readonly placeId: string;
  readonly at: string;
}

export interface EtaMemory {
  readonly sent: Readonly<Record<string, EtaReport>>;
  /** Where the phone was at the last report. Device only. */
  readonly lastPoint?: GeoPoint;
}

export interface NearbyMemory {
  /** The local days of background area checks (two a day at most). */
  readonly sent: readonly string[];
}

async function read<T>(key: string, fallback: T): Promise<T> {
  try {
    const stored = await AsyncStorage.getItem(key);
    return stored ? (JSON.parse(stored) as T) : fallback;
  } catch {
    return fallback;
  }
}

const write = (key: string, value: unknown) =>
  AsyncStorage.setItem(key, JSON.stringify(value)).catch(() => undefined);

export const arrivalStore = {
  plan: () => read<ArrivalPlan | null>(KEYS.plan, null),
  savePlan: (plan: ArrivalPlan) => write(KEYS.plan, plan),
  pending: () => read<readonly PendingPrompt[]>(KEYS.pending, []),
  savePending: (list: readonly PendingPrompt[]) => write(KEYS.pending, list),
  asked: () => read<LocationAsked>(KEYS.asked, {}),
  saveAsked: (asked: LocationAsked) => write(KEYS.asked, asked),
  eta: () => read<EtaMemory>(KEYS.eta, { sent: {} }),
  saveEta: (memory: EtaMemory) => write(KEYS.eta, memory),
  nearby: () => read<NearbyMemory>(KEYS.nearby, { sent: [] }),
  saveNearby: (memory: NearbyMemory) => write(KEYS.nearby, memory),
  /** Nothing to watch for: the plan, the prompts and the position go. */
  async clearDay() {
    await AsyncStorage.multiRemove([KEYS.plan, KEYS.pending, KEYS.eta]).catch(
      () => undefined,
    );
  },
  /** Location turned off: everything but "asked" goes. */
  async clearAll() {
    await AsyncStorage.multiRemove([
      KEYS.plan,
      KEYS.pending,
      KEYS.eta,
      KEYS.nearby,
    ]).catch(() => undefined);
  },
};
