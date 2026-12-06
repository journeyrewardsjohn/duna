/**
 * Preview builds only: example streams for the event's desk, so the Streams
 * sheet can be seen without an API. The club's stream and an invited second
 * camera on Court 1, a Fan video and a player's camera that lost its signal
 * on Court 4, and a reported Fan video (hidden) on Court 7. The video ids are made up; a change answers as it
 * would and nothing is sent.
 */
import type {
  DeskStream,
  JoinToken,
  JoinTokens,
  StreamSetting,
  StreamsAnswer,
} from "./streams-model";

const PERSON = (index: number) => `00000000-0000-4000-8000-00000000490${index}`;
const VIDEO = "00000000-0000-4000-8000-000000004a01";
const VIDEO_LOST = "00000000-0000-4000-8000-000000004a02";

const link = (id: string) => ({
  mode: "embed" as const,
  embedUrl: `https://www.youtube-nocookie.com/embed/${id}`,
  url: `https://www.youtube.com/watch?v=${id}`,
});

function stream(
  input: Pick<DeskStream, "id" | "matchId" | "relation" | "byline"> &
    Partial<DeskStream> & { readonly who: string; readonly agoMinutes: number },
  nowMs: number,
): DeskStream {
  const { who, agoMinutes, ...rest } = input;
  return {
    source: "link",
    fan: input.relation === "fan",
    invited: false,
    addedBy: { personId: PERSON(1), name: who },
    service: "YouTube",
    status: "live",
    hidden: false,
    serviceAccepted: true,
    showing: true,
    addedAt: new Date(nowMs - agoMinutes * 60_000).toISOString(),
    reports: { open: 0, reasons: [] },
    ...rest,
  };
}

export function previewStreams(nowMs: number): StreamsAnswer {
  const club = stream(
    {
      id: "pv-stream-club",
      matchId: "pv-m1",
      relation: "club",
      byline: "From the club (Dana Okafor)",
      who: "Dana Okafor",
      label: "Court 1 camera",
      link: "https://www.youtube.com/watch?v=DunaDemo001",
      play: link("DunaDemo001"),
      agoMinutes: 26,
    },
    nowMs,
  );
  const second = stream(
    {
      id: "pv-stream-second",
      matchId: "pv-m1",
      relation: "club",
      source: "duna_capture",
      invited: true,
      byline: "Second camera, invited by the club (Dana Okafor)",
      who: "Theo Park",
      invitedBy: { personId: PERSON(1), name: "Dana Okafor" },
      deviceLabel: "Second camera",
      videoId: VIDEO,
      play: { mode: "duna_capture", videoId: VIDEO },
      agoMinutes: 9,
    },
    nowMs,
  );
  delete (second as { service?: string }).service;
  const fan = stream(
    {
      id: "pv-stream-fan",
      matchId: "pv-m4",
      relation: "fan",
      byline: "Fan video from Rosa Ibarra",
      who: "Rosa Ibarra",
      label: "From the dune side",
      link: "https://www.youtube.com/watch?v=DunaDemo002",
      play: link("DunaDemo002"),
      agoMinutes: 8,
    },
    nowMs,
  );
  // A Duna camera not heard from for five minutes: "Camera lost signal".
  const lost = stream(
    {
      id: "pv-stream-lost",
      matchId: "pv-m4",
      relation: "participant",
      source: "duna_capture",
      byline: "From Kai Ortega, playing in this match",
      who: "Kai Ortega",
      deviceLabel: "Baseline camera",
      videoId: VIDEO_LOST,
      status: "lost",
      agoMinutes: 31,
    },
    nowMs,
  );
  delete (lost as { service?: string }).service;
  const reported = stream(
    {
      id: "pv-stream-reported",
      matchId: "pv-m7",
      relation: "fan",
      byline: "Fan video from Noel Achterberg",
      who: "Noel Achterberg",
      link: "https://www.youtube.com/watch?v=DunaDemo003",
      play: link("DunaDemo003"),
      hidden: true,
      showing: false,
      agoMinutes: 20,
      reports: {
        open: 3,
        reasons: [
          { reason: "not_this_match", count: 2 },
          { reason: "inappropriate", count: 1 },
        ],
        latestAt: new Date(nowMs - 3 * 60_000).toISOString(),
      },
    },
    nowMs,
  );
  return {
    setting: "on",
    services: ["YouTube", "Vimeo", "Volleyball World", "AVP"],
    limits: { perMatch: 8, perPerson: 2, labelMaximum: 40, reportsToHide: 3 },
    matches: [
      { matchId: "pv-m1", streams: [club, second] },
      { matchId: "pv-m4", streams: [fan, lost] },
      { matchId: "pv-m7", streams: [reported] },
    ],
    reports: [reported],
  };
}

