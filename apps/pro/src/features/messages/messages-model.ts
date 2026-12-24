/**
 * Pro Messages as pure logic: who a new conversation can go to, the rows of
 * a thread (days, runs, messages still on the phone), who a message reaches
 * and whether a person must confirm it, a card's words, the poll a club
 * adds, and the attachment limits (the same ones the server applies). No
 * React, no network, no storage.
 */
import type {
  ConversationContext,
  ConversationDetail,
  ConversationMessage,
  ConversationSummary,
  MessageAttachment,
  MessageWidget,
  MessagingPrincipal,
  OutboxItem,
} from "@duna/messaging-client";

// Who a new conversation goes to.

export interface AudienceOption {
  readonly key: string;
  readonly label: string;
  readonly meta: string;
  readonly conversationType: "group" | "event" | "division" | "league";
  readonly context?: ConversationContext;
}

interface EventLike {
  readonly id: string;
  readonly title: string;
  readonly kind: string;
  readonly attendees?: readonly unknown[];
  readonly divisions?: readonly {
    readonly id: string;
    readonly name: string;
  }[];
}
interface SessionLike {
  readonly id: string;
  readonly title: string;
  readonly kind: string;
  readonly programId?: string | null;
  readonly analytics: { readonly registrations: number };
}
interface EntryLike {
  readonly id: string;
  readonly title: string;
  readonly sourceType: string;
  readonly participantCount: number;
}

export const SPECIFIC_PEOPLE = "specific";
export const WHOLE_CLUB = "organization";

const kindWords = (kind: string) => {
  const words = kind.replaceAll("-", " ");
  return words.slice(0, 1).toUpperCase() + words.slice(1);
};
const plural = (count: number, one: string, many = `${one}s`) =>
  `${count} ${count === 1 ? one : many}`;
const contextType = (kind: string): ConversationContext["type"] =>
  kind === "league" ? "league" : kind === "private-lesson" ? "lesson" : "event";

/** Everyone, each event, its divisions, each session, each rental, or a few people. */
export function buildAudiences(input: {
  readonly organizationId: string;
  readonly organizationName?: string;
  readonly events?: readonly EventLike[];
  readonly sessions?: readonly SessionLike[];
  readonly entries?: readonly EntryLike[];
}): readonly AudienceOption[] {
  const { organizationId } = input;
  const sessions = input.sessions ?? [];
  const events = input.events ?? [];
  const eventOptions = events.flatMap((event) => {
    const session = sessions.find((item) => item.id === event.id);
    const option: AudienceOption = {
      key: `event:${event.id}`,
      label: event.title,
      meta: `${kindWords(event.kind)} · ${plural(event.attendees?.length ?? 0, "person", "people")} signed up`,
      conversationType: event.kind === "league" ? "league" : "event",
      context: {
        type: contextType(event.kind),
        id:
          event.kind === "league" && session?.programId
            ? session.programId
            : event.id,
        label: event.title,
        organizationId,
      },
    };
    const divisions = (event.divisions ?? []).map(
      (division): AudienceOption => ({
        key: `division:${division.id}`,
        label: `${event.title} · ${division.name}`,
        meta: "Players registered in this division",
        conversationType: "division",
        context: {
          type: "division",
          id: division.id,
          label: `${event.title} · ${division.name}`,
          organizationId,
        },
      }),
    );
    return [option, ...divisions];
  });
  const published = new Set(events.map((event) => event.id));
  const sessionOptions = sessions
    .filter((session) => !published.has(session.id))
    .map((session): AudienceOption => ({
      key: `event:${session.id}`,
      label: session.title,
      meta: `${kindWords(session.kind)} · ${plural(session.analytics.registrations, "registration")}`,
      conversationType: session.kind === "league" ? "league" : "event",
      context: {
        type: contextType(session.kind),
        id:
          session.kind === "league" && session.programId
            ? session.programId
            : session.id,
        label: session.title,
        organizationId,
      },
    }));
  const rentals = (input.entries ?? [])
    .filter((entry) => entry.sourceType === "booking")
    .map((entry): AudienceOption => ({
      key: `rental:${entry.id}`,
      label: entry.title,
      meta: `Court booking · ${plural(entry.participantCount, "person", "people")}`,
      conversationType: "event",
      context: {
        type: "rental",
        id: entry.id,
        label: entry.title,
        organizationId,
      },
    }));
  return [
    {
      key: SPECIFIC_PEOPLE,
      label: "Specific people",
      meta: "People already connected to your club",
      conversationType: "group",
    },
    {
      key: WHOLE_CLUB,
      label: "Everyone at the club",
      meta: "Active players, guardians, coaches and directors",
      conversationType: "group",
      context: {
        type: "organization",
        id: organizationId,
        label: input.organizationName ?? "Your club",
        organizationId,
      },
    },
    ...eventOptions,
    ...sessionOptions,
    ...rentals,
  ];
}

