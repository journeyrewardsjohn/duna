import { defaultStreamHostRules } from "@duna/core";
import { describe, expect, it } from "vitest";
import {
  STREAM_POLICY,
  attachRefusal,
  captureStaleAt,
  cleanStreamLabel,
  invitedByline,
  isDeadCapture,
  isStaleCapture,
  settleStaleCaptures,
  streamShows,
  orderStreams,
  publicStreams,
  relationOf,
  shortName,
  streamByline,
  streamPlay,
  type StreamRow,
} from "./stream-rules";

const at = (minute: number) => new Date(Date.UTC(2026, 11, 5, 17, minute));
let n = 0;
function row(values: Partial<StreamRow> = {}): StreamRow {
  n += 1;
  return {
    id: `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`,
    organizationId: "org",
    sessionId: "session",
    matchId: "match",
    addedByPersonId: "adder",
    relation: "participant",
    sourceKind: "link",
    linkUrl: "https://www.youtube.com/watch?v=DunaDemo001",
    linkHost: "www.youtube.com",
    captureRef: null,
    captureLiveInputRef: null,
    invitedByPersonId: null,
    invitedRelation: null,
    deviceLabel: null,
    label: null,
    status: "live",
    hiddenAt: null,
    endedAt: null,
    removedAt: null,
    removedByPersonId: null,
    createdAt: at(0),
    updatedAt: at(0),
    ...values,
  };
}
const open = {
  setting: "on" as const,
  premium: false,
  eventOpen: true,
  onMatch: 0,
  ownOfKind: 0,
  source: "link" as const,
  uncapped: false,
};

describe("who may add a stream", () => {
  it("records the club first, then a player, then a guardian, else a fan", () => {
    expect(relationOf({ club: true, participant: true, guardian: true })).toBe(
      "club",
    );
    expect(relationOf({ club: false, participant: true, guardian: true })).toBe(
      "participant",
    );
    expect(
      relationOf({ club: false, participant: false, guardian: true }),
    ).toBe("guardian_of_participant");
    expect(
      relationOf({ club: false, participant: false, guardian: false }),
    ).toBe("fan");
  });

  it("lets the club, players and guardians add without Premium, and asks a fan for it", () => {
    for (const relation of [
      "club",
      "participant",
      "guardian_of_participant",
    ] as const)
      expect(attachRefusal({ ...open, relation })).toBeUndefined();
    expect(attachRefusal({ ...open, relation: "fan" })).toBe(
      "premium_required",
    );
    expect(
      attachRefusal({ ...open, relation: "fan", premium: true }),
    ).toBeUndefined();
  });

  it("follows the event's setting", () => {
    expect(
      attachRefusal({ ...open, setting: "club_only", relation: "participant" }),
    ).toBe("club_only");
    expect(
      attachRefusal({ ...open, setting: "club_only", relation: "club" }),
    ).toBeUndefined();
    expect(attachRefusal({ ...open, setting: "off", relation: "club" })).toBe(
      "streams_off",
    );
    expect(attachRefusal({ ...open, eventOpen: false, relation: "club" })).toBe(
      "event_not_open",
    );
  });

  it("caps a match, and a person but not the club", () => {
    expect(
      attachRefusal({
        ...open,
        relation: "club",
        onMatch: STREAM_POLICY.maximumPerMatch,
      }),
    ).toBe("match_limit");
    const own = STREAM_POLICY.maximumLinksPerPersonPerMatch;
    expect(
      attachRefusal({ ...open, relation: "participant", ownOfKind: own }),
    ).toBe("person_limit");
    // Staff who run the event are not capped; other staff add as the club
    // and keep the per-person cap.
    expect(
      attachRefusal({
        ...open,
        relation: "club",
        uncapped: true,
        ownOfKind: own,
      }),
    ).toBeUndefined();
    expect(attachRefusal({ ...open, relation: "club", ownOfKind: own })).toBe(
      "person_limit",
    );
    // Several Duna cameras are several angles: their own, larger, cap.
    expect(
      attachRefusal({
        ...open,
        relation: "participant",
        source: "duna_capture",
        ownOfKind: own,
      }),
    ).toBeUndefined();
    expect(
      attachRefusal({
        ...open,
        relation: "participant",
        source: "duna_capture",
        ownOfKind: STREAM_POLICY.maximumCapturesPerPersonPerMatch,
      }),
    ).toBe("person_limit");
  });

  it("an invited second camera stands as the person who invited it", () => {
    expect(
      attachRefusal({
        ...open,
        relation: "fan",
        source: "duna_capture",
        invitedRelation: "participant",
      }),
    ).toBeUndefined();
    expect(
      attachRefusal({
        ...open,
        setting: "club_only",
        relation: "fan",
        source: "duna_capture",
        invitedRelation: "participant",
      }),
    ).toBe("club_only");
    expect(
      attachRefusal({
        ...open,
        setting: "club_only",
        relation: "fan",
        source: "duna_capture",
        invitedRelation: "club",
      }),
    ).toBeUndefined();
  });
});

