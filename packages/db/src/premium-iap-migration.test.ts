import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const directory = new URL("../drizzle/", import.meta.url);
const journal = JSON.parse(
  readFileSync(new URL("meta/_journal.json", directory), "utf8"),
) as {
  readonly entries: readonly {
    readonly idx: number;
    readonly tag: string;
    readonly when: number;
  }[];
};
const entry = journal.entries.find((candidate) =>
  candidate.tag.endsWith("_premium_iap"),
);
const statements = (
  entry ? readFileSync(new URL(`${entry.tag}.sql`, directory), "utf8") : ""
)
  .split("--> statement-breakpoint")
  .map((statement) => statement.trim())
  .filter(Boolean);

describe("PREMIUM-IAP migration", () => {
  it("is 0132, ordered after every migration before it", () => {
    expect(entry).toMatchObject({ idx: 132, tag: "0132_premium_iap" });
    for (const earlier of journal.entries.filter(
      (candidate) => candidate.idx < entry!.idx,
    )) {
      expect(entry!.when, earlier.tag).toBeGreaterThan(earlier.when);
    }
  });

  it("only adds its own two tables", () => {
    expect(statements.length).toBeGreaterThan(0);
    for (const statement of statements) {
      expect(statement).toMatch(
        /^(CREATE TABLE "apple_(subscriptions|notifications)"|CREATE (UNIQUE )?INDEX "apple_(subscription|notification)_|ALTER TABLE "apple_subscriptions" ADD CONSTRAINT "apple_subscriptions_person_id_people_id_fk")/,
      );
    }
  });

  it("one row per App Store subscription and per notification", () => {
    const sql = statements.join("\n");
    expect(sql).toContain(
      'CREATE UNIQUE INDEX "apple_subscription_original_transaction_unique" ON "apple_subscriptions" USING btree ("original_transaction_id")',
    );
    expect(sql).toContain(
      'CREATE UNIQUE INDEX "apple_notification_id_unique" ON "apple_notifications" USING btree ("notification_id")',
    );
    expect(sql).toContain(`"environment" IN ('sandbox', 'production')`);
  });

  it("keeps no receipt, signed payload, price or storefront", () => {
    const sql = statements.join("\n").toLowerCase();
    for (const forbidden of [
      "receipt",
      "payload",
      "jws",
      "price_minor",
      "currency",
      "storefront",
      "email",
    ])
      expect(sql).not.toContain(forbidden);
  });
});