export interface RelatedPerson {
  readonly personId: string;
  readonly displayName: string;
  readonly isMinor: boolean;
  readonly detail: string;
}

/** People the club may write to: its people, its staff, and message recipients. */
export function buildRelatedPeople(workspace?: {
  readonly people?: readonly {
    readonly personId: string;
    readonly displayName: string;
    readonly isMinor: boolean;
    readonly roles: readonly string[];
  }[];
  readonly staff?: readonly {
    readonly personId: string;
    readonly displayName: string;
    readonly role: string;
    readonly active: boolean;
    readonly guest?: boolean;
  }[];
  readonly messageRecipients?: readonly {
    readonly id: string;
    readonly displayName: string;
    readonly isMinor: boolean;
    readonly verifiedGuardianCount: number;
  }[];
}): readonly RelatedPerson[] {
  const people = new Map<string, RelatedPerson>();
  for (const person of workspace?.people ?? [])
    people.set(person.personId, {
      personId: person.personId,
      displayName: person.displayName,
      isMinor: person.isMinor,
      detail: person.roles.map(kindWords).join(" · "),
    });
  for (const person of workspace?.staff ?? []) {
    // A guest coach is only a name: nobody would get the message.
    if (!person.active || person.guest) continue;
    people.set(person.personId, {
      personId: person.personId,
      displayName: person.displayName,
      isMinor: false,
      detail: `${kindWords(person.role)} · club staff`,
    });
  }
  for (const person of workspace?.messageRecipients ?? [])
    people.set(person.id, {
      personId: person.id,
      displayName: person.displayName,
      isMinor: person.isMinor,
      detail: person.isMinor
        ? plural(person.verifiedGuardianCount, "verified guardian")
        : "Connected through Duna",
    });
  return [...people.values()].sort((left, right) =>
    left.displayName.localeCompare(right.displayName),
  );
}

export function filterPeople(
  people: readonly RelatedPerson[],
  query: string,
): readonly RelatedPerson[] {
  const text = query.trim().toLowerCase();
  if (!text) return people;
  return people.filter((person) =>
    person.displayName.toLowerCase().includes(text),
  );
}

// A new conversation's draft.

export interface PollDraft {
  readonly enabled: boolean;
  readonly title: string;
  readonly options: readonly string[];
  readonly multiple: boolean;
  readonly hideNames: boolean;
  /** An optional end, as typed ("2026-12-24 18:00"). */
  readonly endsAt: string;
}

export interface NewDraft {
  readonly audienceKey: string;
  readonly personIds: readonly string[];
  readonly title: string;
  readonly body: string;
  readonly poll: PollDraft;
}

export const POLL_OPTION_LIMIT = 10;

export function emptyNewDraft(): NewDraft {
  return {
    audienceKey: SPECIFIC_PEOPLE,
    personIds: [],
    title: "",
    body: "",
    poll: {
      enabled: false,
      title: "",
      options: ["", ""],
      multiple: false,
      hideNames: false,
      endsAt: "",
    },
  };
}

export function newDraftHasWords(draft: NewDraft): boolean {
  return Boolean(
    draft.title.trim() ||
    draft.body.trim() ||
    draft.personIds.length ||
    draft.poll.title.trim() ||
    draft.poll.options.some((option) => option.trim()),
  );
}