describe("what a stream is called", () => {
  const mara = {
    givenName: "Mara",
    familyName: "Lewis",
    displayName: "Mara Lewis",
  };
  it("names the adder as First L. and never names club staff in public", () => {
    expect(shortName(mara)).toBe("Mara L.");
    expect(shortName({ displayName: "Dana van Okafor" })).toBe("Dana O.");
    expect(shortName({ displayName: "Cher" })).toBe("Cher");
    expect(streamByline("club", mara, "public")).toBe("From the club");
    expect(streamByline("club", mara, "staff")).toBe(
      "From the club (Mara Lewis)",
    );
    expect(streamByline("participant", mara, "public")).toBe(
      "From Mara L. (playing)",
    );
    expect(streamByline("guardian_of_participant", mara, "public")).toBe(
      "From Mara L. (family)",
    );
    expect(streamByline("fan", mara, "public")).toBe("Fan video from Mara L.");
  });

  it("does not name a person hidden from event search, but staff still see them", () => {
    const hidden = { ...mara, hidden: true };
    expect(streamByline("participant", hidden, "public")).toBe(
      "From a player in this match",
    );
    expect(streamByline("fan", hidden, "public")).toBe("Fan video");
    expect(streamByline("fan", hidden, "staff")).toBe(
      "Fan video from Mara Lewis",
    );
  });

  it("labels an invited camera by who invited it", () => {
    expect(invitedByline(null, "club", mara, "public")).toBe(
      "Second camera, invited by the club",
    );
    expect(invitedByline("Baseline", "participant", mara, "public")).toBe(
      "Baseline, invited by Mara L.",
    );
  });

  it("keeps a typed label to one plain line", () => {
    expect(cleanStreamLabel("  Baseline\n<b>cam</b>  ")).toBe(
      "Baseline b cam /b",
    );
    expect(cleanStreamLabel("   ")).toBeNull();
    expect(cleanStreamLabel("x".repeat(90))).toHaveLength(
      STREAM_POLICY.labelMaximum,
    );
  });
});

describe("what a viewer is given", () => {
  const people = new Map([
    ["adder", { displayName: "Mara Lewis" }],
    ["fan", { displayName: "Dana Okafor" }],
  ]);
  const shown = (
    rows: StreamRow[],
    setting: "on" | "club_only" | "off" = "on",
  ) => publicStreams({ rows, setting, rules: defaultStreamHostRules, people });

  it("orders live before ended, the club, then players and guardians, then fans, newest first", () => {
    const fanNew = row({ relation: "fan", createdAt: at(9) });
    const fanOld = row({ relation: "fan", createdAt: at(1) });
    const guardian = row({
      relation: "guardian_of_participant",
      createdAt: at(2),
    });
    const player = row({ relation: "participant", createdAt: at(3) });
    const club = row({ relation: "club", createdAt: at(0) });
    const clubEnded = row({
      relation: "club",
      status: "ended",
      createdAt: at(8),
    });
    const invited = row({
      relation: "fan",
      sourceKind: "duna_capture",
      linkUrl: null,
      linkHost: null,
      captureRef: "11111111-1111-4111-8111-111111111111",
      invitedByPersonId: "adder",
      invitedRelation: "club",
      createdAt: at(4),
    });
    expect(
      orderStreams([
        fanOld,
        clubEnded,
        guardian,
        fanNew,
        club,
        player,
        invited,
      ]).map((stream) => stream.id),
    ).toEqual(
      [invited, club, player, guardian, fanNew, fanOld, clubEnded].map(
        (stream) => stream.id,
      ),
    );
  });

  it("builds the embed address from the link by today's list, with no person id", () => {
    const [stream] = shown([row({ label: "Baseline" })]);
    expect(stream).toMatchObject({
      relation: "participant",
      fan: false,
      byline: "From Mara L. (playing)",
      service: "YouTube",
      label: "Baseline",
      status: "live",
      play: {
        mode: "embed",
        embedUrl: "https://www.youtube-nocookie.com/embed/DunaDemo001",
      },
    });
    expect(JSON.stringify(stream)).not.toContain("adder");
  });

  it("labels a Fan video and opens a service that cannot be embedded outside", () => {
    const [stream] = shown([
      row({
        relation: "fan",
        addedByPersonId: "fan",
        linkUrl: "https://www.avp.com/watch/final",
        linkHost: "www.avp.com",
      }),
    ]);
    expect(stream).toMatchObject({
      fan: true,
      byline: "Fan video from Dana O.",
      service: "AVP",
      play: { mode: "open-outside", url: "https://www.avp.com/watch/final" },
    });
  });

  it("stops showing a stream whose service was turned off or removed", () => {
    const rules = defaultStreamHostRules.map((rule) =>
      rule.service === "YouTube" ? { ...rule, active: false } : rule,
    );
    expect(streamPlay(row(), rules)).toBeUndefined();
    expect(
      publicStreams({ rows: [row()], setting: "on", rules, people }),
    ).toEqual([]);
    expect(streamPlay(row(), [])).toBeUndefined();
  });

  it("hides removed and reported-out streams, and follows the event's setting", () => {
    const club = row({ relation: "club" });
    const rows = [
      club,
      row({ relation: "fan" }),
      row({ status: "removed", removedAt: at(5) }),
      row({ hiddenAt: at(5) }),
    ];
    expect(shown(rows)).toHaveLength(2);
    expect(shown(rows, "club_only").map((stream) => stream.id)).toEqual([
      club.id,
    ]);
    expect(shown(rows, "off")).toEqual([]);
  });

  it("lists a Duna camera with the capture work's reference and no service", () => {
    const [stream] = shown([
      row({
        sourceKind: "duna_capture",
        linkUrl: null,
        linkHost: null,
        captureRef: "11111111-1111-4111-8111-111111111111",
        captureLiveInputRef: "input-1",
        deviceLabel: "Second camera",
      }),
    ]);
    expect(stream).toMatchObject({
      source: "duna_capture",
      deviceLabel: "Second camera",
      play: {
        mode: "duna_capture",
        videoId: "11111111-1111-4111-8111-111111111111",
        liveInputId: "input-1",
      },
    });
    expect(stream).not.toHaveProperty("service");
  });
});

