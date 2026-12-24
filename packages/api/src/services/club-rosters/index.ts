/**
 * From a pile of files to teams (docs/product/club-entries.md).
 *
 * A director opens a review, adds files, pasted text or the club's website,
 * looks at what was found, and keeps it. Until then nothing exists but the
 * draft: no person, no team, no invitation. The files are never stored, and
 * the draft is cleared when the review ends or after two quiet weeks.
 */
import {
  readDelimitedRows,
  readRosterSheets,
  type RosterReading,
  teamFacts,
} from "@duna/core/club-roster";
import {
  addReading,
  BLOCKING_ROSTER_PROBLEMS,
  isAdultTeam,
  isJuniorOn,
  type KnownTeam,
  type RosterDraft,
  rosterProblems,
  sameName,
} from "@duna/core/club-roster-draft";
import {
  clubEntries,
  clubEntryTeams,
  clubRosterImports,
  clubTeamMembers,
  clubTeams,
  getDatabase,
  getTransactionalDatabase,
  people,
  registrations,
} from "@duna/db";
import { log } from "@duna/observability";
import { and, desc, eq, inArray, isNull, lt } from "drizzle-orm";
import type { z } from "zod";
import {
  CLUB_ROSTER_SOURCES_MAX,
  type ClubRosterApplyResult,
  type ClubRosterDraft,
  clubRosterDraftSchema,
  type ClubRosterImport,
  type clubRosterReadInputSchema,
  type ClubRosterSource,
} from "../../contracts/club-teams";

import { accountsFor, saveAddresses } from "../club-invitations/addresses";
import {
  assertRunsClub,
  audit,
  type ClubContext,
  ClubError,
  clubToday,
  type PersonContext,
  type Reader,
  refuseBrokenRule,
  type Transaction,
} from "../club-teams/access";
import {
  assertClubPeople,
  createClubPeople,
  linkToClub,
  saveClubAthletics,
} from "../club-teams/people";
import { lockTeam, onTeamOn } from "../club-teams/teams";
import { submitRosterIn } from "../club-entries/roster";
import { isSetupModelConfigured } from "../setup/extractor";
import {
  createFirecrawlSetupReader,
  isSetupReaderConfigured,
  type SetupSiteReader,
} from "../setup/reader";
import { type HostResolver, systemHostResolver } from "../setup/url-safety";
import { openRosterFile } from "./files";
import {
  createGatewayRosterReader,
  readRosterPage,
  type RosterContent,
  type RosterReader,
} from "./reader";
import { readRosterSite } from "./website";

/** Everything outside the database; tests pass recordings. */
export interface RosterDependencies {
  readonly reader?: RosterReader;
  readonly siteReader?: SetupSiteReader;
  readonly resolveHost?: HostResolver;
}

type ImportRow = typeof clubRosterImports.$inferSelect;
const OPEN = ["reading", "review"] as const;
const ABANDONED_DAYS = 14;

const draftOf = (row: ImportRow): ClubRosterDraft =>
  clubRosterDraftSchema.parse(row.draft ?? { teams: [] });

async function describe(
  row: ImportRow,
  now: Date,
  deps: RosterDependencies = {},
): Promise<ClubRosterImport> {
  const draft = draftOf(row);
  const accounts = await accountsFor(
    getDatabase(),
    draft.teams.flatMap((team) =>
      team.people.flatMap((person) => [person.playerEmail, person.parentEmail]),
    ),
  );
  return {
    id: row.id,
    status: row.status as ClubRosterImport["status"],
    version: row.version,
    sources: row.sources as unknown as ClubRosterSource[],
    draft,
    problems: rosterProblems(draft, now),
    onDuna: draft.teams.flatMap((team) =>
      team.people
        .filter((person) =>
          [person.playerEmail, person.parentEmail].some(
            (email) => email && accounts.has(email.toLowerCase()),
          ),
        )
        .map((person) => person.id),
    ),
    readsDocuments: Boolean(deps.reader) || isSetupModelConfigured(),
    readsWebsites:
      (Boolean(deps.siteReader) || isSetupReaderConfigured()) &&
      (Boolean(deps.reader) || isSetupModelConfigured()),
  };
}

