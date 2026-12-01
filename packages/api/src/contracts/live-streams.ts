/**
 * Contracts: streams on a Duna Live match (STREAMS). A stream is a pasted
 * link or, reserved for the capture work, a camera in the Duna app
 * (`duna_capture`). docs/design/duna-live-streams.md.
 *
 * No public or player answer carries a person id, a contact detail or
 * anything about the players of the match. No stream content, title or
 * thumbnail is fetched: an answer holds only what the person typed and
 * what the allow-list derives from the link.
 */
import { streamLinkRefusals, STREAM_LINK_MAX_LENGTH } from "@duna/core";
import { z } from "zod";

const id = z.uuid();
const dateTime = z.iso.datetime({ offset: true });
const idempotencyKey = z.uuid();

export const liveStreamSettingSchema = z.enum(["on", "club_only", "off"]);
export const liveStreamRelationSchema = z.enum([
  "club",
  "participant",
  "guardian_of_participant",
  "fan",
]);
export const liveStreamSourceKindSchema = z.enum(["link", "duna_capture"]);
export const liveStreamReportReasonSchema = z.enum([
  "not_this_match",
  "inappropriate",
  "not_working",
  "other",
]);
export const liveStreamRefusalSchema = z.enum([
  "streams_off",
  "club_only",
  "premium_required",
  "event_not_open",
  "match_limit",
  "person_limit",
  "duplicate",
  "link_refused",
  "capture_not_available",
  "capture_not_yours",
  "join_token_invalid",
  "adult_required",
]);

/** How a stream plays. `embed` loads only after the viewer presses play. */
export const liveStreamPlaySchema = z.discriminatedUnion("mode", [
  z.object({
    mode: z.literal("embed"),
    /** Built from an id parsed out of the link, by today's allow-list. */
    embedUrl: z.url(),
    /** What "Open on <service>" opens. */
    url: z.url(),
  }),
  z.object({ mode: z.literal("open-outside"), url: z.url() }),
  /** The capture work resolves playback from its own reference. */
  z.object({
    mode: z.literal("duna_capture"),
    /** The `videos` row the camera records into. */
    videoId: id,
    liveInputId: z.string().optional(),
  }),
]);

export const liveStreamSchema = z.object({
  id,
  matchId: id,
  source: liveStreamSourceKindSchema,
  relation: liveStreamRelationSchema,
  /** Labelled "Fan video" everywhere and listed after every other stream. */
  fan: z.boolean(),
  /** A second camera that joined with a join token. */
  invited: z.boolean(),
  /**
   * "From the club", "From Mara L. (playing)", "Fan video from Dana O.",
   * "Second camera, invited by the club".
   */
  byline: z.string(),
  /** The service's display name ("YouTube"). Absent for `duna_capture`. */
  service: z.string().optional(),
  label: z.string().optional(),
  /** `duna_capture`: "Second camera". */
  deviceLabel: z.string().optional(),
  /**
   * `lost`: a Duna camera that has not been heard from for five minutes
   * ("Camera lost signal"). Not live, listed after the live streams; it
   * reads `live` again if its recorder comes back.
   */
  status: z.enum(["live", "lost", "ended"]),
  addedAt: dateTime,
  endedAt: dateTime.optional(),
  play: liveStreamPlaySchema,
});
export type LiveStream = z.infer<typeof liveStreamSchema>;

/** A match's streams in display order, and the event's setting. */
export const liveMatchStreamsSchema = z.object({
  setting: liveStreamSettingSchema,
  items: z.array(liveStreamSchema),
});
export type LiveMatchStreams = z.infer<typeof liveMatchStreamsSchema>;

// --- public.live.matchStreams ------------------------------------------------

export const liveMatchStreamsInputSchema = z.object({
  matchId: id,
  version: z.string().max(160).optional(),
});
export const liveMatchStreamsAnswerSchema = z.discriminatedUnion("changed", [
  z.object({ changed: z.literal(false), version: z.string() }),
  z.object({
    changed: z.literal(true),
    version: z.string(),
    streams: liveMatchStreamsSchema,
  }),
]);

// --- player.live.streams -----------------------------------------------------

