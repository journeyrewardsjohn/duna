/**
 * Tryouts and teams data for the Player (TEAMS-APP): open tryouts, result
 * cards and the in-app notices, read once and shared by every screen that
 * shows them (Training, Home, the result, the team page), so a sign-up or
 * an opened result shows everywhere at once.
 *
 * Signed in, it calls `player.trainingTeams.*`. A preview build (no sign-in)
 * reads the demo club's fixtures (`@duna/core/demo/training-teams`: a sealed
 * result and one where the player was not placed) and keeps sign-ups and
 * the opened result on the device. A failure carries its
 * reference; offline says offline. Logs carry no names.
 */
import type { SessionOutReason } from "@duna/core";
import { trainingDemoComing } from "@duna/core/demo/training-answers";
import { trainingTeamsDemo } from "@duna/core/demo/training-teams";
import { report } from "@duna/observability";
import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
} from "react";
import { usePlayerRuntime, type PlayerRuntime } from "../../../runtime";
import { mayStepDown, withAnswers } from "./teams-model";
import type {
  ComingSession,
  DeclineReason,
  Invitation,
  OpenTryout,
  ResultCard,
  Reveal,
  StepDownOffer,
  TeamNotice,
  TeamPage,
} from "./teams-model";

export type Failure =
  | { readonly kind: "offline" }
  | { readonly kind: "missing" }
  | { readonly kind: "error"; readonly reference: string };

interface Snapshot {
  readonly phase: "idle" | "loading" | "ready" | "failed";
  readonly tryouts: readonly OpenTryout[];
  readonly results: readonly ResultCard[];
  readonly notices: readonly TeamNotice[];
  /** Practices and matches coming up, to say "I'm in" or "Can't make it". */
  readonly coming: readonly ComingSession[];
  /** The coming sessions alone could not be read. */
  readonly comingFailure?: Failure;
  readonly failure?: Failure;
  readonly fetchedAt?: number;
  /** Which source this is ("preview" or the signed-in client). */
  readonly source?: string;
}

let snapshot: Snapshot = {
  phase: "idle",
  tryouts: [],
  results: [],
  notices: [],
  coming: [],
};
const listeners = new Set<() => void>();
const pages = new Map<string, TeamPage>();

function set(next: Partial<Snapshot>) {
  snapshot = { ...snapshot, ...next };
  for (const listener of listeners) listener();
}
function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
const read = () => snapshot;

function isNetworkFailure(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return /network request failed|failed to fetch|network error|timed? ?out/i.test(
    message,
  );
}
function errorCode(error: unknown): string | undefined {
  const code = (error as { data?: { code?: unknown } } | null)?.data?.code;
  return typeof code === "string" ? code : undefined;
}

export function failureOf(
  error: unknown,
  event: string,
  offline?: boolean,
): Failure {
  if (offline || isNetworkFailure(error)) return { kind: "offline" };
  if (errorCode(error) === "NOT_FOUND") return { kind: "missing" };
  return { kind: "error", reference: report(error, { event }) };
}

/** Why the API refused, in its own words for the person; else undefined. */
export function refusalOf(error: unknown): string | undefined {
  const code = errorCode(error);
  return code === "BAD_REQUEST" ||
    code === "CONFLICT" ||
    code === "PRECONDITION_FAILED"
    ? error instanceof Error
      ? error.message
      : undefined
    : undefined;
}

/** A clone of the demo fixtures, so local changes never touch the module. */
function previewData() {
  return JSON.parse(
    JSON.stringify(trainingTeamsDemo),
  ) as typeof trainingTeamsDemo;
}

type Client = NonNullable<PlayerRuntime["client"]>;
const live = (runtime: PlayerRuntime): Client | undefined =>
  runtime.mode === "live" ? runtime.client : undefined;

