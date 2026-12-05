/**
 * Streams in demo mode (STREAMS). The demo day has a club stream on Court 4,
 * a Fan video on Court 6 and a reported Fan video waiting on the desk; the
 * finished Classic takes the club's streams only. Every answer goes through
 * the same pure rules as the database (./stream-rules.ts). A change answers
 * with what it would have done and saves nothing, like the rest of the demo.
 *
 * The links are placeholders on an accepted service: the video ids are made
 * up and nothing is fetched.
 */
import {
  acceptedStreamServices,
  defaultStreamHostRules,
  isAllowedStreamHost,
} from "@duna/core";
import { demoOrganization } from "@duna/core/demo";
import { demoId } from "@duna/core/demo/ids";
import type { ApiActor } from "../../context";
import type {
  LiveOperatorStream,
  LiveStreamAdd,
  LiveStreamSource,
} from "../../contracts/live-streams";
import { demoCard, demoEvents } from "./demo";
import { liveDemoClassic, liveDemoClassicIds } from "./demo-classic";
import { liveDemoDayIds } from "./demo-day";
import {
  STREAM_POLICY,
  STREAM_REFUSALS,
  attachRefusal,
  bylineOf,
  cleanStreamLabel,
  orderStreams,
  publicStreams,
  relationOf,
  standingRelation,
  streamPlay,
  streamShows,
  type StreamPerson,
  type StreamReportReason,
  type StreamRow,
  type StreamSetting,
} from "./stream-rules";
import { LiveError } from "./types";

const VERSION = "demo.streams.2";

/**
 * The demo reads the owner's list as shipped, not the list a Super Admin
 * edits in the demo's memory: the demo day looks the same for everyone.
 */
const rules = defaultStreamHostRules;

/** Demo people who are not entrants: two Premium members watching. */
const FAN = demoId("live", 4901);
const SECOND_FAN = demoId("live", 4902);
const OUTSIDERS: Readonly<Record<string, StreamPerson>> = {
  [FAN]: {
    givenName: "Rosa",
    familyName: "Ibarra",
    displayName: "Rosa Ibarra",
  },
  [SECOND_FAN]: {
    givenName: "Noel",
    familyName: "Achterberg",
    displayName: "Noel Achterberg",
  },
};

export const liveDemoStreamIds = {
  club: demoId("live", 4001),
  fan: demoId("live", 4002),
  reported: demoId("live", 4003),
  classic: demoId("live", 4004),
  /** Court 4: a second camera a player in the match invited. */
  camera: demoId("live", 4005),
  /** The made-up video that camera records into: nothing plays from it. */
  cameraVideo: demoId("live", 4801),
  /** Court 7: a second camera that went quiet ("Camera lost signal"). */
  lostCamera: demoId("live", 4006),
  lostCameraVideo: demoId("live", 4802),
  /** Court 4: the club's stream. */
  court4Match: liveDemoDayIds.match(1, 2),
  /** Court 6: a Fan video. */
  court6Match: liveDemoDayIds.match(0, 12),
  /** Court 7: a Fan video three viewers reported. */
  court7Match: liveDemoDayIds.match(1, 3),
} as const;

/**
 * The player who invited the second camera on Court 4: the first player of
 * the first team in that match (seed 4, checked by the demo's test). A constant, because the match cards count
 * these streams and so cannot be read while seeding them.
 */
const COURT_4_INVITER = liveDemoDayIds.person(1, 4, 0);

const settingOfDemo = (sessionId: string): StreamSetting =>
  sessionId === liveDemoClassicIds.session ? "club_only" : "on";

