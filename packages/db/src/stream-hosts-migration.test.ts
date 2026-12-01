import { defaultStreamHostRules } from "@duna/core";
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
  candidate.tag.endsWith("_stream_allowed_hosts"),
);
const migration = entry
  ? readFileSync(new URL(`${entry.tag}.sql`, directory), "utf8")
  : "";
const statements = migration
  .split("--> statement-breakpoint")
  .map((statement) => statement.replace(/^\s*--.*$/gm, "").trim())
  .filter(Boolean);

describe("STREAM-ALLOW migration: allowed stream hosts", () => {
  it("is ordered after every migration before it", () => {
    expect(entry).toBeDefined();
    for (const earlier of journal.entries.filter(
      (candidate) => candidate.idx < entry!.idx,
    )) {
      expect(entry!.when, earlier.tag).toBeGreaterThan(earlier.when);
    }
  });

  it("only adds one table, its constraints and its seed", () => {
    for (const statement of statements) {
      expect(statement).toMatch(
        /^(CREATE TABLE "stream_allowed_hosts"|CREATE (UNIQUE )?INDEX "stream_allowed_hosts_|ALTER TABLE "stream_allowed_hosts" ADD CONSTRAINT|INSERT INTO "stream_allowed_hosts")/,
      );
      expect(statement).not.toMatch(
        /\bDROP\b|ALTER COLUMN|RENAME|^DELETE|^UPDATE/,
      );
    }
  });

  it("keeps one live row per host pattern and refuses mixed-case hosts", () => {
    expect(migration).toContain(
      'CREATE UNIQUE INDEX "stream_allowed_hosts_live_pattern_unique" ON "stream_allowed_hosts" USING btree ("host_pattern") WHERE "stream_allowed_hosts"."removed_at" IS NULL',
    );
    expect(migration).toContain(
      '"host_pattern" = lower("stream_allowed_hosts"."host_pattern")',
    );
    expect(migration).toContain("\"play_mode\" IN ('embed', 'open-outside')");
  });

  it("seeds exactly the owner's services and hosts, as the helper knows them", () => {
    const seeded = [
      ...migration.matchAll(
        /^\t\('([^']+)', '([^']+)', '([^']+)', (?:'([^']+)'|NULL)\)[,]?$/gm,
      ),
    ].map(([, hostPattern, service, mode, embedTemplate]) => ({
      hostPattern,
      service,
      mode,
      embedTemplate: embedTemplate ?? null,
    }));
    expect(seeded).toEqual(defaultStreamHostRules.map((rule) => ({ ...rule })));
    expect([...new Set(seeded.map((row) => row.service))]).toEqual([
      "YouTube",
      "Cloudflare Stream",
      "Vimeo",
      "Volleyball World",
      "AVP",
    ]);
  });
});
