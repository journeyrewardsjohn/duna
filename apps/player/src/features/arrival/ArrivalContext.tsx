/**
 * Arrival for the whole app: the switches, today's commitments, the
 * permission the phone has, and the two sheets (why Duna asks for location;
 * the check-in). Mounted once inside the shell. Every screen that offers
 * "Check in" or a location switch goes through here, so the system is never
 * asked before Duna's own screen has said why.
 */
import { AppState, Platform } from "react-native";
import type {
  ArrivalCommitment,
  ArrivalToday,
  LocationPreferences,
} from "@duna/api";
import {
  LOCATION_SWITCHES_OFF,
  type LocationSwitch,
  type LocationSwitches,
} from "@duna/core";
import { report } from "@duna/observability";
import * as Crypto from "expo-crypto";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { usePlayerRuntime } from "../../../runtime";
import {
  askAlways,
  askWhenInUse,
  readLocationPermission,
  stopArrivalOnDevice,
  syncArrivalDevice,
} from "./arrival-device";
import {
  commitmentKey,
  locationReminderDue,
  locationStep,
  type LocationAsked,
  type LocationPermission,
  type LocationStep,
} from "./arrival-model";
import { arrivalStore } from "./arrival-store";
import { ArrivalSheet } from "./ArrivalSheet";
import { LocationIntroSheet } from "./LocationIntroSheet";
import { LocationReminder } from "./LocationReminder";
import { useCommitmentActivity } from "./use-commitment-activity";

const UNKNOWN: LocationPermission = {
  whenInUse: "undetermined",
  always: "undetermined",
};

