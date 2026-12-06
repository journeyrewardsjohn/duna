/**
 * Messages (M-P6): the pure rules behind the thread list and a thread. No
 * React Native, so every rule is unit-tested (`messages-model.test.ts`).
 *
 * - What kind of thread it is (the Concierge kinds: club, lesson, match,
 *   tournament, league, and Duna; plus people for member chats).
 * - Who it is with, its last line and its time.
 * - A thread's messages grouped by day, consecutive messages from one sender
 *   grouped, and the delivery state of the player's own messages.
 * - Which sends go through the Concierge (a message to a club).
 * - Who else can see a thread that has a minor in it.
 * - Attachment limits (the server enforces the same).
 */
import type {
  ConversationDetail,
  ConversationMessage,
  ConversationParticipant,
  ConversationSummary,
  MessageAttachment,
  MessagingPrincipal,
  OutboxItem,
} from "@duna/messaging-client";

/** The Concierge thread kinds (docs/product/concierge.md) plus member chats. */
export type ThreadKind =
  "club" | "lesson" | "match" | "tournament" | "league" | "people" | "duna";

export const THREAD_KIND_LABELS: Readonly<Record<ThreadKind, string>> = {
  club: "Club",
  lesson: "Lesson",
  match: "Match",
  tournament: "Event",
  league: "League",
  people: "Players",
  duna: "Duna Support",
};

function hasOrganization(conversation: ConversationSummary): boolean {
  return conversation.participants.some(
    (participant) => participant.type === "organization",
  );
}

/** The thread's kind, read the way the Concierge reads it on the server. */
export function threadKind(conversation: ConversationSummary): ThreadKind {
  if (conversation.type === "support") return "duna";
  switch (conversation.context?.type) {
    case "lesson":
      return "lesson";
    case "match":
      return "match";
    case "event":
    case "division":
      return "tournament";
    case "league":
      return "league";
    case "organization":
    case "rental":
      return "club";
    default:
      break;
  }
  if (conversation.type === "event" || conversation.type === "division")
    return "tournament";
  if (conversation.type === "league") return "league";
  if (hasOrganization(conversation)) return "club";
  return "people";
}

export function samePrincipal(
  left: Pick<MessagingPrincipal, "type" | "id"> | undefined,
  right: Pick<MessagingPrincipal, "type" | "id"> | undefined,
): boolean {
  return Boolean(
    left && right && left.type === right.type && left.id === right.id,
  );
}

/**
 * Who the thread is with, for its mark: the club when a club is in it (club,
 * lesson, event threads are the club's), otherwise the first other person.
 */
export function threadCounterpart(
  conversation: ConversationSummary,
  me: MessagingPrincipal,
): MessagingPrincipal | undefined {
  const others = conversation.participants.filter(
    (participant) => !samePrincipal(participant, me),
  );
  // A lesson is with its coach; other club threads are the club's.
  if (threadKind(conversation) === "lesson") {
    const coach = others.find(
      (participant) =>
        participant.type === "user" && participant.isProfessional,
    );
    if (coach) return coach;
  }
  return (
    others.find((participant) => participant.type === "agent") ??
    others.find((participant) => participant.type === "organization") ??
    others[0] ??
    conversation.participants[0]
  );
}

/** The other people in a member chat (for a stacked mark in a group). */
export function otherPeople(
  conversation: ConversationSummary,
  me: MessagingPrincipal,
): readonly MessagingPrincipal[] {
  return conversation.participants.filter(
    (participant) =>
      participant.type === "user" && !samePrincipal(participant, me),
  );
}

const WIDGET_PREVIEW: Readonly<Record<string, string>> = {
  "schedule-change": "Schedule update",
  "event-update": "Event update",
  "payment-request": "Payment request",
  "form-request": "Form to complete",
  "score-update": "Score update",
  "quick-actions": "Choose an option",
  "resource-card": "Shared with you",
  poll: "Poll",
};

