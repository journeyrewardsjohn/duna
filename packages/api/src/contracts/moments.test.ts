import { momentsDemo } from "@duna/core/demo/moments";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createApiContext, createDemoActor } from "../context";
import { createCaller } from "../router";
import { momentsBase } from "../services/moments";
import {
  momentsCardSchema,
  momentsKinds,
  momentsMomentSchema,
  momentsPlayerKinds,
  momentsEverydayKinds,
  momentsShelfSchema,
  momentsStaffKinds,
} from "./moments";

const now = new Date("2026-12-05T18:00:00.000Z");
const everyone = { ownOnly: false, paidState: true };

describe("moments demo fixtures", () => {
  const player = momentsDemo.moments(now);
  const staff = momentsDemo.staffMoments(now, everyone);

  it("covers every kind", () => {
    expect(new Set(player.map((item) => item.kind))).toEqual(
      new Set([...momentsPlayerKinds, ...momentsEverydayKinds]),
    );
    expect(new Set(staff.map((item) => item.kind))).toEqual(
      new Set(momentsStaffKinds),
    );
    expect(new Set([...player, ...staff].map((item) => item.kind)).size).toBe(
      momentsKinds.length,
    );
  });

  it("parses with the contract and has unique keys", () => {
    const all = [...player, ...staff];
    for (const item of all) {
      expect(momentsMomentSchema.parse(item), item.key).toEqual(item);
    }
    expect(new Set(all.map((item) => item.key)).size).toBe(all.length);
  });

  it("follows the rules for size, share and lift", () => {
    for (const item of [...player, ...staff].map((raw) =>
      momentsMomentSchema.parse(raw),
    )) {
      const base = momentsBase(item.kind);
      const chip = item.kind === "placed" && item.medal?.metal === null;
      expect(item.size, item.key).toBe(chip ? "none" : base.size);
      expect(item.share, item.key).toBe(chip ? "quiet" : base.share);
      expect(item.lift, item.key).toBe(item.reasons.length > 0);
      if (item.lift) expect(item.kind).toBe("match-won");
      if (item.medal) {
        expect(item.medal.metal).toBe(
          { 1: "gold", 2: "silver", 3: "bronze" }[item.medal.place] ?? null,
        );
      }
    }
  });

  it("never mentions an amount of money to staff", () => {
    expect(JSON.stringify(staff)).not.toMatch(/\$|\d+\.\d{2}\b|minor|amount/i);
  });

  it("has a shelf that adds up", () => {
    const shelf = momentsShelfSchema.parse(momentsDemo.shelf(now));
    expect(shelf.counts).toEqual({ gold: 1, silver: 0, bronze: 1 });
    expect(shelf.medals).toHaveLength(2);
  });
});

