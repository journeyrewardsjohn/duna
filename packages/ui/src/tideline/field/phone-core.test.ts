import { phoneCountries } from "@duna/core/phone";
import { describe, expect, it } from "vitest";
import {
  arrivedWhole,
  countryRank,
  draftFrom,
  land,
  problemOf,
  settle,
  typeInto,
  valueOf,
  withCountry,
} from "./phone-core";
import { flagCell } from "./phone-flags";

const end = { atEnd: true, deleting: false };

describe("PhoneInput", () => {
  it("stores E.164 once the number is whole, and never before", () => {
    const part = typeInto({ country: "US", text: "" }, "310555", end);
    expect(valueOf(part)).toMatch(/^\+1 /);
    expect(problemOf(part)).toMatch(/too short for United States/);
    const whole = typeInto(part, "3105550142", end);
    expect(whole.text).toBe("(310) 555-0142");
    expect(valueOf(whole)).toBe("+13105550142");
    expect(problemOf(whole)).toBe("");
  });

  it("is empty when nothing is typed, whatever the country", () => {
    expect(valueOf({ country: "BR", text: "" })).toBe("");
    expect(problemOf({ country: "BR", text: "" })).toBe("");
  });

  it("moves to the country of a pasted international number", () => {
    const pasted = typeInto(
      { country: "US", text: "" },
      "+44 20 7946 0958",
      end,
    );
    expect(pasted.country).toBe("GB");
    expect(settle(pasted)).toEqual({ country: "GB", text: "020 7946 0958" });
    expect(valueOf(pasted)).toBe("+442079460958");
  });

  it("leaves the text alone under a Backspace or a caret in the middle", () => {
    const draft = { country: "US", text: "(310) 555-0142" } as const;
    expect(
      typeInto(draft, "(310 555-0142", { atEnd: false, deleting: true }).text,
    ).toBe("(310 555-0142");
  });

  it("keeps the digits when the country changes", () => {
    const next = withCountry({ country: "US", text: "20 7946 0958" }, "GB");
    expect(next.country).toBe("GB");
    expect(valueOf(next)).toBe("+442079460958");
  });

  it("round-trips a stored number", () => {
    expect(valueOf(draftFrom("+5511987654321", "US"))).toBe("+5511987654321");
  });

  it("reads back a half-written number it stored itself", () => {
    const stored = valueOf({ country: "GB", text: "020 79" });
    expect(valueOf(draftFrom(stored, "US"))).toContain("+44");
  });
});

describe("autofill", () => {
  const empty = { country: "US", text: "" } as const;

  it("moves the code to the country, in every form browsers send", () => {
    for (const text of [
      "+13105550142",
      "13105550142",
      "3105550142",
      "+1 310-555-0142",
      "0013105550142",
    ]) {
      expect(land(empty, text)).toEqual({
        country: "US",
        text: "(310) 555-0142",
      });
    }
    for (const text of ["+442079460958", "00442079460958"]) {
      expect(land(empty, text)).toEqual({
        country: "GB",
        text: "020 7946 0958",
      });
    }
  });

  it("keeps the digits of a number that is not whole", () => {
    const part = land(empty, "310555");
    expect(part.text.replace(/\D/g, "")).toBe("310555");
    expect(problemOf(part)).not.toBe("");
  });

  it("tells a filled number from a typed one", () => {
    expect(arrivedWhole("", "+13105550142", undefined)).toBe(true);
    expect(arrivedWhole("", "+13105550142", "insertReplacementText")).toBe(
      true,
    );
    expect(arrivedWhole("", "3105550142", "insertText")).toBe(true);
    expect(arrivedWhole("(310", "(310)5", "insertFromPaste")).toBe(true);
    expect(arrivedWhole("(310", "(3105", "insertText")).toBe(false);
    expect(arrivedWhole("(310) 555", "", "deleteContentBackward")).toBe(false);
  });
});

describe("flags", () => {
  it("has a drawing for every country in the list", () => {
    expect(
      phoneCountries.filter(({ code }) => !flagCell(code)).map((c) => c.code),
    ).toEqual([]);
  });
});

describe("the country search", () => {
  const search = (query: string) =>
    phoneCountries
      .map((country) => ({
        name: country.name,
        rank: countryRank({ ...country, value: country.code }, query),
      }))
      .filter((country) => country.rank > 0)
      .sort((a, b) => b.rank - a.rank)
      .map((country) => country.name);

  it("finds a calling code by its own digits, main country first", () => {
    expect(search("44")[0]).toBe("United Kingdom");
    expect(search("+1")[0]).toBe("United States");
    expect(search("44")).not.toContain("Angola");
  });

  it("finds a name by its start, a later word, without accents, or its code", () => {
    expect(search("king")).toContain("United Kingdom");
    expect(search("us")).toContain("United States");
    expect(search("cote")[0]).toMatch(/^C[oô]te/);
  });

  it("shows everything before anything is typed", () => {
    expect(search("")).toHaveLength(phoneCountries.length);
  });
});