async function openImport(
  database: Reader,
  context: ClubContext,
  importId: string,
): Promise<ImportRow> {
  const [row] = await database
    .select()
    .from(clubRosterImports)
    .where(
      and(
        eq(clubRosterImports.id, importId),
        eq(clubRosterImports.organizationId, context.organizationId),
      ),
    )
    .limit(1);
  if (!row) throw new ClubError("NOT_FOUND", "This review was not found.");
  if (!(OPEN as readonly string[]).includes(row.status)) {
    throw new ClubError("CONFLICT", "These rosters were already kept.");
  }
  return row;
}

/** The club a review belongs to, so its director need not name it. */
export async function clubOfImport(
  context: PersonContext,
  importId: string,
): Promise<ClubContext> {
  const [row] = await getDatabase()
    .select({ organizationId: clubRosterImports.organizationId })
    .from(clubRosterImports)
    .where(eq(clubRosterImports.id, importId))
    .limit(1);
  if (!row) throw new ClubError("NOT_FOUND", "This review was not found.");
  const club = { ...context, organizationId: row.organizationId };
  await assertRunsClub(club);
  return club;
}

async function lockImport(
  transaction: Transaction,
  context: ClubContext,
  importId: string,
): Promise<ImportRow> {
  await transaction
    .select({ id: clubRosterImports.id })
    .from(clubRosterImports)
    .where(eq(clubRosterImports.id, importId))
    .for("update");
  return openImport(transaction, context, importId);
}

function assertVersion(row: ImportRow, version: number): void {
  if (row.version !== version) {
    throw new ClubError(
      "CONFLICT",
      "These rosters changed in another window. Reload to see the latest.",
    );
  }
}

/** The review under way, or a new one. */
export async function openRosterImport(
  context: ClubContext,
  entryId?: string,
): Promise<ClubRosterImport> {
  const row = await getTransactionalDatabase().transaction(
    async (transaction) => {
      if (entryId) {
        // Locks the entry, so two windows open the same review.
        const [entry] = await transaction
          .select({ id: clubEntries.id })
          .from(clubEntries)
          .where(
            and(
              eq(clubEntries.id, entryId),
              eq(clubEntries.organizationId, context.organizationId),
            ),
          )
          .limit(1)
          .for("update");
        if (!entry) {
          throw new ClubError("NOT_FOUND", "This entry was not found.");
        }
      }
      const [under] = await transaction
        .select()
        .from(clubRosterImports)
        .where(
          and(
            eq(clubRosterImports.organizationId, context.organizationId),
            entryId
              ? eq(clubRosterImports.clubEntryId, entryId)
              : isNull(clubRosterImports.clubEntryId),
            inArray(clubRosterImports.status, [...OPEN]),
          ),
        )
        .orderBy(desc(clubRosterImports.createdAt))
        .limit(1);
      if (under) return under;
      const [created] = await transaction
        .insert(clubRosterImports)
        .values({
          organizationId: context.organizationId,
          clubEntryId: entryId ?? null,
          startedByPersonId: context.actor.personId,
          status: "review",
          sources: [],
          draft: { teams: [] },
          createdAt: context.now,
          updatedAt: context.now,
        })
        .returning();
      return created!;
    },
  );
  return describe(row, context.now);
}

async function knownTeams(
  database: Reader,
  row: ImportRow,
): Promise<{ clubTeams: KnownTeam[]; entryTeams: KnownTeam[] }> {
  const own = await database
    .select({
      id: clubTeams.id,
      name: clubTeams.name,
      ageLimit: clubTeams.ageLimit,
    })
    .from(clubTeams)
    .where(
      and(
        eq(clubTeams.organizationId, row.organizationId),
        eq(clubTeams.status, "active"),
      ),
    );
  const entered = row.clubEntryId
    ? await database
        .select({ id: clubEntryTeams.id, name: clubEntryTeams.name })
        .from(clubEntryTeams)
        .innerJoin(
          registrations,
          eq(registrations.id, clubEntryTeams.registrationId),
        )
        .where(
          and(
            eq(clubEntryTeams.clubEntryId, row.clubEntryId),
            isNull(clubEntryTeams.withdrawnAt),
            isNull(clubEntryTeams.rosterSubmittedAt),
            inArray(registrations.status, [
              "pending",
              "confirmed",
              "waitlisted",
            ]),
          ),
        )
    : [];
  return {
    clubTeams: own.map((team) => ({
      ...team,
      ageLimit: team.ageLimit ?? undefined,
    })),
    entryTeams: entered,
  };
}

