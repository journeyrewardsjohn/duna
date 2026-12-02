/**
 * A Live Activity for your own next commitment: what it is, when, the court
 * if known, and "Check in" once you have arrived. Started only for someone
 * who already turned Live Activities on, for a commitment within the hour,
 * and ended when it starts or is checked in. Updated from the app (on
 * arrival and on check-in), so it needs no location of its own.
 */
import type { ArrivalToday } from "@duna/api";
import { ARRIVAL_ETA_HORIZON_MINUTES } from "@duna/core";
import { useEffect, useRef } from "react";
import { Platform } from "react-native";
import { startDunaLiveActivity } from "../../../live-activities";
import { hasLiveActivityOptIn } from "../../../live-activity-preference";
import { clockTime, commitmentKey } from "./arrival-model";

type Activity = NonNullable<Awaited<ReturnType<typeof startDunaLiveActivity>>>;

export function useCommitmentActivity(input: {
  readonly today: ArrivalToday | null;
  /** The commitment the phone has just arrived for, if any. */
  readonly arrivedKey: string | null;
}) {
  const current = useRef<{
    key: string;
    activity: Activity;
    phase: string;
  } | null>(null);
  const next = input.today?.commitments.find(
    (commitment) =>
      !commitment.forJunior &&
      Date.parse(commitment.endsAt) > Date.now() &&
      Date.parse(commitment.startsAt) - Date.now() <=
        ARRIVAL_ETA_HORIZON_MINUTES * 60_000,
  );
  const key = next ? commitmentKey(next) : null;
  const phase = !next
    ? "none"
    : next.state === "checked-in"
      ? "checked-in"
      : input.arrivedKey === key
        ? "arrived"
        : "prepare";
  const title = next?.title;
  const startsAt = next?.startsAt;
  const subtitle = next?.courtName ?? next?.placeName ?? next?.organizationName;
  const subjectId = next?.target.id;

  useEffect(() => {
    if (Platform.OS !== "ios") return;
    let cancelled = false;
    const end = () => {
      const running = current.current;
      current.current = null;
      if (running)
        void running.activity.end("immediate").catch(() => undefined);
    };
    if (!key || !title || !startsAt || !subjectId || phase === "none") {
      end();
      return;
    }
    const props = {
      subjectId,
      kind: "upcoming" as const,
      title,
      subtitle: subtitle ?? "Duna",
      status:
        phase === "checked-in"
          ? "Checked in"
          : phase === "arrived"
            ? "You're here. Check in"
            : `Starts ${clockTime(startsAt)}`,
      startsAt,
      startsAtLabel: clockTime(startsAt),
      phase: phase === "prepare" ? ("prepare" as const) : ("arrived" as const),
      ...(subtitle ? { venueName: subtitle } : {}),
    };
    void (async () => {
      if (current.current && current.current.key !== key) end();
      if (current.current) {
        if (current.current.phase === phase) return;
        current.current.phase = phase;
        await current.current.activity
          .update({ ...props, updatedAt: new Date().toISOString() })
          .catch(() => undefined);
        return;
      }
      if (phase === "checked-in" || !(await hasLiveActivityOptIn())) return;
      const activity = await startDunaLiveActivity(props).catch(() => null);
      if (!activity) return;
      if (cancelled) {
        void activity.end("immediate").catch(() => undefined);
        return;
      }
      current.current = { key, activity, phase };
    })();
    // It ends by itself when the commitment starts.
    const timer = setTimeout(
      end,
      Math.max(1_000, Date.parse(startsAt) - Date.now()),
    );
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [key, phase, startsAt, subjectId, subtitle, title]);
}
