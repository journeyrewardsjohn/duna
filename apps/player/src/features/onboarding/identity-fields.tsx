/**
 * About you on native: the typed date of birth (month, day, year) with the
 * number pad and iOS birthday autofill (`textContentType` birthdate month /
 * day / year), moving to the next field as each fills, never a calendar.
 */
import { StyleSheet, View } from "react-native";
import { useTheme } from "@duna/ui/native";
import { useRef } from "react";
import type { TextInputInstance } from "react-native";
import { parseBirthDate, type BirthDateParts } from "./onboarding-model";
import { Field, Note } from "./parts";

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
        <Field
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
        <Field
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
        <Field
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

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "flex-end" },
  part: { flex: 1 },
  year: { flex: 1.6 },
});
