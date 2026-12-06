import { describe, expect, it } from "vitest";
import {
  PUBLISH_COPY,
  notLiveWords,
  publishDoneWords,
  publishView,
  spectatorCourtsWords,
  unpublishDoneWords,
} from "./publish-model";
import type { PublishPreview } from "./event-types";
import { previewPublishPreview } from "./preview-event";

const preview = (over: Partial<PublishPreview> = {}): PublishPreview => ({
  phase: "upcoming",
  divisions: [
    { id: "d1", name: "Open", matches: 12, scheduled: 12, withCourt: 10 },
    { id: "d2", name: "Juniors U16", matches: 1, scheduled: 1, withCourt: 1 },
  ],
  blockers: [],
  peopleTold: 34,
  canPublish: true,
  previewHash: "hash-00000001",
  ...over,
});

describe("publishing the schedule, in words", () => {
  it("lists each division as the server counted it and who is told", () => {
    const view = publishView(preview(), "UTC");
    expect(view.divisions).toEqual([
      "Open: 12 matches, 12 with a time, 10 with a court",
      "Juniors U16: 1 match, 1 with a time, 1 with a court",
    ]);
    expect(view.told).toBe(
      "34 people are told, once: entered players and the guardians of juniors.",
    );
    expect(view.ready).toBe(true);
    expect(view.already).toBeUndefined();
  });

  it("shows the server's blockers word for word and offers no verb", () => {
    const blockers = [
      "Open has 2 matches without a time.",
      "Juniors U16 has no draw yet.",
    ];
    const view = publishView(preview({ blockers, canPublish: false }), "UTC");
    expect(view.blockers).toEqual(blockers);
    expect(view.ready).toBe(false);
  });

  it("says when it was already published and does not publish twice", () => {
    const view = publishView(
      preview({ publishedAt: "2026-12-05T16:10:00.000Z" }),
      "UTC",
    );
    expect(view.already).toBe("Published Dec 5, 4:10 PM");
    expect(view.ready).toBe(false);
  });

  it("has nothing to publish once the event is live or over", () => {
    expect(publishView(preview({ phase: "live" }), "UTC")).toMatchObject({
      closed: PUBLISH_COPY.publish.live,
      ready: false,
    });
    expect(publishView(preview({ phase: "confirmed" }), "UTC").closed).toBe(
      PUBLISH_COPY.publish.over,
    );
  });

  it("says nobody is told when nobody is entered", () => {
    expect(publishView(preview({ peopleTold: 0 }), "UTC").told).toBe(
      "Nobody is entered yet, so nobody is told.",
    );
    expect(publishView(preview({ peopleTold: 1 }), "UTC").told).toMatch(
      /^1 person is told, once/,
    );
  });

  it("says what publishing did, with the notices as the server counted them", () => {
    const publishedAt = "2026-12-05T16:10:00.000Z";
    expect(
      publishDoneWords(
        {
          publishedAt,
          alreadyPublished: false,
          notices: { sent: 30, notConfigured: 3, skipped: 1 },
        },
        "UTC",
      ),
    ).toBe(
      "Schedule published Dec 5, 4:10 PM. Courts can still change. 30 notices sent. 3 people have no device set up for notices. 1 notice was held back by people's own settings.",
    );
    expect(
      publishDoneWords(
        {
          publishedAt,
          alreadyPublished: true,
          notices: { sent: 0, notConfigured: 0, skipped: 0 },
        },
        "UTC",
      ),
    ).toBe(
      "The schedule was already published (Dec 5, 4:10 PM). Nobody was told again.",
    );
  });

  it("the preview data is a schedule ready to publish, and one that is blocked", () => {
    expect(publishView(previewPublishPreview("upcoming"), "UTC").ready).toBe(
      true,
    );
    const blocked = previewPublishPreview("upcoming", true);
    expect(blocked.canPublish).toBe(false);
    expect(blocked.blockers.length).toBeGreaterThan(0);
  });
});

describe("spectators see court numbers", () => {
  it("asks once and says what turning it off does", () => {
    const words = spectatorCourtsWords(true);
    expect(words.label).toBe("Spectators see court numbers");
    expect(words.title).toBe("Hide court numbers from spectators?");
    expect(words.verb).toBe("Hide court numbers");
    expect(words.text).toContain("Signed-in players");
    expect(words.state).toMatch(/^On\./);
  });

  it("asks once and says what turning it on does", () => {
    const words = spectatorCourtsWords(false);
    expect(words.title).toBe("Show court numbers to spectators?");
    expect(words.verb).toBe("Show court numbers");
    expect(words.state).toMatch(/^Off\./);
    expect(words.done).toBe("Spectators see court numbers.");
  });
});

describe("an event that is not live on Courts", () => {
  it("says the schedule is published and what players see", () => {
    expect(
      notLiveWords(
        { schedulePublishedAt: "2026-12-05T16:10:00.000Z", timezone: "UTC" },
        true,
      ),
    ).toEqual({
      title: "Schedule published Dec 5, 4:10 PM",
      text: "Players see their courts and times. Courts can still change. Scoring and court calls open when you publish the event live in Duna HQ.",
    });
  });

  it("points a person who may publish to Event, and anyone else to HQ", () => {
    expect(notLiveWords({ timezone: "UTC" }, true).text).toContain(
      "publish the schedule from Event below",
    );
    expect(notLiveWords({ timezone: "UTC" }, false).text).toContain(
      "publish the event live in Duna HQ",
    );
  });

  it("says what unpublishing did", () => {
    expect(unpublishDoneWords({ sessionId: "s", status: "draft" })).toBe(
      "The event is a draft again and is off the public pages.",
    );
  });
});
