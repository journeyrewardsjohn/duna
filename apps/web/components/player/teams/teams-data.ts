import "server-only";

/**
 * The reads behind Tryouts and teams (TEAMS-WEB), through
 * `player.trainingTeams.*` as the signed-in person. Each part of the hub can
 * fail alone and says so; the result and team pages need their one read.
 *
 * Demo switch (demo mode, `DUNA_DEMO_PERSONAS=enabled`, never production;
 * see ../demo.ts): `duna-demo-result=not-placed` turns the demo player's
 * result into one where they were not placed, so the persona and e2e suites
 * can walk that page. The words are the demo club's published note.
 */
import { trainingTeamsDemo } from "@duna/core/demo/training-teams";
import { cookies } from "next/headers";
import { getAppSession } from "@/components/app-shell/session";
import type { AppSession } from "@/components/app-shell/session-types";
import { getServerCaller } from "@/lib/api";
import { settleServerRead, type ServerRead } from "@/lib/server-read";
import { demoSwitchesAllowed, demoWithoutDatabase } from "../demo";
import type {
  Notice,
  NotPlacedReveal,
  OpenTryout,
  ResultCard,
  Reveal,
  TeamPage,
} from "./teams-model";

export const DEMO_RESULT_COOKIE = "duna-demo-result";

/** True when the demo player's result should read "not placed". */
export async function demoNotPlaced(session: AppSession): Promise<boolean> {
  if (!demoSwitchesAllowed() || !demoWithoutDatabase(session.demo))
    return false;
  return (await cookies()).get(DEMO_RESULT_COOKIE)?.value === "not-placed";
}

function demoNotPlacedReveal(card: ResultCard): NotPlacedReveal {
  const published = trainingTeamsDemo.published.notPlaced;
  return {
    outcome: "not-placed",
    resultId: card.resultId,
    person: card.person,
    programTitle: card.programTitle,
    organizationName: card.organizationName,
    note: published.note,
    nextProgram: {
      programId: published.nextProgramId,
      title: "Sunset Development",
    },
  };
}

const notPlacedCard = (card: ResultCard): ResultCard => ({
  ...card,
  state: "not-placed",
  teamId: undefined,
});

async function readResults(session: AppSession): Promise<ResultCard[]> {
  const caller = await getServerCaller();
  const { items } = await caller.player.trainingTeams.myResults();
  return (await demoNotPlaced(session)) ? items.map(notPlacedCard) : items;
}

export interface TeamsHubData {
  readonly session: AppSession;
  readonly tryouts: ServerRead<readonly OpenTryout[]>;
  readonly results: ServerRead<readonly ResultCard[]>;
  readonly notices: ServerRead<readonly Notice[]>;
}

/** The hub: open tryouts (of one program, or every club's), results and notices. */
export async function loadTeamsHub(programId?: string): Promise<TeamsHubData> {
  const session = await getAppSession();
  const caller = await getServerCaller();
  const [tryouts, results, notices] = await Promise.all([
    settleServerRead(
      async () =>
        (
          await caller.player.trainingTeams.openTryouts(
            programId ? { programId } : {},
          )
        ).items,
      "web.teams.tryouts_failed",
    ),
    settleServerRead(() => readResults(session), "web.teams.results_failed"),
    settleServerRead(
      async () => (await caller.player.trainingTeams.notices()).items,
      "web.teams.notices_failed",
    ),
  ]);
  return { session, tryouts, results, notices };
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
    const card = (await readResults(session)).find(
      (item) => item.resultId === resultId,
    );
    if (!card) return { kind: "missing", session } as const;
    if (card.state === "sealed" && !replay)
      return { kind: "sealed", session, card } as const;
    const reveal = await openResult(session, card);
    return { kind: "open", session, card, reveal } as const;
  }, "web.teams.result_failed");
}

/** Opens (or replays) a result: the reveal, or the not-placed words. */
export async function openResult(
  session: AppSession,
  card: Pick<ResultCard, "resultId"> & Partial<ResultCard>,
): Promise<Reveal> {
  if (await demoNotPlaced(session)) {
    const full = (await readResults(session)).find(
      (item) => item.resultId === card.resultId,
    );
    if (full) return demoNotPlacedReveal(full);
  }
  const caller = await getServerCaller();
  return caller.player.trainingTeams.openResult({ resultId: card.resultId });
}

export type TeamData =
  | { readonly kind: "missing"; readonly session: AppSession }
  | {
      readonly kind: "team";
      readonly session: AppSession;
      readonly team: TeamPage;
      /** Whose place on the team this page is about. */
      readonly personId?: string;
      readonly results: readonly ResultCard[];
      readonly notices: readonly Notice[];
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
    const [results, notices] = await Promise.all([
      readResults(session).catch(() => [] as ResultCard[]),
      caller.player.trainingTeams
        .notices()
        .then((answer) => answer.items)
        .catch(() => [] as Notice[]),
    ]);
    return {
      kind: "team",
      session,
      team,
      ...(personId ? { personId } : {}),
      results,
      notices: notices.filter(
        (notice) => notice.kind !== "results" && notice.teamId === team.teamId,
      ),
    } as const;
  }, "web.teams.team_failed");
}
