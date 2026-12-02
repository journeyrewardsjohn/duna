/**
 * The two background tasks of arrival, defined when the app's JavaScript
 * loads (the entry imports this file) so iOS can wake them.
 *
 * - **Regions** (`duna-player-arrival-regions`): iOS region monitoring for
 *   the places of today's commitments. On entering one inside the check-in
 *   window it shows a local notification and leaves a note for the app to
 *   open the check-in sheet; it tells the server "arrived" when ETA sharing
 *   is on. The system does the watching: no GPS runs for this.
 * - **Moves** (`duna-player-arrival-moves`): the lowest-power location
 *   updates the system offers (cell and Wi-Fi accuracy, a 500 m filter,
 *   paused by the system when the phone is still). Each move reports a
 *   bucketed ETA for a commitment in its last hour and, at most twice a
 *   day, the city-sized area for nearby suggestions.
 *
 * Neither task logs or stores a position beyond the one the device keeps
 * to tell travelling from standing still (see arrival-store.ts).
 */
import { getStoredWorkOSMobileToken } from "@duna/mobile-auth";
import {
  geoDistanceMeters,
  nearbyBackgroundCheckDue,
  nearbyCell,
  planEtaReport,
  type GeoPoint,
} from "@duna/core";
import * as Location from "expo-location";
import * as Notifications from "expo-notifications";
import * as TaskManager from "expo-task-manager";
import { createDunaApiClient } from "../../../mobile-api";
import {
  arrivalNotice,
  arrivalPrompts,
  commitmentKey,
  nearestPlace,
} from "./arrival-model";
import { arrivalStore, type ArrivalPlan } from "./arrival-store";

export const ARRIVAL_REGION_TASK = "duna-player-arrival-regions";
export const ARRIVAL_MOVES_TASK = "duna-player-arrival-moves";

const authBaseUrl = (
  process.env.EXPO_PUBLIC_DUNA_AUTH_URL?.trim() ||
  process.env.EXPO_PUBLIC_DUNA_WEB_URL?.trim() ||
  "https://duna.coach"
).replace(/\/+$/, "");

const client = () =>
  createDunaApiClient(() => getStoredWorkOSMobileToken(authBaseUrl));

async function notify(
  content: { readonly title: string; readonly body: string },
  data: Record<string, unknown>,
) {
  const permission = await Notifications.getPermissionsAsync().catch(
    () => undefined,
  );
  if (!permission?.granted) return;
  await Notifications.scheduleNotificationAsync({
    content: { ...content, data, sound: true },
    trigger: null,
  }).catch(() => undefined);
}

function localDay(now: Date): string {
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}

/** Arrived at a place: offer the check-in and say "arrived" if shared. */
export async function handleArrival(
  placeId: string,
  now = new Date(),
): Promise<void> {
  const plan = await arrivalStore.plan();
  if (!plan) return;
  const offers = plan.switches.arrivalCheckIn
    ? arrivalPrompts({
        commitments: plan.commitments,
        placeId,
        now,
        prompted: plan.prompted,
      })
    : [];
  if (offers.length > 0) {
    const keys = offers.map(commitmentKey);
    await arrivalStore.savePlan({
      ...plan,
      prompted: [...plan.prompted, ...keys],
    });
    const pending = await arrivalStore.pending();
    await arrivalStore.savePending([
      ...pending.filter((entry) => !keys.includes(entry.key)),
      ...keys.map((key) => ({ key, placeId, at: now.toISOString() })),
    ]);
    // One notification, for the soonest; the sheet lists the rest.
    await notify(arrivalNotice(offers[0]!), { arrival: true });
  }
  const memory = await arrivalStore.eta();
  const sent = { ...memory.sent };
  for (const commitment of plan.commitments) {
    if (!commitment.places.some((place) => place.id === placeId)) continue;
    const key = commitmentKey(commitment);
    const report = planEtaReport({
      shareEta: commitment.shareEta,
      now,
      startsAt: commitment.startsAt,
      endsAt: commitment.endsAt,
      distanceMeters: 0,
      radiusMeters: commitment.radiusMeters,
      last: sent[key],
    });
    if (!report) continue;
    const saved = await client()
      .player.arrival.reportEta.mutate({
        organizationId: commitment.organizationId,
        target: commitment.target,
        ...(commitment.forJunior ? { forPersonId: commitment.personId } : {}),
        status: "arrived",
      })
      .catch(() => undefined);
    if (saved) sent[key] = report;
  }
  await arrivalStore.saveEta({ ...memory, sent });
}

