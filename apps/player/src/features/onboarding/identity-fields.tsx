import { StyleSheet, View } from "react-native";
/**
 * About you on native: the typed date of birth (month, day, year) with the
 * number pad and iOS birthday autofill (`textContentType` birthdate month /
 * day / year), moving to the next field as each fills, never a calendar;
 * the one identity-check seam for pro claims; and a count-up for the
 * playing-history reveal.
 */
import { useReducedMotion, useTheme } from "@duna/ui/native";
import { useEffect, useRef, useState } from "react";
import type { TextInputInstance } from "react-native";
import { parseBirthDate, type BirthDateParts } from "./onboarding-model";
import { GlassField, Note } from "./parts";

export const EMPTY_BIRTH_DATE: BirthDateParts = {
  month: "",
  day: "",
  year: "",
};

export function BirthDateFields({
  value,
  onChange,
}: {
  readonly value: BirthDateParts;
  readonly onChange: (value: BirthDateParts) => void;
}) {
  const { tokens } = useTheme();
  const dayRef = useRef<TextInputInstance>(null);
  const yearRef = useRef<TextInputInstance>(null);
  const parsed = parseBirthDate(value);
  const set =
    (key: keyof BirthDateParts, max: number, next?: () => void) =>
    (text: string) => {
      const digits = text.replaceAll(/\D/g, "").slice(0, max);
      onChange({ ...value, [key]: digits });
      const full =
        digits.length === max ||
        (key === "month" && Number(digits) > 1) ||
        (key === "day" && Number(digits) > 3);
      if (full) next?.();
    };
  return (
    <View style={{ gap: tokens.space["2"] }}>
      <View style={[styles.row, { gap: tokens.space["2"] }]}>
        <GlassField
          autoComplete="birthdate-month"
          keyboardType="number-pad"
          label="Month"
          maxLength={2}
          onChangeText={set("month", 2, () => dayRef.current?.focus())}
          placeholder="MM"
          returnKeyType="next"
          style={styles.part}
          textContentType="birthdateMonth"
          value={value.month}
        />
        <GlassField
          autoComplete="birthdate-day"
          inputRef={dayRef}
          keyboardType="number-pad"
          label="Day"
          maxLength={2}
          onChangeText={set("day", 2, () => yearRef.current?.focus())}
          placeholder="DD"
          returnKeyType="next"
          style={styles.part}
          textContentType="birthdateDay"
          value={value.day}
        />
        <GlassField
          autoComplete="birthdate-year"
          inputRef={yearRef}
          keyboardType="number-pad"
          label="Year"
          maxLength={4}
          onChangeText={set("year", 4)}
          placeholder="YYYY"
          style={styles.year}
          textContentType="birthdateYear"
          value={value.year}
        />
      </View>
      {!parsed.ok && parsed.reason && value.year.length === 4 ? (
        <Note icon="alert" live tone="strong">
          {parsed.reason}
        </Note>
      ) : null}
    </View>
  );
}

/** Counts from 0 to `target` once; reduced motion shows the number still. */
export function useCountUp(target: number, durationMs = 900): number {
  const reduceMotion = useReducedMotion();
  const [value, setValue] = useState(reduceMotion ? target : 0);
  useEffect(() => {
    if (reduceMotion) {
      setValue(target);
      return;
    }
    let frame = 0;
    const start = Date.now();
    const tick = () => {
      const t = Math.min(1, (Date.now() - start) / durationMs);
      setValue(Math.round(target * (1 - (1 - t) ** 3)));
      if (t < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [target, durationMs, reduceMotion]);
  return value;
}

export type IdentityVerificationOutcome =
  | { readonly status: "verified" }
  | { readonly status: "skipped" | "failed" }
  | { readonly status: "unavailable"; readonly message: string };

/**
 * The identity check for a professional claim. A placeholder until the
 * identity-verification work (branch `codex/stripe-identity-pro-claims-…`,
 * the native Identity SDK) replaces this one function; until then the
 * claim goes to review marked unverified, which a Super Admin may still
 * approve.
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

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "flex-end" },
  part: { flex: 1 },
  year: { flex: 1.6 },
});
