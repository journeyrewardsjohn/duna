/**
 * Demo clubs: real `organizations` rows flagged with `demo_kind`, one per HQ
 * user, seeded with sample people (`people.demo_organization_id`). They are
 * safe by construction (docs/design/decisions.md, "Demo clubs"):
 *
 * - Hidden from discovery: every public list filters with
 *   `publicTenantCondition()` / `publicPersonCondition()`. A demo club's own
 *   pages still resolve by direct link and are marked `noindex`.
 * - No sends: every outbound chokepoint asks `isSuppressedRecipient()` and
 *   records a skip with reason `demo` instead of calling a provider.
 * - Simulated money: a demo club can never hold a Stripe account (database
 *   check `organization_demo_no_stripe`), and paid checkouts complete through
 *   `recordSimulatedDemoPayment()`, a paid order whose only payment has
 *   method `demo`.
 */
import {
  getDatabase,
  orderItems,
  orders,
  organizations,
  payments,
  people,
  sessions,
} from "@duna/db";
import { log } from "@duna/observability";
import {
  type AnyColumn,
  and,
  eq,
  isNull,
  not,
  type SQL,
  sql,
} from "drizzle-orm";

export const DEMO_KIND = "instance" as const;
/** `payments.method` and `orders.checkout_surface` of a simulated payment. */
export const DEMO_PAYMENT_METHOD = "demo";
/** Skip reason recorded wherever a send is suppressed for a demo club. */
export const DEMO_SKIP_REASON = "demo";
export const DEMO_PAYMENT_SIMULATED_MESSAGE = "Demo: payment simulated";
export const DEMO_STRIPE_BLOCKED_MESSAGE =
  "This is a demo club. Payments are simulated and never reach a payment provider.";

/** Organizations that may appear in public discovery: not system, not demo. */
export function publicTenantCondition(): SQL {
  return and(isNull(organizations.systemKey), isNull(organizations.demoKind))!;
}

/** People who may appear in public lists, rankings and counts. */
export function publicPersonCondition(): SQL {
  return isNull(people.demoOrganizationId);
}

/**
 * For tables that carry an organization id without joining organizations
 * (jobs, outboxes, orders): true unless the row belongs to a demo club. A
 * null organization id passes (platform rows).
 */
export function notDemoOrganization(organizationId: AnyColumn | SQL): SQL {
  return sql`NOT EXISTS (SELECT 1 FROM organizations demo_org WHERE demo_org.id = ${organizationId} AND demo_org.demo_kind IS NOT NULL)`;
}

/**
 * Sessions name their club through a program, an event type or a venue.
 * True unless the session belongs to a demo club.
 */
export function sessionNotInDemoClub(sessionId: AnyColumn | SQL): SQL {
  return sql`NOT EXISTS (
    SELECT 1 FROM sessions demo_session
    LEFT JOIN programs demo_program ON demo_program.id = demo_session.program_id
    LEFT JOIN event_types demo_event_type ON demo_event_type.id = demo_session.event_type_id
    LEFT JOIN venues demo_venue ON demo_venue.id = demo_session.venue_id
    JOIN organizations demo_org ON demo_org.id = coalesce(demo_program.organization_id, demo_event_type.organization_id, demo_venue.organization_id)
    WHERE demo_session.id = ${sessionId} AND demo_org.demo_kind IS NOT NULL
  )`;
}

/** Matches with no demo player: the only ones public rating statistics use. */
export function matchHasNoDemoPlayers(matchId: AnyColumn | SQL): SQL {
  return sql`NOT EXISTS (
    SELECT 1 FROM matches demo_match
    JOIN team_members demo_member ON demo_member.team_id IN (demo_match.team_a_id, demo_match.team_b_id)
    JOIN people demo_person ON demo_person.id = demo_member.person_id
    WHERE demo_match.id = ${matchId} AND demo_person.demo_organization_id IS NOT NULL
  )`;
}

