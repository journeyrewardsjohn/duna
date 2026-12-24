/**
 * A club invites someone to its team and someone to play: the email goes out
 * and is recorded truthfully, accepting puts them in that club and lets HQ
 * open it, and the tour is due once.
 */
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

const state = vi.hoisted(() => ({
  db: null as unknown,
  /** Identity provider memberships, "organization:user". */
  open: new Set<string>(),
  refuse: false,
}));
vi.mock("@duna/db", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  getDatabase: () => state.db,
  getTransactionalDatabase: () => state.db,
}));
vi.mock("@workos-inc/node", () => ({
  WorkOS: class {
    userManagement = {
      listOrganizationMemberships: async (query: {
        organizationId: string;
        userId: string;
      }) => ({
        data: state.open.has(`${query.organizationId}:${query.userId}`)
          ? [{ id: "om_1", userId: query.userId }]
          : [],
      }),
      createOrganizationMembership: async (input: {
        organizationId: string;
        userId: string;
      }) => {
        if (state.refuse) throw new Error("provider down");
        state.open.add(`${input.organizationId}:${input.userId}`);
      },
    };
  },
}));

import { openStaffClubs, staffClubsOf } from ".";
import {
  applyAllMigrations,
  createCatalogTestDatabase,
  testActor,
} from "../../catalog-booking.test-support";
import {
  claimPlayerInvitation,
  claimStaffInvitation,
  createPlayerInvitation,
  createStaffInvitation,
  loadPlayerInvitation,
  loadStaffInvitation,
} from "../../operator-service";
import { finishHqTour, loadHqTour } from "../hq-tour";

const { pg, db } = createCatalogTestDatabase();
state.db = db;

const org = "10000000-0000-4000-8000-0000000000b1";
const owner = "20000000-0000-4000-8000-0000000000b1";
const ana = "30000000-0000-4000-8000-0000000000b1";
const ben = "30000000-0000-4000-8000-0000000000b2";
const now = new Date("2026-12-24T20:00:00.000Z");
const later = { now, requestId: "test" };
const ownerActor = { ...testActor(owner, org), roles: ["owner" as const] };
const opened = "org_club:user_ana";

const mail = vi.fn<typeof fetch>();
const sent = () =>
  mail.mock.calls.map(
    ([, init]) =>
      JSON.parse(String(init?.body)) as {
        from: string;
        to: string[];
        subject: string;
        text: string;
        html: string;
      },
  );

const inviteStaff = async (
  extra: Partial<Parameters<typeof createStaffInvitation>[0]> = {},
) => {
  const result = await createStaffInvitation({
    actor: ownerActor,
    invitedName: "Ana Reef",
    invitedEmail: "ana@example.com",
    role: "manager",
    workerClassification: "1099-contractor",
    confirmed: true,
    ...later,
    ...extra,
  });
  return { result, token: tokenOf(result.privateClaimLink) };
};
const invitePlayer = async (
  extra: Partial<Parameters<typeof createPlayerInvitation>[0]> = {},
) => {
  const result = await createPlayerInvitation({
    actor: ownerActor,
    invitedName: "Sam Park",
    invitedEmail: "sam@example.com",
    relationship: "player",
    isMinor: false,
    confirmed: true,
    ...later,
    ...extra,
  });
  return { result, token: tokenOf(result.privateClaimLink) };
};
const tokenOf = (link?: string) => link!.split("/").at(-1)!;
const accept = (inviteToken: string, personId = ana) =>
  claimStaffInvitation({ actor: testActor(personId), inviteToken, ...later });
const memberships = async (personId: string) =>
  (
    await pg.query<{ role: string; active: boolean }>(
      `select role, active from organization_memberships
        where person_id = $1 and organization_id = $2 order by role`,
      [personId, org],
    )
  ).rows;

beforeAll(async () => {
  await applyAllMigrations(pg);
}, 120_000);
beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now });
  for (const [name, value] of Object.entries({
    DATABASE_URL: "postgres://test",
    WORKOS_API_KEY: "test",
    WORKOS_CLIENT_ID: "test",
    RESEND_API_KEY: "test",
    RESEND_FROM_EMAIL: "Duna <hello@example.com>",
    SENT_DM_API_KEY: "",
  }))
    vi.stubEnv(name, value);
  vi.stubGlobal("fetch", mail);
  mail.mockReset();
  mail.mockImplementation(async () => Response.json({ id: "email_1" }));
  state.open.clear();
  state.refuse = false;
  await pg.exec(`
    TRUNCATE organizations, people CASCADE;
    INSERT INTO organizations (id, slug, name, currency, timezone, workos_organization_id)
      VALUES ('${org}', 'reef-club', 'Reef Club', 'USD', 'Pacific/Honolulu', 'org_club');
    INSERT INTO people (id, handle, display_name, workos_user_id) VALUES
      ('${owner}', 'owner', 'Riley Owner', 'user_owner'),
      ('${ana}', 'ana', 'Ana Reef', 'user_ana'),
      ('${ben}', 'ben', 'Ben Shore', 'user_ben');
    INSERT INTO organization_memberships (organization_id, person_id, role, active)
      VALUES ('${org}', '${owner}', 'owner', true);
  `);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});
afterAll(async () => {
  await pg.close();
});

