"use client";

import type { CheckInMatch, CheckInPerson, CheckInResolve } from "@duna/api";
import { log, report } from "@duna/observability";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  confirmCheckInAction,
  resolveCheckInAction,
} from "@/app/(next)/(hq)/schedule/check-in/actions";
import { cueFor, type Cue, type Method } from "./check-in-model";

interface ScanInput {
  readonly code?: string;
  readonly personId?: string;
  readonly method: Method;
}

interface Pending {
  readonly kind: "resolve" | "confirm";
  readonly scan: ScanInput;
  readonly at: string;
  readonly match?: CheckInMatch;
  readonly overrideReason?: string;
  readonly idempotencyKey?: string;
  readonly resolve?: CheckInResolve;
}

export type CheckInView =
  | { readonly kind: "idle" }
  | { readonly kind: "reading" }
  | {
      readonly kind: "result";
      readonly resolve: CheckInResolve;
      /** The match being confirmed, while the call is out. */
      readonly confirming?: CheckInMatch;
      /** Why the last confirm was refused, in words. */
      readonly refused?: string;
    }
  | {
      readonly kind: "done";
      readonly person: CheckInPerson;
      readonly match: CheckInMatch;
      readonly checkedInAt: string;
      /** They were already checked in; nothing was recorded again. */
      readonly already: boolean;
    }
  | {
      readonly kind: "problem";
      readonly message: string;
      readonly reference?: string;
      /** The scan is kept and can be sent again. */
      readonly kept: boolean;
      readonly offline: boolean;
    };

export interface CheckedIn {
  readonly id: string;
  readonly person: CheckInPerson;
  readonly match: CheckInMatch;
  readonly checkedInAt: string;
  readonly overridden: boolean;
}

const OFFLINE_WORDS =
  "Can't check in right now: this device is offline. The scan is kept and will be sent when you're back.";
const UNREACHABLE_WORDS =
  "Can't check in right now: Duna could not be reached. The scan is kept; try again.";

/**
 * One scan from start to finish, for the station and for the sheet that
 * pops anywhere in HQ: resolve, show, confirm (or be refused), done. A scan
 * that could not be sent is kept in memory and sent again on Retry or when
 * the device is back online; nothing is checked in until Duna says so.
 */