async function load(runtime: PlayerRuntime) {
  const client = live(runtime);
  const source = client ? "live" : "preview";
  if (!client) {
    if (snapshot.source === "preview" && snapshot.phase === "ready") return;
    const demo = previewData();
    set({
      phase: "ready",
      source,
      tryouts: demo.openTryouts.items,
      results: demo.myResults.items,
      notices: demo.notices.items,
      coming: trainingDemoComing(new Date()),
      fetchedAt: Date.now(),
      failure: undefined,
    });
    return;
  }
  if (snapshot.phase === "loading") return;
  set({ phase: snapshot.phase === "ready" ? "ready" : "loading", source });
  try {
    const teams = client.player.trainingTeams;
    const [tryouts, results, notices, coming] = await Promise.all([
      teams.openTryouts.query({}),
      teams.myResults.query(),
      teams.notices.query(),
      // Alone in failing: tryouts and results still show without it.
      client.player.trainingPrograms.coming.query({}).then(
        (answer) => ({ coming: answer.items, comingFailure: undefined }),
        (error: unknown) => ({
          comingFailure: failureOf(
            error,
            "player.teams.coming_failed",
            runtime.isOffline,
          ),
        }),
      ),
    ]);
    set({
      phase: "ready",
      tryouts: tryouts.items,
      results: results.items,
      notices: notices.items,
      ...coming,
      fetchedAt: Date.now(),
      failure: undefined,
    });
  } catch (error) {
    set({
      phase: snapshot.fetchedAt ? "ready" : "failed",
      failure: failureOf(error, "player.teams.load_failed", runtime.isOffline),
    });
  }
}

/** The tryout with one person signed up or not (the caller when no id). */
function withSignUp(
  tryout: OpenTryout,
  personId: string | undefined,
  signedUp: boolean,
): OpenTryout {
  return {
    ...tryout,
    people: tryout.people.map((person) =>
      (personId ? person.personId === personId : person.self)
        ? { ...person, signedUp }
        : person,
    ),
  };
}

function replaceTryout(next: OpenTryout) {
  set({
    tryouts: snapshot.tryouts.map((item) =>
      item.id === next.id ? next : item,
    ),
  });
}

/** Marks a result opened on the device (the API records the first open). */
function markOpened(reveal: Reveal) {
  set({
    results: snapshot.results.map((card) =>
      card.resultId === reveal.resultId && reveal.outcome === "made"
        ? {
            ...card,
            state: "opened" as const,
            teamId: reveal.team.teamId,
            ...(reveal.invitation
              ? {
                  answer: reveal.invitation.answer,
                  ...(reveal.invitation.answerBy
                    ? { answerBy: reveal.invitation.answerBy }
                    : {}),
                }
              : {}),
          }
        : card,
    ),
  });
  if (reveal.outcome !== "made") return;
  pages.set(reveal.team.teamId, reveal.team);
  // The API lists a team's sessions once its result is open; so does the demo.
  const { programId } = reveal.team;
  if (
    snapshot.source === "preview" &&
    !snapshot.coming.some((session) => session.programId === programId)
  )
    set({
      coming: [
        ...snapshot.coming,
        ...trainingDemoComing(new Date(), programId),
      ].sort((a, b) => a.startsAt.localeCompare(b.startsAt)),
    });
}

/** The demo reveal for a result id (a preview build), or NOT_FOUND. */
function previewReveal(resultId: string): Reveal {
  const demo = previewData();
  if (resultId === demo.reveal.resultId) return demo.reveal as Reveal;
  if (resultId === demo.notPlacedReveal.resultId)
    return demo.notPlacedReveal as Reveal;
  throw Object.assign(new Error("This result was not found."), {
    data: { code: "NOT_FOUND" },
  });
}

/** The demo reveal, answered on the device. */
function previewAnswer(answer: Partial<Invitation>): Reveal {
  const { reveal, invitation } = previewData();
  return {
    ...(reveal as Extract<Reveal, { outcome: "made" }>),
    invitation: { ...invitation, ...answer },
  };
}