describe("a Duna camera that goes quiet", () => {
  const at = new Date("2026-12-01T10:00:00Z");
  const minutes = (n: number) => new Date(at.getTime() + n * 60_000);
  const camera = (values: Partial<StreamRow> = {}): StreamRow => ({
    id: "c1",
    organizationId: "o",
    sessionId: "s",
    matchId: "m",
    addedByPersonId: "p",
    relation: "participant",
    sourceKind: "duna_capture",
    linkUrl: null,
    linkHost: null,
    captureRef: "v1",
    captureLiveInputRef: null,
    invitedByPersonId: null,
    invitedRelation: null,
    deviceLabel: null,
    label: null,
    status: "live",
    hiddenAt: null,
    endedAt: null,
    removedAt: null,
    removedByPersonId: null,
    createdAt: at,
    updatedAt: at,
    ...values,
  });

  it("reads as lost five minutes after its last touch (or after it joined), and is listed after the live streams", () => {
    expect(STREAM_POLICY.captureStaleMinutes).toBe(5);
    expect(isStaleCapture(camera(), minutes(4))).toBe(false);
    expect(isStaleCapture(camera(), minutes(5))).toBe(true);
    const touched = camera({ captureTouchedAt: minutes(9) });
    expect(isStaleCapture(touched, minutes(13))).toBe(false);
    expect(isStaleCapture(touched, minutes(14))).toBe(true);
    expect(captureStaleAt(touched)).toEqual(minutes(14));
    // Read only: the row keeps `live`, so a touch brings it back.
    const [lost] = settleStaleCaptures([touched], minutes(30));
    expect(lost).toMatchObject({ status: "lost", endedAt: null });
    expect(touched.status).toBe("live");
    const link = camera({
      id: "l1",
      sourceKind: "link",
      linkUrl: "https://www.youtube.com/watch?v=DunaTest001",
      linkHost: "www.youtube.com",
      captureRef: null,
      relation: "fan",
    });
    const ended = camera({ id: "e1", status: "ended", relation: "club" });
    expect(
      orderStreams(
        settleStaleCaptures([ended, touched, link], minutes(30)),
      ).map((row) => row.status),
    ).toEqual(["live", "lost", "ended"]);
    expect(
      publicStreams({
        rows: settleStaleCaptures([touched], minutes(30)),
        setting: "on",
        rules: defaultStreamHostRules,
        people: new Map(),
      })[0]?.status,
    ).toBe("lost");
  });

  it("is ended for good after six quiet hours, at the moment it went quiet", () => {
    expect(STREAM_POLICY.captureDeadHours).toBe(6);
    const touched = camera({ captureTouchedAt: minutes(9) });
    expect(isDeadCapture(touched, minutes(9 + 359))).toBe(false);
    expect(isDeadCapture(touched, minutes(9 + 360))).toBe(true);
    const [dead] = settleStaleCaptures([touched], minutes(9 + 360));
    expect(dead).toMatchObject({ status: "ended", endedAt: minutes(14) });
  });

  it("covers a broadcasting camera too, and never a link or a camera already ended", () => {
    expect(
      isStaleCapture(camera({ captureLiveInputRef: "input-1" }), minutes(6)),
    ).toBe(true);
    const link = camera({
      sourceKind: "link",
      linkUrl: "https://www.youtube.com/watch?v=DunaTest001",
      linkHost: "www.youtube.com",
      captureRef: null,
    });
    expect(isStaleCapture(link, minutes(6000))).toBe(false);
    expect(settleStaleCaptures([link], minutes(6000))).toEqual([link]);
    const ended = camera({ status: "ended", endedAt: minutes(1) });
    expect(isStaleCapture(ended, minutes(60))).toBe(false);
    expect(isDeadCapture(ended, minutes(6000))).toBe(false);
  });

  it("an invited camera shows under club only when the club invited it", () => {
    const invited = camera({
      relation: "fan",
      invitedByPersonId: "staff",
      invitedRelation: "club",
    });
    expect(streamShows(invited, "club_only")).toBe(true);
    expect(
      streamShows({ ...invited, invitedRelation: "participant" }, "club_only"),
    ).toBe(false);
  });
});