interface Found {
  readonly reading: RosterReading;
  readonly source: Omit<ClubRosterSource, "id" | "teams" | "people">;
}

const NOTHING: RosterReading = { teams: [], unread: [] };

async function readWithModel(
  contents: readonly RosterContent[],
  read: RosterReader,
  now: Date,
): Promise<{ reading: RosterReading; failed: number }> {
  const pages = await Promise.allSettled(
    contents.map(async (content) =>
      readRosterPage(await read(content), content, now),
    ),
  );
  const teams = pages.flatMap((page) =>
    page.status === "fulfilled" ? page.value.teams : [],
  );
  const failed = pages.filter((page) => page.status === "rejected");
  if (failed.length) {
    // Counts only: what was in the files never reaches a log.
    log.warn("club-rosters.read-failed", {
      parts: contents.length,
      failed: failed.length,
      error: String(
        ((failed[0] as PromiseRejectedResult).reason as Error)?.name ?? "Error",
      ),
    });
  }
  return { reading: { teams, unread: [] }, failed: failed.length };
}

async function readSource(
  input: z.output<typeof clubRosterReadInputSchema>["source"],
  now: Date,
  deps: RosterDependencies,
): Promise<Found> {
  const reader =
    deps.reader ??
    (isSetupModelConfigured() ? createGatewayRosterReader() : undefined);
  const refused = (name: string, note: string, needsPermission?: true) => ({
    reading: NOTHING,
    source: {
      kind: input.kind,
      name,
      outcome: "refused" as const,
      note,
      ...(needsPermission ? { needsPermission } : {}),
    },
  });
  const settled = (
    name: string,
    read: { readonly reading: RosterReading; readonly failed?: number },
    nothing: string,
  ): Found => {
    const people = read.reading.teams.some((team) => team.people.length);
    const missed = read.reading.unread;
    if (!people && read.failed) {
      return refused(name, "Reading this took too long. Try it again.");
    }
    return {
      reading: read.reading,
      source: {
        kind: input.kind,
        name,
        outcome: !people
          ? "nothing-found"
          : missed.length || read.failed
            ? "partly-read"
            : "read",
        note: !people
          ? nothing
          : missed.length
            ? `No players found on: ${missed.slice(0, 5).join(", ")}${missed.length > 5 ? ` and ${missed.length - 5} more` : ""}.`
            : read.failed
              ? "Some pages could not be read. Try them again on their own."
              : undefined,
      },
    };
  };
  const noNames =
    "No players found. Check that it lists names, one player per row.";

  if (input.kind === "file") {
    const file = openRosterFile(input.name, input.content);
    if (file.kind === "refused") return refused(input.name, file.note);
    if (file.kind === "sheets") {
      const reading = readRosterSheets(file.sheets, now);
      // A table without the usual headings: the reader may still know it.
      if (reading.teams.length > 0 || !reader) {
        return settled(input.name, { reading }, noNames);
      }
      return settled(
        input.name,
        await readWithModel(
          file.sheets.slice(0, 8).map((sheet) => ({
            kind: "text",
            source: sheet.name,
            text: sheet.rows.map((row) => row.join("\t")).join("\n"),
          })),
          reader,
          now,
        ),
        noNames,
      );
    }
    if (!reader) {
      return refused(
        input.name,
        "Reading PDFs and photos isn't set up here yet. Send a spreadsheet, or paste the names.",
      );
    }
    return settled(
      input.name,
      await readWithModel([{ ...file, source: input.name }], reader, now),
      "No players found. If it's a photo, try a sharper one.",
    );
  }

  if (input.kind === "text") {
    const table = readRosterSheets(
      [{ name: "", rows: readDelimitedRows(input.text) }],
      now,
    );
    const name = "Pasted text";
    if (table.teams.length > 0 || !reader) {
      return settled(name, { reading: table }, noNames);
    }
    return settled(
      name,
      await readWithModel(
        [{ kind: "text", source: "Team 1", text: input.text }],
        reader,
        now,
      ),
      noNames,
    );
  }

  const siteReader =
    deps.siteReader ??
    (isSetupReaderConfigured() ? createFirecrawlSetupReader() : undefined);
  if (!reader || !siteReader) {
    return refused(
      input.url,
      "Reading websites isn't set up here yet. Send a file, or paste the names.",
    );
  }
  const site = await readRosterSite(
    { url: input.url, allowReading: input.allowReading ?? false },
    { reader: siteReader, resolveHost: deps.resolveHost ?? systemHostResolver },
  );
  if (site.kind === "needs-permission") {
    return refused(
      input.url,
      "This website asks tools like Duna not to read it. It's your club's website, so you can allow it.",
      true,
    );
  }
  if (site.kind === "failed") return refused(input.url, site.message);
  return settled(
    input.url,
    await readWithModel(
      site.pages
        .filter((page) => page.text.trim().length > 40)
        .map((page) => ({
          kind: "text",
          // "16 Gold | Bay Volleyball": the page's own part names the team.
          source: page.title.split(/\s[|–—-]\s/)[0]!.trim() || page.path,
          text: page.text,
        })),
      reader,
      now,
    ),
    "No rosters found on this website. Many clubs keep them in a spreadsheet: send that instead.",
  );
}

