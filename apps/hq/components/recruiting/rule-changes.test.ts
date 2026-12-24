import { STARTING_RULEBOOKS } from "@duna/core/recruiting";
import { describe, expect, it } from "vitest";
import { openingWords, ruleChanges } from "./rule-changes";

const book = STARTING_RULEBOOKS[0]!;

describe("what a rule proposal changes", () => {
  it("says nothing when nothing differs", () => {
    expect(ruleChanges(book, structuredClone(book))).toEqual([]);
  });

  it("names a moved date, a dropped period and a changed note", () => {
    const rule = book.rules.find((item) => item.opens.kind === "from")!;
    const changes = ruleChanges(book, {
      ...book,
      rules: book.rules.map((item) =>
        item === rule
          ? {
              ...item,
              opens: { kind: "from", month: 9, day: 1, yearsBefore: 1 },
              note: "New",
            }
          : item,
      ),
      periods: book.periods.slice(1),
      notes: [...book.notes, "Read this"],
    });
    expect(changes).toHaveLength(4);
    expect(changes.map((change) => change.after)).toEqual(
      expect.arrayContaining([
        "September 1, 1 year before the graduation year",
        "New",
        "Read this",
        undefined,
      ]),
    );
  });

  it("shows a first rulebook as all new", () => {
    expect(ruleChanges(undefined, book).every((change) => !change.before)).toBe(
      true,
    );
  });

  it("puts openings in words", () => {
    expect(openingWords({ kind: "any-time" })).toBe("Any time");
    expect(openingWords(undefined)).toBe("Not known");
  });
});