describe("moments in demo mode", () => {
  beforeEach(() => {
    vi.stubEnv("DATABASE_URL", "");
    vi.stubEnv("NEXT_PUBLIC_DEMO_MODE", "true");
  });
  afterEach(() => vi.unstubAllEnvs());

  const api = (roles?: Parameters<typeof createDemoActor>[0]) =>
    createCaller(createApiContext({ actor: createDemoActor(roles), now }));
  const wonKey = `match-won:${momentsDemo.ids.wonMatch}`;
  const lostKey = `match-lost:${momentsDemo.ids.lostMatch}`;

  it("returns the five newest pending moments", async () => {
    const { moments } = await api().player.moments.pending({
      surface: "player",
    });
    expect(moments).toHaveLength(5);
    const times = moments.map((item) => Date.parse(item.occurredAt));
    expect(times).toEqual([...times].sort((a, b) => b - a));
  });

  it("answers for one thing, and marks seen without saving", async () => {
    const caller = api();
    const { moments } = await caller.player.moments.pending({
      surface: "web",
      subject: { type: "match", id: momentsDemo.ids.wonMatch },
    });
    expect(moments.map((item) => item.key)).toEqual([wonKey]);
    expect(moments[0]).toMatchObject({ lift: true, size: "burst" });
    await expect(
      caller.player.moments.markSeen({ keys: [wonKey, wonKey] }),
    ).resolves.toEqual({ seen: 1 });
  });

  it("shows the caller's shelf and nothing of a hidden profile", async () => {
    const caller = api();
    expect((await caller.player.moments.shelf()).visible).toBe(true);
    await expect(
      caller.player.moments.shelf({
        personId: "30000000-0000-4000-8000-000000000001",
      }),
    ).resolves.toEqual({
      visible: false,
      medals: [],
      counts: { gold: 0, silver: 0, bronze: 0 },
    });
  });

  it("names both partners on a doubles division win", async () => {
    const link = await api().player.moments.share.create({
      key: `division-won:${momentsDemo.ids.openDivision}`,
    });
    expect(link.card.headline).toBe("Mara Lewis / Theo Park won");
    expect(link.card.partners).toEqual(["Theo Park"]);
    expect(link.card.accessibilityLabel).toContain(
      "Mara Lewis / Theo Park won",
    );
    expect(link.card.medal?.label).toBe("1st");
  });

  it("makes a share link whose public page is the card alone", async () => {
    const caller = api();
    const link = await caller.player.moments.share.create({ key: wonKey });
    expect(link.path).toBe(`/s/${link.token}`);
    expect(link.card.headline).toBe("Mara Lewis / Theo Park won");
    expect(link.card.partners).toEqual(["Theo Park"]);
    expect(link.card.rating).toBeUndefined();
    await expect(
      caller.player.moments.share.create({ key: wonKey }),
    ).resolves.toEqual(link);

    const anonymous = createCaller(
      createApiContext({ useDemoActor: false, now }),
    );
    const shown = await anonymous.public.moments.share({ token: link.token });
    expect(shown).toEqual({ state: "active", card: link.card });
    expect(momentsCardSchema.parse(link.card)).toEqual(link.card);

    const withRating = await caller.player.moments.share.create({
      key: wonKey,
      showRating: true,
      hideOpponents: true,
    });
    expect(withRating.card.rating?.value).toBe(4.62);
    expect(withRating.card.sides?.[1]).toMatchObject({
      name: "Opponents",
      people: [],
    });
  });

  it('calls a private opponent\'s side "Opponents"', async () => {
    const link = await api().player.moments.share.create({ key: lostKey });
    expect(link.card.sides?.[1]?.name).toBe("Opponents");
    expect(JSON.stringify(link.card)).not.toContain("Elena");
  });

  it("refuses a moment with no share card, and one that is not there", async () => {
    const caller = api();
    await expect(
      caller.player.moments.share.create({
        key: `checked-in:${momentsDemo.ids.session}`,
      }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(
      caller.player.moments.share.create({ key: "match-won:nothing" }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("answers revoked and not-found on the public page", async () => {
    const caller = api();
    await expect(
      caller.public.moments.share({ token: momentsDemo.revokedToken }),
    ).resolves.toEqual({ state: "revoked" });
    await expect(
      caller.public.moments.share({ token: "a".repeat(32) }),
    ).resolves.toEqual({ state: "not-found" });
    const [share] = (await caller.player.moments.share.list()).shares;
    await expect(
      caller.player.moments.share.revoke({ token: share!.token }),
    ).resolves.toEqual({ revoked: true });
  });

  it("gives a manager the club's staff moments and a coach only their own", async () => {
    const manager = await api(["manager"]).operator.moments.pending();
    expect(manager.moments.map((item) => item.kind)).toEqual([
      "session-filled",
      "first-paid-booking",
      "event-published",
      "tournament-finished",
      "player-rating-milestone",
    ]);
    const coach = await api(["coach"]).operator.moments.pending();
    expect(coach.moments.map((item) => item.kind)).toEqual([
      "session-filled",
      "player-rating-milestone",
    ]);
    const scorer = await api(["scorekeeper"]).operator.moments.pending();
    expect(scorer.moments.map((item) => item.kind)).not.toContain(
      "first-paid-booking",
    );
    await expect(
      api(["manager"]).operator.moments.markSeen({
        keys: [manager.moments[0]!.key],
      }),
    ).resolves.toEqual({ seen: 1 });
    await expect(
      api(["player"]).operator.moments.pending(),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  });
});
