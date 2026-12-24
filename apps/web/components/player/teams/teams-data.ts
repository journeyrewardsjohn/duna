import "server-only";

/**
 * The reads behind Tryouts and teams (TEAMS-WEB), through
 * `player.trainingTeams.*` as the signed-in person. Each part of the hub can
 * fail alone and says so; the result and team pages need their one read.
 * In demo mode the demo player has a sealed result and an older one where
 * they were not placed (`@duna/core/demo/training-teams`).
 */
import type { ClubEntry } from "@duna/api";
import { getAppSession } from "@/components/app-shell/session";
import type { AppSession } from "@/components/app-shell/session-types";
import { isEntered } from "@/components/club-entry/entry-model";
import { getServerCaller } from "@/lib/api";
import { settleServerRead, type ServerRead } from "@/lib/server-read";
import type {
  ComingSession,
  Notice,
  OpenTryout,
  ResultCard,
  Reveal,
  TeamPage,
} from "./teams-model";

async function readResults(): Promise<ResultCard[]> {
  const caller = await getServerCaller();
  const { items } = await caller.player.trainingTeams.myResults();
  return items;
}

export interface TeamsHubData {
  readonly session: AppSession;
  readonly coming: ServerRead<readonly ComingSession[]>;
  readonly tryouts: ServerRead<readonly OpenTryout[]>;
  readonly results: ServerRead<readonly ResultCard[]>;
  readonly notices: ServerRead<readonly Notice[]>;
  /** Tournaments they entered a club's teams in, still to be played. */
  readonly entries: ServerRead<readonly ClubEntry[]>;
}

/** Practices and matches coming up, of one program or every one. */
async function readComing(
  programId?: string,
): Promise<readonly ComingSession[]> {
  const caller = await getServerCaller();
  const { items } = await caller.player.trainingPrograms.coming(
    programId ? { programId } : {},
  );
  return items;
}

/** The hub: open tryouts (of one program, or every club's), results and notices. */
export async function loadTeamsHub(programId?: string): Promise<TeamsHubData> {
  const session = await getAppSession();
  const caller = await getServerCaller();
  const [coming, tryouts, results, notices, entries] = await Promise.all([
    settleServerRead(() => readComing(programId), "web.teams.coming_failed"),
    settleServerRead(
      async () =>
        (
          await caller.player.trainingTeams.openTryouts(
            programId ? { programId } : {},
          )
        ).items,
      "web.teams.tryouts_failed",
    ),
    settleServerRead(() => readResults(), "web.teams.results_failed"),
    settleServerRead(
      async () => (await caller.player.trainingTeams.notices()).items,
      "web.teams.notices_failed",
    ),
    settleServerRead(async () => {
      const mine = await caller.player.clubEntries.mine();
      return mine.entries.filter(
        (entry) =>
          (entry.payment === "waiting" || isEntered(entry)) &&
          new Date(entry.event.endsAt) > new Date(),
      );
    }, "web.teams.entries_failed"),
  ]);
  return { session, coming, tryouts, results, notices, entries };
}

export interface TryoutData {
  readonly session: AppSession;
  /** Undefined when it ended, was cancelled, or is not open to them. */
  readonly tryout?: OpenTryout;
}

/** One tryout to register for, found through its program (`?program=`). */
export async function loadTryout(
  tryoutId: string,
  programId: string | undefined,
): Promise<ServerRead<TryoutData>> {
  const session = await getAppSession();
  return settleServerRead(async () => {
    const caller = await getServerCaller();
    const { items } = await caller.player.trainingTeams.openTryouts(
      programId ? { programId } : {},
    );
    const tryout = items.find((item) => item.id === tryoutId);
    return { session, ...(tryout ? { tryout } : {}) };
  }, "web.teams.tryout_failed");
}

export type ResultData =
  | { readonly kind: "missing"; readonly session: AppSession }
  | {
      readonly kind: "sealed";
      readonly session: AppSession;
      readonly card: ResultCard;
    }
  | {
      readonly kind: "open";
      readonly session: AppSession;
      readonly card: ResultCard;
      readonly reveal: Reveal;
    };

/**
 * One result. Sealed stays sealed until the person opens it on the page
 * (unless they came to replay it); an opened or not-placed result is read
 * with `openResult`, which returns it again without changing anything.
 */
export async function loadResult(
  resultId: string,
  replay: boolean,
): Promise<ServerRead<ResultData>> {
  const session = await getAppSession();
  return settleServerRead(async () => {
    const card = (await readResults()).find(
      (item) => item.resultId === resultId,
    );
    if (!card) return { kind: "missing", session } as const;
    if (card.state === "sealed" && !replay)
      return { kind: "sealed", session, card } as const;
    const reveal = await openResult(card);
    return { kind: "open", session, card, reveal } as const;
  }, "web.teams.result_failed");
}

/** Opens (or replays) a result: the reveal, or the not-placed words. */
export async function openResult(
  card: Pick<ResultCard, "resultId">,
): Promise<Reveal> {
  const caller = await getServerCaller();
  return caller.player.trainingTeams.openResult({ resultId: card.resultId });
}

export type TeamData =
  | { readonly kind: "missing"; readonly session: AppSession }
  | {
      readonly kind: "team";
      readonly session: AppSession;
      /** With `resultId` when this person's result put them on it. */
      readonly team: TeamPage;
      /** Whose place on the team this page is about. */
      readonly personId?: string;
      readonly notices: readonly Notice[];
      /** The team's coming sessions, for this person to answer. */
      readonly coming: ServerRead<readonly ComingSession[]>;
    };

/** A team page, as the person (or the junior named in `for`) sees it. */
export async function loadTeam(
  teamId: string,
  forPersonId: string | undefined,
): Promise<ServerRead<TeamData>> {
  const session = await getAppSession();
  const personId = forPersonId ?? session.actingFor?.personId ?? undefined;
  return settleServerRead(async () => {
    const caller = await getServerCaller();
    let team: TeamPage;
    try {
      team = await caller.player.trainingTeams.teamPage({
        teamId,
        ...(personId ? { personId } : {}),
      });
    } catch (error) {
      // Not on this team (or not someone they act for): a plain "not here".
      if ((error as { code?: unknown })?.code === "NOT_FOUND")
        return { kind: "missing", session } as const;
      throw error;
    }
    const [notices, coming] = await Promise.all([
      caller.player.trainingTeams
        .notices()
        .then((answer) => answer.items)
        .catch(() => [] as Notice[]),
      settleServerRead(
        () => readComing(team.programId),
        "web.teams.coming_failed",
      ),
    ]);
    return {
      kind: "team",
      session,
      team,
      ...(personId ? { personId } : {}),
      coming,
      notices: notices.filter(
        (notice) => notice.kind !== "results" && notice.teamId === team.teamId,
      ),
    } as const;
  }, "web.teams.team_failed");
}
