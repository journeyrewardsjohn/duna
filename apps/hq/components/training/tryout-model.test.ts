import { trainingTeamsDemo } from "@duna/core/demo/training-teams";
import { describe, expect, it } from "vitest";
import {
  attendeeTermsWords,
  bornWords,
  cancelWords,
  readTerms,
  termsForm,
  termsLine,
  wallParts,
} from "./tryout-model";
import type { Attendee, Tryout } from "./teams-model";

const base = trainingTeamsDemo.tryout as unknown as Tryout;
const tryout = (over: Partial<Tryout> = {}): Tryout => ({
  ...base,
  feeMinor: 4500,
  currency: "USD",
  programs: [],
  ...over,
});

describe("a tryout's terms", () => {
  it("reads the form into what the API takes", () => {
    const form = {
      ...termsForm(),
      fee: "45.50",
      capacity: "24",
      bornFrom: "2010-09-01",
    };
    expect(readTerms(form)).toEqual({
      ok: true,
      input: {
        feeMinor: 4550,
        capacity: 24,
        bornFrom: "2010-09-01",
        bornTo: null,
        waiverDocumentId: null,
        programIds: [],
      },
    });
    // Empty means free, with no limit.
    expect(readTerms(termsForm())).toMatchObject({
      ok: true,
      input: { feeMinor: 0, capacity: null },
    });
  });

  it("refuses what cannot be a fee, a number of places or a birth range", () => {
    for (const form of [
      { ...termsForm(), fee: "abc" },
      { ...termsForm(), fee: "-1" },
      { ...termsForm(), capacity: "0" },
      { ...termsForm(), capacity: "2.5" },
      { ...termsForm(), bornFrom: "2012-01-01", bornTo: "2010-01-01" },
    ]) {
      expect(readTerms(form).ok).toBe(false);
    }
  });

  it("keeps a saved tryout's terms when the form opens again", () => {
    const saved = readTerms(termsForm(tryout({ capacity: 30 })));
    expect(saved).toMatchObject({
      ok: true,
      input: { feeMinor: 4500, capacity: 30 },
    });
  });

  it("says them in one line, and nothing for a free and open tryout", () => {
    const range = { bornFrom: "2010-09-01", bornTo: "2012-08-31" };
    expect(bornWords(range)).toBe("Born Sep 1, 2010 – Aug 31, 2012");
    expect(termsLine(tryout(range))).toContain("$45.00 to register · Born");
    expect(
      termsLine(tryout({ feeMinor: 0, waiver: undefined })),
    ).toBeUndefined();
  });

  it("says who paid, who was refunded and what they hope for", () => {
    const attendee = {
      interest: { programId: "p", title: "U16 Gold" },
      payment: { state: "refunded", amountMinor: 4500, currency: "USD" },
    } as unknown as Attendee;
    expect(attendeeTermsWords(attendee)).toEqual([
      "Hopes for U16 Gold",
      "Refunded $45.00",
    ]);
  });

  it("warns about fees and people still paying before cancelling", () => {
    const words = cancelWords(
      tryout({ counts: { ...base.counts, signedUp: 3, paying: 1 } }),
    );
    expect(words).toContain("3 people who signed up");
    expect(words).toContain("refund them in Money");
    expect(words).toContain("1 person is paying right now");
  });

  it("shows an instant in the program's zone", () => {
    expect(
      wallParts("2027-01-09T04:00:00.000Z", "America/Los_Angeles"),
    ).toEqual({ date: "2027-01-08", time: "20:00" });
  });
});