export function pollOptions(
  poll: PollDraft,
): readonly { readonly id: string; readonly label: string }[] {
  return poll.options
    .map((label, index) => ({ id: `option-${index + 1}`, label: label.trim() }))
    .filter((option) => option.label);
}

/** The typed end as a date, `null` when it cannot be read, undefined when empty. */
export function pollEnd(value: string): Date | null | undefined {
  const text = value.trim();
  if (!text) return undefined;
  const date = new Date(text.includes("T") ? text : text.replace(" ", "T"));
  return Number.isNaN(date.getTime()) ? null : date;
}

export type NewIssueField = "people" | "title" | "body" | "poll" | "pollEnd";

/** What is missing, by field, in plain words. Empty when it can be sent. */
export function newDraftIssues(
  draft: NewDraft,
  audience: AudienceOption | undefined,
  now: Date,
): Partial<Record<NewIssueField, string>> {
  const issues: Partial<Record<NewIssueField, string>> = {};
  if (!audience) issues.people = "Choose who this goes to.";
  else if (audience.key === SPECIFIC_PEOPLE && draft.personIds.length === 0)
    issues.people = "Choose at least one person.";
  if (!draft.title.trim()) issues.title = "Give the conversation a name.";
  if (!draft.body.trim()) issues.body = "Write the first message.";
  if (draft.poll.enabled) {
    if (!draft.poll.title.trim() || pollOptions(draft.poll).length < 2)
      issues.poll = "A poll needs a question and at least two answers.";
    const end = pollEnd(draft.poll.endsAt);
    if (end === null)
      issues.pollEnd =
        "Write the end like 2026-12-24 18:00, or leave it empty.";
    else if (end && end.getTime() <= now.getTime())
      issues.pollEnd = "The poll's end is in the past.";
  }
  return issues;
}

/** What `messaging.create` receives for a draft that has no issues. */
export function createInput(
  draft: NewDraft,
  audience: AudienceOption,
  ids: { readonly pollId: string; readonly clientMessageId: string },
) {
  const end = pollEnd(draft.poll.endsAt);
  return {
    type: audience.conversationType,
    title: draft.title.trim(),
    recipientPersonIds:
      audience.key === SPECIFIC_PEOPLE ? [...draft.personIds] : [],
    ...(audience.context ? { context: audience.context } : {}),
    announcementOnly: false,
    followerBroadcast: false,
    initialMessage: draft.body.trim(),
    initialWidgets: draft.poll.enabled
      ? [
          {
            kind: "poll" as const,
            id: ids.pollId.slice(0, 36),
            title: draft.poll.title.trim(),
            options: [...pollOptions(draft.poll)],
            allowMultipleAnswers: draft.poll.multiple,
            hideVoterNames: draft.poll.hideNames,
            ...(end ? { endsAt: end.toISOString() } : {}),
          },
        ]
      : [],
    clientMessageId: ids.clientMessageId,
  };
}

/** "Maya, Jordan and 2 more". */
export function namesLine(names: readonly string[]): string {
  if (names.length <= 3) {
    if (names.length <= 1) return names[0] ?? "";
    return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
  }
  return `${names.slice(0, 2).join(", ")} and ${names.length - 2} more`;
}

/**
 * Who a new conversation reaches. One chosen person is the only case that
 * sends without a second look; a group, an event or the whole club is
 * always confirmed by a person first.
 */
export function newDraftReach(
  draft: NewDraft,
  audience: AudienceOption,
  people: readonly RelatedPerson[],
): { readonly confirm: boolean; readonly to: string } {
  if (audience.key !== SPECIFIC_PEOPLE)
    return { confirm: true, to: audience.label };
  const names = draft.personIds.map(
    (id) =>
      people.find((person) => person.personId === id)?.displayName ?? "Someone",
  );
  return { confirm: names.length > 1, to: namesLine(names) };
}

// A thread.

export function samePrincipal(
  left: MessagingPrincipal,
  right: MessagingPrincipal,
): boolean {
  return left.type === right.type && left.id === right.id;
}

/**
 * Who a message in this thread reaches, apart from the club itself.
 * More than one person means a person confirms the send.
 */
