/**
 * What a call made while viewing as a demo member may do. ../../auth.ts runs
 * `enforceViewAs` before every procedure when `ctx.actor.viewAs` is set; the
 * UI hiding things is never the guard.
 *
 * - Staff, Super Admin, agent and demo-control procedures: refused.
 * - Mutations: refused unless listed in VIEW_AS_MUTATIONS. That list is the
 *   demo club's player flows (book, check out, register, waitlist, waivers,
 *   forms, check-in, marking things read). Everything else stays refused by
 *   default: profile, account, identity and age changes, sign-in and
 *   sign-out flows (exit view-as instead), device, push and Live Activity
 *   registration, every send and outbound message, follows, sharing,
 *   Premium in-app purchase, Duna+ and Pro subscriptions and billing
 *   portals, payouts, scoring, health and video.
 * - Every listed mutation names the club it acts in through its anchors
 *   (a session, court, product, form…); each must belong to the demo club.
 * - Every player and messaging call: an organization id must be the demo
 *   club, a person id must be the person or one of the club's sample
 *   people (no reads of real members, no follows or messages to them), and
 *   a mutation may not carry an email address or phone number.
 * - Public reads stay public: they show what anyone signed out sees.
 */
import {
  catalogItems,
  catalogSessionOccurrences,
  courts,
  eventTypes,
  forms,
  getDatabase,
  orders,
  people,
  programs,
  sessions,
  trainingTryouts,
  venues,
} from "@duna/db";
import { eq, inArray, sql } from "drizzle-orm";
import type { ApiActor } from "../../context";

export const VIEW_AS_REFUSAL =
  "Not available while viewing as a demo member. Exit view-as to do this as yourself.";

type AnchorKind =
  | "organization"
  | "session"
  | "court"
  | "catalogItem"
  | "catalogOccurrence"
  | "form"
  | "tryout"
  | "order";

/** A path into the input (`bookings[].catalogItemId`) and what it names. */
type Anchor = readonly [path: string, kind: AnchorKind];

/**
 * The mutations a demo member may make. `own`: the procedure acts only on the
 * person's own rows (a sample person holds rows only in their demo club).
 */
export const VIEW_AS_MUTATIONS: Readonly<
  Record<string, readonly Anchor[] | "own">
> = {
  "player.startCatalogCheckout": [["catalogItemId", "catalogItem"]],
  "player.bookCatalogSessions": [["bookings[].catalogItemId", "catalogItem"]],
  "player.cancelCatalogSessionBooking": "own",
  "player.cancelCheckout": "own",
  "player.cancelBooking": "own",
  "player.resumeCourtBookingCheckout": "own",
  "player.ensureCourtBookingMatch": "own",
  "player.registerForSession": [["sessionId", "session"]],
  "player.startEventCheckout": [["sessionId", "session"]],
  "player.createCourtHold": [["courtId", "court"]],
  "player.startCourtCheckout": [["courtId", "court"]],
  "player.executeWaiver": [["organizationId", "organization"]],
  "player.transferFamilyCredits": [["organizationId", "organization"]],
  "player.submitForm": [["formId", "form"]],
  "player.recordConsent": "own",
  "player.legal.accept": "own",
  "player.fees.quote": [["organizationId", "organization"]],
  "player.participation.joinWaitlist": [["subjectId", "catalogOccurrence"]],
  "player.participation.leaveWaitlist": "own",
  "player.lessons.schedule": [["orderId", "order"]],
  "player.checkIn.self": [["organizationId", "organization"]],
  "player.trainingTeams.signUp": [["tryoutId", "tryout"]],
  "player.trainingTeams.withdraw": "own",
  "player.trainingTeams.openResult": "own",
  "player.trainingTeams.readNotice": "own",
  "player.moments.markSeen": "own",
  "player.sharedBookings.markNoticesRead": "own",
  "player.concierge.markRead": "own",
  "messaging.markRead": "own",
};

/** Reads that start a write outside the API (an upload) are refused too. */
const REFUSED_QUERIES = new Set(["player.playerMediaUploadContext"]);

const STAFF_NAMESPACES = ["operator.", "admin.", "agent.", "demoViewAs."];

const ORGANIZATION_KEYS = /^(organizationId|clubId)$/;
const PERSON_KEYS =
  /(^p|P)ersonIds?$|^(minorId|dependentId|guardianId|playerId|playerIds)$/;
const CONTACT_KEYS = /^(email|phone|phoneE164|phoneNumber|inviteTarget|to)$/;

export interface ViewAsInputScan {
  readonly organizationIds: readonly string[];
  readonly personIds: readonly string[];
  readonly hasContact: boolean;
}

/** Every organization id, person id and contact detail in an input. */
export function scanViewAsInput(input: unknown): ViewAsInputScan {
  const organizationIds = new Set<string>();
  const personIds = new Set<string>();
  let hasContact = false;
  const visit = (value: unknown, depth: number) => {
    if (depth > 8 || value === null || typeof value !== "object") return;
    if (Array.isArray(value)) {
      for (const item of value) visit(item, depth + 1);
      return;
    }
    for (const [key, entry] of Object.entries(value)) {
      const strings = (Array.isArray(entry) ? entry : [entry]).filter(
        (item): item is string => typeof item === "string" && item !== "",
      );
      if (ORGANIZATION_KEYS.test(key)) {
        for (const id of strings) organizationIds.add(id);
      } else if (PERSON_KEYS.test(key)) {
        for (const id of strings) personIds.add(id);
      } else if (CONTACT_KEYS.test(key) && strings.length > 0) {
        hasContact = true;
      }
      visit(entry, depth + 1);
    }
  };
  visit(input, 0);
  return {
    organizationIds: [...organizationIds],
    personIds: [...personIds],
    hasContact,
  };
}

