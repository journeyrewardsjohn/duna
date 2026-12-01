import { describe, expect, it } from "vitest";
import { createDemoActor } from "../../context";
import { liveDemo } from "./demo";
import { liveDemoDayIds } from "./demo-day";
import { liveDemoStreamIds, liveStreamsDemo } from "./demo-streams";
import { liveEventDemo } from "./demo-event";

describe("streams in the demo day", () => {
  it("golden-hour-open has a club stream on one court and a Fan video on another", async () => {
    const club = await liveStreamsDemo.matchStreams(
      liveDemoStreamIds.court4Match,
    );
    expect(club.items).toMatchObject([
      {
        relation: "club",
        byline: "From the club",
        service: "YouTube",
        play: {
          mode: "embed",
          embedUrl: "https://www.youtube-nocookie.com/embed/DunaDemo001",
        },
      },
    ]);
    const fan = await liveStreamsDemo.matchStreams(
      liveDemoStreamIds.court6Match,
    );
    expect(fan.items).toMatchObject([
      { fan: true, byline: "Fan video from Rosa I.", status: "live" },
    ]);
    // Reported by three viewers: hidden, waiting on the desk.
    expect(
      (await liveStreamsDemo.matchStreams(liveDemoStreamIds.court7Match)).items,
    ).toEqual([]);
    const desk = await liveStreamsDemo.operatorStreams({
      sessionId: liveDemoDayIds.session,
    });
    expect(desk.reports).toMatchObject([
      { hidden: true, showing: false, reports: { open: 3 } },
    ]);
  });

  it("the match read and the snapshot carry them", async () => {
    const read = await liveEventDemo.matchScoring({
      matchId: liveDemoStreamIds.court4Match,
    });
    if (!read.changed) throw new Error("unreachable");
    expect(read.streams.items).toHaveLength(1);
    expect(read.match.streams).toBe(1);
    const snapshot = liveDemo.snapshot({ slug: "golden-hour-open" });
    if (!snapshot.changed) throw new Error("unreachable");
    expect(
      snapshot.divisions
        .flatMap((division) => division.matches)
        .filter((match) => match.streams)
        .map((match) => match.id)
        .sort(),
    ).toEqual(
      [liveDemoStreamIds.court4Match, liveDemoStreamIds.court6Match].sort(),
    );
  });

  it("answers an add with what it would have done: the club, a player, a fan without Premium", async () => {
    const add = (roles: Parameters<typeof createDemoActor>[0], url: string) =>
      liveStreamsDemo.add({
        actor: createDemoActor(roles),
        matchId: liveDemoStreamIds.court6Match,
        source: { kind: "link", url },
        now: new Date(),
      });
    const link = "https://www.youtube.com/watch?v=DunaDemo009";
    expect(await add(["player", "manager"], link)).toMatchObject({
      added: true,
      stream: { relation: "club", byline: "From the club" },
    });
    const asPlayer = await add(["player"], link);
    expect(["participant", "premium_required"]).toContain(
      asPlayer.added ? asPlayer.stream.relation : asPlayer.refusal,
    );
    expect(
      await add(["player", "manager"], "https://example.com/x"),
    ).toMatchObject({ added: false, refusal: "link_refused" });
  });
});