export interface TeamsData extends Snapshot {
  readonly preview: boolean;
  readonly refresh: () => Promise<void>;
  readonly signUp: (tryout: OpenTryout, personId?: string) => Promise<void>;
  readonly withdraw: (tryout: OpenTryout, personId?: string) => Promise<void>;
  readonly openResult: (resultId: string) => Promise<Reveal>;
  /** Says yes to a place on a team; only the club can undo it. */
  readonly accept: (resultId: string) => Promise<Reveal>;
  /** The lower team the club offers for this reason, while it has room. */
  readonly stepDown: (
    resultId: string,
    reason: DeclineReason,
  ) => Promise<StepDownOffer | undefined>;
  /** Says no, and takes the lower team's place when one is chosen. */
  readonly decline: (input: {
    readonly resultId: string;
    readonly reason: DeclineReason;
    readonly note?: string;
    readonly takeTeamId?: string;
  }) => Promise<Reveal>;
  /** "I'm in" or "Can't make it"; can be changed until the start. */
  readonly answerSession: (
    session: ComingSession,
    personId: string,
    answer: {
      readonly answer: "in" | "out";
      readonly reason?: SessionOutReason;
      readonly note?: string;
    },
  ) => Promise<ComingSession>;
  readonly readNotice: (notice: TeamNotice) => void;
  /**
   * A first message to a club (`messaging.contactClub`, by its public slug):
   * the conversation's id. Undefined in a preview build, which sends nothing.
   */
  readonly messageClub: (input: {
    readonly club: string;
    readonly body: string;
    readonly clientMessageId: string;
  }) => Promise<string | undefined>;
}

/** The shared tryouts-and-teams data; loads on first use and on each sync. */
export function useTeams(): TeamsData {
  const runtime = usePlayerRuntime();
  const state = useSyncExternalStore(subscribe, read, read);
  const preview = !live(runtime);
  const refresh = useCallback(() => load(runtime), [runtime]);

  useEffect(() => {
    void load(runtime);
  }, [runtime.client, runtime.mode, runtime.lastSuccessfulSyncAt]);

  const signUp = useCallback(
    async (tryout: OpenTryout, personId?: string) => {
      const client = live(runtime);
      if (!client) {
        replaceTryout(withSignUp(tryout, personId, true));
        return;
      }
      replaceTryout(
        await client.player.trainingTeams.signUp.mutate({
          tryoutId: tryout.id,
          ...(personId ? { personId } : {}),
        }),
      );
    },
    [runtime],
  );

  const withdraw = useCallback(
    async (tryout: OpenTryout, personId?: string) => {
      const client = live(runtime);
      if (!client) {
        replaceTryout(withSignUp(tryout, personId, false));
        return;
      }
      replaceTryout(
        await client.player.trainingTeams.withdraw.mutate({
          tryoutId: tryout.id,
          ...(personId ? { personId } : {}),
        }),
      );
    },
    [runtime],
  );

  const openResult = useCallback(
    async (resultId: string) => {
      const client = live(runtime);
      const reveal: Reveal = client
        ? await client.player.trainingTeams.openResult.mutate({ resultId })
        : previewReveal(resultId);
      markOpened(reveal);
      return reveal;
    },
    [runtime],
  );

  const accept = useCallback(
    async (resultId: string) => {
      const client = live(runtime);
      const reveal: Reveal = client
        ? await client.player.trainingTeams.acceptInvitation.mutate({
            resultId,
          })
        : previewAnswer({ answer: "accepted" });
      markOpened(reveal);
      return reveal;
    },
    [runtime],
  );

  const stepDown = useCallback(
    async (resultId: string, reason: DeclineReason) => {
      const client = live(runtime);
      if (!client)
        return mayStepDown(reason)
          ? (previewData().stepDown.offer as StepDownOffer)
          : undefined;
      const { offer } = await client.player.trainingTeams.stepDown.query({
        resultId,
        reason,
      });
      return offer;
    },
    [runtime],
  );

  const decline = useCallback(
    async (input: Parameters<TeamsData["decline"]>[0]) => {
      const client = live(runtime);
      const reveal: Reveal = client
        ? await client.player.trainingTeams.declineInvitation.mutate(input)
        : previewAnswer({
            answer: "declined",
            declineReason: input.reason,
            ...(input.takeTeamId ? { steppedTo: previewData().steppedTo } : {}),
          });
      markOpened(reveal);
      // Another team brings another result card.
      if (input.takeTeamId && client) void load(runtime);
      return reveal;
    },
    [runtime],
  );

  const answerSession = useCallback<TeamsData["answerSession"]>(
    async (session, personId, answer) => {
      const client = live(runtime);
      const next: ComingSession = client
        ? await client.player.trainingPrograms.answerSession.mutate({
            sessionId: session.id,
            personId,
            startsAt: session.startsAt,
            ...answer,
          })
        : {
            ...session,
            people: session.people.map(
              ({ reason: _reason, note: _note, ...person }) =>
                person.personId === personId
                  ? {
                      ...person,
                      state: answer.answer,
                      ...(answer.reason ? { reason: answer.reason } : {}),
                      ...(answer.note ? { note: answer.note } : {}),
                      answeredAt: new Date().toISOString(),
                    }
                  : person,
            ),
          };
      set({ coming: withAnswers(snapshot.coming, next) });
      return next;
    },
    [runtime],
  );

  const readNotice = useCallback(
    (notice: TeamNotice) => {
      if (notice.readAt) return;
      set({
        notices: snapshot.notices.map((item) =>
          item.id === notice.id
            ? { ...item, readAt: new Date().toISOString() }
            : item,
        ),
      });
      const client = live(runtime);
      if (client)
        void client.player.trainingTeams.readNotice
          .mutate({ noticeId: notice.id })
          .catch((error: unknown) => {
            report(error, { event: "player.teams.read_notice_failed" });
          });
    },
    [runtime],
  );

  const messageClub = useCallback(
    async (input: {
      readonly club: string;
      readonly body: string;
      readonly clientMessageId: string;
    }) => {
      const client = live(runtime);
      if (!client) return undefined;
      const sent = await client.messaging.contactClub.mutate(input);
      return sent.id;
    },
    [runtime],
  );

  return useMemo(
    () => ({
      ...state,
      preview,
      refresh,
      signUp,
      withdraw,
      openResult,
      accept,
      stepDown,
      decline,
      answerSession,
      readNotice,
      messageClub,
    }),
    [
      accept,
      answerSession,
      decline,
      messageClub,
      openResult,
      preview,
      readNotice,
      refresh,
      signUp,
      state,
      stepDown,
      withdraw,
    ],
  );
}

