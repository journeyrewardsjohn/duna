/**
 * Publishing the schedule before going live, the "Spectators see court
 * numbers" switch and Unpublish (LIVE-FINISH), in words. Pure: the sheets
 * and the tests read the same sentences. Divisions, blockers and how many
 * people are told are the server's; nothing is counted here.
 */
import { dayClock, plural } from "./event-model";
import type {
  PublishAnswer,
  PublishPreview,
  UnpublishAnswer,
} from "./event-types";

export const PUBLISH_COPY = {
  rows: {
    publish: {
      title: "Publish schedule",
      text: "Show players their courts and times before you go live.",
    },
    unpublish: {
      title: "Unpublish",
      text: "Take an event with no entries back to a draft.",
    },
  },
  publish: {
    verb: "Publish schedule",
    confirmTitle: "Publish the schedule?",
    confirmText:
      "Players see their courts and times now, before the event is live, and each gets one notice that opens their day. Courts can still change. Scoring opens when the event goes live.",
    blocked: "Before the schedule can be published",
    divisions: "What players will see",
    checkAgain: "Check again",
    live: "This event is already live. Players see the schedule as it stands.",
    over: "This event is over. There is no schedule left to publish.",
  },
  courts: {
    label: "Spectators see court numbers",
    on: "On. People who are not signed in see which court each match is on.",
    off: "Off. People who are not signed in see matches and scores without court numbers. Signed-in players and club staff still see them.",
    turnOff: {
      title: "Hide court numbers from spectators?",
      text: "People who are not signed in stop seeing which court a match is on, on the event's public pages and in the apps. Signed-in players, guardians and club staff still see every court. You can turn this back on at any time.",
      verb: "Hide court numbers",
      done: "Spectators no longer see court numbers.",
    },
    turnOn: {
      title: "Show court numbers to spectators?",
      text: "Anyone who opens the event's public pages sees which court each match is on, signed in or not. You can turn this off at any time.",
      verb: "Show court numbers",
      done: "Spectators see court numbers.",
    },
  },
  unpublish: {
    title: "Unpublish this event",
    text: "The event goes back to a draft and leaves the public pages. This works only while nobody has entered; an event with entries is cancelled instead, which tells the people entered.",
    verb: "Unpublish",
    notReady: "Say why the event is unpublished",
    reasons: [
      "Published too early",
      "The date is changing",
      "The event is not going ahead",
    ],
  },
} as const;

export interface PublishView {
  /** "Open: 12 matches, 12 with a time, 10 with a court". */
  readonly divisions: readonly string[];
  /** The server's sentences, as returned. */
  readonly blockers: readonly string[];
  /** "34 people are told, once." */
  readonly told: string;
  /** "Published Dec 5, 4:10 PM": it was already published. */
  readonly already?: string;
  /** Why there is nothing to publish (the event is live or over). */
  readonly closed?: string;
  readonly ready: boolean;
}

export function publishView(
  preview: PublishPreview,
  timezone: string,
): PublishView {
  const closed =
    preview.phase === "live"
      ? PUBLISH_COPY.publish.live
      : preview.phase === "finished" || preview.phase === "confirmed"
        ? PUBLISH_COPY.publish.over
        : undefined;
  return {
    divisions: preview.divisions.map(
      (division) =>
        `${division.name}: ${plural(division.matches, "match", "matches")}, ${division.scheduled} with a time, ${division.withCourt} with a court`,
    ),
    blockers: preview.blockers,
    told:
      preview.peopleTold === 0
        ? "Nobody is entered yet, so nobody is told."
        : `${plural(preview.peopleTold, "person is", "people are")} told, once: entered players and the guardians of juniors.`,
    ...(preview.publishedAt
      ? { already: `Published ${dayClock(preview.publishedAt, timezone)}` }
      : {}),
    ...(closed ? { closed } : {}),
    ready: preview.canPublish && !closed && !preview.publishedAt,
  };
}

/** What publishing did, in a sentence, with how many notices went. */
export function publishDoneWords(
  answer: PublishAnswer,
  timezone: string,
): string {
  const when = dayClock(answer.publishedAt, timezone);
  if (answer.alreadyPublished)
    return `The schedule was already published (${when}). Nobody was told again.`;
  const { sent, notConfigured, skipped } = answer.notices;
  const told =
    sent > 0 ? `${plural(sent, "notice")} sent.` : "No notice was sent.";
  const rest = [
    notConfigured > 0
      ? `${plural(notConfigured, "person has", "people have")} no device set up for notices.`
      : null,
    skipped > 0
      ? `${plural(skipped, "notice was", "notices were")} held back by people's own settings.`
      : null,
  ].filter(Boolean);
  return [`Schedule published ${when}. Courts can still change.`, told, ...rest]
    .join(" ")
    .trim();
}

/** The switch's words for the state it is in and the question it asks. */
export function spectatorCourtsWords(shown: boolean) {
  const ask = shown ? PUBLISH_COPY.courts.turnOff : PUBLISH_COPY.courts.turnOn;
  return {
    label: PUBLISH_COPY.courts.label,
    state: shown ? PUBLISH_COPY.courts.on : PUBLISH_COPY.courts.off,
    ...ask,
  };
}

export function unpublishDoneWords(answer: UnpublishAnswer): string {
  return answer.status === "draft"
    ? "The event is a draft again and is off the public pages."
    : "The event was unpublished.";
}

/**
 * Courts' line above the list for an event that is not live: what players
 * can see already, or what still has to happen.
 */
export function notLiveWords(
  event: { readonly schedulePublishedAt?: string; readonly timezone: string },
  canPublish: boolean,
): { readonly title: string; readonly text: string } {
  if (event.schedulePublishedAt)
    return {
      title: `Schedule published ${dayClock(event.schedulePublishedAt, event.timezone)}`,
      text: "Players see their courts and times. Courts can still change. Scoring and court calls open when you publish the event live in Duna HQ.",
    };
  return {
    title: "This event is not live yet",
    text: canPublish
      ? "Give every match a time, then publish the schedule from Event below so players see their courts before the day. Publish the event live in Duna HQ to open scoring."
      : "Close registration, finalize seeds and pools, give every match a time, then publish the event live in Duna HQ. Courts follows the official draw.",
  };
}