/** What a message says in one line (a card says what it is). */
export function messagePreview(message: ConversationMessage): string {
  if (message.status === "removed") return "Message removed";
  const body = message.body?.replace(/\s+/g, " ").trim();
  if (body) return body;
  const widget = message.widgets[0];
  if (widget) {
    const title = "title" in widget ? widget.title : undefined;
    const label = WIDGET_PREVIEW[widget.kind] ?? "Update";
    return title ? `${label}: ${title}` : label;
  }
  const count = message.attachments.length;
  if (count > 0) {
    const first = message.attachments[0]!;
    if (count === 1)
      return first.kind === "image"
        ? "Photo"
        : first.kind === "video"
          ? "Video"
          : first.fileName;
    return `${count} attachments`;
  }
  return "Message";
}

/** The list row's last line: "You: …" for the player's own message. */
export function threadPreview(
  conversation: ConversationSummary,
  me: MessagingPrincipal,
): string {
  const last = conversation.lastMessage;
  if (!last) return "No messages yet";
  const text = messagePreview(last);
  if (samePrincipal(last.sender, me)) return `You: ${text}`;
  const kind = threadKind(conversation);
  if (kind === "people" && conversation.type === "dm") return text;
  if (last.sender.type === "organization" || last.sender.type === "agent")
    return text;
  const first = last.sender.displayName.split(/\s+/)[0] ?? "";
  return first ? `${first}: ${text}` : text;
}

function startOfDay(date: Date): number {
  return new Date(
    date.getFullYear(),
    date.getMonth(),
    date.getDate(),
  ).getTime();
}

const DAY_MS = 86_400_000;

/** Days between two dates by calendar day in the device's zone. */
export function calendarDaysBetween(earlier: Date, later: Date): number {
  return Math.round((startOfDay(later) - startOfDay(earlier)) / DAY_MS);
}

/** A list row's time: "9:42 AM" today, "Yesterday", "Tue" this week, "Aug 4". */
export function listTimeLabel(iso: string, now: Date): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const days = calendarDaysBetween(date, now);
  if (days <= 0)
    return date.toLocaleTimeString("en-US", {
      hour: "numeric",
      minute: "2-digit",
    });
  if (days === 1) return "Yesterday";
  if (days < 7) return date.toLocaleDateString("en-US", { weekday: "short" });
  return date.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    ...(date.getFullYear() === now.getFullYear() ? {} : { year: "numeric" }),
  });
}

/** A day separator in a thread: "Today", "Yesterday", "Tuesday, Aug 11". */
export function dayLabel(iso: string, now: Date): string {
  const date = new Date(iso);
  const days = calendarDaysBetween(date, now);
  if (days <= 0) return "Today";
  if (days === 1) return "Yesterday";
  return date.toLocaleDateString("en-US", {
    weekday: "long",
    month: "short",
    day: "numeric",
    ...(date.getFullYear() === now.getFullYear() ? {} : { year: "numeric" }),
  });
}

export function messageTime(iso: string): string {
  return new Date(iso).toLocaleTimeString("en-US", {
    hour: "numeric",
    minute: "2-digit",
  });
}

/** A message the player wrote that the server has not stored yet. */
export interface LocalMessage {
  readonly clientMessageId: string;
  readonly conversationId: string;
  readonly body?: string;
  readonly attachments: readonly MessageAttachment[];
  readonly state: "sending" | "queued" | "failed";
  readonly createdAt: string;
}

/** Outbox items for one thread as local messages. */
export function localFromOutbox(
  items: readonly OutboxItem[],
  conversationId: string,
): LocalMessage[] {
  return items
    .filter((item) => item.input.conversationId === conversationId)
    .map((item) => ({
      clientMessageId: item.input.clientMessageId,
      conversationId,
      ...(item.input.body ? { body: item.input.body } : {}),
      attachments: [],
      state:
        item.status === "failed"
          ? "failed"
          : item.status === "sending"
            ? "sending"
            : "queued",
      createdAt: item.queuedAt,
    }));
}

/** The delivery state shown under the player's own message. */
export type DeliveryState =
  | { readonly kind: "sending" }
  | { readonly kind: "queued" }
  | { readonly kind: "failed" }
  | { readonly kind: "screening" }
  | { readonly kind: "held" }
  | { readonly kind: "sent" }
  | { readonly kind: "delivered" }
  | { readonly kind: "read"; readonly readers: readonly string[] };

