import { describe, expect, it } from "vitest";
import {
  claimNeedsIdentityVerification,
  compareVerifiedIdentity,
  isMinorOn,
  type ClaimIdentitySignals,
} from "./rule";

const amateur: ClaimIdentitySignals = {
  subjectIsMinor: false,
  isProfessional: false,
  proSourceLinked: false,
  mainDrawResults: 0,
  dunaRating: 4.2,
};

describe("claimNeedsIdentityVerification", () => {
  it("asks for a check on pro-tour history of any kind", () => {
    for (const history of [
      { isProfessional: true },
      { proSourceLinked: true },
      { mainDrawResults: 1 },
    ]) {
      expect(
        claimNeedsIdentityVerification({ ...amateur, ...history }),
      ).toEqual({ required: true, reasons: ["pro-history"] });
    }
  });

  it("asks for a check at a Duna Rating of 6.0 or higher, not below", () => {
    expect(
      claimNeedsIdentityVerification({ ...amateur, dunaRating: 6 }),
    ).toEqual({ required: true, reasons: ["duna-rating"] });
    expect(
      claimNeedsIdentityVerification({ ...amateur, dunaRating: 5.99 }).required,
    ).toBe(false);
    expect(
      claimNeedsIdentityVerification({ ...amateur, dunaRating: null }).required,
    ).toBe(false);
  });

  it("never verifies a minor, however professional the profile", () => {
    expect(
      claimNeedsIdentityVerification({
        subjectIsMinor: true,
        isProfessional: true,
        proSourceLinked: true,
        mainDrawResults: 4,
        dunaRating: 7.1,
      }),
    ).toEqual({ required: false, reasons: [] });
  });

  it("knows a minor by birth date on the day", () => {
    const today = new Date("2026-12-07T12:00:00Z");
    expect(isMinorOn("2008-12-08", today)).toBe(true);
    expect(isMinorOn("2008-12-07", today)).toBe(false);
    expect(isMinorOn(null, today)).toBe(false);
  });
});

describe("compareVerifiedIdentity", () => {
  const profile = {
    legalGivenName: "Kerri",
    legalFamilyName: "Walsh",
    birthDate: "1978-08-15",
  };

  it("matches on the profile's legal name and birth date", () => {
    expect(
      compareVerifiedIdentity({
        verified: {
          givenName: "KERRI ANN",
          familyName: "Walsh",
          birthDate: "1978-08-15",
        },
        profile,
        claimedRecordBirthDates: ["1978-08-15"],
      }),
    ).toEqual({ matched: true, reasons: [], fill: {} });
  });

  it("flags each difference with its reason", () => {
    const result = compareVerifiedIdentity({
      verified: {
        givenName: "Kim",
        familyName: "Walsh",
        birthDate: "1980-01-01",
      },
      profile,
      claimedRecordBirthDates: ["1978-08-15"],
    });
    expect(result.matched).toBe(false);
    expect(result.reasons).toEqual([
      "name-differs-from-profile",
      "birth-date-differs-from-profile",
      "birth-date-differs-from-claimed-record",
    ]);
  });

  it("fills only the empty profile fields and never flags them", () => {
    const result = compareVerifiedIdentity({
      verified: {
        givenName: "Kerri",
        familyName: "Walsh",
        birthDate: "1978-08-15",
      },
      profile: {
        legalGivenName: null,
        legalFamilyName: "Walsh",
        birthDate: null,
      },
      claimedRecordBirthDates: [],
    });
    expect(result).toEqual({
      matched: true,
      reasons: [],
      fill: { legalGivenName: "Kerri", birthDate: "1978-08-15" },
    });
  });

  it("is a mismatch when Stripe returns no complete details", () => {
    expect(
      compareVerifiedIdentity({
        verified: { givenName: "Kerri", familyName: null, birthDate: null },
        profile,
        claimedRecordBirthDates: [],
      }).reasons,
    ).toEqual(["verified-details-missing"]);
  });
});
