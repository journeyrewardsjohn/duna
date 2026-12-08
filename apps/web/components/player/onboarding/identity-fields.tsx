"use client";

/**
 * "About you" pieces shared by the onboarding and the playing-history claim:
 *
 * - `BirthDateInput`: a typed date of birth in three fields (month, day,
 *   year) with the browser's birthday autofill (`bday-month`, `bday-day`,
 *   `bday-year`), a number keypad, auto-advance and plain validation. Never
 *   a calendar.
 * - `parseBirthDate`: the three fields to `YYYY-MM-DD`, or why not.
 * - `useCountUp`: a number that counts up once (still under reduced motion).
 * - `verifyProClaimIdentity`: the one seam the identity check plugs into.
 */
import { useEffect, useRef, useState } from "react";

export interface BirthDateParts {
  readonly month: string;
  readonly day: string;
  readonly year: string;
}

export const EMPTY_BIRTH_DATE: BirthDateParts = {
  month: "",
  day: "",
  year: "",
};

/** `YYYY-MM-DD` for a real past date, or the reason it is not one yet. */
export function parseBirthDate(
  parts: BirthDateParts,
  now = new Date(),
):
  | { readonly ok: true; readonly value: string }
  | {
      readonly ok: false;
      readonly reason: string | null;
    } {
  const { month, day, year } = parts;
  if (!month && !day && !year) return { ok: false, reason: null };
  if (year.length < 4 || !month || !day) {
    return { ok: false, reason: "Enter the month, day and four-digit year." };
  }
  const m = Number(month);
  const d = Number(day);
  const y = Number(year);
  const date = new Date(Date.UTC(y, m - 1, d));
  if (
    !Number.isInteger(m) ||
    !Number.isInteger(d) ||
    date.getUTCMonth() !== m - 1 ||
    date.getUTCDate() !== d
  ) {
    return { ok: false, reason: "That date doesn’t exist. Check the day." };
  }
  if (date > now || y < now.getUTCFullYear() - 110) {
    return { ok: false, reason: "Check the year." };
  }
  const pad = (value: number) => String(value).padStart(2, "0");
  return { ok: true, value: `${y}-${pad(m)}-${pad(d)}` };
}

/** "March 2, 1994" for a stored `YYYY-MM-DD`. */
export function formatBirthDate(value: string) {
  const [y, m, d] = value.split("-").map(Number);
  return new Date(Date.UTC(y!, m! - 1, d!)).toLocaleDateString("en-US", {
    month: "long",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });
}

export function BirthDateInput({
  value,
  onChange,
  labelId,
}: {
  readonly value: BirthDateParts;
  readonly onChange: (value: BirthDateParts) => void;
  readonly labelId: string;
}) {
  const dayRef = useRef<HTMLInputElement>(null);
  const yearRef = useRef<HTMLInputElement>(null);
  const parsed = parseBirthDate(value);
  const field = (
    key: keyof BirthDateParts,
    max: number,
    next?: React.RefObject<HTMLInputElement | null>,
  ) => ({
    value: value[key],
    inputMode: "numeric" as const,
    pattern: "[0-9]*",
    maxLength: max,
    onChange: (event: React.ChangeEvent<HTMLInputElement>) => {
      const digits = event.currentTarget.value
        .replaceAll(/\D/g, "")
        .slice(0, max);
      onChange({ ...value, [key]: digits });
      // Auto-advance once a field is full (or a month or day can't grow).
      const full =
        digits.length === max ||
        (key === "month" && Number(digits) > 1) ||
        (key === "day" && Number(digits) > 3);
      if (full && next?.current) next.current.focus();
    },
  });
  return (
    <div className="ro-dob">
      <div aria-labelledby={labelId} className="ro-dob__fields" role="group">
        <label className="ro-dob__field">
          <span>Month</span>
          <input
            {...field("month", 2, dayRef)}
            aria-invalid={!parsed.ok && parsed.reason ? true : undefined}
            autoComplete="bday-month"
            placeholder="MM"
          />
        </label>
        <label className="ro-dob__field">
          <span>Day</span>
          <input
            {...field("day", 2, yearRef)}
            aria-invalid={!parsed.ok && parsed.reason ? true : undefined}
            autoComplete="bday-day"
            placeholder="DD"
            ref={dayRef}
          />
        </label>
        <label className="ro-dob__field ro-dob__field--year">
          <span>Year</span>
          <input
            {...field("year", 4)}
            aria-invalid={!parsed.ok && parsed.reason ? true : undefined}
            autoComplete="bday-year"
            placeholder="YYYY"
            ref={yearRef}
          />
        </label>
      </div>
      {!parsed.ok && parsed.reason && value.year.length === 4 ? (
        <p className="ro-dob__error" role="alert">
          {parsed.reason}
        </p>
      ) : null}
    </div>
  );
}

/** Counts from 0 to `target` once; reduced motion shows the number still. */
export function useCountUp(target: number, durationMs = 900) {
  const [value, setValue] = useState(0);
  useEffect(() => {
    if (
      typeof window === "undefined" ||
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    ) {
      setValue(target);
      return;
    }
    let frame = 0;
    const start = performance.now();
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / durationMs);
      setValue(Math.round(target * (1 - (1 - t) ** 3)));
      if (t < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [target, durationMs]);
  return value;
}

export type IdentityVerificationOutcome =
  | { readonly status: "verified" }
  | { readonly status: "skipped" | "failed" }
  | { readonly status: "unavailable"; readonly message: string };

/**
 * The identity check for a professional claim. A placeholder until the
 * identity-verification work (branch `codex/stripe-identity-pro-claims-…`)
 * replaces this one function; until then the claim goes to review marked
 * unverified, which a Super Admin may still approve.
 */
export async function verifyProClaimIdentity(input: {
  readonly claimJobId: string;
}): Promise<IdentityVerificationOutcome> {
  void input.claimJobId;
  return {
    status: "unavailable",
    message:
      "ID checks aren’t switched on yet. Duna reviews your claim without one.",
  };
}