/** No stream at all: the empty state. */
export function previewNoStreams(nowMs: number): StreamsAnswer {
  return { ...previewStreams(nowMs), matches: [], reports: [] };
}

const rebuilt = (
  answer: StreamsAnswer,
  change: (stream: DeskStream) => DeskStream | undefined,
): StreamsAnswer => {
  const matches = answer.matches
    .map((entry) => ({
      matchId: entry.matchId,
      streams: entry.streams.flatMap((stream) => {
        const next = change(stream);
        return next ? [next] : [];
      }),
    }))
    .filter((entry) => entry.streams.length > 0);
  return {
    ...answer,
    matches,
    reports: matches
      .flatMap((entry) => entry.streams)
      .filter((stream) => stream.reports.open > 0),
  };
};

export function previewRemove(
  answer: StreamsAnswer,
  streamId: string,
): StreamsAnswer {
  return rebuilt(answer, (stream) =>
    stream.id === streamId ? undefined : stream,
  );
}

export function previewKeep(
  answer: StreamsAnswer,
  streamId: string,
): StreamsAnswer {
  return rebuilt(answer, (stream) =>
    stream.id === streamId
      ? {
          ...stream,
          hidden: false,
          showing: true,
          reports: { open: 0, reasons: [] },
        }
      : stream,
  );
}

export function previewSetting(
  answer: StreamsAnswer,
  setting: StreamSetting,
): StreamsAnswer {
  return {
    ...rebuilt(answer, (stream) => ({
      ...stream,
      showing:
        setting !== "off" &&
        !stream.hidden &&
        (setting === "on" || stream.relation === "club"),
    })),
    setting,
  };
}

export function previewAdd(
  answer: StreamsAnswer,
  input: {
    readonly matchId: string;
    readonly url: string;
    readonly label?: string;
  },
  nowMs: number,
): StreamsAnswer {
  const added = stream(
    {
      id: `pv-stream-added-${nowMs}`,
      matchId: input.matchId,
      relation: "club",
      byline: "From the club (Dana Okafor)",
      who: "Dana Okafor",
      link: input.url,
      play: { mode: "open-outside", url: input.url },
      agoMinutes: 0,
      ...(input.label ? { label: input.label } : {}),
    },
    nowMs,
  );
  const known = answer.matches.some((entry) => entry.matchId === input.matchId);
  return {
    ...answer,
    matches: known
      ? answer.matches.map((entry) =>
          entry.matchId === input.matchId
            ? { ...entry, streams: [added, ...entry.streams] }
            : entry,
        )
      : [...answer.matches, { matchId: input.matchId, streams: [added] }],
  };
}

/** A made-up secret of the real length, for the example code. */
export const PREVIEW_JOIN_SECRET =
  "pv-DunaPreviewCameraCode-0000000000000000000";

export function previewToken(matchId: string, nowMs: number): JoinToken {
  return {
    id: `pv-code-${nowMs}`,
    matchId,
    relation: "club",
    mintedByName: "Dana Okafor",
    mine: true,
    createdAt: new Date(nowMs).toISOString(),
    expiresAt: new Date(nowMs + 15 * 60_000).toISOString(),
    open: true,
    uses: 0,
  };
}

export function previewTokens(matchId: string, nowMs: number): JoinTokens {
  return {
    items:
      matchId === "pv-m1"
        ? [
            {
              ...previewToken(matchId, nowMs - 11 * 60_000),
              id: "pv-code-earlier",
              uses: 1,
            },
          ]
        : [],
    limits: { minutes: 15, perPerson: 3 },
  };
}