describe("inviting someone to the team", () => {
  it("emails them from the club and says it was sent", async () => {
    const { result, token } = await inviteStaff();
    expect(result.status).toBe("sent");
    const [email] = sent();
    expect(email).toMatchObject({
      from: '"Reef Club on Duna" <hello@example.com>',
      to: ["ana@example.com"],
      subject: "Join Reef Club on Duna",
    });
    expect(email!.text).toContain(`/join/team/${token}`);
    expect(email!.text).toContain("as a manager");
  });

  it("never says sent when nothing went out", async () => {
    vi.stubEnv("RESEND_FROM_EMAIL", "");
    const { result } = await inviteStaff();
    expect(result.status).not.toBe("sent");
    expect(result.privateClaimLink).toContain("/join/team/");
    expect(mail).not.toHaveBeenCalled();
  });

  it("keeps the invitation when the mail service fails", async () => {
    mail.mockRejectedValue(new Error("down"));
    const { result, token } = await inviteStaff();
    expect(result.status).not.toBe("sent");
    expect((await loadStaffInvitation(token, now)).status).toBe("pending");
  });
});

describe("accepting", () => {
  it("puts them in the club that invited them, and HQ can open it", async () => {
    const { token } = await inviteStaff();
    expect(await loadStaffInvitation(token, now)).toMatchObject({
      organizationId: org,
      club: { name: "Reef Club", slug: "reef-club" },
      status: "pending",
      claimedByYou: false,
    });
    await accept(token);
    expect(await memberships(ana)).toEqual([{ role: "manager", active: true }]);
    expect(state.open.has(opened)).toBe(true);
    expect(await loadStaffInvitation(token, now, ana)).toMatchObject({
      status: "claimed",
      claimedByYou: true,
    });
    expect((await loadStaffInvitation(token, now, ben)).claimedByYou).toBe(
      false,
    );
  });

  it("is safe to repeat, and only for the same person", async () => {
    const { token } = await inviteStaff();
    await accept(token);
    await expect(accept(token)).resolves.toBeTruthy();
    await expect(accept(token, ben)).rejects.toThrow();
    expect(await memberships(ben)).toEqual([]);
  });

  it("still counts when the provider is down, and heals on the next visit", async () => {
    const { token } = await inviteStaff();
    state.refuse = true;
    await accept(token);
    expect(await openStaffClubs({ workosUserId: "user_ana" })).toEqual([]);
    state.refuse = false;
    expect(await openStaffClubs({ workosUserId: "user_ana" })).toHaveLength(1);
    expect(state.open.has(opened)).toBe(true);
  });

  it("never reopens the club for someone taken off the team", async () => {
    const { token } = await inviteStaff();
    await accept(token);
    state.open.clear();
    await pg.query(
      `update organization_memberships set active = false where person_id = $1`,
      [ana],
    );
    await accept(token);
    expect(await staffClubsOf("user_ana")).toEqual([]);
    expect(await openStaffClubs({ workosUserId: "user_ana" })).toEqual([]);
    expect(state.open.size).toBe(0);
    expect(await memberships(ana)).toEqual([
      { role: "manager", active: false },
    ]);
  });

  it("shows the tour once, only to someone who was invited", async () => {
    const who = { personId: ana, organizationId: org };
    expect((await loadHqTour(who)).due).toBe(false);
    const { token } = await inviteStaff({ role: "director" });
    await accept(token);
    expect(await loadHqTour(who)).toEqual({ due: true, director: true });
    await finishHqTour({ ...who, now });
    await finishHqTour({ ...who, now });
    expect((await loadHqTour(who)).due).toBe(false);
    expect(
      (await loadHqTour({ personId: owner, organizationId: org })).due,
    ).toBe(false);
  });
});

describe("inviting a player", () => {
  it("emails the player, who joins that club but not its HQ", async () => {
    const { result, token } = await invitePlayer();
    expect(result.status).toBe("sent");
    expect(sent()[0]).toMatchObject({
      to: ["sam@example.com"],
      subject: "Reef Club invited you to Duna",
    });
    await claimPlayerInvitation({
      actor: testActor(ben),
      inviteToken: token,
      ...later,
    });
    const joined = await pg.query(
      `select relationship, status from organization_participants
        where person_id = $1 and organization_id = $2`,
      [ben, org],
    );
    expect(joined.rows).toEqual([{ relationship: "player", status: "active" }]);
    expect(await memberships(ben)).toEqual([]);
    expect(await staffClubsOf("user_ben")).toEqual([]);
    expect(await loadPlayerInvitation(token, now, ben)).toMatchObject({
      claimedByYou: true,
      club: { slug: "reef-club" },
    });
  });

  it("emails a junior's guardian, never the junior", async () => {
    const { result } = await invitePlayer({
      invitedEmail: undefined,
      isMinor: true,
      guardianName: "Pat Park",
      guardianEmail: "pat@example.com",
    });
    expect(result.status).toBe("sent");
    expect(sent()).toHaveLength(1);
    expect(sent()[0]!.to).toEqual(["pat@example.com"]);
    expect(sent()[0]!.text).toContain("Hi Pat.");
  });

  it("gives the link to share when nothing could be sent", async () => {
    vi.stubEnv("RESEND_API_KEY", "");
    const { result } = await invitePlayer();
    expect(result.status).not.toBe("sent");
    expect(result.privateClaimLink).toContain("/join/organization/");
  });
});
