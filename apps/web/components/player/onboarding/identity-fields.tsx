"use client";

/**
 * "About you" pieces shared by the onboarding and the playing-history claim:
 *
 * - `BirthDateInput`: a typed date of birth in three fields (month, day,
 *   year) with the browser's birthday autofill (`bday-month`, `bday-day`,
 *   `bday-year`), a number keypad, auto-advance and plain validation. Never
 *   a calendar.
 * - `parseBirthDate`: the three fields to `YYYY-MM-DD`, or why not.
 *
 * The identity check for a professional claim is `useProIdentityCheck`
 * (`../identity/use-pro-identity-check.ts`).
 */
import { Field, Icon, Input } from "@duna/ui/tideline";
import { useRef } from "react";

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
  const invalid =
    !parsed.ok && Boolean(parsed.reason) && value.year.length === 4;
  const field = (
    key: keyof BirthDateParts,
    max: number,
    next?: React.RefObject<HTMLInputElement | null>,
  ) => ({
    value: value[key],
    inputMode: "numeric" as const,
    pattern: "[0-9]*",
    maxLength: max,
    "aria-invalid": invalid || undefined,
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
        <Field label="Month">
          <Input
            {...field("month", 2, dayRef)}
            autoComplete="bday-month"
            placeholder="MM"
          />
        </Field>
        <Field label="Day">
          <Input
            {...field("day", 2, yearRef)}
            autoComplete="bday-day"
            placeholder="DD"
            ref={dayRef}
          />
        </Field>
        <Field label="Year">
          <Input
            {...field("year", 4)}
            autoComplete="bday-year"
            placeholder="YYYY"
            ref={yearRef}
          />
        </Field>
      </div>
      {invalid && !parsed.ok ? (
        <p className="ro-error" role="alert">
          <Icon name="alert" size="inline" /> {parsed.reason}
        </p>
      ) : null}
    </div>
  );
}
