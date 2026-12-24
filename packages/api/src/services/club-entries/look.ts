/**
 * The club's logo and colours, found on its own website while the director
 * enters teams. It is the club setup run (../setup), started for them; they
 * look at what was found and keep it, and the rest of the run waits in HQ.
 */
import { clubEntries, clubEntryTeams, getDatabase } from "@duna/db";
import { and, eq } from "drizzle-orm";
import type { ClubEntryLook } from "../../contracts/club-entries";
import {
  assertRunsClub,
  type ClubContext,
  ClubError,
  type PersonContext,
} from "../club-teams/access";
import {
  setupFailureMessages,
  type SetupFailureReason,
} from "../setup/failure-reasons";
import { isSetupModelConfigured } from "../setup/extractor";
import {
  applySetupProposals,
  decideSetupProposal,
  listSetupProposals,
} from "../setup/proposals";
import { isSetupReaderConfigured } from "../setup/reader";
import {
  getLatestSetupRun,
  type SetupRunDependencies,
  startSetupRun,
} from "../setup/runs";
import { normaliseSetupUrl } from "../setup/url-safety";
import { clubLooks, getClubEntry } from "./read";

/** The club an entry belongs to, for someone who may see the entry. */
export async function clubOfEntry(
  context: PersonContext,
  entryId: string,
): Promise<ClubContext> {
  const entry = await getClubEntry(context, entryId);
  if (!entry.club) {
    throw new ClubError("PRECONDITION_FAILED", "Set up your club first.");
  }
  const club = { ...context, organizationId: entry.club.id };
  // Whoever sent the entry may read it; the club itself needs its own staff.
  await assertRunsClub(club);
  return club;
}

/** The registration behind one team's place, for the club running the event. */
export async function placeRegistration(entryTeamId: string): Promise<string> {
  const [place] = await getDatabase()
    .select({ registrationId: clubEntryTeams.registrationId })
    .from(clubEntryTeams)
    .where(eq(clubEntryTeams.id, entryTeamId))
    .limit(1);
  if (!place) throw new ClubError("NOT_FOUND", "This team was not found.");
  return place.registrationId;
}

export async function clubOfPlace(
  context: PersonContext,
  entryTeamId: string,
): Promise<ClubContext> {
  const [place] = await getDatabase()
    .select({ entryId: clubEntryTeams.clubEntryId })
    .from(clubEntryTeams)
    .where(eq(clubEntryTeams.id, entryTeamId))
    .limit(1);
  if (!place) throw new ClubError("NOT_FOUND", "This team was not found.");
  return clubOfEntry(context, place.entryId);
}

const ready = (deps?: SetupRunDependencies) =>
  (Boolean(deps?.reader) || isSetupReaderConfigured()) &&
  (Boolean(deps?.extractor) || isSetupModelConfigured());

async function proposed(context: ClubContext, runId: string) {
  const { proposals } = await listSetupProposals({
    organizationId: context.organizationId,
    runId,
  });
  return {
    logo: proposals.find((row) => row.fieldKey === "identity.logo"),
    photo: proposals.find((row) => row.fieldKey === "identity.photo"),
    colors: proposals.find((row) => row.fieldKey === "identity.colors"),
  };
}

export async function readClubLook(
  context: ClubContext,
  deps?: SetupRunDependencies,
): Promise<ClubEntryLook> {
  const own = (await clubLooks([context.organizationId])).get(
    context.organizationId,
  );
  const run = await getLatestSetupRun({
    organizationId: context.organizationId,
    now: context.now,
    deps,
  });
  if (!run || run.status === "cancelled") {
    if (own?.logoUrl) return { status: "saved", ...own };
    return { status: ready(deps) ? "none" : "not-configured" };
  }
  if (run.status === "queued" || run.status === "reading") {
    return { status: "reading" };
  }
  if (run.status === "failed") {
    const reason = run.failureReason as SetupFailureReason | undefined;
    return {
      status: reason === "robots-disallowed" ? "needs-permission" : "failed",
      message:
        (reason && setupFailureMessages[reason]) ??
        "Your website could not be read. Try again.",
    };
  }
  const { logo, photo, colors } = await proposed(context, run.id);
  if (!logo && !photo && !colors) {
    return own?.logoUrl
      ? { status: "saved", ...own }
      : {
          status: "nothing-found",
          message:
            "Duna found no logo or colors on your website. You can add them in Duna HQ.",
        };
  }
  const found = {
    logoUrl: logo ? String(logo.payload.url) : undefined,
    photoUrl: photo ? String(photo.payload.url) : undefined,
    primaryColor: colors ? String(colors.payload.primary) : undefined,
    accentColor: colors?.payload.accent
      ? String(colors.payload.accent)
      : undefined,
  };
  const settled = [logo, photo, colors].every(
    (row) => !row || row.decision === "applied" || row.decision === "skipped",
  );
  return settled
    ? { status: "saved", ...found, ...own }
    : { status: "found", ...found };
}

export async function findClubLook(
  context: ClubContext,
  input: {
    readonly entryId: string;
    readonly website: string;
    readonly allowReading?: boolean;
  },
  deps?: SetupRunDependencies,
): Promise<ClubEntryLook> {
  const checked = normaliseSetupUrl(input.website);
  if (!checked.ok) {
    throw new ClubError("BAD_REQUEST", setupFailureMessages[checked.reason]);
  }
  await getDatabase()
    .update(clubEntries)
    .set({ clubWebsite: checked.url, updatedAt: context.now })
    .where(
      and(
        eq(clubEntries.id, input.entryId),
        eq(clubEntries.organizationId, context.organizationId),
      ),
    );
  if (!ready(deps)) return { status: "not-configured" };
  await startSetupRun({
    organizationId: context.organizationId,
    personId: context.actor.personId,
    request: {
      sourceKind: "website",
      sourceUrl: checked.url,
      allowReading: input.allowReading,
    },
    now: context.now,
    deps,
  });
  return readClubLook(context, deps);
}

export async function keepClubLook(
  context: ClubContext,
  input: {
    readonly logo: boolean;
    readonly photo: boolean;
    readonly colors: boolean;
    readonly idempotencyKey: string;
  },
): Promise<ClubEntryLook> {
  const run = await getLatestSetupRun({
    organizationId: context.organizationId,
    now: context.now,
  });
  if (!run || (run.status !== "review" && run.status !== "applied")) {
    throw new ClubError("CONFLICT", "There is nothing to keep yet.");
  }
  const found = await proposed(context, run.id);
  for (const [row, keep] of [
    [found.logo, input.logo],
    [found.photo, input.photo],
    [found.colors, input.colors],
  ] as const) {
    if (!row || row.decision === "applied") continue;
    await decideSetupProposal({
      organizationId: context.organizationId,
      personId: context.actor.personId,
      decision: { proposalId: row.id, decision: keep ? "kept" : "skipped" },
      now: context.now,
    });
  }
  if (input.logo || input.colors) {
    await applySetupProposals({
      organizationId: context.organizationId,
      personId: context.actor.personId,
      runId: run.id,
      idempotencyKey: input.idempotencyKey,
      requestId: context.requestId,
      now: context.now,
    });
  }
  return readClubLook(context);
}