/** The values at a path such as `bookings[].catalogItemId`. */
export function valuesAtPath(input: unknown, path: string): unknown[] {
  let current: unknown[] = [input];
  for (const segment of path.split(".")) {
    const many = segment.endsWith("[]");
    const key = many ? segment.slice(0, -2) : segment;
    current = current.flatMap((value) => {
      if (!value || typeof value !== "object") return [];
      const next = (value as Record<string, unknown>)[key];
      if (next === undefined || next === null) return [];
      return many ? (Array.isArray(next) ? next : []) : [next];
    });
  }
  return current;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function organizationOf(
  kind: AnchorKind,
  id: string,
): Promise<string | null | undefined> {
  if (kind === "organization") return id;
  if (!UUID.test(id)) return undefined;
  const database = getDatabase();
  const first = <T extends { organizationId: string | null }>(rows: T[]) =>
    rows[0]?.organizationId;
  switch (kind) {
    case "session":
      return database
        .select({
          organizationId: sql<
            string | null
          >`coalesce(${programs.organizationId}, ${eventTypes.organizationId}, ${venues.organizationId})`,
        })
        .from(sessions)
        .leftJoin(programs, eq(programs.id, sessions.programId))
        .leftJoin(eventTypes, eq(eventTypes.id, sessions.eventTypeId))
        .leftJoin(venues, eq(venues.id, sessions.venueId))
        .where(eq(sessions.id, id))
        .limit(1)
        .then(first);
    case "court":
      return database
        .select({ organizationId: venues.organizationId })
        .from(courts)
        .innerJoin(venues, eq(venues.id, courts.venueId))
        .where(eq(courts.id, id))
        .limit(1)
        .then(first);
    case "catalogItem":
      return database
        .select({ organizationId: catalogItems.organizationId })
        .from(catalogItems)
        .where(eq(catalogItems.id, id))
        .limit(1)
        .then(first);
    case "catalogOccurrence":
      return database
        .select({ organizationId: catalogSessionOccurrences.organizationId })
        .from(catalogSessionOccurrences)
        .where(eq(catalogSessionOccurrences.id, id))
        .limit(1)
        .then(first);
    case "form":
      return database
        .select({ organizationId: forms.organizationId })
        .from(forms)
        .where(eq(forms.id, id))
        .limit(1)
        .then(first);
    case "tryout":
      return database
        .select({ organizationId: trainingTryouts.organizationId })
        .from(trainingTryouts)
        .where(eq(trainingTryouts.id, id))
        .limit(1)
        .then(first);
    case "order":
      return database
        .select({ organizationId: orders.organizationId })
        .from(orders)
        .where(eq(orders.id, id))
        .limit(1)
        .then(first);
  }
}

/** True when every id is the actor or one of the demo club's sample people. */
async function onlyDemoPeople(
  personIds: readonly string[],
  actor: ApiActor,
  organizationId: string,
): Promise<boolean> {
  const others = personIds.filter((id) => id !== actor.personId);
  if (others.length === 0) return true;
  if (!others.every((id) => UUID.test(id))) return false;
  const rows = await getDatabase()
    .select({ id: people.id, demoOrganizationId: people.demoOrganizationId })
    .from(people)
    .where(inArray(people.id, others));
  return (
    rows.length === others.length &&
    rows.every((row) => row.demoOrganizationId === organizationId)
  );
}

export type ViewAsDecision =
  | { readonly allowed: true }
  | { readonly allowed: false; readonly reason: string };

const refuse = (reason: string): ViewAsDecision => ({
  allowed: false,
  reason,
});

/** Whether a view-as actor may make this call. Reads the database. */
export async function viewAsDecision(input: {
  readonly actor: ApiActor;
  readonly path: string;
  readonly type: "query" | "mutation" | "subscription";
  readonly input: unknown;
}): Promise<ViewAsDecision> {
  const viewAs = input.actor.viewAs;
  if (!viewAs) return { allowed: true };
  const { path, type } = input;
  if (STAFF_NAMESPACES.some((prefix) => path.startsWith(prefix))) {
    return refuse("staff");
  }
  if (REFUSED_QUERIES.has(path)) return refuse("refused-query");
  const policy = type === "query" ? undefined : VIEW_AS_MUTATIONS[path];
  if (type !== "query" && !policy) return refuse("not-allowed");
  // Public reads show what anyone may see; nothing below applies to them.
  if (type === "query" && path.startsWith("public.")) return { allowed: true };

  const scan = scanViewAsInput(input.input);
  if (type !== "query" && scan.hasContact) return refuse("contact-detail");
  if (scan.organizationIds.some((id) => id !== viewAs.organizationId)) {
    return refuse("other-organization");
  }
  if (
    !(await onlyDemoPeople(scan.personIds, input.actor, viewAs.organizationId))
  ) {
    return refuse("real-person");
  }
  if (policy && policy !== "own") {
    for (const [anchorPath, kind] of policy) {
      const values = valuesAtPath(input.input, anchorPath);
      if (values.length === 0) return refuse("missing-anchor");
      for (const value of values) {
        if (typeof value !== "string") return refuse("missing-anchor");
        const owner = await organizationOf(kind, value);
        if (owner !== viewAs.organizationId)
          return refuse("other-organization");
      }
    }
  }
  return { allowed: true };
}