function seed(): StreamRow[] {
  const at = (minutesAgo: number) => new Date(Date.now() - minutesAgo * 60_000);
  const row = (
    values: Pick<
      StreamRow,
      "id" | "sessionId" | "matchId" | "addedByPersonId" | "relation"
    > &
      Partial<StreamRow> & { readonly video: string; readonly ago: number },
  ): StreamRow => ({
    organizationId: demoOrganization.id,
    sourceKind: "link",
    linkUrl: `https://www.youtube.com/watch?v=${values.video}`,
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
    createdAt: at(values.ago),
    updatedAt: at(values.ago),
    ...values,
  });
  const final = liveDemoClassic().divisions[0]?.matches.at(-1);
  const inviter = COURT_4_INVITER;
  return [
    ...(inviter
      ? [
          row({
            id: liveDemoStreamIds.camera,
            sessionId: liveDemoDayIds.session,
            matchId: liveDemoStreamIds.court4Match,
            addedByPersonId: FAN,
            relation: "fan",
            sourceKind: "duna_capture",
            linkUrl: null,
            linkHost: null,
            captureRef: liveDemoStreamIds.cameraVideo,
            invitedByPersonId: inviter,
            invitedRelation: "participant",
            video: "",
            ago: 6,
            // Still filming: the recorder touched it a moment ago.
            captureTouchedAt: at(0.5),
          }),
        ]
      : []),
    // LIVE-FINISH: a club camera on Court 7 not heard from for nine minutes.
    row({
      id: liveDemoStreamIds.lostCamera,
      sessionId: liveDemoDayIds.session,
      matchId: liveDemoStreamIds.court7Match,
      addedByPersonId: liveDemoDayIds.staff,
      relation: "club",
      sourceKind: "duna_capture",
      linkUrl: null,
      linkHost: null,
      captureRef: liveDemoStreamIds.lostCameraVideo,
      label: "Court 7 baseline",
      video: "",
      ago: 25,
      // Stored as live; every reader says "lost" for a quiet camera.
      status: "lost",
      captureTouchedAt: at(9),
    }),
    row({
      id: liveDemoStreamIds.club,
      sessionId: liveDemoDayIds.session,
      matchId: liveDemoStreamIds.court4Match,
      addedByPersonId: liveDemoDayIds.staff,
      relation: "club",
      label: "Court 4 camera",
      video: "DunaDemo001",
      ago: 12,
    }),
    row({
      id: liveDemoStreamIds.fan,
      sessionId: liveDemoDayIds.session,
      matchId: liveDemoStreamIds.court6Match,
      addedByPersonId: FAN,
      relation: "fan",
      label: "From the dune side",
      video: "DunaDemo002",
      ago: 8,
    }),
    row({
      id: liveDemoStreamIds.reported,
      sessionId: liveDemoDayIds.session,
      matchId: liveDemoStreamIds.court7Match,
      addedByPersonId: SECOND_FAN,
      relation: "fan",
      video: "DunaDemo003",
      ago: 20,
      hiddenAt: at(3),
    }),
    ...(final
      ? [
          row({
            id: liveDemoStreamIds.classic,
            sessionId: liveDemoClassicIds.session,
            matchId: final.id,
            addedByPersonId: liveDemoClassicIds.staff,
            relation: "club",
            label: "The final",
            video: "DunaDemo004",
            ago: 600,
            status: "ended",
            endedAt: at(540),
          }),
        ]
      : []),
  ];
}

const REPORTS: readonly { streamId: string; reason: StreamReportReason }[] = [
  { streamId: liveDemoStreamIds.reported, reason: "not_this_match" },
  { streamId: liveDemoStreamIds.reported, reason: "not_this_match" },
  { streamId: liveDemoStreamIds.reported, reason: "inappropriate" },
];

function peopleOf(): Map<string, StreamPerson> {
  const names = new Map<string, StreamPerson>(Object.entries(OUTSIDERS));
  for (const event of demoEvents()) {
    for (const person of Object.values(event.people)) {
      names.set(person.id, person);
    }
  }
  names.set(liveDemoClassicIds.staff, {
    givenName: "Dana",
    familyName: "Okafor",
    displayName: "Dana Okafor",
  });
  return names;
}

/** What "Watch" on the demo events' match cards counts. Synchronous. */
export function demoStreamCounts(): Map<string, number> {
  const counts = new Map<string, number>();
  for (const row of seed()) {
    if (!streamShows(row, settingOfDemo(row.sessionId))) continue;
    if (!streamPlay(row, rules)) continue;
    counts.set(row.matchId, (counts.get(row.matchId) ?? 0) + 1);
  }
  return counts;
}

function factsOf(matchId: string, actor?: ApiActor) {
  const found = demoCard(matchId, "public");
  const sessionId = found.event.session.id;
  const teamIds = [found.match.teamAId, found.match.teamBId].filter(Boolean);
  const participants = found.rd.division.teams
    .filter((team) => teamIds.includes(team.id))
    .flatMap((team) => team.memberIds);
  const club = Boolean(
    actor &&
    (actor.scopes.includes("*") || actor.scopes.includes("sessions:write")),
  );
  return {
    sessionId,
    setting: settingOfDemo(sessionId),
    relation: relationOf({
      club,
      participant: Boolean(actor && participants.includes(actor.personId)),
      guardian: false,
    }),
    rows: seed().filter((row) => row.matchId === matchId),
  };
}