/** Reads one more file, text or website into the draft. */
export async function addRosterSource(
  context: ClubContext,
  input: z.output<typeof clubRosterReadInputSchema>,
  deps: RosterDependencies = {},
): Promise<ClubRosterImport> {
  const before = await openImport(getDatabase(), context, input.importId);
  if (before.sources.length >= CLUB_ROSTER_SOURCES_MAX) {
    throw new ClubError(
      "TOO_MANY_REQUESTS",
      `Duna reads up to ${CLUB_ROSTER_SOURCES_MAX} files at once. Keep these rosters first, then add more.`,
    );
  }
  const found = await readSource(input.source, context.now, deps);
  const row = await getTransactionalDatabase().transaction(
    async (transaction) => {
      const current = await lockImport(transaction, context, input.importId);
      const known = await knownTeams(transaction, current);
      const draft = addReading(draftOf(current), found.reading, {
        now: context.now,
        newId: () => crypto.randomUUID(),
        ...known,
      });
      const source: ClubRosterSource = {
        id: crypto.randomUUID(),
        ...found.source,
        teams: found.reading.teams.length,
        people: found.reading.teams.reduce(
          (total, team) => total + team.people.length,
          0,
        ),
      };
      // Trying the same website again, now with permission, replaces the no.
      const sources = (current.sources as unknown as ClubRosterSource[]).filter(
        (entry) => !(entry.outcome === "refused" && entry.name === source.name),
      );
      const [updated] = await transaction
        .update(clubRosterImports)
        .set({
          draft: clubRosterDraftSchema.parse(draft),
          sources: [...sources, source],
          version: current.version + 1,
          updatedAt: context.now,
        })
        .where(eq(clubRosterImports.id, current.id))
        .returning();
      return updated!;
    },
  );
  return describe(row, context.now, deps);
}

/** Keeps the director's changes. */
export async function saveRosterDraft(
  context: ClubContext,
  input: {
    readonly importId: string;
    readonly version: number;
    readonly draft: ClubRosterDraft;
  },
): Promise<ClubRosterImport> {
  const row = await getTransactionalDatabase().transaction(
    async (transaction) => {
      const current = await lockImport(transaction, context, input.importId);
      assertVersion(current, input.version);
      const [updated] = await transaction
        .update(clubRosterImports)
        .set({
          draft: input.draft,
          version: current.version + 1,
          updatedAt: context.now,
        })
        .where(eq(clubRosterImports.id, current.id))
        .returning();
      return updated!;
    },
  );
  return describe(row, context.now);
}

