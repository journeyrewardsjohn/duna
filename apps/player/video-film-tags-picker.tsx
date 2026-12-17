/**
 * "Who's playing?" for film of a match that is not on Duna: a parent or a
 * scout tags Duna players and guests on two sides, with an optional team
 * or club name. The film stays private until a tagged player says yes
 * (or the uploader is in it, is a player's guardian, or has Premium).
 */
import type { PersonSummary } from "@duna/core";
import { Text as TideText, useHaptics, useTheme } from "@duna/ui/native";
import type { NativeColors, NativeTokens } from "@duna/ui/native";
import { useMemo, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { DunaIcon } from "./duna-icon";
import { PlayerPickerModal, type MobileSocialPalette } from "./player-social";
import { DunaTextInput } from "./src/features/score/duna-text";
import {
  addFilmGuest,
  emptyFilmTags,
  filmSideCount,
  filmSideLimit,
  removeFilmGuest,
  setFilmLabel,
  setFilmPeople,
  type FilmSide,
  type FilmTagsDraft,
} from "./video-film-tags-draft";

export function FilmTagsPicker({
  onChange,
  pickerPalette,
  value = emptyFilmTags,
}: {
  readonly onChange: (value: FilmTagsDraft) => void;
  readonly pickerPalette: MobileSocialPalette;
  readonly value?: FilmTagsDraft;
}) {
  const { colors, tokens } = useTheme();
  const haptics = useHaptics();
  const styles = useMemo(() => createStyles(colors, tokens), [colors, tokens]);
  const [pickerSide, setPickerSide] = useState<FilmSide>();
  const [guestDrafts, setGuestDrafts] = useState<Record<FilmSide, string>>({
    A: "",
    B: "",
  });
  const pickingFor = value.find((side) => side.side === pickerSide);

  const addGuest = (side: FilmSide) => {
    const next = addFilmGuest(value, side, guestDrafts[side]);
    if (next === value || guestDrafts[side].trim().length === 0) return;
    haptics.selection();
    onChange(next);
    setGuestDrafts((current) => ({ ...current, [side]: "" }));
  };

  return (
    <View style={styles.section}>
      <View style={styles.heading}>
        <TideText accessibilityRole="header" variant="phone-heading">
          Not on Duna? Tag who&apos;s playing
        </TideText>
        <TideText tone="text-2" variant="phone-meta">
          For a match you filmed, whether or not you played. Tag Duna players or
          add guests by name. It stays private until a tagged player says it can
          be shown.
        </TideText>
      </View>
      {value.map((side) => {
        const full = filmSideCount(side) >= filmSideLimit;
        return (
          <View key={side.side} style={styles.card}>
            <TideText variant="phone-meta" weight={600} tone="text-2">
              {side.side === "A" ? "SIDE A" : "SIDE B"}
            </TideText>
            <DunaTextInput
              accessibilityLabel={`Side ${side.side} team or club name`}
              autoCapitalize="words"
              maxLength={80}
              onChangeText={(label) =>
                onChange(setFilmLabel(value, side.side, label))
              }
              placeholder="Team or club name (optional)"
              style={styles.input}
              value={side.label}
            />
            {filmSideCount(side) > 0 && (
              <View style={styles.chips}>
                {side.people.map((person) => (
                  <Pressable
                    accessibilityLabel={`Remove ${person.displayName}`}
                    accessibilityRole="button"
                    key={person.id}
                    onPress={() =>
                      onChange(
                        setFilmPeople(
                          value,
                          side.side,
                          side.people.filter((other) => other.id !== person.id),
                        ),
                      )
                    }
                    style={styles.chip}
                  >
                    <DunaIcon color={colors.text} name="user" size={14} />
                    <TideText
                      numberOfLines={1}
                      variant="phone-meta"
                      weight={600}
                    >
                      {person.displayName}
                    </TideText>
                    <DunaIcon color={colors["text-2"]} name="close" size={14} />
                  </Pressable>
                ))}
                {side.guests.map((guest, index) => (
                  <Pressable
                    accessibilityLabel={`Remove guest ${guest}`}
                    accessibilityRole="button"
                    key={`${guest}-${index}`}
                    onPress={() =>
                      onChange(removeFilmGuest(value, side.side, index))
                    }
                    style={[styles.chip, styles.guestChip]}
                  >
                    <TideText numberOfLines={1} variant="phone-meta">
                      {guest} · guest
                    </TideText>
                    <DunaIcon color={colors["text-2"]} name="close" size={14} />
                  </Pressable>
                ))}
              </View>
            )}
            {!full && (
              <>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => setPickerSide(side.side)}
                  style={({ pressed }) => [
                    styles.addButton,
                    pressed && styles.pressed,
                  ]}
                >
                  <DunaIcon color={colors.text} name="search" size={20} />
                  <TideText variant="phone-body" weight={600}>
                    Add a Duna player
                  </TideText>
                </Pressable>
                <View style={styles.guestRow}>
                  <DunaTextInput
                    accessibilityLabel={`Guest on side ${side.side}`}
                    autoCapitalize="words"
                    maxLength={120}
                    onChangeText={(name) =>
                      setGuestDrafts((current) => ({
                        ...current,
                        [side.side]: name,
                      }))
                    }
                    onSubmitEditing={() => addGuest(side.side)}
                    placeholder="Guest name"
                    returnKeyType="done"
                    style={[styles.input, styles.flex]}
                    value={guestDrafts[side.side]}
                  />
                  <Pressable
                    accessibilityLabel={`Add guest to side ${side.side}`}
                    accessibilityRole="button"
                    disabled={guestDrafts[side.side].trim().length === 0}
                    onPress={() => addGuest(side.side)}
                    style={({ pressed }) => [
                      styles.guestAdd,
                      guestDrafts[side.side].trim().length === 0 &&
                        styles.disabled,
                      pressed && styles.pressed,
                    ]}
                  >
                    <DunaIcon
                      color={colors["on-action"]}
                      name="plus"
                      size={20}
                    />
                  </Pressable>
                </View>
              </>
            )}
          </View>
        );
      })}
      <PlayerPickerModal
        excludedPersonIds={[]}
        maxSelected={
          pickingFor
            ? Math.max(1, filmSideLimit - pickingFor.guests.length)
            : filmSideLimit
        }
        onChange={(selected: readonly PersonSummary[]) => {
          if (!pickerSide) return;
          haptics.selection();
          onChange(
            setFilmPeople(
              value,
              pickerSide,
              // Kept whole, so the picker can show them again.
              selected,
            ),
          );
        }}
        onClose={() => setPickerSide(undefined)}
        palette={pickerPalette}
        presentationStyle="pageSheet"
        selected={(pickingFor?.people ?? []) as readonly PersonSummary[]}
        title={`Side ${pickerSide ?? "A"} players`}
        visible={pickerSide !== undefined}
      />
    </View>
  );
}