/** People who may count on platform metrics and public rankings, by id. */
export function notDemoPerson(personId: AnyColumn | SQL): SQL {
  return sql`NOT EXISTS (SELECT 1 FROM people demo_person WHERE demo_person.id = ${personId} AND demo_person.demo_organization_id IS NOT NULL)`;
}

export function isDemoOrganizationRow(
  row: { readonly demoKind?: string | null } | null | undefined,
): boolean {
  return Boolean(row?.demoKind);
}

/** RFC 2606 reserves `.invalid`; demo people only ever hold such addresses. */
export function isReservedEmailAddress(email: string | null | undefined) {
  return Boolean(email && /\.invalid\.?$/i.test(email.trim()));
}

// A club's demo flag and a person's demo club never change after the row is
// written, so lookups are cached for the life of the process (bounded).
const CACHE_LIMIT = 10_000;
const organizationCache = new Map<string, boolean>();
const personCache = new Map<string, boolean>();

function remember(cache: Map<string, boolean>, key: string, value: boolean) {
  if (cache.size >= CACHE_LIMIT) cache.clear();
  cache.set(key, value);
  return value;
}

/** Tests that flip a row's demo flag clear the process cache. */
export function clearDemoWorkspaceCache(): void {
  organizationCache.clear();
  personCache.clear();
}

export async function isDemoOrganization(
  organizationId: string | null | undefined,
): Promise<boolean> {
  if (!organizationId) return false;
  const cached = organizationCache.get(organizationId);
  if (cached !== undefined) return cached;
  try {
    const row = await getDatabase().query.organizations.findFirst({
      where: eq(organizations.id, organizationId),
      columns: { demoKind: true },
    });
    if (!row) return false;
    return remember(organizationCache, organizationId, Boolean(row.demoKind));
  } catch (error) {
    log.warn("demo.organization_lookup_failed", {
      organizationId,
      error: error instanceof Error ? error.message : String(error),
    });
    return false;
  }
}

export async function isDemoPerson(
  personId: string | null | undefined,
): Promise<boolean> {
  if (!personId) return false;
  const cached = personCache.get(personId);
  if (cached !== undefined) return cached;
  try {
    const row = await getDatabase().query.people.findFirst({
      where: eq(people.id, personId),
      columns: { demoOrganizationId: true },
    });
    if (!row) return false;
    return remember(personCache, personId, Boolean(row.demoOrganizationId));
  } catch (error) {
    log.warn("demo.person_lookup_failed", {
      personId,
      error: error instanceof Error ? error.message : String(error),
    });
    return false;
  }
}

/**
 * True when nothing may be sent: the sending club is a demo club, the
 * recipient is a demo person, or the address is on a reserved domain. Demo
 * people cannot hold a phone number (database check `people_demo_offline`),
 * so phone-only chokepoints pass the club or person they send for.
 */
export async function isSuppressedRecipient(input: {
  readonly organizationId?: string | null;
  readonly personId?: string | null;
  readonly email?: string | null;
}): Promise<boolean> {
  if (isReservedEmailAddress(input.email)) return true;
  const [organization, person] = await Promise.all([
    isDemoOrganization(input.organizationId),
    isDemoPerson(input.personId),
  ]);
  return organization || person;
}

/** True when the session (through its program, event type or venue) is a demo club's. */
export async function isDemoSession(sessionId: string): Promise<boolean> {
  const [row] = await getDatabase()
    .select({ id: sessions.id })
    .from(sessions)
    .where(
      and(eq(sessions.id, sessionId), not(sessionNotInDemoClub(sessions.id))),
    )
    .limit(1);
  return Boolean(row);
}

export interface SimulatedDemoPayment {
  readonly orderId: string;
  readonly simulated: true;
  readonly message: typeof DEMO_PAYMENT_SIMULATED_MESSAGE;
}