export async function closeRosterImport(
  context: ClubContext,
  importId: string,
): Promise<void> {
  await getTransactionalDatabase().transaction(async (transaction) => {
    const current = await lockImport(transaction, context, importId);
    await transaction
      .update(clubRosterImports)
      .set({
        status: "cancelled",
        draft: null,
        sources: [],
        version: current.version + 1,
        updatedAt: context.now,
      })
      .where(eq(clubRosterImports.id, current.id));
  });
}

/** Clears reviews nobody came back to: they hold juniors' names. */
export async function clearAbandonedRosterDrafts(now: Date): Promise<number> {
  const cleared = await getDatabase()
    .update(clubRosterImports)
    .set({ status: "cancelled", draft: null, sources: [], updatedAt: now })
    .where(
      and(
        inArray(clubRosterImports.status, [...OPEN]),
        lt(
          clubRosterImports.updatedAt,
          new Date(now.getTime() - ABANDONED_DAYS * 864e5),
        ),
      ),
    )
    .returning({ id: clubRosterImports.id });
  return cleared.length;
}

type DraftTeam = ClubRosterDraft["teams"][number];
type DraftPerson = DraftTeam["people"][number];

/** The same person on two teams: only when something besides the name agrees. */
const personKey = (person: DraftPerson): string => {
  const more =
    person.birthDate ?? person.playerEmail ?? person.parentEmail ?? undefined;
  return more ? `${sameName(person.name)}|${more.toLowerCase()}` : person.id;
};

function assertKeepable(draft: RosterDraft, now: Date): void {
  const problems = rosterProblems(draft, now);
  for (const team of draft.teams) {
    if (!team.included) continue;
    for (const person of team.people) {
      const blocking = problems[person.id]?.find((problem) =>
        BLOCKING_ROSTER_PROBLEMS.includes(problem),
      );
      if (blocking === "jersey-taken") {
        throw new ClubError(
          "BAD_REQUEST",
          `Two players on ${team.name} wear number ${person.jerseyNumber}.`,
        );
      }
      if (blocking === "listed-twice") {
        throw new ClubError(
          "BAD_REQUEST",
          `${person.name} is listed twice on ${team.name}.`,
        );
      }
    }
  }
}

/**
 * Makes the reviewed teams real, in one step: teams, people, places on the
 * roster, addresses to invite, and the rosters of the teams entered in the
 * tournament. Nobody is written to and nobody is taken off a team.
 */
