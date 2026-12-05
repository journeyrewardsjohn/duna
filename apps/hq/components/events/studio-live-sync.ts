"use client";

import { report } from "@duna/observability";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  setDivisionPrizesAction,
  setEntryAccessAction,
  setCommunityStreamsAction,
  setScoreAccessAction,
  setSpectatorCourtsAction,
  studioLiveAction,
} from "@/app/(next)/(hq)/events/live-event-actions";
import type { Prizes } from "./live-words";
import {
  DEFAULT_LIVE,
  liveChanges,
  liveFromServer,
  liveOf,
  type StudioLive,
} from "./studio-live";
import type { StudioLiveInfo } from "./studio-parts";

interface SavedDivision {
  readonly key: string;
  readonly id?: string;
  readonly name: string;
  readonly age: { readonly enabled: boolean; readonly maximum: number | null };
}

/**
 * Keeps the event setup and Duna Live in step (H-LIVE-2). It reads what
 * Duna holds for a saved event (the club's memberships, the entry rules,
 * who may keep score, the prize tables) and, after each save of the draft,
 * sends only what the person changed. An event that is not saved yet has
 * nothing to read: what is set stays in the draft until it is.
 *
 * A setting Duna refuses does not fail the draft's save: the setup says
 * which one was not stored, in the server's words, and offers to try again.
 */
export function useStudioLive(input: {
  readonly demo: boolean;
  readonly sessionId: string | undefined;
  readonly canSetPrizes: boolean;
  /** The draft's divisions with the ids Duna gave them. */
  readonly divisionsOf: () => readonly SavedDivision[];
  /** Puts what Duna holds into a draft that has no settings of its own yet. */
  readonly hydrate: (live: StudioLive) => void;
}): {
  readonly info: StudioLiveInfo;
  /** After the draft is saved: store what changed. */
  readonly apply: (
    value: { readonly live?: StudioLive },
    sessionId: string,
  ) => Promise<void>;
} {
  const { demo, sessionId, canSetPrizes } = input;
  const [state, setState] = useState<StudioLiveInfo["state"]>(
    sessionId ? "loading" : "unsaved",
  );
  const [memberships, setMemberships] = useState<StudioLiveInfo["memberships"]>(
    [],
  );
  const [prizes, setPrizes] = useState<Prizes>();
  const [failure, setFailure] = useState<{
    readonly message?: string;
    readonly reference?: string;
  }>({});
  const [unsaved, setUnsaved] = useState<readonly string[]>([]);
  const saved = useRef<StudioLive>(DEFAULT_LIVE);
  const last = useRef<{ readonly live?: StudioLive }>({});
  const divisionsOf = useRef(input.divisionsOf);
  divisionsOf.current = input.divisionsOf;
  const hydrate = useRef(input.hydrate);
  hydrate.current = input.hydrate;

  const load = useCallback(
    async (id: string | undefined) => {
      if (!id && !demo) {
        setState("unsaved");
        return;
      }
      if (id)
        setState((current) => (current === "ready" ? current : "loading"));
      const answer = await studioLiveAction(id ? { sessionId: id } : {});
      if (!answer.ok) {
        // A role that may not read it simply has nothing to show here.
        setState(
          id ? (answer.code === "denied" ? "ready" : "failed") : "unsaved",
        );
        setFailure({ message: answer.message, reference: answer.reference });
        return;
      }
      setMemberships(answer.data.memberships);
      setFailure({});
      if (!id || !answer.data.entry || !answer.data.scoreAccess) {
        setState("unsaved");
        return;
      }
      setPrizes(answer.data.prizes);
      saved.current = liveFromServer({
        scoreAccess: answer.data.scoreAccess,
        ...(answer.data.streams ? { streams: answer.data.streams } : {}),
        ...(answer.data.spectatorCourts !== undefined
          ? { spectatorCourts: answer.data.spectatorCourts }
          : {}),
        entry: answer.data.entry,
        prizes: answer.data.prizes?.divisions ?? [],
        divisions: divisionsOf.current(),
      });
      hydrate.current(saved.current);
      setState("ready");
    },
    [demo],
  );

  useEffect(() => {
    void load(sessionId).catch((error: unknown) => {
      void report(error, { event: "hq.events.studio_live_load_failed" });
      setState(sessionId ? "failed" : "unsaved");
    });
  }, [load, sessionId]);

  const apply = useCallback(
    async (value: { readonly live?: StudioLive }, id: string) => {
      last.current = value;
      const divisions = divisionsOf.current();
      const changes = liveChanges({
        live: liveOf(value),
        saved: saved.current,
        divisions,
        canSetPrizes,
      });
      const failed: string[] = [];
      let reference: string | undefined;
      const run = async (
        what: string,
        call: () => Promise<
          | { readonly ok: true }
          | {
              readonly ok: false;
              readonly message: string;
              readonly reference?: string;
            }
        >,
      ) => {
        const answer = await call().catch(() => ({
          ok: false as const,
          message: "We couldn't reach Duna. Nothing was changed.",
          reference: undefined,
        }));
        if (!answer.ok) {
          failed.push(`${what}: ${answer.message}`);
          reference = answer.reference ?? reference;
        }
      };
      const key = () => crypto.randomUUID();
      if (changes.scoreAccess) {
        const access = changes.scoreAccess;
        await run("Who may keep score", () =>
          setScoreAccessAction({
            sessionId: id,
            access,
            idempotencyKey: key(),
          }),
        );
      }
      if (changes.streams) {
        const setting = changes.streams;
        await run("Streams on matches", () =>
          setCommunityStreamsAction({
            sessionId: id,
            setting,
            idempotencyKey: key(),
          }),
        );
      }
      if (changes.spectatorCourts !== undefined) {
        const visible = changes.spectatorCourts;
        await run("Spectators see court numbers", () =>
          setSpectatorCourtsAction({
            sessionId: id,
            visible,
            idempotencyKey: key(),
          }),
        );
      }
      if (changes.entry) {
        const rule = changes.entry;
        await run("Who can enter", () =>
          setEntryAccessAction({
            sessionId: id,
            rule,
            idempotencyKey: key(),
          }),
        );
      }
      for (const change of changes.divisions) {
        const name =
          divisions.find((division) => division.key === change.key)?.name ||
          "A division";
        if (change.entry) {
          const rule =
            change.entry === "inherit"
              ? ({ inherit: true } as const)
              : change.entry;
          await run(`Who can enter ${name}`, () =>
            setEntryAccessAction({
              sessionId: id,
              divisionId: change.divisionId,
              rule,
              idempotencyKey: key(),
            }),
          );
        }
        if (change.prize) {
          const prize = change.prize;
          await run(`${name} prize money`, () =>
            setDivisionPrizesAction({
              sessionId: id,
              divisionId: change.divisionId,
              prize,
              idempotencyKey: key(),
            }),
          );
        }
      }
      setUnsaved(failed);
      setFailure((current) =>
        reference ? { ...current, reference } : current,
      );
      if (
        changes.scoreAccess ||
        changes.spectatorCourts !== undefined ||
        changes.entry ||
        changes.divisions.length > 0 ||
        failed.length > 0
      )
        await load(id).catch(() => setState("failed"));
    },
    [canSetPrizes, load],
  );

  return {
    info: {
      state,
      memberships,
      ...(prizes ? { prizes } : {}),
      ...(failure.message ? { message: failure.message } : {}),
      ...(failure.reference ? { reference: failure.reference } : {}),
      unsaved,
      retry: () => {
        if (sessionId && unsaved.length > 0)
          void apply(last.current, sessionId);
        else void load(sessionId);
      },
    },
    apply,
  };
}