export const liveStreamOptionsInputSchema = z.object({ matchId: id });
export const liveStreamOptionsSchema = z.object({
  setting: liveStreamSettingSchema,
  /** What the server would record if this person added a stream now. */
  relation: liveStreamRelationSchema,
  /** Whether this person may add a pasted link now. */
  allowed: z.boolean(),
  refusal: liveStreamRefusalSchema.optional(),
  message: z.string().optional(),
  /** The accepted services by name, for the refusal a link can get. */
  services: z.array(z.string()),
  limits: z.object({
    perMatch: z.number().int(),
    perPerson: z.number().int(),
    labelMaximum: z.number().int(),
    reportsToHide: z.number().int(),
  }),
  /** This person's streams on the match (they may end or remove them). */
  mine: z.array(id),
  /** Streams this person already reported. */
  reported: z.array(id),
  /** Club staff who may remove any stream of this event. */
  moderator: z.boolean(),
});

export const liveStreamCheckInputSchema = z.object({
  matchId: id,
  url: z.string().max(STREAM_LINK_MAX_LENGTH + 512),
});
export const liveStreamCheckSchema = z.discriminatedUnion("accepted", [
  z.object({
    accepted: z.literal(true),
    service: z.string(),
    /** Plays in the page, or opens on the service. */
    mode: z.enum(["embed", "open-outside"]),
  }),
  z.object({
    accepted: z.literal(false),
    refusal: liveStreamRefusalSchema,
    /** `link_refused`: why the link itself was not accepted. */
    linkReason: z.enum(streamLinkRefusals).optional(),
    message: z.string(),
    services: z.array(z.string()),
  }),
]);

/**
 * What is attached. `duna_capture` is the seam for the capture work: an
 * opaque reference it owns and an optional device label. Sent through this
 * public procedure it is refused (`capture_not_available`); the capture
 * path calls the service `attachStream` with `trustedCapture`.
 */
export const liveStreamSourceSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("link"),
    url: z
      .string()
      .min(1)
      .max(STREAM_LINK_MAX_LENGTH + 512),
  }),
  z.object({
    kind: z.literal("duna_capture"),
    /** The caller's own `videos` row. */
    videoId: id,
    /** That video's live input, when it broadcasts. */
    liveInputId: z
      .string()
      .min(1)
      .max(128)
      .regex(/^[A-Za-z0-9._:-]+$/)
      .optional(),
    /** "Second camera". */
    deviceLabel: z.string().trim().min(1).max(40).optional(),
    /** A second-camera join token another person minted for this match. */
    joinToken: z.string().min(20).max(128).optional(),
  }),
]);
export type LiveStreamSource = z.infer<typeof liveStreamSourceSchema>;

export const liveStreamAddInputSchema = z.object({
  matchId: id,
  source: liveStreamSourceSchema,
  label: z.string().max(80).optional(),
  confirmed: z.literal(true),
  idempotencyKey,
});
export const liveStreamAddSchema = z.discriminatedUnion("added", [
  z.object({
    added: z.literal(true),
    stream: liveStreamSchema,
    streams: liveMatchStreamsSchema,
  }),
  z.object({
    added: z.literal(false),
    refusal: liveStreamRefusalSchema,
    linkReason: z.enum(streamLinkRefusals).optional(),
    message: z.string(),
    services: z.array(z.string()),
  }),
]);
export type LiveStreamAdd = z.infer<typeof liveStreamAddSchema>;

export const liveStreamTargetInputSchema = z.object({
  streamId: id,
  idempotencyKey,
});
export const liveStreamEndSchema = z.object({
  status: z.enum(["live", "ended", "removed"]),
});
export const liveStreamRemoveSchema = z.object({ removed: z.boolean() });

export const liveStreamReportInputSchema = z.object({
  streamId: id,
  reason: liveStreamReportReasonSchema,
  idempotencyKey,
});
export const liveStreamReportSchema = z.object({
  reported: z.boolean(),
  /** Enough viewers reported it: hidden until the club reviews it. */
  hidden: z.boolean(),
});

// --- player.live.streams: second-camera join tokens ---------------------------

