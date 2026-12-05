/**
 * Read only. Lists rows the money defects of the state-machine audit
 * (docs/state-machines/FINDINGS.md) may have left behind before they were
 * fixed, by id and kind only: no names, e-mails, amounts or card details.
 * Nothing here writes or repairs; what to do with each row is the owner's
 * decision. Run through `scripts/money-findings-diagnostic.ts` against the
 * read-only replica.
 */
import { sql } from "drizzle-orm";

export interface MoneyFindingRow {
  /** The finding (F2, F3, G1, F1, G2, G3, G4). */
  readonly finding: string;
  readonly kind: string;
  readonly entity:
    | "order"
    | "payment-schedule"
    | "fund"
    | "refund"
    | "court-booking"
    | "workflow-job";
  readonly id: string;
}

interface Executor {
  execute(query: ReturnType<typeof sql>): Promise<unknown>;
}

const CHECKS: readonly {
  readonly finding: string;
  readonly kind: string;
  readonly entity: MoneyFindingRow["entity"];
  readonly query: ReturnType<typeof sql>;
}[] = [
  {
    finding: "F2/F3",
    kind: "payment taken, order not paid (payment job failed or retrying)",
    entity: "order",
    query: sql`
      SELECT DISTINCT o.id::text AS id
        FROM workflow_jobs j
        JOIN webhook_events e ON e.id::text = j.payload->>'webhookEventId'
        JOIN orders o ON o.id::text = e.payload->'data'->'object'->'metadata'->>'dunaOrderId'
       WHERE j.kind = 'stripe.order.payment_succeeded'
         AND j.status IN ('failed', 'retry')
         AND o.status NOT IN ('paid', 'partially-refunded', 'refunded')`,
  },
  {
    finding: "G1",
    kind: "instalments paid at the processor but not marked paid",
    entity: "payment-schedule",
    query: sql`
      SELECT s.id::text AS id
        FROM payment_schedules s
       WHERE (SELECT count(*) FROM payments p
               WHERE p.order_id = s.order_id
                 AND p.method = 'stripe-installment'
                 AND p.status = 'succeeded')
           > (SELECT count(*) FROM payment_schedule_installments i
               WHERE i.schedule_id = s.id AND i.status = 'paid')`,
  },
  {
    finding: "F1",
    kind: "membership paid, held purchase ended",
    entity: "order",
    query: sql`
      SELECT f.order_id::text AS id
        FROM catalog_fulfillments f
        JOIN orders o ON o.id = f.order_id
        JOIN orders m ON m.id::text = f.details->>'awaitingMembershipOrderId'
       WHERE o.status IN ('cancelled', 'failed')
         AND m.status = 'paid'`,
  },
  {
    finding: "G2",
    kind: "fund refunded total above the recorded refunds (check against the processor)",
    entity: "fund",
    query: sql`
      SELECT fs.id::text AS id
        FROM payment_fund_schedules fs
       WHERE fs.refunded_minor > 0
         AND fs.refunded_minor > (
           SELECT coalesce(sum(r.amount_minor), 0) FROM refund_records r
            WHERE r.order_id = fs.order_id
              AND r.disposition = 'original-payment'
              AND r.status IN ('pending', 'succeeded'))`,
  },
  {
    finding: "G2",
    kind: "refund record still pending after two days",
    entity: "refund",
    query: sql`
      SELECT r.id::text AS id
        FROM refund_records r
       WHERE r.status = 'pending'
         AND r.created_at < now() - interval '2 days'`,
  },
  {
    finding: "G3",
    kind: "split booking ended unfilled with shares still paid",
    entity: "court-booking",
    query: sql`
      SELECT b.id::text AS id
        FROM court_bookings b
       WHERE b.payment_mode = 'split'
         AND b.status = 'expired'
         AND EXISTS (SELECT 1 FROM court_booking_participants p
                      WHERE p.booking_id = b.id AND p.status = 'paid')`,
  },
  {
    finding: "G4",
    kind: "workflow job left running beyond the automatic reclaim window",
    entity: "workflow-job",
    query: sql`
      SELECT j.id::text AS id
        FROM workflow_jobs j
       WHERE j.status = 'running'
         AND j.locked_at < now() - interval '48 hours'`,
  },
];

function rowsOf(result: unknown): readonly { readonly id: string }[] {
  if (Array.isArray(result)) return result as { id: string }[];
  return ((result as { rows?: { id: string }[] }).rows ?? []) as {
    id: string;
  }[];
}

export async function listMoneyFindingRows(
  database: Executor,
): Promise<readonly MoneyFindingRow[]> {
  const found: MoneyFindingRow[] = [];
  for (const check of CHECKS) {
    for (const row of rowsOf(await database.execute(check.query))) {
      found.push({
        finding: check.finding,
        kind: check.kind,
        entity: check.entity,
        id: row.id,
      });
    }
  }
  return found;
}
