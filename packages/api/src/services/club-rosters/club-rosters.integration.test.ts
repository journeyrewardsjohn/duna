/**
 * Files become teams, players are invited, and accepting moves the club's
 * record to a real account (docs/product/club-entries.md).
 */
import { strToU8, zipSync } from "fflate";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import {
  applyAllMigrations,
  createCatalogTestDatabase,
  testActor,
} from "../../catalog-booking.test-support";

const state = vi.hoisted(() => ({ db: undefined as unknown }));
vi.mock("@duna/db", async (original) => ({
  ...(await original<typeof import("@duna/db")>()),
  getDatabase: () => state.db,
  getReadOnlyDatabase: () => state.db,
  getTransactionalDatabase: () => state.db,
}));
const send = vi.hoisted(() => vi.fn());
vi.mock("../../resend", () => ({
  isResendConfigured: () => true,
  sendTransactionalEmail: send,
}));

const {
  addRosterSource,
  applyRosterImport,
  clearAbandonedRosterDrafts,
  openRosterImport,
  saveRosterDraft,
} = await import("./index");
const { openRosterFile } = await import("./files");
const { listClubTeams, getClubTeam } = await import("../club-teams/teams");
const {
  claimInvitation,
  invitationPage,
  listInvitations,
  runClubInvitationQueue,
  saveInvitationAddress,
  sendInvitations,
} = await import("../club-invitations");

