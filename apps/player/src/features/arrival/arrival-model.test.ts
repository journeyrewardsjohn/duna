import type { ArrivalCommitment, CheckInSelf } from "@duna/api";
import { describe, expect, it } from "vitest";
import {
  arrivalNotice,
  arrivalPrompts,
  commitmentKey,
  commitmentLine,
  locationReminderDue,
  locationStep,
  planRegions,
  sheetProgress,
  sheetStep,
  switchReach,
} from "./arrival-model";

const now = new Date("2026-12-10T16:30:00.000Z");
const id = (n: number) =>
  `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

function commitment(over: Partial<ArrivalCommitment> = {}): ArrivalCommitment {
  return {
    organizationId: id(1),
    organizationName: "Pier Club",
    personId: id(2),
    personName: "Sam",
    forJunior: false,
    target: { kind: "catalog-session", id: id(3) },
    label: "class",
    title: "Group training",
    startsAt: "2026-12-10T17:00:00.000Z",
    endsAt: "2026-12-10T18:00:00.000Z",
    opensAt: "2026-12-10T16:00:00.000Z",
    courtName: "Court 3",
    state: "ready",
    places: [
      {
        id: id(9),
        name: "Pier Courts",
        latitude: 32.7157,
        longitude: -117.1611,
      },
    ],
    radiusMeters: 150,
    arrivalCheckIn: true,
    tapCheckIn: false,
    shareEta: true,
    ...over,
  };
}

const asked = {};
const none = { whenInUse: "undetermined", always: "undetermined" } as const;
const whileUsing = { whenInUse: "granted", always: "undetermined" } as const;

describe("asking for location", () => {
  it("shows Duna's own screen before the system ever asks", () => {
    expect(
      locationStep({ permission: none, asked, wantsBackground: true }),
    ).toBe("intro");
    expect(
      locationStep({
        permission: none,
        asked,
        wantsBackground: true,
        continued: "intro",
      }),
    ).toBe("ask-when-in-use");
  });

  it("asks for Always later, on its own explained step, only for a background feature", () => {
    expect(
      locationStep({ permission: whileUsing, asked, wantsBackground: false }),
    ).toBe("done");
    expect(
      locationStep({ permission: whileUsing, asked, wantsBackground: true }),
    ).toBe("explain-always");
    expect(
      locationStep({
        permission: whileUsing,
        asked,
        wantsBackground: true,
        continued: "explain-always",
      }),
    ).toBe("ask-always");
    expect(
      locationStep({
        permission: { whenInUse: "granted", always: "granted" },
        asked,
        wantsBackground: true,
      }),
    ).toBe("done");
  });

  it("never asks again after a no: Settings for While Using, nothing for Always", () => {
    expect(
      locationStep({
        permission: { whenInUse: "denied", always: "denied" },
        asked,
        wantsBackground: true,
      }),
    ).toBe("settings");
    expect(
      locationStep({
        permission: { whenInUse: "granted", always: "denied" },
        asked,
        wantsBackground: true,
      }),
    ).toBe("done");
    expect(
      locationStep({
        permission: whileUsing,
        asked: { alwaysDeclined: true },
        wantsBackground: true,
      }),
    ).toBe("done");
  });

  it("reminds once at most, and only with something to check in to today", () => {
    const denied = { whenInUse: "denied", always: "denied" } as const;
    expect(
      locationReminderDue({
        permission: denied,
        asked,
        hasCommitmentToday: true,
      }),
    ).toBe(true);
    expect(
      locationReminderDue({
        permission: denied,
        asked,
        hasCommitmentToday: false,
      }),
    ).toBe(false);
    expect(
      locationReminderDue({
        permission: denied,
        asked: { remindedAt: "2026-12-01T00:00:00.000Z" },
        hasCommitmentToday: true,
      }),
    ).toBe(false);
    // Never asked and never declined: the intro has not been seen, no nag.
    expect(
      locationReminderDue({
        permission: none,
        asked,
        hasCommitmentToday: true,
      }),
    ).toBe(false);
    expect(
      locationReminderDue({
        permission: none,
        asked: { introAnswered: "not-now" },
        hasCommitmentToday: true,
      }),
    ).toBe(true);
    expect(
      locationReminderDue({
        permission: whileUsing,
        asked,
        hasCommitmentToday: true,
      }),
    ).toBe(false);
  });

  it("says what each switch can do with the permission the phone has", () => {
    const switches = {
      arrivalCheckIn: true,
      shareEta: true,
      nearbySuggestions: false,
    };
    expect(switchReach({ permission: whileUsing, switches })).toEqual({
      arrivalCheckIn: "open-only",
      shareEta: "open-only",
      nearbySuggestions: "off",
    });
    expect(
      switchReach({
        permission: { whenInUse: "denied", always: "denied" },
        switches,
      }).arrivalCheckIn,
    ).toBe("blocked");
    expect(
      switchReach({
        permission: { whenInUse: "granted", always: "granted" },
        switches,
      }).shareEta,
    ).toBe("full");
  });
});

describe("the places to watch for", () => {
  it("registers one region per place, soonest first, at most eight, never under 100 m", () => {
    const many = Array.from({ length: 12 }, (_, index) =>
      commitment({
        target: { kind: "catalog-session", id: id(100 + index) },
        startsAt: new Date(
          now.getTime() + (12 - index) * 600_000,
        ).toISOString(),
        radiusMeters: 50,
        places: [
          {
            id: id(200 + index),
            name: "Place",
            latitude: 32 + index / 100,
            longitude: -117,
          },
        ],
      }),
    );
    const regions = planRegions(many, now);
    expect(regions).toHaveLength(8);
    expect(regions[0]!.identifier).toBe(`duna-arrival:${id(211)}`);
    expect(regions.every((region) => region.radius === 100)).toBe(true);
    // Two things at one place: one region.
    expect(
      planRegions(
        [commitment(), commitment({ target: { kind: "match", id: id(4) } })],
        now,
      ),
    ).toHaveLength(1);
  });

  it("drops what is checked in, over, or has neither feature on", () => {
    expect(planRegions([commitment({ state: "checked-in" })], now)).toEqual([]);
    expect(
      planRegions([commitment({ endsAt: "2026-12-10T16:00:00.000Z" })], now),
    ).toEqual([]);
    expect(
      planRegions(
        [commitment({ arrivalCheckIn: false, shareEta: false })],
        now,
      ),
    ).toEqual([]);
    expect(planRegions([commitment({ places: [] })], now)).toEqual([]);
  });
});

describe("the arrival prompt", () => {
  const at = (minutes: number) => new Date(now.getTime() + minutes * 60_000);
  const prompts = (
    list: ArrivalCommitment[],
    when = now,
    prompted: string[] = [],
  ) =>
    arrivalPrompts({ commitments: list, placeId: id(9), now: when, prompted });

  it("offers a check-in inside the window, at that place, once", () => {
    const one = commitment();
    expect(prompts([one])).toEqual([one]);
    expect(prompts([one], at(-45))).toEqual([]);
    expect(prompts([one], at(95))).toEqual([]);
    expect(prompts([one], now, [commitmentKey(one)])).toEqual([]);
    expect(
      arrivalPrompts({
        commitments: [one],
        placeId: id(8),
        now,
        prompted: [],
      }),
    ).toEqual([]);
  });

  it("does not offer when arrival check-in is off or it is already done", () => {
    expect(prompts([commitment({ arrivalCheckIn: false })])).toEqual([]);
    expect(prompts([commitment({ state: "checked-in" })])).toEqual([]);
    // Something in the way (a payment) is still offered: the sheet walks it.
    expect(prompts([commitment({ state: "blocked" })])).toHaveLength(1);
  });

  it("names the session, the time and the court, and a junior by name", () => {
    expect(commitmentLine(commitment())).toMatch(
      /^Group training · \d{1,2}:00\s?[AP]M · Court 3$/,
    );
    expect(arrivalNotice(commitment()).title).toBe(
      "It looks like you've arrived",
    );
    const junior = arrivalNotice(
      commitment({ forJunior: true, personName: "Mia L." }),
    );
    expect(junior.title).toBe("It looks like Mia L. has arrived");
    expect(junior.body).toContain("for their class");
  });
});

describe("the check-in sheet", () => {
  const result = (over: Partial<CheckInSelf>): CheckInSelf => ({
    status: "refused",
    matches: [],
    todo: [],
    ...over,
  });
  const pay = {
    code: "PAYMENT_OWED",
    message: "Pay",
    amountMinor: 2000,
    currency: "USD",
  } as const;
  const sign = {
    code: "WAIVER_NEEDED",
    message: "Sign",
    url: "https://duna.coach/waivers/complete",
  } as const;

  it("walks payment, then the waiver, then the check-in", () => {
    // Whatever order the list arrives in, payment is first.
    expect(sheetStep(result({ todo: [sign, pay] }))).toEqual({
      kind: "pay",
      todo: pay,
    });
    expect(sheetStep(result({ todo: [sign] }))).toEqual({
      kind: "sign",
      todo: sign,
    });
    expect(sheetStep(result({ status: "checked-in" }))).toEqual({
      kind: "done",
      already: false,
    });
    expect(sheetStep(result({ status: "already-checked-in" }))).toEqual({
      kind: "done",
      already: true,
    });
    expect(sheetStep(result({ status: "choose" })).kind).toBe("choose");
  });

  it("says where to go when the phone cannot do it", () => {
    const step = (code: string) =>
      sheetStep(result({ todo: [{ code, message: "…" } as never] })).kind;
    expect(step("SELF_CHECK_IN_OFF")).toBe("desk");
    expect(step("ASK_THE_DESK")).toBe("desk");
    expect(step("MEMBERSHIP_LAPSED")).toBe("desk");
    expect(step("NOT_AT_THE_PLACE")).toBe("not-here");
    expect(step("LOCATION_NOT_FRESH")).toBe("not-here");
    expect(step("TOO_EARLY")).toBe("wait");
    expect(step("TOO_LATE")).toBe("closed");
    expect(sheetStep(result({})).kind).toBe("closed");
  });

  it("shows a ladder only when something was in the way, and keeps it as steps finish", () => {
    expect(sheetProgress({ step: { kind: "offer" }, seen: [] })).toEqual([]);
    expect(
      sheetProgress({
        step: { kind: "pay", todo: pay },
        seen: ["pay", "sign"],
      }),
    ).toEqual([
      { label: "Pay", state: "now" },
      { label: "Sign", state: "next" },
      { label: "Check in", state: "next" },
    ]);
    expect(
      sheetProgress({
        step: { kind: "sign", todo: sign },
        seen: ["pay", "sign"],
      }),
    ).toEqual([
      { label: "Pay", state: "done" },
      { label: "Sign", state: "now" },
      { label: "Check in", state: "next" },
    ]);
    expect(
      sheetProgress({
        step: { kind: "done", already: false },
        seen: ["pay"],
      }),
    ).toEqual([
      { label: "Pay", state: "done" },
      { label: "Check in", state: "done" },
    ]);
  });
});