export function threadReach(
  detail: ConversationDetail,
  me: MessagingPrincipal,
): { readonly count: number; readonly confirm: boolean; readonly to: string } {
  const others = detail.participants.filter(
    (participant) => !samePrincipal(participant.principal, me),
  );
  const count = others.length;
  return {
    count,
    confirm: count > 1,
    to:
      count > 3
        ? `${plural(count, "person", "people")} in ${detail.conversation.title}`
        : namesLine(others.map((other) => other.principal.displayName)) ||
          detail.conversation.title,
  };
}

export function threadMeta(detail: ConversationDetail): string {
  return (
    detail.conversation.context?.label ??
    plural(detail.participants.length, "person", "people")
  );
}

export function messagePreview(message: ConversationMessage): string {
  if (message.status === "removed") return "Message removed";
  if (message.body) return message.body;
  const widget = message.widgets[0];
  if (widget) return widgetLabel(widget);
  if (message.attachments.length)
    return plural(message.attachments.length, "attachment");
  return "";
}

export function rowPreview(conversation: ConversationSummary): string {
  return conversation.lastMessage
    ? messagePreview(conversation.lastMessage)
    : "No messages yet";
}

const sameDay = (left: Date, right: Date) =>
  left.toDateString() === right.toDateString();

/** A time today, otherwise a short date. */
export function listTimeLabel(iso: string, now: Date): string {
  const date = new Date(iso);
  return sameDay(date, now)
    ? date.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })
    : date.toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

export function messageTime(iso: string): string {
  return new Date(iso).toLocaleTimeString("en-US", {
    hour: "numeric",
    minute: "2-digit",
  });
}

export function dayLabel(iso: string, now: Date): string {
  const date = new Date(iso);
  if (sameDay(date, now)) return "Today";
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (sameDay(date, yesterday)) return "Yesterday";
  return date.toLocaleDateString("en-US", {
    weekday: "long",
    month: "long",
    day: "numeric",
  });
}

export type LocalState = "sending" | "queued" | "failed";

export type ThreadItem =
  | { readonly type: "day"; readonly key: string; readonly label: string }
  | {
      readonly type: "message";
      readonly key: string;
      readonly message: ConversationMessage;
      readonly mine: boolean;
      readonly firstInRun: boolean;
      readonly lastInRun: boolean;
    }
  | {
      readonly type: "local";
      readonly key: string;
      readonly item: OutboxItem;
      readonly state: LocalState;
      readonly lastInRun: boolean;
    };

const RUN_GAP_MS = 5 * 60_000;

/**
 * The thread in order: a day line when the day changes, each message with
 * whether it starts or ends a run by one sender, then the messages that are
 * still on this phone (not yet taken by Duna).
 */
export function buildThreadItems(
  messages: readonly ConversationMessage[],
  pending: readonly OutboxItem[],
  conversationId: string,
  me: MessagingPrincipal,
  now: Date,
): readonly ThreadItem[] {
  const items: ThreadItem[] = [];
  const taken = new Set(messages.map((message) => message.clientMessageId));
  let previous: ConversationMessage | undefined;
  messages.forEach((message, index) => {
    const date = new Date(message.createdAt);
    const newDay = !previous || !sameDay(new Date(previous.createdAt), date);
    if (newDay)
      items.push({
        type: "day",
        key: `day:${date.toDateString()}`,
        label: dayLabel(message.createdAt, now),
      });
    const next = messages[index + 1];
    const joins = (
      left: ConversationMessage | undefined,
      right: ConversationMessage | undefined,
    ) =>
      Boolean(
        left &&
        right &&
        samePrincipal(left.sender, right.sender) &&
        sameDay(new Date(left.createdAt), new Date(right.createdAt)) &&
        new Date(right.createdAt).getTime() -
          new Date(left.createdAt).getTime() <
          RUN_GAP_MS,
      );
    items.push({
      type: "message",
      key: message.id,
      message,
      mine: samePrincipal(message.sender, me),
      firstInRun: newDay || !joins(previous, message),
      lastInRun: !joins(message, next),
    });
    previous = message;
  });
  const local = pending.filter(
    (item) =>
      item.input.conversationId === conversationId &&
      !taken.has(item.input.clientMessageId),
  );
  local.forEach((item, index) =>
    items.push({
      type: "local",
      key: `local:${item.input.clientMessageId}`,
      item,
      state:
        item.status === "failed"
          ? "failed"
          : item.status === "sending"
            ? "sending"
            : "queued",
      lastInRun: index === local.length - 1,
    }),
  );
  return items;
}