const previewId = (n: number) =>
  `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

/** The preview build: the screens with example people; nothing is read or sent. */
const PREVIEW_PREFERENCES: LocationPreferences = {
  me: {
    personId: previewId(1),
    displayName: "You",
    isJunior: false,
    under13: false,
    switches: LOCATION_SWITCHES_OFF,
    mayTurnOn: {
      arrivalCheckIn: true,
      shareEta: true,
      nearbySuggestions: true,
    },
    notes: [],
  },
  juniors: [
    {
      personId: previewId(2),
      displayName: "Mia L.",
      isJunior: true,
      under13: true,
      switches: LOCATION_SWITCHES_OFF,
      mayTurnOn: {
        arrivalCheckIn: true,
        shareEta: true,
        nearbySuggestions: false,
      },
      notes: [
        {
          key: "nearbySuggestions",
          text: "Not available for players under 13.",
        },
      ],
    },
  ],
};

export function previewCommitment(): ArrivalCommitment {
  const start = Date.now() + 25 * 60_000;
  return {
    organizationId: previewId(3),
    organizationName: "Pier Beach Club",
    personId: previewId(1),
    personName: "You",
    forJunior: false,
    target: { kind: "catalog-session", id: previewId(4) },
    label: "class",
    title: "Group training",
    startsAt: new Date(start).toISOString(),
    endsAt: new Date(start + 90 * 60_000).toISOString(),
    opensAt: new Date(start - 60 * 60_000).toISOString(),
    courtName: "Court 3",
    state: "ready",
    places: [],
    radiusMeters: 150,
    arrivalCheckIn: true,
    tapCheckIn: true,
    shareEta: false,
  };
}

/** Which switches the person is turning on through the intro. */
export interface LocationRequest {
  readonly keys: readonly LocationSwitch[];
  /** A junior the person is a guardian of; the phone's permission is not theirs. */
  readonly personId?: string;
}

export interface ArrivalValue {
  readonly ready: boolean;
  readonly live: boolean;
  readonly permission: LocationPermission;
  readonly preferences: LocationPreferences | null;
  readonly today: ArrivalToday | null;
  readonly failure: string | null;
  readonly busyKey: string | null;
  /** Turn a switch on or off. Turning on walks the permission steps first. */
  readonly setSwitch: (
    key: LocationSwitch,
    value: boolean,
    personId?: string,
  ) => Promise<void>;
  /** Duna's "why" screen, with these switches chosen. */
  readonly openIntro: (request?: LocationRequest) => void;
  /** The check-in sheet for one commitment (from a booking, or on arrival). */
  readonly openCheckIn: (
    commitment: ArrivalCommitment,
    arrived?: boolean,
  ) => void;
  /** Today's commitment for a booked thing, when the app knows one. */
  readonly commitmentFor: (targetId: string) => ArrivalCommitment | undefined;
  readonly refresh: () => Promise<void>;
}

const ArrivalContext = createContext<ArrivalValue | null>(null);

export function useArrival(): ArrivalValue {
  const value = useContext(ArrivalContext);
  if (!value) throw new Error("useArrival must be used inside ArrivalProvider");
  return value;
}

export function ArrivalProvider({
  children,
}: {
  readonly children: ReactNode;
}) {
  const { client, mode } = usePlayerRuntime();
  const live = mode === "live" && Boolean(client) && Platform.OS !== "web";
  const [permission, setPermission] = useState(UNKNOWN);
  const [asked, setAsked] = useState<LocationAsked>({});
  const [preferences, setPreferences] = useState<LocationPreferences | null>(
    live ? null : PREVIEW_PREFERENCES,
  );
  const [today, setToday] = useState<ArrivalToday | null>(null);
  const [ready, setReady] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [intro, setIntro] = useState<{
    readonly step: Exclude<
      LocationStep,
      "done" | "ask-when-in-use" | "ask-always"
    >;
    readonly request: LocationRequest;
  } | null>(null);
  const [checkIn, setCheckIn] = useState<{
    readonly commitment: ArrivalCommitment;
    readonly arrived: boolean;
  } | null>(null);
  const [reminder, setReminder] = useState(false);
  const lastSync = useRef(0);
  const switches: LocationSwitches =
    preferences?.me.switches ?? LOCATION_SWITCHES_OFF;

  const rememberAsked = useCallback(async (patch: LocationAsked) => {
    const next = { ...(await arrivalStore.asked()), ...patch };
    setAsked(next);
    await arrivalStore.saveAsked(next);
  }, []);

  const refresh = useCallback(async () => {
    if (!live || !client) {
      setReady(true);
      return;
    }
    try {
      const [nextPermission, nextAsked, nextPreferences, nextToday] =
        await Promise.all([
          readLocationPermission(),
          arrivalStore.asked(),
          client.player.arrival.preferences.query(),
          client.player.arrival.today.query({ at: new Date().toISOString() }),
        ]);
      setPermission(nextPermission);
      setAsked(nextAsked);
      setPreferences(nextPreferences);
      setToday(nextToday);
      setFailure(null);
      await syncArrivalDevice({
        today: nextToday,
        switches: nextPreferences.me.switches,
        permission: nextPermission,
      });
      // An arrival noticed in the background, or just now: offer the check-in.
      const pending = await arrivalStore.pending();
      const offer = pending
        .map((entry) =>
          nextToday.commitments.find(
            (commitment) => commitmentKey(commitment) === entry.key,
          ),
        )
        .find(
          (commitment) =>
            commitment &&
            commitment.state !== "checked-in" &&
            Date.parse(commitment.endsAt) > Date.now(),
        );
      await arrivalStore.savePending([]);
      if (offer) setCheckIn({ commitment: offer, arrived: true });
      setReminder(
        !offer &&
          locationReminderDue({
            permission: nextPermission,
            asked: nextAsked,
            hasCommitmentToday: nextToday.commitments.some(
              (commitment) => !commitment.forJunior,
            ),
          }),
      );
    } catch (error) {
      setFailure(report(error, { event: "player.arrival.refresh_failed" }));
    } finally {
      setReady(true);
    }
  }, [client, live]);

  useEffect(() => {
    const run = () => {
      // Opening the app counts; flicking between apps does not hammer it.
      if (Date.now() - lastSync.current < 45_000) return;
      lastSync.current = Date.now();
      void refresh();
    };
    run();
    const subscription = AppState.addEventListener("change", (next) => {
      if (next === "active") run();
    });
    return () => subscription.remove();
  }, [refresh]);

  const save = useCallback(
    async (key: LocationSwitch, value: boolean, personId?: string) => {
      if (!client) return;
      const next = await client.player.arrival.setPreference.mutate({
        key,
        value,
        ...(personId ? { personId } : {}),
        idempotencyKey: Crypto.randomUUID(),
      });
      setPreferences(next);
      return next;
    },
    [client],
  );

  /** Saves the switches, then brings the device in line with them. */
  const apply = useCallback(
    async (request: LocationRequest, nextPermission: LocationPermission) => {
      let latest = preferences;
      for (const key of request.keys) {
        latest = (await save(key, true, request.personId)) ?? latest;
      }
      if (latest && today) {
        await syncArrivalDevice({
          today,
          switches: latest.me.switches,
          permission: nextPermission,
        });
      }
      lastSync.current = 0;
      void refresh();
    },
    [preferences, refresh, save, today],
  );

  const advance = useCallback(
    async (
      request: LocationRequest,
      continued?: "intro" | "explain-always",
      current = permission,
    ) => {
      // A junior's switch is about the junior's phone: nothing is asked here.
      if (request.personId) {
        await apply(request, current);
        setIntro(null);
        return;
      }
      const step = locationStep({
        permission: current,
        asked,
        wantsBackground: request.keys.length > 0,
        continued,
      });
      if (step === "ask-when-in-use") {
        const next = await askWhenInUse();
        setPermission(next);
        await rememberAsked({ introAnswered: "continue" });
        if (next.whenInUse !== "granted") {
          setIntro(
            next.whenInUse === "denied" ? { step: "settings", request } : null,
          );
          return;
        }
        await apply(request, next);
        await advance(request, undefined, next);
        return;
      }
      if (step === "ask-always") {
        const next = await askAlways();
        setPermission(next);
        if (next.always !== "granted") {
          await rememberAsked({ alwaysDeclined: true });
        }
        await apply(request, next);
        setIntro(null);
        return;
      }
      if (step === "done") {
        await apply(request, current);
        setIntro(null);
        return;
      }
      setIntro({ step, request });
    },
    [apply, asked, permission, rememberAsked],
  );

  const guard = useCallback(async (key: string, run: () => Promise<void>) => {
    setBusyKey(key);
    setFailure(null);
    try {
      await run();
    } catch (error) {
      setFailure(report(error, { event: "player.arrival.switch_failed" }));
    } finally {
      setBusyKey(null);
    }
  }, []);

  /** The preview build: the switch moves on the screen and nowhere else. */
  const setPreview = useCallback(
    (keys: readonly LocationSwitch[], value: boolean, personId?: string) =>
      setPreferences((current) => {
        if (!current) return current;
        const change = (person: LocationPreferences["me"]) => ({
          ...person,
          switches: {
            ...person.switches,
            ...Object.fromEntries(keys.map((key) => [key, value])),
          },
        });
        return personId
          ? {
              ...current,
              juniors: current.juniors.map((junior) =>
                junior.personId === personId ? change(junior) : junior,
              ),
            }
          : { ...current, me: change(current.me) };
      }),
    [],
  );

  const setSwitch = useCallback(
    (key: LocationSwitch, value: boolean, personId?: string) =>
      guard(`${personId ?? "me"}:${key}`, async () => {
        if (!live) {
          if (value && !personId) {
            setIntro({ step: "intro", request: { keys: [key] } });
          } else setPreview([key], value, personId);
          return;
        }
        if (value) {
          await advance({ keys: [key], personId });
          return;
        }
        const next = await save(key, false, personId);
        if (!personId && next) {
          const left = next.me.switches;
          if (
            !left.arrivalCheckIn &&
            !left.shareEta &&
            !left.nearbySuggestions
          ) {
            await stopArrivalOnDevice();
          } else if (today) {
            await syncArrivalDevice({ today, switches: left, permission });
          }
        }
      }),
    [advance, guard, live, permission, save, setPreview, today],
  );

  const value = useMemo<ArrivalValue>(
    () => ({
      ready,
      live,
      permission,
      preferences,
      today,
      failure,
      busyKey,
      setSwitch,
      openIntro: (request) =>
        setIntro({
          step: permission.whenInUse === "denied" ? "settings" : "intro",
          request: request ?? {
            keys: ["arrivalCheckIn", "shareEta", "nearbySuggestions"],
          },
        }),
      openCheckIn: (commitment, arrived = false) =>
        setCheckIn({ commitment, arrived }),
      commitmentFor: (targetId) =>
        today?.commitments.find(
          (commitment) =>
            commitment.target.id === targetId && !commitment.forJunior,
        ),
      refresh: async () => {
        lastSync.current = Date.now();
        await refresh();
      },
    }),
    [
      busyKey,
      failure,
      live,
      permission,
      preferences,
      ready,
      refresh,
      setSwitch,
      today,
    ],
  );

  useCommitmentActivity({
    today,
    arrivedKey: checkIn?.arrived ? commitmentKey(checkIn.commitment) : null,
  });

  return (
    <ArrivalContext.Provider value={value}>
      {children}
      <LocationReminder
        onDismiss={() => {
          setReminder(false);
          void rememberAsked({ remindedAt: new Date().toISOString() });
        }}
        onOpen={() => {
          setReminder(false);
          void rememberAsked({ remindedAt: new Date().toISOString() });
          value.openIntro({ keys: ["arrivalCheckIn", "shareEta"] });
        }}
        visible={reminder && !intro && !checkIn}
      />
      <LocationIntroSheet
        initialKeys={intro?.request.keys ?? []}
        juniorName={
          intro?.request.personId
            ? preferences?.juniors.find(
                (junior) => junior.personId === intro.request.personId,
              )?.displayName
            : undefined
        }
        onClose={(answer) => {
          if (answer === "not-now" && intro?.step === "intro") {
            void rememberAsked({ introAnswered: "not-now" });
          }
          if (answer === "not-now" && intro?.step === "explain-always") {
            void rememberAsked({ alwaysDeclined: true });
            if (intro) void apply(intro.request, permission);
          }
          setIntro(null);
        }}
        onContinue={(keys) => {
          if (!intro || intro.step === "settings") return Promise.resolve();
          if (!live) {
            setPreview(keys, true);
            setIntro(null);
            return Promise.resolve();
          }
          const request = { ...intro.request, keys };
          const continued = intro.step;
          return guard("intro", () => advance(request, continued));
        }}
        step={intro?.step ?? null}
        switches={switches}
      />
      <ArrivalSheet
        arrived={checkIn?.arrived ?? false}
        commitment={checkIn?.commitment ?? null}
        onClose={() => {
          setCheckIn(null);
          lastSync.current = 0;
          void refresh();
        }}
        permission={permission}
      />
    </ArrivalContext.Provider>
  );
}