/**
 * Completes a demo club's paid checkout without a payment provider: the order
 * is `paid`, its checkout surface and its single payment carry method `demo`,
 * and no Stripe id is written, so ledgers, payouts, settlements and platform
 * GMV (which all exclude demo clubs) never count it. Pass `existingOrderId`
 * to settle an order the checkout already wrote; otherwise one is created,
 * idempotent on `idempotencyKey`.
 */
export async function recordSimulatedDemoPayment(input: {
  readonly organizationId: string;
  readonly buyerPersonId: string;
  readonly currency: string;
  readonly subtotalMinor: number;
  readonly feeTotalMinor?: number;
  readonly taxTotalMinor?: number;
  readonly totalMinor: number;
  readonly idempotencyKey: string;
  readonly existingOrderId?: string;
  /** The id to give a new order, when the caller links rows to it first. */
  readonly orderId?: string;
  readonly items?: readonly {
    readonly kind: string;
    readonly referenceId?: string;
    readonly description: string;
    readonly quantity: number;
    readonly unitAmountMinor: number;
  }[];
  readonly now: Date;
}): Promise<SimulatedDemoPayment> {
  if (!(await isDemoOrganization(input.organizationId))) {
    throw new Error("Only a demo club can simulate a payment.");
  }
  const database = getDatabase();
  const result = {
    simulated: true,
    message: DEMO_PAYMENT_SIMULATED_MESSAGE,
  } as const;
  const paymentRow = (orderId: string) =>
    database.insert(payments).values({
      orderId,
      method: DEMO_PAYMENT_METHOD,
      amountMinor: input.totalMinor,
      currency: input.currency,
      status: "succeeded",
      createdAt: input.now,
      updatedAt: input.now,
    });
  if (input.existingOrderId) {
    const orderId = input.existingOrderId;
    await database.batch([
      database
        .update(orders)
        .set({
          status: "paid",
          checkoutSurface: DEMO_PAYMENT_METHOD,
          updatedAt: input.now,
        })
        .where(
          and(
            eq(orders.id, orderId),
            eq(orders.organizationId, input.organizationId),
          ),
        ),
      paymentRow(orderId),
    ]);
    return { orderId, ...result };
  }
  const existing = await database.query.orders.findFirst({
    where: eq(orders.idempotencyKey, input.idempotencyKey),
    columns: { id: true },
  });
  if (existing) return { orderId: existing.id, ...result };
  const orderId = input.orderId ?? crypto.randomUUID();
  const items = input.items ?? [];
  await database.batch([
    database.insert(orders).values({
      id: orderId,
      organizationId: input.organizationId,
      buyerPersonId: input.buyerPersonId,
      status: "paid",
      currency: input.currency,
      subtotalMinor: input.subtotalMinor,
      feeTotalMinor: input.feeTotalMinor ?? 0,
      taxTotalMinor: input.taxTotalMinor ?? 0,
      totalMinor: input.totalMinor,
      idempotencyKey: input.idempotencyKey,
      checkoutSurface: DEMO_PAYMENT_METHOD,
      createdAt: input.now,
      updatedAt: input.now,
    }),
    ...(items.length
      ? [
          database.insert(orderItems).values(
            items.map((item) => ({
              orderId,
              kind: item.kind,
              referenceId: item.referenceId,
              description: item.description,
              quantity: item.quantity,
              unitAmountMinor: item.unitAmountMinor,
              totalAmountMinor: item.unitAmountMinor * item.quantity,
            })),
          ),
        ]
      : []),
    paymentRow(orderId),
  ]);
  return { orderId, ...result };
}

/** True when the order belongs to a demo club, so a refund is simulated too. */
export async function isSimulatedDemoOrder(
  orderId: string | null | undefined,
): Promise<boolean> {
  if (!orderId) return false;
  const row = await getDatabase()
    .select({ demoKind: organizations.demoKind })
    .from(orders)
    .innerJoin(organizations, eq(organizations.id, orders.organizationId))
    .where(eq(orders.id, orderId))
    .limit(1)
    .then((rows) => rows[0]);
  return isDemoOrganizationRow(row);
}