export function deliveryLabel(state: DeliveryState, direct: boolean): string {
  switch (state.kind) {
    case "sending":
      return "Sending";
    case "queued":
      return "Waiting for a connection";
    case "failed":
      return "Not sent · Tap to retry";
    case "screening":
      return "Checking before delivery";
    case "held":
      return "Held for review";
    case "sent":
      return "Sent";
    case "delivered":
      return "Delivered";
    case "read":
      if (direct || state.readers.length === 0) return "Read";
      if (state.readers.length === 1) return `Read by ${state.readers[0]}`;
      return `Read by ${state.readers.length}`;
  }
}

/** Delivery for a stored message from the other participants' cursors. */
export function deliveryState(
  message: ConversationMessage,
  participants: readonly ConversationParticipant[],
  me: MessagingPrincipal,
): DeliveryState {
  if (message.status === "screening") return { kind: "screening" };
  if (message.status === "held") return { kind: "held" };
  const others = participants.filter(
    (participant) =>
      !samePrincipal(participant.principal, me) &&
      participant.principal.type !== "agent",
  );
  const readers = others
    .filter((participant) => participant.lastReadSeq >= message.seq)
    .map(
      (participant) =>
        participant.principal.displayName.split(/\s+/)[0] ??
        participant.principal.displayName,
    );
  if (readers.length > 0) return { kind: "read", readers };
  if (others.some((participant) => participant.lastDeliveredSeq >= message.seq))
    return { kind: "delivered" };
  return { kind: "sent" };
}

export type ThreadItem =
  | { readonly type: "day"; readonly key: string; readonly label: string }
  | {
      readonly type: "message";
      readonly key: string;
      readonly message: ConversationMessage;
      readonly mine: boolean;
      /** First of a run from one sender: show the name. */
      readonly firstInRun: boolean;
      /** Last of a run: show the avatar and the time. */
      readonly lastInRun: boolean;
      readonly delivery?: DeliveryState;
    }
  | {
      readonly type: "local";
      readonly key: string;
      readonly local: LocalMessage;
      readonly lastInRun: boolean;
    };

const RUN_GAP_MS = 5 * 60_000;

/**
 * A thread's rows in reading order: a day separator before each day's first
 * message, runs from one sender within five minutes grouped, the player's
 * unsent messages after the stored ones (never twice).
 */
export function buildThreadItems(
  messages: readonly ConversationMessage[],
  local: readonly LocalMessage[],
  participants: readonly ConversationParticipant[],
  me: MessagingPrincipal,
  now: Date,
): ThreadItem[] {
  const stored = new Set(messages.map((message) => message.clientMessageId));
  const pending = local.filter((item) => !stored.has(item.clientMessageId));
  const entries: (
    | { readonly kind: "stored"; readonly message: ConversationMessage }
    | { readonly kind: "local"; readonly local: LocalMessage }
  )[] = [
    ...[...messages]
      .sort((left, right) => left.seq - right.seq)
      .map((message) => ({ kind: "stored" as const, message })),
    ...pending.map((item) => ({ kind: "local" as const, local: item })),
  ];
  const items: ThreadItem[] = [];
  let lastDay = "";
  const senderKey = (entry: (typeof entries)[number]) =>
    entry.kind === "local"
      ? `${me.type}:${me.id}`
      : `${entry.message.sender.type}:${entry.message.sender.id}`;
  const createdAt = (entry: (typeof entries)[number]) =>
    entry.kind === "local" ? entry.local.createdAt : entry.message.createdAt;
  entries.forEach((entry, index) => {
    const at = createdAt(entry);
    const day = new Date(at).toDateString();
    const newDay = day !== lastDay;
    if (newDay) {
      items.push({ type: "day", key: `day:${day}`, label: dayLabel(at, now) });
      lastDay = day;
    }
    const previous = index > 0 ? entries[index - 1] : undefined;
    const next = entries[index + 1];
    const continuesFrom = (other: (typeof entries)[number] | undefined) =>
      Boolean(
        other &&
        senderKey(other) === senderKey(entry) &&
        Math.abs(Date.parse(createdAt(other)) - Date.parse(at)) <= RUN_GAP_MS &&
        new Date(createdAt(other)).toDateString() === day,
      );
    const firstInRun = newDay || !continuesFrom(previous);
    const lastInRun = !continuesFrom(next);
    if (entry.kind === "local") {
      items.push({
        type: "local",
        key: `local:${entry.local.clientMessageId}`,
        local: entry.local,
        lastInRun,
      });
      return;
    }
    const mine = samePrincipal(entry.message.sender, me);
    items.push({
      type: "message",
      key: entry.message.id,
      message: entry.message,
      mine,
      firstInRun,
      lastInRun,
      ...(mine
        ? { delivery: deliveryState(entry.message, participants, me) }
        : {}),
    });
  });
  return items;
}