function createStyles(colors: NativeColors, tokens: NativeTokens) {
  return StyleSheet.create({
    section: { gap: tokens.space["3"] },
    heading: { gap: tokens.space["1"] },
    card: {
      backgroundColor: colors.surface,
      borderColor: colors.line,
      borderRadius: tokens.radius.card,
      borderWidth: StyleSheet.hairlineWidth,
      gap: tokens.space["3"],
      padding: tokens.space["4"],
    },
    input: {
      backgroundColor: colors["surface-sunken"],
      borderRadius: tokens.radius.card,
      minHeight: 48,
      paddingHorizontal: tokens.space["4"],
    },
    flex: { flex: 1, minWidth: 0 },
    chips: { flexDirection: "row", flexWrap: "wrap", gap: tokens.space["2"] },
    chip: {
      alignItems: "center",
      backgroundColor: colors["surface-sunken"],
      borderRadius: tokens.radius.pill,
      flexDirection: "row",
      gap: tokens.space["2"],
      maxWidth: "100%",
      minHeight: 48,
      paddingHorizontal: tokens.space["3"],
    },
    guestChip: {
      backgroundColor: colors.surface,
      borderColor: colors["line-strong"],
      borderWidth: StyleSheet.hairlineWidth,
    },
    addButton: {
      alignItems: "center",
      borderColor: colors["line-strong"],
      borderRadius: tokens.radius.pill,
      borderWidth: StyleSheet.hairlineWidth,
      flexDirection: "row",
      gap: tokens.space["2"],
      justifyContent: "center",
      minHeight: 48,
    },
    guestRow: {
      alignItems: "center",
      flexDirection: "row",
      gap: tokens.space["2"],
    },
    guestAdd: {
      alignItems: "center",
      backgroundColor: colors.action,
      borderRadius: tokens.radius.pill,
      height: 48,
      justifyContent: "center",
      width: 48,
    },
    disabled: { opacity: 0.4 },
    pressed: { opacity: 0.86 },
  });
}
