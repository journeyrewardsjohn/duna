import { describe, expect, it } from "vitest";
import {
  deviceCountry,
  countryOfTyped,
  formatPhone,
  formatPhoneTyping,
  phoneCountries,
  phoneCountryFor,
  readPhone,
  splitPhone,
  toE164,
} from "./phone";

describe("reading a phone number", () => {
  it.each([
    ["310 555 0142", "US", "+13105550142"],
    ["(310) 555-0142", "US", "+13105550142"],
    ["1-310-555-0142", "US", "+13105550142"],
    ["+13105550142", "GB", "+13105550142"],
    ["020 7946 0958", "GB", "+442079460958"],
    ["0044 20 7946 0958", "US", "+442079460958"],
    ["11 98765-4321", "BR", "+5511987654321"],
    ["+44 7700 900123", "US", "+447700900123"],
    ["0412 345 678", "AU", "+61412345678"],
    // Italy keeps its leading zero.
    ["06 698 12345", "IT", "+390669812345"],
  ] as const)("reads %s in %s", (raw, country, e164) => {
    expect(toE164(raw, country)).toBe(e164);
  });

  it("never invents a country for a number that is not from the chosen one", () => {
    expect(readPhone("020 7946 0958", "US")).toMatchObject({ ok: false });
  });

  it.each([
    ["", "empty"],
    ["310 555", "short"],
    ["310 555 01", "short"],
    ["310 555 0142 99", "long"],
    ["call me", "empty"],
    ["310 555 0142 ext 4", "invalid"],
  ] as const)("says %s is %s", (raw, problem) => {
    expect(readPhone(raw, "US")).toEqual({ ok: false, problem });
  });
});

describe("editing", () => {
  it("shows a stored number the way its country writes it", () => {
    expect(splitPhone("+442079460958", "US")).toEqual({
      country: "GB",
      national: "020 7946 0958",
    });
    expect(splitPhone("+13105550142")).toEqual({
      country: "US",
      national: "(310) 555-0142",
    });
  });
  it("keeps text it cannot read, so nobody loses what was saved", () => {
    expect(splitPhone("ask at the desk", "US")).toEqual({
      country: "US",
      national: "ask at the desk",
    });
  });
  it("formats while typing", () => {
    expect(formatPhoneTyping("3105550142", "US")).toBe("(310) 555-0142");
    expect(formatPhoneTyping("", "US")).toBe("");
  });
  it("follows a typed country code", () => {
    expect(countryOfTyped("+44", "US")).toBe("GB");
    expect(countryOfTyped("+1", "CA")).toBe("CA");
    expect(countryOfTyped("+55 11", "US")).toBe("BR");
    expect(countryOfTyped("0044 20", "US")).toBe("GB");
    expect(countryOfTyped("310", "US")).toBeUndefined();
  });
});

describe("countries", () => {
  it("lists every one with a name and a code", () => {
    expect(phoneCountries.length).toBeGreaterThan(200);
    expect(
      phoneCountries.every((c) => c.name && /^\+\d+$/.test(c.callingCode)),
    ).toBe(true);
  });
  it("starts from the club's country", () => {
    expect(phoneCountryFor("br")).toBe("BR");
    expect(phoneCountryFor(undefined)).toBe("US");
    expect(phoneCountryFor("ZZ")).toBe("US");
  });
  it("reads local numbers at home and international ones abroad", () => {
    expect(formatPhone("+13105550142")).toBe("(310) 555-0142");
    expect(formatPhone("+442079460958")).toBe("+44 20 7946 0958");
  });
});

describe("deviceCountry", () => {
  it("reads the region of a locale, and falls back to the US", () => {
    expect(deviceCountry("en-GB")).toBe("GB");
    expect(deviceCountry("zh-Hant-TW")).toBe("TW");
    expect(deviceCountry("en")).toBe("US");
  });
});