const { pg, db } = createCatalogTestDatabase();
state.db = db;
const id = (n: number) =>
  `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const club = id(2);
const director = id(10);
const parent = id(11);
const adult = id(12);
const child = id(13);
const now = new Date("2026-12-24T18:00:00.000Z");
const later = (minutes: number) => new Date(now.getTime() + minutes * 60_000);
let count = 0;
const context = (personId = director, at = now) => ({
  actor: testActor(personId),
  now: at,
  requestId: `test-${(count += 1)}`,
  organizationId: club,
});
const base64 = (text: string) => Buffer.from(text).toString("base64");

/** A workbook the way spreadsheet programs write one. */
function workbook(sheets: Record<string, (string | number)[][]>): string {
  const strings: string[] = [];
  const cell = (value: string | number, row: number, column: number) => {
    const at = `${String.fromCharCode(65 + column)}${row + 1}`;
    if (value === "") return `<c r="${at}" s="1"/>`;
    if (typeof value === "number") return `<c r="${at}"><v>${value}</v></c>`;
    strings.push(value);
    return `<c r="${at}" t="s"><v>${strings.length - 1}</v></c>`;
  };
  const names = Object.keys(sheets);
  const files: Record<string, Uint8Array> = {};
  names.forEach((name, index) => {
    files[`xl/worksheets/sheet${index + 1}.xml`] = strToU8(
      `<worksheet><cols><col min="1"/></cols><sheetData>${sheets[name]!.map(
        (cells, row) =>
          `<row r="${row + 1}">${cells.map((value, column) => cell(value, row, column)).join("")}</row>`,
      ).join("")}</sheetData></worksheet>`,
    );
  });
  files["xl/workbook.xml"] = strToU8(
    `<workbook><sheets>${names.map((name, index) => `<sheet name="${name.replace("&", "&amp;")}" sheetId="${index + 1}" r:id="rId${index + 1}"/>`).join("")}</sheets></workbook>`,
  );
  files["xl/_rels/workbook.xml.rels"] = strToU8(
    `<Relationships>${names.map((_, index) => `<Relationship Id="rId${index + 1}" Target="worksheets/sheet${index + 1}.xml"/>`).join("")}</Relationships>`,
  );
  files["xl/sharedStrings.xml"] = strToU8(
    `<sst>${strings.map((text) => `<si><r><t>${text.replace("&", "&amp;")}</t></r></si>`).join("")}</sst>`,
  );
  return Buffer.from(zipSync(files)).toString("base64");
}

const file = (importId: string, name: string, content: string) =>
  addRosterSource(context(), {
    importId,
    source: { kind: "file", name, content },
  });

beforeAll(async () => {
  await applyAllMigrations(pg);
}, 120_000);

beforeEach(async () => {
  send.mockReset().mockResolvedValue({
    configured: true,
    sent: true,
    messageId: "m",
  });
  await pg.exec(`
    TRUNCATE organizations, people CASCADE;
    INSERT INTO organizations (id, slug, name) VALUES ('${club}', 'bay', 'Bay Volleyball');
    INSERT INTO people (id, display_name, handle, email, workos_user_id, is_minor, age_band, profile_claim_status) VALUES
      ('${director}', 'Dana Director', 'dana', 'dana@bay.test', 'user_1', false, 'adult', 'claimed'),
      ('${parent}', 'Pat Reyes', 'pat', 'pat@reyes.test', 'user_2', false, 'adult', 'claimed'),
      ('${adult}', 'Al Stone', 'al', 'al@stone.test', 'user_3', false, 'adult', 'claimed'),
      ('${child}', 'Ana Reyes', 'ana', NULL, NULL, true, 'teen', 'claimed');
    INSERT INTO organization_memberships (organization_id, person_id, role) VALUES ('${club}', '${director}', 'owner');
  `);
});

async function kept() {
  const opened = await openRosterImport(context());
  const read = await file(
    opened.id,
    "rosters.xlsx",
    workbook({
      "16 Gold": [
        ["#", "Player", "Class", "College", "Parent email"],
        [4, "Ana Reyes", 2028, "Example State", "Pat@Reyes.test"],
        [7, "Bo Lind", 2028, "", ""],
      ],
      "Open Women": [
        ["#", "Player", "Email"],
        [1, "Al Stone", "al@stone.test"],
      ],
      Notes: [["Bring kneepads"]],
    }),
  );
  return read;
}

describe("reading files", () => {
  it("finds teams in a workbook and says what it could not read", async () => {
    const read = await kept();
    expect(read.sources[0]).toMatchObject({
      outcome: "partly-read",
      teams: 2,
      people: 3,
      note: "No players found on: Notes.",
    });
    expect(read.draft.teams.map((team) => [team.name, team.ageLimit])).toEqual([
      ["16 Gold", 16],
      ["Open Women", undefined],
    ]);
    const [ana, bo] = read.draft.teams[0]!.people;
    expect(ana).toMatchObject({
      jerseyNumber: 4,
      graduationYear: 2028,
      commitment: "committed",
      college: "Example State",
      parentEmail: "pat@reyes.test",
    });
    expect(read.problems).toEqual({ [bo!.id]: ["no-parent-email"] });
    // The Duna badge: addresses that belong to somebody who signed in.
    expect(read.onDuna).toEqual([ana!.id, read.draft.teams[1]!.people[0]!.id]);
  });

  it("opens the same review again until it is kept", async () => {
    const first = await openRosterImport(context());
    expect((await openRosterImport(context())).id).toBe(first.id);
  });

  it("asks the reader for a document and trusts it no further than its text", async () => {
    const opened = await openRosterImport(context());
    const person = {
      role: "player" as const,
      captain: false,
      jersey: "9",
      position: "Libero",
      birthDate: null,
      graduationYear: "2029",
      highSchool: null,
      commitment: null,
      college: null,
      playerEmail: null,
      parentName: null,
      parentEmail: "invented@nowhere.test",
    };
    const read = await addRosterSource(
      context(),
      {
        importId: opened.id,
        source: {
          kind: "text",
          text: "Our 15 Black girls this year are Cy Park, number nine, and friends.",
        },
      },
      {
        reader: async () => ({
          teams: [
            {
              name: "15 Black",
              people: [
                { ...person, name: "Cy Park" },
                { ...person, name: "Made Up" },
              ],
            },
          ],
        }),
      },
    );
    expect(read.draft.teams[0]!.people).toMatchObject([
      { name: "Cy Park", jerseyNumber: 9, graduationYear: 2029 },
    ]);
    expect(read.draft.teams[0]!.people[0]!.parentEmail).toBeUndefined();
  });

  it("asks before reading a site that asks not to be read", async () => {
    const opened = await openRosterImport(context());
    const deps = {
      resolveHost: async () => ["93.184.216.34"],
      siteReader: {
        readRobots: async () => "User-agent: *\nDisallow: /",
        read: async (url: string) => ({
          finalUrl: url,
          statusCode: 200,
          title: url.includes("teams") ? "16 Gold | Bay Volleyball" : "Home",
          markdown: "x".repeat(50) + (url.includes("teams") ? " Di Ro" : ""),
          links: ["/teams/16-gold", "/contact", "https://other.test/teams"],
        }),
      },
      reader: vi.fn(async (content: { source: string }) => ({
        teams: content.source.startsWith("16")
          ? [
              {
                name: "",
                people: [
                  {
                    name: "Di Ro",
                    role: "player" as const,
                    captain: false,
                    jersey: "2",
                    position: null,
                    birthDate: null,
                    graduationYear: null,
                    highSchool: null,
                    commitment: null,
                    college: null,
                    playerEmail: null,
                    parentName: null,
                    parentEmail: null,
                  },
                ],
              },
            ]
          : [],
      })),
    };
    const source = { kind: "website" as const, url: "https://bay.club" };
    const asked = await addRosterSource(
      context(),
      { importId: opened.id, source },
      deps,
    );
    expect(asked.sources).toMatchObject([
      { outcome: "refused", needsPermission: true },
    ]);
    expect(deps.reader).not.toHaveBeenCalled();
    const allowed = await addRosterSource(
      context(),
      { importId: opened.id, source: { ...source, allowReading: true } },
      deps,
    );
    expect(allowed.sources).toMatchObject([{ outcome: "read", teams: 1 }]);
    expect(allowed.draft.teams[0]).toMatchObject({
      name: "16 Gold",
      people: [{ name: "Di Ro", jerseyNumber: 2 }],
    });
  });

  it("refuses what it cannot open, in words", () => {
    const note = (name: string, bytes: number[]) => {
      const opened = openRosterFile(
        name,
        Buffer.from(bytes).toString("base64"),
      );
      return opened.kind === "refused" ? opened.note : opened.kind;
    };
    expect(note("a.xls", [0xd0, 0xcf, 0x11, 0xe0, 0])).toContain("older");
    expect(note("a.zip", [0x50, 0x4b, 3, 4, 0])).toContain("can't open");
    expect(note("a.bin", [1, 2, 0, 3])).toContain("can't read");
    expect(note("a.pdf", [0x25, 0x50, 0x44, 0x46])).toBe("document");
  });
});

describe("keeping rosters", () => {
  it("makes teams once, and a second file updates them", async () => {
    const read = await kept();
    await expect(
      applyRosterImport(context(), { importId: read.id, version: 1 }),
    ).rejects.toThrow("another window");
    const result = await applyRosterImport(context(), {
      importId: read.id,
      version: read.version,
    });
    expect(result).toEqual({ teams: 2, players: 3, rostersSubmitted: 0 });
    await expect(
      applyRosterImport(context(), {
        importId: read.id,
        version: read.version + 1,
      }),
    ).rejects.toThrow("already kept");
    const { rows } = await pg.query<{ draft: unknown }>(
      `SELECT draft FROM club_roster_imports WHERE draft IS NOT NULL`,
    );
    expect(rows).toHaveLength(0);

    // The two swap numbers in the next file; nobody is added twice.
    const again = await openRosterImport(context());
    const second = await file(
      again.id,
      "16 Gold.csv",
      base64("Name,#,Position\nAna Reyes,7,Setter\nBo Lind,4,\n"),
    );
    expect(second.draft.teams[0]!.clubTeamId).toBeDefined();
    await applyRosterImport(context(), {
      importId: again.id,
      version: second.version,
    });
    const teams = await listClubTeams(club, now);
    expect(teams.teams).toHaveLength(2);
    const gold = await getClubTeam(
      club,
      second.draft.teams[0]!.clubTeamId!,
      now,
    );
    expect(
      gold.roster.map((member) => [
        member.displayName,
        member.jerseyNumber,
        member.college,
      ]),
    ).toEqual([
      ["Bo Lind", 4, undefined],
      ["Ana Reyes", 7, "Example State"],
    ]);
    // No address is written on the club's own records.
    const stored = await pg.query(
      `SELECT 1 FROM people WHERE profile_claim_status = 'unclaimed' AND email IS NOT NULL`,
    );
    expect(stored.rows).toHaveLength(0);
  });

  it("stops at two players with one number", async () => {
    const read = await kept();
    const saved = await saveRosterDraft(context(), {
      importId: read.id,
      version: read.version,
      draft: {
        teams: read.draft.teams.map((team) => ({
          ...team,
          people: team.people.map((person) => ({
            ...person,
            jerseyNumber: 4,
          })),
        })),
      },
    });
    await expect(
      applyRosterImport(context(), {
        importId: read.id,
        version: saved.version,
      }),
    ).rejects.toThrow("Two players on 16 Gold wear number 4.");
  });

  it("clears a review nobody came back to", async () => {
    await kept();
    expect(await clearAbandonedRosterDrafts(later(60))).toBe(0);
    expect(await clearAbandonedRosterDrafts(later(15 * 24 * 60))).toBe(1);
  });
});

async function invited() {
  const read = await kept();
  await applyRosterImport(context(), {
    importId: read.id,
    version: read.version,
  });
  const { teams } = await listClubTeams(club, now);
  const team = (name: string) => teams.find((row) => row.name === name)!.id;
  return { gold: team("16 Gold"), women: team("Open Women") };
}
const tokenOf = async (email: string) =>
  (
    await pg.query<{ token: string }>(
      `SELECT token FROM club_player_invitations WHERE email = $1 AND status <> 'cancelled'`,
      [email],
    )
  ).rows[0]!.token;

describe("inviting", () => {
  it("sends nothing until the director says so, then once", async () => {
    const { gold } = await invited();
    const list = await listInvitations(context(), { clubTeamId: gold });
    expect(
      list.people.map((person) => [person.displayName, person.state]),
    ).toEqual([
      ["Ana Reyes", "ready"],
      ["Bo Lind", "needs-email"],
    ]);
    expect(list.preview.subject).toBe(
      "Bay Volleyball invited you and Ana to Duna",
    );
    await runClubInvitationQueue({ now });
    expect(send).not.toHaveBeenCalled();

    const all = {
      clubTeamId: gold,
      personIds: list.people.map((person) => person.personId),
    };
    expect(await sendInvitations(context(), all)).toEqual({
      sent: 1,
      queued: 0,
      failed: 0,
    });
    expect(await sendInvitations(context(), all)).toMatchObject({ sent: 0 });
    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0]![0]).toMatchObject({ to: "pat@reyes.test" });
    expect(send.mock.calls[0]![0].html).toContain("/join/club/");
    await sendInvitations(context(director, later(11)), all);
    expect(send).toHaveBeenCalledTimes(2);
  });

  it("hands an interrupted email to the background sender", async () => {
    const { women } = await invited();
    const [al] = (await listInvitations(context(), { clubTeamId: women }))
      .people;
    send.mockRejectedValueOnce(new Error("timeout"));
    expect(
      await sendInvitations(context(), {
        clubTeamId: women,
        personIds: [al!.personId],
      }),
    ).toMatchObject({ queued: 1 });
    expect(await runClubInvitationQueue({ now: later(1) })).toEqual({
      handled: 0,
    });
    expect(await runClubInvitationQueue({ now: later(3) })).toEqual({
      handled: 1,
    });
    // The same key: the mail service drops a copy it already delivered.
    expect(send.mock.calls[0]![0].idempotencyKey).toBe(
      send.mock.calls[1]![0].idempotencyKey,
    );
  });

  it("never invites a junior directly, and a new address ends the old link", async () => {
    const { gold } = await invited();
    const [ana] = (await listInvitations(context(), { clubTeamId: gold }))
      .people;
    const old = await tokenOf("pat@reyes.test");
    const address = { clubTeamId: gold, personId: ana!.personId };
    await expect(
      saveInvitationAddress(context(), {
        ...address,
        recipient: "player",
        email: "ana@school.test",
      }),
    ).rejects.toThrow("junior");
    await saveInvitationAddress(context(), {
      ...address,
      recipient: "guardian",
      email: "other@reyes.test",
    });
    expect((await invitationPage(old, now)).status).toBe("expired");
  });
});

describe("accepting", () => {
  it("gives an adult's place to their own account", async () => {
    const { women } = await invited();
    const token = await tokenOf("al@stone.test");
    const page = await invitationPage(token, now);
    expect(page).toMatchObject({
      status: "open",
      playerFirstName: "Al",
      inviterName: "Dana Director",
      club: { name: "Bay Volleyball" },
    });
    expect(JSON.stringify(page)).not.toContain("al@stone.test");
    await claimInvitation(context(adult), { token });
    const team = await getClubTeam(club, women, now);
    expect(team.roster).toMatchObject([
      { personId: adult, jerseyNumber: 1, onDuna: true },
    ]);
    // Pressed twice, and by somebody else.
    await expect(
      claimInvitation(context(adult), { token }),
    ).resolves.toMatchObject({ playerPersonId: adult });
    await expect(claimInvitation(context(parent), { token })).rejects.toThrow(
      "already accepted",
    );
    expect(
      (await listInvitations(context(), { clubTeamId: women })).people[0]!
        .state,
    ).toBe("joined");
  });

  it("makes a new child account a pending link the club reviews", async () => {
    const { gold } = await invited();
    const token = await tokenOf("pat@reyes.test");
    await expect(claimInvitation(context(parent), { token })).rejects.toThrow(
      "birth date",
    );
    const agreed = { relationship: "Parent", consentConfirmed: true as const };
    await expect(
      claimInvitation(context(parent), {
        token,
        child: { ...agreed, birthDate: "2001-01-01" },
      }),
    ).rejects.toThrow("is an adult");
    const result = await claimInvitation(context(parent), {
      token,
      child: { ...agreed, birthDate: "2010-05-01" },
    });
    expect(result.guardianReview).toBe(true);
    const bonds = await pg.query(
      `SELECT minor_id, verified, review_status FROM guardianships`,
    );
    expect(bonds.rows).toEqual([
      {
        minor_id: result.playerPersonId,
        verified: false,
        review_status: "pending",
      },
    ]);
    expect((await getClubTeam(club, gold, now)).roster[0]).toMatchObject({
      displayName: "Ana Reyes",
      onDuna: true,
    });
  });

  it("uses the child a parent already has, and only their own", async () => {
    const { gold } = await invited();
    const token = await tokenOf("pat@reyes.test");
    await expect(
      claimInvitation(context(parent), { token, childPersonId: child }),
    ).rejects.toThrow("not on your account");
    await pg.query(
      `INSERT INTO guardianships (guardian_id, minor_id, relationship, verified, review_status) VALUES ($1, $2, 'Parent', true, 'verified')`,
      [parent, child],
    );
    await claimInvitation(context(parent), { token, childPersonId: child });
    expect((await getClubTeam(club, gold, now)).roster[0]).toMatchObject({
      personId: child,
      jerseyNumber: 4,
      college: "Example State",
    });
    const links = await pg.query(
      `SELECT person_id, relationship FROM organization_participants WHERE person_id IN ($1, $2) ORDER BY relationship`,
      [parent, child],
    );
    expect(links.rows).toEqual([
      { person_id: parent, relationship: "guardian" },
      { person_id: child, relationship: "player" },
    ]);
  });
});
