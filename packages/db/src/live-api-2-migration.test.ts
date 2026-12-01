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
  candidate.tag.endsWith("_live_api_2"),
);
const migration = entry
  ? readFileSync(new URL(`${entry.tag}.sql`, directory), "utf8")
  : "";
const statements = migration
  .split("--> statement-breakpoint")
  .map((statement) => statement.replace(/^\s*--.*$/gm, "").trim())
  .filter(Boolean);

describe("LIVE-API-2 migration", () => {
  it("is 0129, ordered after every migration before it", () => {
    expect(entry).toMatchObject({ idx: 129, tag: "0129_live_api_2" });
    for (const earlier of journal.entries.filter(
      (candidate) => candidate.idx < entry!.idx,
    )) {
      expect(entry!.when, earlier.tag).toBeGreaterThan(earlier.when);
    }
  });

  it("touches only Duna Live's own tables, and drops no table and no column", () => {
    expect(statements.length).toBeGreaterThan(20);
    for (const statement of statements) {
      expect(statement).toMatch(
        /^(CREATE TABLE "live_|CREATE (UNIQUE )?INDEX "live_|ALTER TABLE "live_)/,
      );
      expect(statement).not.toMatch(/DROP (TABLE|COLUMN)/);
    }
    // Everything it adds to a table that already holds rows has a default
    // or is nullable, so the rows a tournament day already wrote stay valid.
    const added = statements.filter((statement) =>
      /^ALTER TABLE "live_event_state" ADD COLUMN/.test(statement),
    );
    expect(added).toHaveLength(6);
    for (const statement of added) {
      expect(
        /DEFAULT/.test(statement) || !/NOT NULL/.test(statement),
        statement,
      ).toBe(true);
    }
  });

  it("widens the two checks it replaces: every value allowed before still is", () => {
    const check = (name: string) =>
      statements.find(
        (statement) =>
          statement.includes(`ADD CONSTRAINT "${name}"`) &&
          statement.includes("CHECK"),
      ) ?? "";
    for (const kind of ["score", "forfeit", "scorer", "void"])
      expect(check("live_match_result_kind_valid")).toContain(`'${kind}'`);
    for (const trigger of [
      "event-live",
      "up-soon",
      "court-changed",
      "time-changed",
      "called-to-court",
      "result-next",
      "result-corrected",
      "final-placing",
      "scorekeeper-displaced",
    ])
      expect(check("live_notification_trigger_valid")).toContain(
        `'${trigger}'`,
      );
    // Only a result set aside for a replay has no winner.
    expect(check("live_match_result_winner_present")).toContain(
      `"kind" = 'void' OR`,
    );
  });
});
