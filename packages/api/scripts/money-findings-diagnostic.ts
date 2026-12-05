/**
 * Read only: lists rows the money defects of the state-machine audit may
 * have left before they were fixed (docs/state-machines/FINDINGS.md), by
 * finding, kind and id. No personal data, amounts or card details are
 * printed, and nothing is written or repaired.
 *
 *   NEON_READ_ONLY_REPLICA=… pnpm --filter @duna/api exec tsx scripts/money-findings-diagnostic.ts
 *
 * Runs only against the read-only replica.
 */
import { getReadOnlyDatabase } from "@duna/db";
import { listMoneyFindingRows } from "../src/money-findings-diagnostic";

if (!process.env.NEON_READ_ONLY_REPLICA) {
  console.error(
    "Set NEON_READ_ONLY_REPLICA: this diagnostic only reads the replica.",
  );
  process.exit(2);
}
const rows = await listMoneyFindingRows(getReadOnlyDatabase());
console.log(JSON.stringify({ count: rows.length, rows }, null, 2));
