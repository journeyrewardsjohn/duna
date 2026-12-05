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
  candidate.tag.endsWith("_moments"),
);
const migration = entry
  ? readFileSync(new URL(`${entry.tag}.sql`, directory), "utf8")
  : "";
const statements = migration
  .split("--> statement-breakpoint")
  .map((statement) => statement.replace(/^\s*--.*$/gm, "").trim())
  .filter(Boolean);

describe("MOMENTS migration: the once-only ledger and share links", () => {
  it("is ordered after every migration before it", () => {
    expect(entry).toBeDefined();
    for (const earlier of journal.entries.filter(
      (candidate) => candidate.idx < entry!.idx,
    )) {
      expect(entry!.when, earlier.tag).toBeGreaterThan(earlier.when);
    }
  });

  it("only adds its own two tables, their constraints and indexes", () => {
    expect(statements.length).toBeGreaterThan(0);
    for (const statement of statements) {
      expect(statement).toMatch(
        /^(CREATE TABLE "(moment_views|outcome_shares)"|CREATE (UNIQUE )?INDEX "(moment_views|outcome_shares)_|ALTER TABLE "(moment_views|outcome_shares)" ADD CONSTRAINT)/,
      );
      expect(statement).not.toMatch(
        /\bDROP\b|ALTER COLUMN|RENAME|^DELETE|^UPDATE/,
      );
    }
  });

  it("lets a person see a moment once: one row per person per key", () => {
    expect(migration).toContain(
      'CREATE UNIQUE INDEX "moment_views_person_key_unique" ON "moment_views" USING btree ("person_id","moment_key")',
    );
    expect(migration).toContain("IN ('player', 'pro', 'hq', 'web')");
  });

  it("keeps share tokens unique and long enough to be unguessable", () => {
    expect(migration).toContain(
      'CREATE UNIQUE INDEX "outcome_shares_token_unique"',
    );
    // 22 base64url characters carry 132 bits.
    expect(migration).toContain("'^[A-Za-z0-9_-]{22,64}$'");
  });

  it("allows one active link per owner per moment and keeps revoked ones", () => {
    expect(migration).toMatch(
      /CREATE UNIQUE INDEX "outcome_shares_owner_key_active_unique".*WHERE "outcome_shares"\."revoked_at" IS NULL/,
    );
    expect(migration).toContain('"revoked_at" timestamp with time zone');
    expect(migration).toContain('"revoked_by_person_id" uuid');
  });

  it("stores no money and no health columns", () => {
    expect(migration).not.toMatch(/_minor|amount|price|currency|health/i);
  });
});
