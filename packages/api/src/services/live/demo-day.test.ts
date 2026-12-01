/**
 * The demo tournament day (SITE-LIVE) through the public and player
 * procedures: what the public pages render in demo mode, with the same
 * privacy rules as a real event.
 */
import { demoPlayer } from "@duna/core/demo";
import { describe, expect, it } from "vitest";
import type { ApiActor } from "../../context";
import { createApiContext } from "../../context";
import { liveSnapshotSchema } from "../../contracts/live";
import { demoRepository } from "../../repository";
import { scopesForRoles } from "../../role-scopes";
import { createCaller } from "../../router";
import { liveDemoDay, liveDemoDayIds } from "./demo-day";

const now = new Date("2026-11-30T18:04:00.000Z");
const api = (who?: ApiActor) =>
  createCaller(
    createApiContext({ actor: who, now, useDemoActor: who !== undefined }),
  );
const player = (personId: string): ApiActor => ({
  personId,
  displayName: "Demo Player",
  organizationId: undefined,
  roles: ["player"],
  scopes: [...scopesForRoles(["player"])],
  ageBand: "adult",
  isDemo: true,
});
const slug = liveDemoDayIds.slug;
const MONEY =
  /minor|amount|price|fee|paid|refund|balance|payout|currency|cost/i;

function keysOf(value: unknown, found = new Set<string>()): Set<string> {
  if (Array.isArray(value)) for (const item of value) keysOf(item, found);
  else if (value && typeof value === "object") {
    for (const [name, inner] of Object.entries(value)) {
      found.add(name);
      keysOf(inner, found);
    }
  }
  return found;
}

describe("the demo tournament day", () => {
  it("is a public event in play now, reached by its address only", () => {
    const event = demoRepository.public.eventBySlug(slug);
    expect(event).toMatchObject({ title: "Golden Hour Open", live: true });
    expect(
      demoRepository.public.events().some((listed) => listed.slug === slug),
    ).toBe(false);
  });

  it("has sixteen courts, a pool division, live matches and no money", async () => {
    const snapshot = await api().public.live.snapshot({ slug });
    expect(liveSnapshotSchema.parse(snapshot).changed).toBe(true);
    if (!snapshot.changed) throw new Error("expected a snapshot");
    expect(snapshot.courts).toHaveLength(16);
    const coed = snapshot.divisions.find((d) => d.name === "Coed AA")!;
    expect(coed.pools.map((pool) => [pool.key, pool.complete])).toEqual([
      ["A", true],
      ["B", false],
    ]);
    expect(
      coed.pools[0]!.rows.filter((row) => row.standing === "advances"),
    ).toHaveLength(2);
    const live = snapshot.divisions.flatMap((division) =>
      division.matches.filter((match) => match.state === "live"),
    );
    expect(live.length).toBeGreaterThanOrEqual(3);
    expect([...keysOf(snapshot)].filter((name) => MONEY.test(name))).toEqual(
      [],
    );
    await expect(
      api().public.live.snapshot({ slug, version: snapshot.version }),
    ).resolves.toEqual({ changed: false, version: snapshot.version });
  });

  it("names a junior by first name and initial, with no surname search, photo or person id", async () => {
    const byFirst = await api().public.live.eventPlayers({ slug, query: "ju" });
    expect(byFirst.results[0]).toMatchObject({
      kind: "player",
      name: "Juno R.",
      team: { name: "Juno R. / Sam C." },
      status: { kind: "live", court: { name: "Court 12" } },
    });
    expect(byFirst.results[0]).not.toHaveProperty("avatarUrl");
    const bySurname = await api().public.live.eventPlayers({
      slug,
      query: "reyes",
    });
    expect(
      bySurname.results.filter((result) => result.name.startsWith("Juno")),
    ).toEqual([]);
    const text = JSON.stringify([byFirst, bySurname]);
    expect(text).not.toContain("Juno Reyes");
    for (const person of Object.values(liveDemoDay(now.getTime()).people)) {
      expect(text).not.toContain(person.id);
    }
    const snapshot = JSON.stringify(await api().public.live.snapshot({ slug }));
    expect(snapshot).not.toContain("Juno Reyes");
    expect(snapshot).toContain("Juno R. / Sam C.");
  });

  it("does not find a hidden player by name, only through the team", async () => {
    const hidden = await api().public.live.eventPlayers({
      slug,
      query: "cole",
    });
    expect(hidden.results.map((result) => result.name)).not.toContain(
      "Cole Diaz",
    );
    const team = await api().public.live.eventPlayers({ slug, query: "iris" });
    expect(team.results[0]).toMatchObject({
      name: "Iris Nguyen",
      team: { name: "Iris Nguyen / Cole Diaz" },
    });
    const hiddenTeam = liveDemoDay(now.getTime()).divisions[0]!.teams[6]!;
    const hiddenKey = `${hiddenTeam.id}.${[...hiddenTeam.memberIds]
      .sort()
      .indexOf(hiddenTeam.memberIds[1]!)}`;
    await expect(
      api().public.live.eventPlayerDay({
        slug,
        subject: { kind: "player", playerKey: hiddenKey },
      }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("gives the demo player their court, their day and what each pool place leads to", async () => {
    const day = await api(player(demoPlayer.id)).player.live.eventDay({
      sessionId: liveDemoDayIds.session,
    });
    expect(day.next).toMatchObject({
      state: "ready",
      court: { name: "Court 7" },
      sideB: { team: { name: "Jonas Haas / Lena Brandt" } },
    });
    expect(day.entries[0]!.matches.map((match) => match.state)).toEqual([
      "decided",
      "decided",
      "ready",
    ]);
    expect(day.entries[0]!.path?.pool).toMatchObject({
      key: "B",
      advanceCount: 2,
      standing: "open",
    });
    expect([...keysOf(day)].filter((name) => MONEY.test(name))).toEqual([]);
  });

  it("says which event a match belongs to, and nothing for an unknown match", async () => {
    await expect(
      api().public.live.matchEvent({ matchId: liveDemoDayIds.match(1, 2) }),
    ).resolves.toEqual({ slug, divisionId: liveDemoDayIds.women });
    await expect(
      api().public.live.matchEvent({
        matchId: "00000000-0000-4000-8000-000000000000",
      }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
  });
});
