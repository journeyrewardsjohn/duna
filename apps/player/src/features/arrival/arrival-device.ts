/**
 * Arrival's hands on the device: reading and asking for the location
 * permission, registering today's regions (and removing yesterday's),
 * starting and stopping the low-power moves task, and taking the one
 * position a check-in "by arrival" sends. No position is logged.
 */
import type { ArrivalToday, CheckInArrivalEvidence } from "@duna/api";
import { ARRIVAL_ETA_HORIZON_MINUTES, type LocationSwitches } from "@duna/core";
import * as Location from "expo-location";
import * as TaskManager from "expo-task-manager";
import { Linking, Platform } from "react-native";
import {
  commitmentKey,
  nearestPlace,
  planRegions,
  type LocationPermission,
  type PermissionAnswer,
} from "./arrival-model";
import { arrivalStore } from "./arrival-store";
import {
  ARRIVAL_MOVES_TASK,
  ARRIVAL_REGION_TASK,
  handleArrival,
  handleMove,
  reportArea,
} from "./arrival-tasks";

const answer = (status: Location.PermissionStatus): PermissionAnswer =>
  status === Location.PermissionStatus.GRANTED
    ? "granted"
    : status === Location.PermissionStatus.DENIED
      ? "denied"
      : "undetermined";

export async function readLocationPermission(): Promise<LocationPermission> {
  if (Platform.OS === "web") {
    return { whenInUse: "denied", always: "denied" };
  }
  try {
    const [foreground, background] = await Promise.all([
      Location.getForegroundPermissionsAsync(),
      Location.getBackgroundPermissionsAsync(),
    ]);
    return {
      whenInUse: answer(foreground.status),
      always: answer(background.status),
    };
  } catch {
    return { whenInUse: "undetermined", always: "undetermined" };
  }
}

/** The system's "While Using" question. Only ever called after the intro. */
export async function askWhenInUse(): Promise<LocationPermission> {
  await Location.requestForegroundPermissionsAsync().catch(() => undefined);
  return readLocationPermission();
}

/** The system's "Always" question. Only ever called after its own screen. */
export async function askAlways(): Promise<LocationPermission> {
  await Location.requestBackgroundPermissionsAsync().catch(() => undefined);
  return readLocationPermission();
}

export const openSystemSettings = () =>
  Linking.openSettings().catch(() => undefined);

/** One fresh, precise position, for a check-in by arrival. */
export async function takeArrivalEvidence(): Promise<
  CheckInArrivalEvidence | undefined
> {
  try {
    const location = await Location.getCurrentPositionAsync({
      accuracy: Location.Accuracy.High,
    });
    return {
      latitude: location.coords.latitude,
      longitude: location.coords.longitude,
      accuracyMeters: Math.min(
        5000,
        Math.max(0, location.coords.accuracy ?? 5000),
      ),
      capturedAt: new Date(
        Math.min(location.timestamp, Date.now()),
      ).toISOString(),
    };
  } catch {
    return undefined;
  }
}

async function stopRegions() {
  if (await Location.hasStartedGeofencingAsync(ARRIVAL_REGION_TASK)) {
    await Location.stopGeofencingAsync(ARRIVAL_REGION_TASK);
  }
}

async function stopMoves() {
  if (await Location.hasStartedLocationUpdatesAsync(ARRIVAL_MOVES_TASK)) {
    await Location.stopLocationUpdatesAsync(ARRIVAL_MOVES_TASK);
  }
}

/** Everything off on this device (a switch went off, or the person signed out). */
export async function stopArrivalOnDevice() {
  await Promise.all([
    stopRegions().catch(() => undefined),
    stopMoves().catch(() => undefined),
  ]);
  await arrivalStore.clearAll();
}

/**
 * Bring the device in line with today: save the plan, register exactly the
 * regions it needs (anything else is removed), run the moves task only
 * while something needs it, and, with the app open, act on where the phone
 * is now. Returns nothing about the position.
 */
export async function syncArrivalDevice(input: {
  readonly today: ArrivalToday;
  readonly switches: LocationSwitches;
  readonly permission: LocationPermission;
  readonly now?: Date;
}): Promise<void> {
  const now = input.now ?? new Date();
  const { permission, switches } = input;
  const previous = await arrivalStore.plan();
  const keys = new Set(input.today.commitments.map(commitmentKey));
  const plan = {
    commitments: input.today.commitments,
    switches,
    prompted: (previous?.prompted ?? []).filter((key) => keys.has(key)),
    savedAt: now.toISOString(),
  };
  const anyOn =
    switches.arrivalCheckIn || switches.shareEta || switches.nearbySuggestions;
  if (!anyOn || permission.whenInUse !== "granted") {
    await stopArrivalOnDevice();
    return;
  }
  await arrivalStore.savePlan(plan);
  const background =
    permission.always === "granted" && (await TaskManager.isAvailableAsync());
  const regions = background ? planRegions(plan.commitments, now) : [];
  try {
    if (regions.length > 0) {
      // Replaces the whole set: yesterday's places are gone with this call.
      await Location.startGeofencingAsync(
        ARRIVAL_REGION_TASK,
        regions.map((region) => ({
          ...region,
          notifyOnEnter: true,
          notifyOnExit: false,
        })),
      );
    } else {
      await stopRegions();
    }
    const horizon = ARRIVAL_ETA_HORIZON_MINUTES * 60_000;
    const travelling = plan.commitments.some(
      (commitment) =>
        commitment.shareEta &&
        commitment.state !== "checked-in" &&
        Date.parse(commitment.startsAt) - now.getTime() <=
          horizon + 30 * 60_000 &&
        Date.parse(commitment.endsAt) > now.getTime(),
    );
    if (background && (travelling || switches.nearbySuggestions)) {
      if (
        !(await Location.hasStartedLocationUpdatesAsync(ARRIVAL_MOVES_TASK))
      ) {
        await Location.startLocationUpdatesAsync(ARRIVAL_MOVES_TASK, {
          // Cell and Wi-Fi only: the closest the system offers to its
          // significant-change service. No GPS, and paused when still.
          accuracy: Location.Accuracy.Lowest,
          activityType: Location.ActivityType.Other,
          distanceInterval: travelling ? 500 : 5_000,
          deferredUpdatesDistance: travelling ? 500 : 5_000,
          deferredUpdatesInterval: 5 * 60_000,
          pausesUpdatesAutomatically: true,
          showsBackgroundLocationIndicator: false,
        });
      }
    } else {
      await stopMoves();
    }
  } catch {
    // Region monitoring can be refused by the system; the app still works
    // when it is open.
  }
  if (plan.commitments.length === 0 && !switches.nearbySuggestions) {
    await arrivalStore.clearDay();
    return;
  }
  // The app is open: one balanced position, used and dropped.
  const location = await Location.getCurrentPositionAsync({
    accuracy: Location.Accuracy.Balanced,
  }).catch(() => undefined);
  if (!location) return;
  const position = {
    latitude: location.coords.latitude,
    longitude: location.coords.longitude,
  };
  for (const commitment of plan.commitments) {
    const nearest = nearestPlace(commitment, position);
    if (nearest && nearest.meters <= commitment.radiusMeters) {
      await handleArrival(nearest.placeId, now);
    }
  }
  await handleMove(position, now, {
    ...plan,
    // Opening the app has its own area report below.
    switches: { ...switches, nearbySuggestions: false },
  });
  if (switches.nearbySuggestions) await reportArea(position, "open", now);
}