/** One team's page (`teamPage`), shown from the reveal's copy at once. */
export function useTeamPage(
  teamId: string | undefined,
  personId: string | undefined,
): {
  readonly page?: TeamPage;
  readonly loading: boolean;
  readonly failure?: Failure;
  readonly reload: () => void;
} {
  const runtime = usePlayerRuntime();
  const [page, setPage] = useState<TeamPage | undefined>(() =>
    teamId ? pages.get(teamId) : undefined,
  );
  const [failure, setFailure] = useState<Failure>();
  const [loading, setLoading] = useState(!page);
  const [nonce, setNonce] = useState(0);
  const client = live(runtime);

  useEffect(() => {
    if (!teamId) return;
    let active = true;
    if (!client) {
      const demo = previewData();
      const preview =
        teamId === demo.teamPage.teamId
          ? (demo.teamPage as TeamPage)
          : undefined;
      setPage(preview);
      setFailure(preview ? undefined : { kind: "missing" });
      setLoading(false);
      return;
    }
    setLoading(true);
    void client.player.trainingTeams.teamPage
      .query({ teamId, ...(personId ? { personId } : {}) })
      .then((next) => {
        if (!active) return;
        pages.set(teamId, next);
        setPage(next);
        setFailure(undefined);
      })
      .catch((error: unknown) => {
        if (active)
          setFailure(
            failureOf(error, "player.teams.page_failed", runtime.isOffline),
          );
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [client, nonce, personId, runtime.isOffline, teamId]);

  return {
    ...(page ? { page } : {}),
    loading,
    ...(failure ? { failure } : {}),
    reload: () => setNonce((value) => value + 1),
  };
}