export function localStateWords(state: LocalState): string {
  return state === "failed"
    ? "Not sent. Tap to try again"
    : state === "sending"
      ? "Sending"
      : "Waiting for signal";
}

/** What a published message still says about itself, if anything. */
export function messageStatusWords(
  message: ConversationMessage,
): string | undefined {
  if (message.status === "screening") return "In safety review";
  if (message.status === "held") return "Held for review";
  return undefined;
}

export function pendingLine(count: number): string {
  return `${plural(count, "message")} waiting to send`;
}

// Cards in a message.

export function widgetLabel(widget: MessageWidget): string {
  switch (widget.kind) {
    case "schedule-change":
      return "Schedule change";
    case "payment-request":
      return "Payment request";
    case "form-request":
      return "Form request";
    case "score-update":
      return widget.status === "live"
        ? "Match in play"
        : widget.status === "final"
          ? "Final score"
          : "Match";
    case "event-update":
      return "Event update";
    case "resource-card":
      return widget.resourceType === "practice-plan"
        ? "Practice plan"
        : widget.resourceType === "video"
          ? "Video"
          : "Session";
    case "poll":
      return widget.closed ? "Poll, ended" : "Poll";
    default:
      return "Quick replies";
  }
}

const REQUEST_STATUS = {
  open: "Open",
  paid: "Paid",
  expired: "Expired",
  cancelled: "Cancelled",
  submitted: "Submitted",
} as const;

export function requestStatusWords(
  status: keyof typeof REQUEST_STATUS,
): string {
  return REQUEST_STATUS[status];
}

export function moneyWords(amountMinor: number, currency: string): string {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency,
  }).format(amountMinor / 100);
}

export function dateTimeWords(iso: string): string {
  return new Date(iso).toLocaleString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

export interface PollRow {
  readonly id: string;
  readonly label: string;
  readonly votes: number;
  /** A whole percentage, absent before anyone has voted. */
  readonly share?: number;
  readonly voters?: string;
}

/** Poll results as rows. No share is shown before the first vote. */
export function pollRows(
  widget: Extract<MessageWidget, { kind: "poll" }>,
): readonly PollRow[] {
  const total = widget.options.reduce(
    (sum, option) => sum + (option.voteCount ?? 0),
    0,
  );
  return widget.options.map((option) => ({
    id: option.id,
    label: option.label,
    votes: option.voteCount ?? 0,
    ...(total > 0
      ? { share: Math.round(((option.voteCount ?? 0) / total) * 100) }
      : {}),
    ...(option.voterNames?.length
      ? { voters: option.voterNames.join(", ") }
      : {}),
  }));
}

export function pollFootnote(
  widget: Extract<MessageWidget, { kind: "poll" }>,
): string {
  const voters = widget.totalVoters ?? 0;
  return [
    voters === 0 ? "No votes yet" : plural(voters, "voter"),
    widget.allowMultipleAnswers ? "more than one answer allowed" : undefined,
    widget.hideVoterNames ? "names hidden" : undefined,
    widget.endsAt && !widget.closed
      ? `ends ${dateTimeWords(widget.endsAt)}`
      : undefined,
  ]
    .filter(Boolean)
    .join(" · ");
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

export function attachmentStatusWords(attachment: MessageAttachment): string {
  if (attachment.downloadUrl)
    return attachment.kind === "video" ? "Tap to play" : "Tap to open";
  if (attachment.safetyStatus === "blocked") return "Blocked by safety review";
  if (attachment.safetyStatus !== "safe") return "In safety review";
  return "Not available right now";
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
 * and the first problem to say (one line, not a list).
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
