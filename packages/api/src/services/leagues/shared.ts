/**
 * League seasons: context, permissions, audit and small helpers.
 *
 * Who may do what (docs/product/leagues.md):
 * - Read a season in HQ: `sessions:read` (front desk, coaches, managers,
 *   owners).
 * - Create, edit and move a season through its lifecycle, teams, schedule,
 *   rainouts and results: `sessions:write`.
 * - Cancel a season that has paid registrations: `payments:write` as well,
 *   because cancelling refunds them.
 * - Another club's ids answer NOT_FOUND, never FORBIDDEN.
 */
import { auditLog, type getTransactionalDatabase } from "@duna/db";
import { TRPCError } from "@trpc/server";
import { randomBytes } from "node:crypto";
import { stableHash } from "../../canonical";
import type { ApiActor } from "../../context";

export type Transaction = Parameters<
  Parameters<ReturnType<typeof getTransactionalDatabase>["transaction"]>[0]
>[0];

export interface LeagueContext {
  readonly actor: ApiActor;
  readonly organizationId: string;
  readonly requestId: string;
  readonly now: Date;
  readonly ipAddress?: string;
}

export function hasScope(actor: ApiActor, scope: string): boolean {
  return actor.scopes.includes("*") || actor.scopes.includes(scope);
}

export function forbidden(message: string): never {
  throw new TRPCError({ code: "FORBIDDEN", message });
}
export function notFound(message = "This league season was not found."): never {
  throw new TRPCError({ code: "NOT_FOUND", message });
}
export function conflict(message: string): never {
  throw new TRPCError({ code: "CONFLICT", message });
}
export function badRequest(message: string): never {
  throw new TRPCError({ code: "BAD_REQUEST", message });
}
export function preconditionFailed(message: string): never {
  throw new TRPCError({ code: "PRECONDITION_FAILED", message });
}

export function assertWriter(context: LeagueContext): void {
  if (!hasScope(context.actor, "sessions:write")) {
    forbidden("Only staff who run events can change a league season.");
  }
}

export async function audit(
  database: Pick<Transaction, "insert">,
  context: {
    readonly organizationId: string;
    readonly actor?: ApiActor;
    readonly requestId: string;
    readonly now: Date;
    readonly ipAddress?: string;
  },
  entry: {
    readonly action: string;
    readonly entityType: string;
    readonly entityId: string;
    readonly before?: unknown;
    readonly after?: unknown;
    readonly reason: string;
  },
): Promise<void> {
  await database.insert(auditLog).values({
    organizationId: context.organizationId,
    actorPersonId: context.actor?.personId ?? null,
    actorType: context.actor ? "person" : "system",
    action: entry.action,
    entityType: entry.entityType,
    entityId: entry.entityId,
    beforeHash: entry.before === undefined ? null : stableHash(entry.before),
    afterHash: entry.after === undefined ? null : stableHash(entry.after),
    reason: entry.reason,
    traceId: context.requestId,
    ipAddress: context.ipAddress ?? null,
    createdAt: context.now,
  });
}

export function slugify(value: string): string {
  return (
    value
      .normalize("NFKD")
      .toLowerCase()
      .replaceAll(/[^a-z0-9]+/g, "-")
      .replaceAll(/^-+|-+$/g, "")
      .slice(0, 80) || "season"
  );
}

/** Eight characters a captain can read out (no 0/O, 1/I). */
export function newJoinCode(): string {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  return [...randomBytes(8)]
    .map((byte) => alphabet[byte % alphabet.length])
    .join("");
}

function zoneOffsetMinutes(at: Date, timeZone: string): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(at);
  const value = (type: string) =>
    Number(parts.find((part) => part.type === type)?.value ?? 0);
  const asUtc = Date.UTC(
    value("year"),
    value("month") - 1,
    value("day"),
    value("hour"),
    value("minute"),
    value("second"),
  );
  return Math.round((asUtc - at.getTime()) / 60_000);
}

/** A venue's local date and `HH:MM` as a UTC instant. */
export function localToUtc(date: string, time: string, timeZone: string): Date {
  const [year, month, day] = date.split("-").map(Number);
  const [hour, minute] = time.split(":").map(Number);
  const wall = Date.UTC(year!, month! - 1, day!, hour!, minute!);
  let guess = wall - zoneOffsetMinutes(new Date(wall), timeZone) * 60_000;
  guess = wall - zoneOffsetMinutes(new Date(guess), timeZone) * 60_000;
  return new Date(guess);
}

/** The local date (`YYYY-MM-DD`) of an instant in a time zone. */
export function localDateOf(at: Date, timeZone: string): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(at);
}

/**
 * Whether a season takes entries as places or on the waitlist right now.
 * A passed registration deadline behaves exactly like the club closing
 * registration by hand: the season's status does not change, new entries go
 * on the waitlist, and the club still publishes the schedule when it is
 * ready. No new state, so the join paths need no new branch.
 */
export function registrationWindow(
  season: {
    readonly status: string;
    readonly registrationClosesAt: Date | null;
  },
  now: Date,
): { readonly open: boolean; readonly waitlistOnly: boolean } {
  const passed =
    season.registrationClosesAt !== null &&
    now.getTime() >= season.registrationClosesAt.getTime();
  const open = season.status === "registration-open" && !passed;
  return {
    open,
    waitlistOnly:
      season.status === "registration-closed" ||
      (season.status === "registration-open" && passed),
  };
}
