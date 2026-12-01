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
  candidate.tag.endsWith("_duna_connect"),
);
const migration = entry
  ? readFileSync(new URL(`${entry.tag}.sql`, directory), "utf8")
  : "";
const statements = migration
  .split("--> statement-breakpoint")
  .map((statement) => statement.replace(/^\s*--.*$/gm, "").trim())
  .filter(Boolean);

describe("CONNECT migration: Sign in with Duna for club websites", () => {
  it("is ordered after every migration before it", () => {
    expect(entry).toBeDefined();
    for (const earlier of journal.entries.filter(
      (candidate) => candidate.idx < entry!.idx,
    )) {
      expect(entry!.when, earlier.tag).toBeGreaterThan(earlier.when);
    }
  });

  it("only adds its own tables, constraints and indexes", () => {
    for (const statement of statements) {
      expect(statement).toMatch(
        /^(CREATE TABLE "connect_|CREATE (UNIQUE )?INDEX "connect_|ALTER TABLE "connect_[a-z_]+" ADD CONSTRAINT)/,
      );
      expect(statement).not.toMatch(
        /\bDROP\b|ALTER COLUMN|RENAME|^DELETE|^UPDATE/,
      );
    }
  });

  it("stores only hashes of codes and refresh tokens, each unique", () => {
    expect(migration).toContain('"code_hash" varchar(64) NOT NULL');
    expect(migration).toContain('"token_hash" varchar(64) NOT NULL');
    expect(migration).not.toMatch(/"code" |"refresh_token" |"access_token" /);
    expect(migration).toContain(
      'CREATE UNIQUE INDEX "connect_authorization_codes_hash_unique"',
    );
    expect(migration).toContain(
      'CREATE UNIQUE INDEX "connect_refresh_tokens_hash_unique"',
    );
  });

  it("keeps origins lower case and https, except local development", () => {
    expect(migration).toContain(
      '"connect_site_origins"."origin" = lower("connect_site_origins"."origin")',
    );
    expect(migration).toContain("LIKE 'https://%'");
    expect(migration).toContain("LIKE 'http://localhost:%'");
    expect(migration).toContain("LIKE 'http://127.0.0.1:%'");
  });
});