/** The phone moved: bucketed ETAs for the next hour, and the nearby area. */
export async function handleMove(
  position: GeoPoint,
  now = new Date(),
  plan?: ArrivalPlan | null,
): Promise<void> {
  const current = plan === undefined ? await arrivalStore.plan() : plan;
  const memory = await arrivalStore.eta();
  const moved = memory.lastPoint
    ? geoDistanceMeters(memory.lastPoint, position)
    : undefined;
  const sent = { ...memory.sent };
  let reported = false;
  for (const commitment of current?.commitments ?? []) {
    if (commitment.state === "checked-in") continue;
    const nearest = nearestPlace(commitment, position);
    if (!nearest) continue;
    const key = commitmentKey(commitment);
    const report = planEtaReport({
      shareEta: commitment.shareEta,
      now,
      startsAt: commitment.startsAt,
      endsAt: commitment.endsAt,
      distanceMeters: nearest.meters,
      radiusMeters: commitment.radiusMeters,
      movedMeters: moved,
      last: sent[key],
    });
    if (!report) continue;
    const saved = await client()
      .player.arrival.reportEta.mutate({
        organizationId: commitment.organizationId,
        target: commitment.target,
        ...(commitment.forJunior ? { forPersonId: commitment.personId } : {}),
        ...report,
      })
      .catch(() => undefined);
    if (saved) {
      sent[key] = report;
      reported = true;
    }
  }
  if (reported || !memory.lastPoint) {
    await arrivalStore.saveEta({ sent, lastPoint: position });
  }
  if (current?.switches.nearbySuggestions) {
    await reportArea(position, "background", now);
  }
}

/** Send the city-sized cell (never the position) and show the one notice. */
export async function reportArea(
  position: GeoPoint,
  source: "open" | "background",
  now = new Date(),
) {
  const memory = await arrivalStore.nearby();
  const today = localDay(now);
  if (
    source === "background" &&
    !nearbyBackgroundCheckDue({ today, sent: memory.sent })
  ) {
    return undefined;
  }
  const answer = await client()
    .player.arrival.reportArea.mutate({
      cell: nearbyCell(position),
      source,
      timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC",
    })
    .catch(() => undefined);
  if (!answer) return undefined;
  if (source === "background") {
    await arrivalStore.saveNearby({
      sent: [...memory.sent.filter((day) => day === today), today],
    });
  }
  if (answer.notice) await notify(answer.notice, { nearby: true });
  return answer;
}

interface RegionTaskData {
  readonly eventType?: Location.GeofencingEventType;
  readonly region?: Location.LocationRegion;
}

if (!TaskManager.isTaskDefined(ARRIVAL_REGION_TASK)) {
  TaskManager.defineTask<RegionTaskData>(
    ARRIVAL_REGION_TASK,
    async ({ data, error }) => {
      if (error || data?.eventType !== Location.GeofencingEventType.Enter) {
        return;
      }
      const identifier = data.region?.identifier ?? "";
      if (!identifier.startsWith("duna-arrival:")) return;
      await handleArrival(identifier.slice("duna-arrival:".length)).catch(
        () => undefined,
      );
    },
  );
}

interface MovesTaskData {
  readonly locations?: readonly Location.LocationObject[];
}

if (!TaskManager.isTaskDefined(ARRIVAL_MOVES_TASK)) {
  TaskManager.defineTask<MovesTaskData>(
    ARRIVAL_MOVES_TASK,
    async ({ data, error }) => {
      const location = data?.locations?.at(-1);
      if (error || !location) return;
      await handleMove({
        latitude: location.coords.latitude,
        longitude: location.coords.longitude,
      }).catch(() => undefined);
    },
  );
}