export function useCheckIn(options: {
  readonly placeId?: string;
  readonly onCue?: (cue: Cue) => void;
  readonly onCheckedIn?: (entry: CheckedIn) => void;
}) {
  const [view, setView] = useState<CheckInView>({ kind: "idle" });
  const pending = useRef<Pending | null>(null);
  const run = useRef(0);
  const callbacks = useRef(options);
  useEffect(() => {
    callbacks.current = options;
  });

  const problem = useCallback(
    (
      message: string,
      extra: { reference?: string; kept: boolean; offline?: boolean },
    ) => {
      callbacks.current.onCue?.("attention");
      setView({
        kind: "problem",
        message,
        kept: extra.kept,
        offline: extra.offline ?? false,
        ...(extra.reference ? { reference: extra.reference } : {}),
      });
    },
    [],
  );

  const resolve = useCallback(
    async (scan: ScanInput, at: string) => {
      const mine = (run.current += 1);
      pending.current = { kind: "resolve", scan, at };
      if (typeof navigator !== "undefined" && navigator.onLine === false) {
        problem(OFFLINE_WORDS, { kept: true, offline: true });
        return;
      }
      setView({ kind: "reading" });
      try {
        const answer = await resolveCheckInAction({
          ...(scan.code ? { code: scan.code } : {}),
          ...(scan.personId ? { personId: scan.personId } : {}),
          ...(callbacks.current.placeId
            ? { placeId: callbacks.current.placeId }
            : {}),
          at,
        });
        if (mine !== run.current) return;
        if (!answer.ok) {
          pending.current = null;
          problem(answer.message, {
            reference: answer.reference,
            kept: false,
          });
          return;
        }
        pending.current = null;
        const cue = cueFor(answer.data);
        if (cue) callbacks.current.onCue?.(cue);
        log.info("hq.checkIn.scan.resolved", {
          outcome: answer.data.outcome,
          matches: answer.data.matches.length,
          method: scan.method,
        });
        setView({ kind: "result", resolve: answer.data });
        pending.current = { kind: "resolve", scan, at, resolve: answer.data };
      } catch (error) {
        if (mine !== run.current) return;
        report(error, { event: "hq.checkIn.resolve.unreachable" });
        problem(UNREACHABLE_WORDS, { kept: true });
      }
    },
    [problem],
  );

  const scan = useCallback(
    (input: ScanInput) => resolve(input, new Date().toISOString()),
    [resolve],
  );

  const confirm = useCallback(
    async (match: CheckInMatch, overrideReason?: string, reuseKey?: string) => {
      const current = pending.current;
      const resolved = current?.resolve;
      if (!current || !resolved?.person) return;
      const idempotencyKey = reuseKey ?? crypto.randomUUID();
      const mine = (run.current += 1);
      pending.current = {
        ...current,
        kind: "confirm",
        match,
        overrideReason,
        idempotencyKey,
      };
      if (typeof navigator !== "undefined" && navigator.onLine === false) {
        problem(OFFLINE_WORDS, { kept: true, offline: true });
        return;
      }
      setView({ kind: "result", resolve: resolved, confirming: match });
      try {
        const answer = await confirmCheckInAction({
          personId: resolved.person.id,
          target: match.target,
          ...(overrideReason ? { overrideReason } : {}),
          ...(callbacks.current.placeId
            ? { placeId: callbacks.current.placeId }
            : {}),
          at: current.at,
          method: current.scan.method,
          idempotencyKey,
        });
        if (mine !== run.current) return;
        if (!answer.ok) {
          pending.current = { ...current, kind: "resolve" };
          callbacks.current.onCue?.("attention");
          setView({
            kind: "result",
            resolve: resolved,
            refused: `${answer.message}${answer.reference ? ` Reference ${answer.reference}.` : ""}`,
          });
          return;
        }
        if (answer.data.status === "refused") {
          pending.current = { ...current, kind: "resolve" };
          callbacks.current.onCue?.("attention");
          setView({
            kind: "result",
            resolve: resolved,
            refused:
              answer.data.refusal?.message ??
              "This could not be checked in. Nothing was recorded.",
          });
          return;
        }
        pending.current = null;
        const already = answer.data.status === "already-checked-in";
        const checkedInAt = answer.data.checkedInAt ?? current.at;
        callbacks.current.onCue?.(already ? "attention" : "success");
        if (!already) {
          callbacks.current.onCheckedIn?.({
            id: idempotencyKey,
            person: resolved.person,
            match,
            checkedInAt,
            overridden: Boolean(overrideReason),
          });
        }
        setView({
          kind: "done",
          person: resolved.person,
          match,
          checkedInAt,
          already,
        });
      } catch (error) {
        if (mine !== run.current) return;
        report(error, { event: "hq.checkIn.confirm.unreachable" });
        problem(UNREACHABLE_WORDS, { kept: true });
      }
    },
    [problem],
  );

  /** Sends the kept scan again (the same idempotency key for a confirm). */
  const retry = useCallback(() => {
    const kept = pending.current;
    if (!kept) return;
    if (kept.kind === "confirm" && kept.match) {
      void confirm(kept.match, kept.overrideReason, kept.idempotencyKey);
    } else {
      void resolve(kept.scan, kept.at);
    }
  }, [confirm, resolve]);

  const reset = useCallback(() => {
    run.current += 1;
    pending.current = null;
    setView({ kind: "idle" });
  }, []);

  // Back online with a scan kept: send it without being asked.
  const offline = view.kind === "problem" && view.offline;
  useEffect(() => {
    if (!offline) return;
    window.addEventListener("online", retry);
    return () => window.removeEventListener("online", retry);
  }, [offline, retry]);

  return { view, scan, confirm, retry, reset };
}