const limits = () => ({
  perMatch: STREAM_POLICY.maximumPerMatch,
  perPerson: STREAM_POLICY.maximumLinksPerPersonPerMatch,
  labelMaximum: STREAM_POLICY.labelMaximum,
  reportsToHide: STREAM_POLICY.reportsToHide,
});

function standing(actor: ApiActor, matchId: string) {
  const facts = factsOf(matchId, actor);
  const refusal = attachRefusal({
    setting: facts.setting,
    relation: facts.relation,
    // Nobody holds Premium in the demo: a fan sees what a fan is told.
    premium: false,
    eventOpen: true,
    onMatch: facts.rows.length,
    ownOfKind: facts.rows.filter(
      (row) => row.addedByPersonId === actor.personId,
    ).length,
    source: "link",
    uncapped: facts.relation === "club",
  });
  return { ...facts, ...(refusal ? { refusal } : {}) };
}

async function matchStreams(matchId: string) {
  const facts = factsOf(matchId);
  return {
    setting: facts.setting,
    items: publicStreams({
      rows: facts.rows,
      setting: facts.setting,
      rules,
      people: peopleOf(),
    }),
  };
}

function rowOf(streamId: string): StreamRow {
  const row = seed().find((candidate) => candidate.id === streamId);
  if (!row) throw new LiveError("NOT_FOUND", "This stream was not found.");
  return row;
}