/**
 * The match a conversation is about: a match's own conversation carries the
 * context `{ type: "match", id: "pickup-<pickupSessionId>" }`. Pure.
 */
export function matchOfConversation(conversation: {
  readonly context?: { readonly type: string; readonly id: string };
}): string | undefined {
  const context = conversation.context;
  if (context?.type !== "match" || !context.id.startsWith("pickup-"))
    return undefined;
  return context.id.slice("pickup-".length) || undefined;
}

/** What the thread needs to place a request to join a match. */
export interface ThreadJoinRequest {
  readonly id: string;
  readonly conversationId?: string;
  /** The system message the request was announced with. */
  readonly messageId?: string;
  readonly status: string;
  readonly viewerIsRequester: boolean;
  readonly createdAt: string;
}

export interface ThreadRequestItem<R extends ThreadJoinRequest> {
  readonly type: "join-request";
  readonly key: string;
  readonly request: R;
}

/**
 * A match conversation's rows with its requests to join in place: each card
 * sits straight after the system message that announced it (`messageId`),
 * or at the end of the thread when that message is not loaded. Only this
 * conversation's requests appear, and only while they still need something:
 * waiting for an answer, or approved for the person who asked (who confirms
 * their place from the card). A card already on screen (`keep`) stays for
 * this visit, so an answer just given is seen landing. A request that names
 * no conversation is never placed here: it shows on the match and in
 * Updates. Pure.
 */
export function placeJoinRequests<R extends ThreadJoinRequest>(
  items: readonly ThreadItem[],
  requests: readonly R[],
  conversationId: string,
  keep: ReadonlySet<string> = new Set(),
): (ThreadItem | ThreadRequestItem<R>)[] {
  const shown = requests
    .filter(
      (request) =>
        request.conversationId === conversationId &&
        (request.status === "requested" ||
          (request.status === "approved" && request.viewerIsRequester) ||
          keep.has(request.id)),
    )
    .sort(
      (left, right) =>
        Date.parse(left.createdAt) - Date.parse(right.createdAt) ||
        left.id.localeCompare(right.id),
    );
  if (shown.length === 0) return [...items];
  const card = (request: R): ThreadRequestItem<R> => ({
    type: "join-request",
    key: `join-request:${request.id}`,
    request,
  });
  const loaded = new Set(
    items.flatMap((item) => (item.type === "message" ? [item.key] : [])),
  );
  const result: (ThreadItem | ThreadRequestItem<R>)[] = [];
  for (const item of items) {
    result.push(item);
    if (item.type !== "message") continue;
    for (const request of shown)
      if (request.messageId === item.key) result.push(card(request));
  }
  for (const request of shown)
    if (!request.messageId || !loaded.has(request.messageId))
      result.push(card(request));
  return result;
}

/** Search across title, context, last line and people. */
export function filterThreads(
  conversations: readonly ConversationSummary[],
  query: string,
): ConversationSummary[] {
  const needle = query.trim().toLowerCase();
  if (!needle) return [...conversations];
  return conversations.filter((conversation) =>
    [
      conversation.title,
      conversation.context?.label,
      conversation.lastMessage?.body,
      THREAD_KIND_LABELS[threadKind(conversation)],
      ...conversation.participants.map(
        (participant) => participant.displayName,
      ),
    ].some((value) => value?.toLowerCase().includes(needle)),
  );
}

/** Newest first; Duna Support after the threads with people in them. */
export function sortThreads(
  conversations: readonly ConversationSummary[],
): ConversationSummary[] {
  return [...conversations].sort((left, right) => {
    const leftSupport = left.type === "support" ? 1 : 0;
    const rightSupport = right.type === "support" ? 1 : 0;
    if (leftSupport !== rightSupport) return leftSupport - rightSupport;
    return (
      Date.parse(right.lastMessage?.createdAt ?? right.updatedAt) -
      Date.parse(left.lastMessage?.createdAt ?? left.updatedAt)
    );
  });
}

