/** Every club-entry screen has demo data that matches its contract. */
import { clubEntriesDemoIds } from "@duna/core/demo/club-entries";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createApiContext, createDemoActor } from "../context";
import { createCaller } from "../router";

const { entry: entryId, import: importId, teams, token } = clubEntriesDemoIds;

describe("club entries and club teams without a database", () => {
  beforeEach(() => {
    vi.stubEnv("DATABASE_URL", "");
    vi.stubEnv("NEXT_PUBLIC_DEMO_MODE", "true");
  });
  afterEach(() => vi.unstubAllEnvs());
  const demo = () =>
    createCaller(createApiContext({ actor: createDemoActor() }));

  it("walks a director from the offer to the rosters", async () => {
    const { player, public: site } = demo();
    const options = await site.clubEntries.options({
      slug: clubEntriesDemoIds.slug,
    });
    expect(options.divisions).toHaveLength(3);
    const [first, second] = options.divisions;
    const quote = await player.clubEntries.quote({
      sessionId: options.event.sessionId,
      teams: [
        { divisionId: first!.id, name: "16 Gold" },
        { divisionId: first!.id, name: "16 Black" },
        { divisionId: second!.id, name: "15 Gold" },
      ],
    });
    expect(quote.lines.map((line) => line.teams)).toEqual([2, 1]);
    expect(quote.totalMinor).toBe(3 * first!.teamPriceMinor);

    const entry = await player.clubEntries.get({ entryId });
    expect(entry.teams).toHaveLength(3);
    expect((await player.clubEntries.mine()).entries).toHaveLength(1);
    expect((await player.clubEntries.myClubs()).clubs[0]?.teams).toHaveLength(
      3,
    );

    const review = await player.clubEntries.rosters.open({ entryId });
    expect(Object.values(review.problems).flat()).toEqual(
      expect.arrayContaining(["jersey-taken", "no-parent-email"]),
    );
    const [team] = review.draft.teams;
    const saved = await player.clubEntries.rosters.save({
      importId,
      version: review.version,
      draft: { teams: [team!] },
    });
    expect(saved.version).toBe(review.version + 1);
    expect(saved.draft.teams).toHaveLength(1);
  });

  it("shows what families get, and sends nothing", async () => {
    const { player, public: site } = demo();
    const list = await player.clubEntries.invitations.list({ entryId });
    expect(list.preview.subject).toContain("Harbor Winter Classic");
    expect(list.people.some((person) => person.onDuna)).toBe(true);
    expect((await site.clubEntries.invitation({ token })).status).toBe("open");
    await expect(
      player.clubEntries.invitations.send({
        entryId,
        personIds: [list.people[0]!.personId],
        idempotencyKey: "send-in-the-demo",
      }),
    ).rejects.toMatchObject({ code: "PRECONDITION_FAILED" });
  });

  it("shows the club its teams and the host its entries", async () => {
    const { operator } = demo();
    const { teams: listed } = await operator.clubTeams.list();
    expect(listed.map((team) => team.id)).toEqual([...teams]);
    const detail = await operator.clubTeams.get({ teamId: teams[0] });
    expect(detail.team.players).toBe(
      detail.roster.filter((member) => member.role === "player").length,
    );
    expect(
      (
        await operator.clubEntries.list({
          sessionId: clubEntriesDemoIds.session,
        })
      ).entries,
    ).toHaveLength(1);
  });

  it("keeps the club's side behind sign-in and roles", async () => {
    const anonymous = createCaller(createApiContext({ useDemoActor: false }));
    await expect(
      anonymous.player.clubEntries.get({ entryId }),
    ).rejects.toMatchObject({ code: "UNAUTHORIZED" });
    const player = createCaller(
      createApiContext({ actor: createDemoActor(["player"]) }),
    );
    await expect(player.operator.clubTeams.list()).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    const teen = createCaller(
      createApiContext({ actor: { ...createDemoActor(), ageBand: "teen" } }),
    );
    await expect(
      teen.player.clubEntries.start({
        sessionId: clubEntriesDemoIds.session,
        teams: [{ divisionId: clubEntriesDemoIds.divisions[0], name: "16s" }],
        clubName: "Example Club",
        acceptedTermsVersion: "any",
        expectedTotalMinor: 0,
        origin: "https://example.com",
        idempotencyKey: "a-teen-tries-to-pay",
      }),
    ).rejects.toMatchObject({ code: "PRECONDITION_FAILED" });
  });
});