export const liveStreamsDemo = {
  matchStreams,
  async publicMatchStreams(input: { matchId: string; version?: string }) {
    if (input.version === VERSION)
      return { changed: false as const, version: VERSION };
    return {
      changed: true as const,
      version: VERSION,
      streams: await matchStreams(input.matchId),
    };
  },
  async options(input: { actor: ApiActor; matchId: string }) {
    const mine = standing(input.actor, input.matchId);
    return {
      setting: mine.setting,
      relation: mine.relation,
      allowed: !mine.refusal,
      ...(mine.refusal
        ? { refusal: mine.refusal, message: STREAM_REFUSALS[mine.refusal] }
        : {}),
      services: acceptedStreamServices(rules),
      limits: limits(),
      mine: mine.rows
        .filter((row) => row.addedByPersonId === input.actor.personId)
        .map((row) => row.id),
      reported: [],
      moderator: mine.relation === "club",
    };
  },
  async add(input: {
    actor: ApiActor;
    matchId: string;
    source: LiveStreamSource;
    label?: string;
    now: Date;
  }): Promise<LiveStreamAdd> {
    const services = acceptedStreamServices(rules);
    const mine = standing(input.actor, input.matchId);
    const refuse = (refusal: keyof typeof STREAM_REFUSALS): LiveStreamAdd => ({
      added: false,
      refusal,
      message: STREAM_REFUSALS[refusal],
      services,
    });
    if (input.source.kind !== "link") return refuse("capture_not_available");
    if (mine.refusal) return refuse(mine.refusal);
    const verdict = isAllowedStreamHost(input.source.url.trim(), rules);
    if (!verdict.allowed) {
      return {
        added: false,
        refusal: "link_refused",
        linkReason: verdict.reason,
        message: verdict.message,
        services,
      };
    }
    if (mine.rows.some((row) => row.linkUrl === verdict.url))
      return refuse("duplicate");
    const row: StreamRow = {
      ...rowOf(liveDemoStreamIds.club),
      id: crypto.randomUUID(),
      sessionId: mine.sessionId,
      matchId: input.matchId,
      addedByPersonId: input.actor.personId,
      relation: mine.relation,
      linkUrl: verdict.url,
      linkHost: verdict.host,
      label: cleanStreamLabel(input.label),
      status: "live",
      endedAt: null,
      createdAt: input.now,
      updatedAt: input.now,
    };
    const people = peopleOf();
    people.set(input.actor.personId, { displayName: input.actor.displayName });
    const items = publicStreams({
      rows: [...mine.rows, row],
      setting: mine.setting,
      rules,
      people,
    });
    return {
      added: true,
      stream: items.find((item) => item.id === row.id)!,
      streams: { setting: mine.setting, items },
    };
  },
  async check(input: { actor: ApiActor; matchId: string; url: string }) {
    const answer = await liveStreamsDemo.add({
      ...input,
      source: { kind: "link", url: input.url },
      now: new Date(),
    });
    if (answer.added) {
      return {
        accepted: true as const,
        service: answer.stream.service ?? "",
        mode:
          answer.stream.play.mode === "embed"
            ? ("embed" as const)
            : ("open-outside" as const),
      };
    }
    return {
      accepted: false as const,
      refusal: answer.refusal,
      ...(answer.linkReason ? { linkReason: answer.linkReason } : {}),
      message: answer.message,
      services: answer.services,
    };
  },
  /** The demo saves nothing: a stream added a moment ago is not known here. */
  end: () => ({ status: "ended" as const }),
  remove: () => ({ removed: true }),
  report(input: { streamId: string }) {
    const known = seed().find((row) => row.id === input.streamId);
    return { reported: true, hidden: Boolean(known?.hiddenAt) };
  },
  async operatorStreams(input: { sessionId: string }) {
    const people = peopleOf();
    const setting = settingOfDemo(input.sessionId);
    const described = orderStreams(
      seed().filter((row) => row.sessionId === input.sessionId),
    ).map((row): LiveOperatorStream => {
      const playing = streamPlay(row, rules);
      const relation = standingRelation(row);
      const reports = REPORTS.filter((report) => report.streamId === row.id);
      const reasons = new Map<StreamReportReason, number>();
      for (const report of reports)
        reasons.set(report.reason, (reasons.get(report.reason) ?? 0) + 1);
      return {
        id: row.id,
        matchId: row.matchId,
        source: row.sourceKind as "link" | "duna_capture",
        relation,
        fan: relation === "fan",
        invited: Boolean(row.invitedByPersonId),
        byline: bylineOf(row, people, "staff"),
        addedBy: {
          personId: row.addedByPersonId,
          name: people.get(row.addedByPersonId)?.displayName ?? "A member",
        },
        ...(row.invitedByPersonId
          ? {
              invitedBy: {
                personId: row.invitedByPersonId,
                name:
                  people.get(row.invitedByPersonId)?.displayName ?? "A member",
              },
            }
          : {}),
        ...(row.captureRef ? { videoId: row.captureRef } : {}),
        ...(row.deviceLabel ? { deviceLabel: row.deviceLabel } : {}),
        ...(playing?.service ? { service: playing.service } : {}),
        ...(row.linkUrl ? { link: row.linkUrl } : {}),
        ...(row.label ? { label: row.label } : {}),
        status: row.status as "live" | "ended",
        hidden: Boolean(row.hiddenAt),
        serviceAccepted: Boolean(playing),
        showing: Boolean(playing) && streamShows(row, setting),
        addedAt: row.createdAt.toISOString(),
        ...(row.endedAt ? { endedAt: row.endedAt.toISOString() } : {}),
        reports: {
          open: reports.length,
          reasons: [...reasons].map(([reason, count]) => ({ reason, count })),
          ...(row.hiddenAt ? { latestAt: row.hiddenAt.toISOString() } : {}),
        },
        ...(playing ? { play: playing.play } : {}),
      };
    });
    const byMatch = new Map<string, LiveOperatorStream[]>();
    for (const stream of described)
      byMatch.set(stream.matchId, [
        ...(byMatch.get(stream.matchId) ?? []),
        stream,
      ]);
    return {
      setting,
      services: acceptedStreamServices(rules),
      limits: limits(),
      matches: [...byMatch].map(([matchId, streams]) => ({ matchId, streams })),
      reports: described.filter((stream) => stream.reports.open > 0),
    };
  },
  resolve(input: { streamId: string; decision: "keep" | "remove" }) {
    const row = rowOf(input.streamId);
    return {
      status:
        input.decision === "remove"
          ? ("removed" as const)
          : (row.status as "live" | "ended"),
      hidden: false,
      resolved: REPORTS.filter((report) => report.streamId === row.id).length,
    };
  },
  /** Second-camera codes belong to the capture work: none in the demo. */
  joinTokens: () => ({
    items: [],
    limits: {
      minutes: STREAM_POLICY.joinTokenMinutes,
      perPerson: STREAM_POLICY.maximumJoinTokensPerPersonPerMatch,
    },
  }),
};