export const liveStreamJoinTokenSchema = z.object({
  id,
  matchId: id,
  /** Whose standing a camera that joins takes. */
  relation: z.enum(["club", "participant", "guardian_of_participant"]),
  mintedByName: z.string(),
  mine: z.boolean(),
  createdAt: dateTime,
  expiresAt: dateTime,
  /** Open: not expired and not revoked. */
  open: z.boolean(),
  revokedAt: dateTime.optional(),
  /** Cameras that joined with it. */
  uses: z.number().int(),
});
export const liveMintJoinTokenInputSchema = z.object({
  matchId: id,
  confirmed: z.literal(true),
  idempotencyKey,
});
export const liveMintJoinTokenSchema = z.discriminatedUnion("minted", [
  z.object({
    minted: z.literal(true),
    /**
     * The secret to show as a QR code. Returned once: a repeat of the same
     * request answers without it (only its hash is stored).
     */
    token: z.string().optional(),
    joinToken: liveStreamJoinTokenSchema,
  }),
  z.object({
    minted: z.literal(false),
    refusal: z.enum([
      "streams_off",
      "club_only",
      "event_not_open",
      "not_allowed",
      "token_limit",
    ]),
    message: z.string(),
  }),
]);
export const liveRevokeJoinTokenInputSchema = z.object({
  tokenId: id,
  idempotencyKey,
});
export const liveRevokeJoinTokenSchema = z.object({ revoked: z.boolean() });
export const liveJoinTokensInputSchema = z.object({ matchId: id });
export const liveJoinTokensSchema = z.object({
  items: z.array(liveStreamJoinTokenSchema),
  limits: z.object({
    minutes: z.number().int(),
    perPerson: z.number().int(),
  }),
});

// --- operator.live -----------------------------------------------------------

export const liveOperatorStreamSchema = z.object({
  id,
  matchId: id,
  source: liveStreamSourceKindSchema,
  relation: liveStreamRelationSchema,
  fan: z.boolean(),
  invited: z.boolean(),
  /** The staff byline: full name, "From the club (Dana Okafor)". */
  byline: z.string(),
  addedBy: z.object({ personId: id, name: z.string() }),
  invitedBy: z.object({ personId: id, name: z.string() }).optional(),
  service: z.string().optional(),
  /** The link as pasted (https, no fragment). */
  link: z.string().optional(),
  videoId: z.string().optional(),
  label: z.string().optional(),
  deviceLabel: z.string().optional(),
  status: z.enum(["live", "lost", "ended", "removed"]),
  /** Hidden from viewers until the club keeps or removes it. */
  hidden: z.boolean(),
  /** False when its service was turned off or removed: it is not showing. */
  serviceAccepted: z.boolean(),
  /** Whether viewers see it now. */
  showing: z.boolean(),
  addedAt: dateTime,
  endedAt: dateTime.optional(),
  removedAt: dateTime.optional(),
  reports: z.object({
    open: z.number().int(),
    reasons: z.array(
      z.object({
        reason: liveStreamReportReasonSchema,
        count: z.number().int(),
      }),
    ),
    latestAt: dateTime.optional(),
  }),
  play: liveStreamPlaySchema.optional(),
});
export type LiveOperatorStream = z.infer<typeof liveOperatorStreamSchema>;

export const liveOperatorStreamsInputSchema = z.object({ sessionId: id });
export const liveOperatorStreamsSchema = z.object({
  setting: liveStreamSettingSchema,
  services: z.array(z.string()),
  limits: z.object({
    perMatch: z.number().int(),
    perPerson: z.number().int(),
    labelMaximum: z.number().int(),
    reportsToHide: z.number().int(),
  }),
  /** Every stream of the event that is not removed, by match. */
  matches: z.array(
    z.object({ matchId: id, streams: z.array(liveOperatorStreamSchema) }),
  ),
  /** Streams with a report nobody decided yet, most reported first. */
  reports: z.array(liveOperatorStreamSchema),
});

export const liveOperatorStreamAddInputSchema = z.object({
  matchId: id,
  url: z
    .string()
    .min(1)
    .max(STREAM_LINK_MAX_LENGTH + 512),
  label: z.string().max(80).optional(),
  confirmed: z.literal(true),
  idempotencyKey,
});
export const liveOperatorStreamRemoveInputSchema = z.object({
  streamId: id,
  confirmed: z.literal(true),
  idempotencyKey,
});
export const liveSetCommunityStreamsInputSchema = z.object({
  sessionId: id,
  setting: liveStreamSettingSchema,
  confirmed: z.literal(true),
  idempotencyKey,
});
export const liveCommunityStreamsSchema = z.object({
  setting: liveStreamSettingSchema,
});
export const liveResolveStreamReportsInputSchema = z.object({
  streamId: id,
  decision: z.enum(["keep", "remove"]),
  confirmed: z.literal(true),
  idempotencyKey,
});
export const liveResolveStreamReportsSchema = z.object({
  status: z.enum(["live", "ended", "removed"]),
  hidden: z.boolean(),
  resolved: z.number().int(),
});