/**
 * A text message to a club goes through the Concierge (`player.concierge.
 * reply`): the club's staff see it in the HQ inbox and the Concierge carries
 * replies back on each person's channel. Member chats and Duna Support use
 * Duna Messaging directly.
 */
export function routesThroughConcierge(
  conversation: ConversationSummary,
): boolean {
  if (conversation.type === "support") return false;
  const kind = threadKind(conversation);
  return kind !== "people" || hasOrganization(conversation);
}

/** Who else reads a thread that has a minor in it, by name and role. */
export interface ThreadAudience {
  readonly guardians: readonly string[];
  readonly staff: readonly string[];
  readonly members: number;
}

export function threadAudience(
  detail: ConversationDetail,
  me: MessagingPrincipal,
): ThreadAudience {
  const others = detail.participants.filter(
    (participant) => !samePrincipal(participant.principal, me),
  );
  return {
    guardians: others
      .filter((participant) => participant.role === "guardian")
      .map((participant) => participant.principal.displayName),
    staff: others
      .filter(
        (participant) =>
          participant.role === "moderator" ||
          participant.principal.type === "organization",
      )
      .map((participant) => participant.principal.displayName),
    members: others.filter(
      (participant) =>
        participant.role === "member" && participant.principal.type === "user",
    ).length,
  };
}

/** One sentence naming everyone else who can read a youth-safe thread. */
export function audienceSentence(audience: ThreadAudience): string {
  const parts: string[] = [];
  if (audience.guardians.length > 0)
    parts.push(`guardians (${audience.guardians.join(", ")})`);
  if (audience.staff.length > 0) parts.push(audience.staff.join(", "));
  if (audience.members > 0)
    parts.push(
      `${audience.members} other player${audience.members === 1 ? "" : "s"}`,
    );
  if (parts.length === 0) return "Verified guardians can read this thread.";
  const list =
    parts.length === 1
      ? parts[0]!
      : `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)!}`;
  return `Also in this thread: ${list}.`;
}

/** The message a thread-level report is about: the latest one not yours. */
export function reportableMessage(
  detail: ConversationDetail,
  me: MessagingPrincipal,
): ConversationMessage | undefined {
  return [...detail.messages]
    .sort((left, right) => right.seq - left.seq)
    .find(
      (message) =>
        !samePrincipal(message.sender, me) &&
        message.sender.type !== "agent" &&
        message.status !== "removed",
    );
}

export const REPORT_CATEGORIES = [
  { value: "unsafe-contact", label: "Unsafe contact" },
  { value: "harassment", label: "Harassment or bullying" },
  { value: "spam", label: "Spam or scam" },
  { value: "impersonation", label: "Pretending to be someone" },
  { value: "other", label: "Something else" },
] as const;

export type ReportCategory = (typeof REPORT_CATEGORIES)[number]["value"];

/** The server asks for at least ten characters of detail. */
export const REPORT_DETAIL_MIN = 10;

/** Duna Support's paired answer id (the server writes the AI reply with it). */
export function pairedResponseId(clientMessageId: string): string {
  const final = clientMessageId.at(-1)?.toLowerCase() ?? "0";
  return `${clientMessageId.slice(0, -1)}${final === "0" ? "1" : "0"}`;
}

// Attachments: the same limits the server applies.

export const ATTACHMENT_LIMITS = {
  image: 50 * 1024 * 1024,
  video: 1024 * 1024 * 1024,
  file: 250 * 1024 * 1024,
} as const;
export const ATTACHMENT_MESSAGE_LIMIT = 1024 * 1024 * 1024;
export const ATTACHMENT_COUNT_LIMIT = 6;

