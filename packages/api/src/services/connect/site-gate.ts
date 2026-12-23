/**
 * Duna Connect (CONNECT): what a club website's server may do with a site
 * token. Deny by default, enforced in ONE place: the base procedure in
 * ../auth.ts runs `siteProcedureDecision` before anything else, so a
 * procedure added tomorrow is refused for site tokens until it is listed
 * here with its organization check.
 *
 * Every listed procedure is limited to the token's organization:
 * - inputs that name an item, occurrence, order, booking or wallet are
 *   checked against the organization BEFORE the procedure runs, and refused
 *   as NOT_FOUND when they belong to another club;
 * - lists are filtered to the organization AFTER it runs.
 * `public.*` queries are allowed and run as anonymous (the site token's
 * person is dropped), so a public read can never carry the member's data
 * from another club.
 */
import {
  catalogFulfillments,
  catalogItems,
  catalogSessionOccurrences,
  getDatabase,
  orders,
} from "@duna/db";
import { TRPCError } from "@trpc/server";
import { and, eq, inArray, or } from "drizzle-orm";
import { z } from "zod";
import { isUrlOnOrigin } from "./origins";

export interface SiteSession {
  readonly organizationId: string;
  readonly origin: string;
  readonly sessionId: string;
}

interface Check {
  readonly session: SiteSession;
  readonly personId: string;
  readonly input: unknown;
}

interface SitePolicy {
  readonly type: "query" | "mutation";
  /** Refuses inputs that reach outside the session's organization. */
  readonly before?: (check: Check) => Promise<void>;
  /** Narrows the answer to the session's organization. */
  readonly after?: (data: unknown, session: SiteSession) => unknown;
}

const notFound = () =>
  new TRPCError({ code: "NOT_FOUND", message: "Not found at this club." });

function parsed<T>(schema: z.ZodType<T>, input: unknown): T {
  const result = schema.safeParse(input);
  if (!result.success) {
    throw new TRPCError({ code: "BAD_REQUEST", message: "Invalid input." });
  }
  return result.data;
}

async function assertItems(
  ids: readonly string[],
  organizationId: string,
): Promise<void> {
  const unique = [...new Set(ids)];
  if (unique.length === 0) return;
  const rows = await getDatabase()
    .select({ id: catalogItems.id })
    .from(catalogItems)
    .where(
      and(
        inArray(catalogItems.id, unique),
        eq(catalogItems.organizationId, organizationId),
      ),
    );
  if (rows.length !== unique.length) throw notFound();
}

async function assertOccurrences(
  ids: readonly string[],
  organizationId: string,
): Promise<void> {
  const unique = [...new Set(ids)];
  if (unique.length === 0) return;
  const rows = await getDatabase()
    .select({ id: catalogSessionOccurrences.id })
    .from(catalogSessionOccurrences)
    .where(
      and(
        inArray(catalogSessionOccurrences.id, unique),
        eq(catalogSessionOccurrences.organizationId, organizationId),
      ),
    );
  if (rows.length !== unique.length) throw notFound();
}

/** A booking (a session fulfillment) named by id belongs to this club. */
async function assertBooking(
  bookingId: string,
  organizationId: string,
): Promise<void> {
  const [row] = await getDatabase()
    .select({ id: catalogFulfillments.id })
    .from(catalogFulfillments)
    .where(
      and(
        eq(catalogFulfillments.id, bookingId),
        eq(catalogFulfillments.organizationId, organizationId),
      ),
    )
    .limit(1);
  if (!row) throw notFound();
}

function assertReturnUrls(urls: readonly string[], session: SiteSession): void {
  for (const url of urls) {
    if (!isUrlOnOrigin(url, session.origin)) {
      throw new TRPCError({
        code: "BAD_REQUEST",
        message: `Card payments started from a club website return to that website: successUrl and cancelUrl must be on ${session.origin}.`,
      });
    }
  }
}

function byOrganization<T>(
  data: unknown,
  pick: (row: T) => string | undefined,
  session: SiteSession,
): unknown {
  if (!Array.isArray(data)) return data;
  return (data as T[]).filter((row) => pick(row) === session.organizationId);
}

const uuid = z.string().uuid();