export async function applyRosterImport(
  context: ClubContext,
  input: { readonly importId: string; readonly version: number },
): Promise<ClubRosterApplyResult> {
  const { now, organizationId } = context;
  try {
    return await getTransactionalDatabase().transaction(async (transaction) => {
      const current = await lockImport(transaction, context, input.importId);
      assertVersion(current, input.version);
      const draft = draftOf(current);
      assertKeepable(draft, now);
      const teams = draft.teams.filter(
        (team) => team.included && team.people.length > 0,
      );
      if (teams.length === 0) {
        throw new ClubError("BAD_REQUEST", "Add at least one team to keep.");
      }
      const day = await clubToday(organizationId, now, transaction);
      await assertClubPeople(
        transaction,
        organizationId,
        teams.flatMap((team) =>
          team.people.flatMap((person) => person.personId ?? []),
        ),
      );
      const met = new Map<string, string>();
      let players = 0;
      let rostersSubmitted = 0;
      const entries: { entryTeamId: string; clubTeamId: string }[] = [];
      for (const team of teams) {
        const facts = teamFacts(team.name);
        const ageLimit = team.ageLimit ?? facts.ageLimit;
        const gender = team.gender ?? facts.gender;
        const adult = isAdultTeam({ ageLimit, gender });
        let teamId = team.clubTeamId;
        let kind = adult ? "adult" : "junior";
        if (teamId) {
          const known = await lockTeam(transaction, organizationId, teamId);
          if (known.status !== "active") {
            throw new ClubError("CONFLICT", `${known.name} is archived.`);
          }
          kind = known.kind;
        } else {
          teamId = crypto.randomUUID();
          await transaction.insert(clubTeams).values({
            id: teamId,
            organizationId,
            name: team.name,
            kind: kind as "adult" | "junior",
            discipline: "indoor",
            gender: gender ?? null,
            ageLimit: ageLimit ?? null,
            createdByPersonId: context.actor.personId,
            createdAt: now,
            updatedAt: now,
          });
        }
        const onTeam = await transaction
          .select({
            id: clubTeamMembers.id,
            personId: clubTeamMembers.personId,
            role: clubTeamMembers.role,
            jerseyNumber: clubTeamMembers.jerseyNumber,
            position: clubTeamMembers.position,
            isCaptain: clubTeamMembers.isCaptain,
            displayName: people.displayName,
          })
          .from(clubTeamMembers)
          .innerJoin(people, eq(people.id, clubTeamMembers.personId))
          .where(and(eq(clubTeamMembers.teamId, teamId), onTeamOn(day)));
        const placed = team.people.map((person) => ({
          person,
          place: onTeam.find(
            (member) =>
              (person.personId
                ? member.personId === person.personId
                : sameName(member.displayName) === sameName(person.name)) &&
              (member.role === "player") === (person.role === "player"),
          ),
        }));
        // Numbers first off, then on again: two players may have swapped.
        const again = placed.flatMap(({ place }) => place?.id ?? []);
        if (again.length > 0) {
          await transaction
            .update(clubTeamMembers)
            .set({ jerseyNumber: null, updatedAt: now })
            .where(inArray(clubTeamMembers.id, again));
        }
        const addresses: Parameters<typeof saveAddresses>[3][number][] = [];
        for (const { person, place } of placed) {
          const junior = isJuniorOn(
            { ageLimit: kind === "junior" ? (ageLimit ?? 18) : 99 },
            person,
            now,
          );
          const key = personKey(person);
          let personId = place?.personId ?? person.personId ?? met.get(key);
          if (!personId) {
            [personId] = (await createClubPeople(transaction, context, [
              {
                name: person.name,
                birthDate: person.birthDate,
                isMinor: junior,
              },
            ])) as [string];
          } else if (!place) {
            await linkToClub(transaction, context, [personId]);
          }
          met.set(key, personId);
          const plays = person.role === "player";
          const described = {
            role: person.role,
            jerseyNumber: plays
              ? (person.jerseyNumber ?? place?.jerseyNumber ?? null)
              : null,
            position: person.position ?? place?.position ?? null,
            isCaptain: plays && (person.isCaptain || place?.isCaptain === true),
            updatedAt: now,
          };
          if (place) {
            await transaction
              .update(clubTeamMembers)
              .set(described)
              .where(eq(clubTeamMembers.id, place.id));
          } else {
            await transaction.insert(clubTeamMembers).values({
              organizationId,
              teamId,
              personId,
              ...described,
              startedOn: day,
              source: "import",
              addedByPersonId: context.actor.personId,
              createdAt: now,
            });
          }
          if (plays) {
            players += 1;
            await saveClubAthletics(transaction, context, personId, person);
            const email = junior ? person.parentEmail : person.playerEmail;
            if (email) {
              addresses.push({
                personId,
                recipient: junior ? "guardian" : "player",
                email,
                recipientName: junior ? person.parentName : person.name,
                clubTeamId: teamId,
              });
            }
          }
        }
        await saveAddresses(
          transaction,
          context,
          current.clubEntryId ?? undefined,
          addresses,
        );
        if (
          team.entryTeamId &&
          team.people.some((person) => person.role === "player")
        ) {
          entries.push({ entryTeamId: team.entryTeamId, clubTeamId: teamId });
        }
      }
      for (const entry of entries) {
        await submitRosterIn(transaction, context, entry);
        rostersSubmitted += 1;
      }
      const result = { teams: teams.length, players, rostersSubmitted };
      await transaction
        .update(clubRosterImports)
        .set({
          status: "applied",
          draft: null,
          result,
          appliedAt: now,
          version: current.version + 1,
          updatedAt: now,
        })
        .where(eq(clubRosterImports.id, current.id));
      await audit(transaction, context, {
        action: "club-rosters.applied",
        entityType: "club-roster-import",
        entityId: current.id,
        after: result,
        reason: "Kept rosters found in the club's files.",
      });
      return result;
    });
  } catch (error) {
    return refuseBrokenRule(error);
  }
}