const IMAGE_MEDIA_TYPES = new Set([
  "image/avif",
  "image/gif",
  "image/heic",
  "image/heif",
  "image/jpeg",
  "image/png",
  "image/webp",
]);
const VIDEO_MEDIA_TYPES = new Set([
  "video/3gpp",
  "video/mp4",
  "video/quicktime",
  "video/webm",
  "video/x-m4v",
]);
export const DOCUMENT_MEDIA_TYPES = [
  "application/pdf",
  "application/rtf",
  "application/vnd.oasis.opendocument.presentation",
  "application/vnd.oasis.opendocument.spreadsheet",
  "application/vnd.oasis.opendocument.text",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "text/csv",
  "text/plain",
] as const;
const DOCUMENT_SET = new Set<string>(DOCUMENT_MEDIA_TYPES);

export function attachmentKind(
  mediaType: string,
): MessageAttachment["kind"] | undefined {
  const type = mediaType.split(";", 1)[0]!.trim().toLowerCase();
  if (IMAGE_MEDIA_TYPES.has(type)) return "image";
  if (VIDEO_MEDIA_TYPES.has(type)) return "video";
  if (DOCUMENT_SET.has(type)) return "file";
  return undefined;
}

export function attachmentSizeLabel(bytes: number): string {
  if (bytes >= 1024 * 1024 * 1024)
    return `${(bytes / (1024 * 1024 * 1024)).toFixed(1)} GB`;
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

export function fallbackMediaType(
  fileName: string,
  kind?: "image" | "video",
): string {
  const extension = fileName.split(".").at(-1)?.toLowerCase();
  if (kind === "image") {
    if (extension === "png") return "image/png";
    if (extension === "webp") return "image/webp";
    if (extension === "heic") return "image/heic";
    return "image/jpeg";
  }
  if (kind === "video")
    return extension === "mov" ? "video/quicktime" : "video/mp4";
  const documentTypes: Record<string, string> = {
    csv: "text/csv",
    docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    pdf: "application/pdf",
    pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    rtf: "application/rtf",
    txt: "text/plain",
    xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  };
  return documentTypes[extension ?? ""] ?? "application/octet-stream";
}

export interface PickedFile {
  readonly uri: string;
  readonly fileName: string;
  readonly mediaType: string;
  readonly byteSize: number;
}

export interface ChosenAttachment extends PickedFile {
  readonly id: string;
  readonly kind: MessageAttachment["kind"];
  readonly progress: number;
}

/**
 * Adds picked files to a message within the limits. Returns the additions
 * and the first problem to tell the player about (one line, not a list).
 */
export function admitAttachments(
  current: readonly ChosenAttachment[],
  picked: readonly PickedFile[],
  makeId: () => string,
): { readonly added: ChosenAttachment[]; readonly problem?: string } {
  const slots = ATTACHMENT_COUNT_LIMIT - current.length;
  if (slots <= 0)
    return {
      added: [],
      problem: "A message can include up to six attachments.",
    };
  const added: ChosenAttachment[] = [];
  let problem: string | undefined;
  let total = current.reduce((sum, item) => sum + item.byteSize, 0);
  for (const item of picked.slice(0, slots)) {
    const mediaType = item.mediaType.split(";", 1)[0]!.toLowerCase();
    const kind = attachmentKind(mediaType);
    if (!kind) {
      problem ??=
        "Choose a photo, video, PDF, text file or standard office document.";
      continue;
    }
    if (total + item.byteSize > ATTACHMENT_MESSAGE_LIMIT) {
      problem ??= "Attachments in one message can total up to 1 GB.";
      continue;
    }
    if (item.byteSize < 1 || item.byteSize > ATTACHMENT_LIMITS[kind]) {
      const noun =
        kind === "image" ? "Photos" : kind === "video" ? "Videos" : "Documents";
      problem ??= `${noun} must be ${attachmentSizeLabel(ATTACHMENT_LIMITS[kind])} or smaller.`;
      continue;
    }
    if (
      current.some((existing) => existing.uri === item.uri) ||
      added.some((existing) => existing.uri === item.uri)
    )
      continue;
    added.push({
      ...item,
      fileName: item.fileName.slice(0, 255),
      mediaType,
      id: makeId(),
      kind,
      progress: 0,
    });
    total += item.byteSize;
  }
  if (picked.length > slots)
    problem ??= "Only the first six attachments were added.";
  return problem ? { added, problem } : { added };
}

/** Send is ready when there are words or a file. */
export function isSendable(draft: string, attachments: number): boolean {
  return draft.trim().length > 0 || attachments > 0;
}