/** The procedures a club site may call, each with its organization guard. */
export const SITE_PROCEDURE_POLICIES: Readonly<Record<string, SitePolicy>> = {
  "player.siteProfile": { type: "query" },
  "player.organizationWallets": {
    type: "query",
    after: (data, session) =>
      byOrganization<{ organizationId: string }>(
        data,
        (row) => row.organizationId,
        session,
      ),
  },
  "player.familyWallets": {
    type: "query",
    after: (data, session) =>
      byOrganization<{ organizationId: string }>(
        data,
        (row) => row.organizationId,
        session,
      ),
  },
  // Which of the family has a page at this club. Reading one in full, and
  // saying yes or no to the website, stay on Duna.
  "player.clubProfiles.mine": {
    type: "query",
    after: (data, session) =>
      byOrganization<{ organizationId: string }>(
        data,
        (row) => row.organizationId,
        session,
      ),
  },
  "player.catalogSessionBookings": {
    type: "query",
    after: (data, session) =>
      byOrganization<{ organization: { id: string } }>(
        data,
        (row) => row.organization?.id,
        session,
      ),
  },
  "player.catalogOfferEligibility": {
    type: "query",
    before: async ({ session, input }) => {
      const { catalogItemId } = parsed(
        z.object({ catalogItemId: uuid }),
        input,
      );
      await assertItems([catalogItemId], session.organizationId);
    },
  },
  "player.startCatalogCheckout": {
    type: "mutation",
    before: async ({ session, input }) => {
      const value = parsed(
        z.object({
          catalogItemId: uuid,
          catalogSessionOccurrenceId: uuid.optional(),
          requiredMembership: z.object({ catalogItemId: uuid }).optional(),
          successUrl: z.string(),
          cancelUrl: z.string(),
        }),
        input,
      );
      assertReturnUrls([value.successUrl, value.cancelUrl], session);
      await assertItems(
        [
          value.catalogItemId,
          ...(value.requiredMembership
            ? [value.requiredMembership.catalogItemId]
            : []),
        ],
        session.organizationId,
      );
      await assertOccurrences(
        value.catalogSessionOccurrenceId
          ? [value.catalogSessionOccurrenceId]
          : [],
        session.organizationId,
      );
    },
  },
  "player.catalogCheckoutStatus": {
    type: "query",
    before: async ({ session, input, personId }) => {
      const value = parsed(
        z.object({
          checkoutSessionId: z.string().min(1).max(255).optional(),
          orderId: uuid.optional(),
        }),
        input,
      );
      const reference = [
        value.checkoutSessionId
          ? eq(orders.stripeCheckoutSessionId, value.checkoutSessionId)
          : undefined,
        value.orderId ? eq(orders.id, value.orderId) : undefined,
      ].filter(Boolean);
      if (reference.length !== 1) throw notFound();
      const [row] = await getDatabase()
        .select({ id: orders.id })
        .from(orders)
        .where(
          and(
            or(...reference),
            eq(orders.buyerPersonId, personId),
            eq(orders.organizationId, session.organizationId),
          ),
        )
        .limit(1);
      if (!row) throw notFound();
    },
  },
  "player.bookCatalogSessions": {
    type: "mutation",
    before: async ({ session, input }) => {
      const { bookings } = parsed(
        z.object({
          bookings: z
            .array(
              z.object({
                catalogItemId: uuid,
                catalogSessionOccurrenceId: uuid,
              }),
            )
            .min(1)
            .max(100),
        }),
        input,
      );
      await assertItems(
        bookings.map((booking) => booking.catalogItemId),
        session.organizationId,
      );
      await assertOccurrences(
        bookings.map((booking) => booking.catalogSessionOccurrenceId),
        session.organizationId,
      );
    },
  },
  "player.cancelCatalogSessionBooking": {
    type: "mutation",
    before: async ({ session, input }) => {
      const { bookingId } = parsed(z.object({ bookingId: uuid }), input);
      await assertBooking(bookingId, session.organizationId);
    },
  },
  // The solo private offer: the only booked player answers "run it as a
  // private lesson?" for one of their bookings at this club.
  "player.answerSoloPrivateOffer": {
    type: "mutation",
    before: async ({ session, input }) => {
      const { bookingId } = parsed(z.object({ bookingId: uuid }), input);
      await assertBooking(bookingId, session.organizationId);
    },
  },
  "player.transferFamilyCredits": {
    type: "mutation",
    before: async ({ session, input }) => {
      const { organizationId } = parsed(
        z.object({ organizationId: uuid }),
        input,
      );
      if (organizationId !== session.organizationId) throw notFound();
    },
  },
};

export type SiteDecision =
  | { readonly kind: "public" }
  | { readonly kind: "listed"; readonly policy: SitePolicy };

/**
 * The decision for one call made with a site token. Throws FORBIDDEN for
 * anything not listed (every operator, admin, agent and messaging
 * procedure, every unlisted player procedure, and public mutations).
 */
export function siteProcedureDecision(
  path: string,
  type: string,
): SiteDecision {
  if (path.startsWith("public.") && type === "query") return { kind: "public" };
  const policy = SITE_PROCEDURE_POLICIES[path];
  if (policy && policy.type === type) return { kind: "listed", policy };
  throw new TRPCError({
    code: "FORBIDDEN",
    message: "A club website's sign-in can't use this.",
  });
}
