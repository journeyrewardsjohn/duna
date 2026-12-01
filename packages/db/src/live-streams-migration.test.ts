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
  candidate.tag.endsWith("_live_streams"),
);
const statements = (
  entry ? readFileSync(new URL(`${entry.tag}.sql`, directory), "utf8") : ""
)
  .split("--> statement-breakpoint")
  .map((statement) => statement.replace(/^\s*--.*$/gm, "").trim())
  .filter(Boolean);

describe("STREAMS migration", () => {
  it("is 0130, ordered after every migration before it", () => {
    expect(entry).toMatchObject({ idx: 130, tag: "0130_live_streams" });
    for (const earlier of journal.entries.filter(
      (candidate) => candidate.idx < entry!.idx,
    )) {
      expect(entry!.when, earlier.tag).toBeGreaterThan(earlier.when);
    }
  });

  it("only adds: three tables of its own and one defaulted column on the event", () => {
    for (const statement of statements) {
      expect(statement).toMatch(
        /^(CREATE TABLE "live_(match_streams|stream_reports|stream_join_tokens)"|CREATE (UNIQUE )?INDEX "live_(match_stream|stream_report|stream_join_token)_|ALTER TABLE "live_(match_streams|stream_reports|stream_join_tokens|event_state)" ADD )/,
      );
      expect(statement).not.toMatch(
        /DROP (TABLE|COLUMN|CONSTRAINT)|^(DELETE|UPDATE) /,
      );
    }
    const added = statements.filter((statement) =>
      /^ALTER TABLE "live_event_state" ADD COLUMN/.test(statement),
    );
    expect(added).toEqual([
      `ALTER TABLE "live_event_state" ADD COLUMN "community_streams" varchar(12) DEFAULT 'on' NOT NULL;`,
    ]);
  });

  it("stores no stream content and nothing about the players", () => {
    const table = statements.find((statement) =>
      statement.startsWith('CREATE TABLE "live_match_streams"'),
    )!;
    for (const forbidden of [
      "thumbnail",
      "title",
      "embed",
      "team",
      "player",
      "minor",
      "birth",
    ])
      expect(table).not.toContain(forbidden);
    // A second-camera code is stored as a hash only.
    const tokens = statements.find((statement) =>
      statement.startsWith('CREATE TABLE "live_stream_join_tokens"'),
    )!;
    expect(tokens).toContain('"token_hash"');
    expect(tokens).not.toMatch(/"token" /);
  });
});
