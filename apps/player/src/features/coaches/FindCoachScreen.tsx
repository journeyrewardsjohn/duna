/**
 * Find → Coaches (M-P8), rebuilt from the old "Find your next level." list.
 * A Tidewater band carries the one title, Near me or Virtual and the
 * search. Below, on the reading ground: filters (gender, playing
 * experience, organisation, each offered only when a coach has it) as
 * chips, then each coach as a person first: their photo or initials, name,
 * organisation, how far or that they coach online, what they offer and
 * from what price. Tapping a coach opens their profile sheet.
 *
 * Everything the old screen offered is here: both modes, the search, the
 * three filters, distance sorting, the facts on each card, clearing filters
 * and the profile with its services and sessions. New: loading, offline and
 * "no coaches yet" states, and the location note when distance is unknown.
 */
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { demoEvents } from "@duna/core/demo";
import {
  EmptyState,
  Icon,
  LoadingState,
  OfflineState,
  Rally,
  Text,
  useHaptics,
  useTheme,
} from "@duna/ui/native";
import * as Location from "expo-location";
import * as WebBrowser from "expo-web-browser";
import { useEffect, useMemo, useState } from "react";
import type { DiscoveryCoordinates } from "../../../discovery-search";
import { dunaWebUrl } from "../../../mobile-api";
import { usePlayerRuntime } from "../../../runtime";
import { ScreenBand } from "../../app/ScreenBand";
import { useShell } from "../../app/ShellContext";
import { usePaneEdges } from "../../app/ui";
import { PersonAvatar } from "../../shared/PersonAvatar";
import { discoveryDistance } from "../find/discovery-distance";
import { Chip, useLargeText } from "../messages/parts";
import { DunaTextInput } from "../score/duna-text";
import {
  coachWhere,
  filterOptions,
  filtersActive,
  NO_FILTERS,
  visibleCoaches,
  type CoachFilters,
  type CoachMode,
} from "./coach-filters";
import {
  coachExperienceLabel,
  coachServicePrice,
  type MobileCoach,
} from "./coach-format";
import { CoachProfileModal } from "./CoachProfileModal";
import { previewCoaches } from "./preview-coaches";

const PRESSED = { opacity: 0.86, transform: [{ scale: 0.98 }] } as const;

/** Near me or Virtual, on the band. */
function ModeSwitch({
  value,
  onChange,
}: {
  readonly value: CoachMode;
  readonly onChange: (mode: CoachMode) => void;
}) {
  const haptics = useHaptics();
  const { tokens } = useTheme();
  return (
    <View
      accessibilityRole="tablist"
      style={[
        styles.switch,
        {
          backgroundColor: "rgba(244,242,236,0.14)",
          borderRadius: tokens.radius.pill,
        },
      ]}
    >
      {(["near", "virtual"] as const).map((mode) => {
        const selected = value === mode;
        return (
          <Pressable
            accessibilityLabel={mode === "near" ? "Near me" : "Virtual"}
            accessibilityRole="tab"
            accessibilityState={{ selected }}
            key={mode}
            onPress={() => {
              if (!selected) haptics.selection();
              onChange(mode);
            }}
            style={[
              styles.switchOption,
              {
                borderRadius: tokens.radius.pill,
                backgroundColor: selected ? tokens.brand.salt : "transparent",
              },
            ]}
            testID={`coaches-mode-${mode}`}
          >
            <Icon
              color={selected ? tokens.brand["night-court"] : tokens.brand.salt}
              name={mode === "near" ? "pin" : "video"}
              size="inline"
            />
            <Text
              maxFontSizeMultiplier={1.6}
              style={{
                color: selected
                  ? tokens.brand["night-court"]
                  : tokens.brand.salt,
              }}
              variant="phone-meta"
              weight={600}
            >
              {mode === "near" ? "Near me" : "Virtual"}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

/** One filter's chips, scrolling sideways. */
function FilterRow({
  label,
  options,
  value,
  onChange,
}: {
  readonly label: string;
  readonly options: readonly { readonly id: string; readonly name: string }[];
  readonly value: string;
  readonly onChange: (id: string) => void;
}) {
  const haptics = useHaptics();
  const { colors, tokens } = useTheme();
  const all = [{ id: "all", name: "All" }, ...options];
  return (
    <View style={{ gap: tokens.space["2"] }}>
      <Text tone="text-2" variant="phone-meta" weight={600}>
        {label}
      </Text>
      <ScrollView
        contentContainerStyle={{ gap: tokens.space["2"] }}
        horizontal
        showsHorizontalScrollIndicator={false}
      >
        {all.map((option) => {
          const selected = value === option.id;
          return (
            <Pressable
              accessibilityLabel={`${label}: ${option.name}`}
              accessibilityRole="button"
              accessibilityState={{ selected }}
              key={option.id}
              onPress={() => {
                if (!selected) haptics.selection();
                onChange(option.id);
              }}
              style={({ pressed }) => [
                styles.filter,
                {
                  borderRadius: tokens.radius.pill,
                  backgroundColor: selected ? colors.action : colors.surface,
                  borderColor: selected ? colors.action : colors.line,
                },
                pressed ? PRESSED : null,
              ]}
            >
              <Text
                maxFontSizeMultiplier={1.6}
                style={{ color: selected ? colors["on-action"] : colors.text }}
                variant="phone-meta"
                weight={600}
              >
                {option.name}
              </Text>
            </Pressable>
          );
        })}
      </ScrollView>
    </View>
  );
}

function CoachRow({
  coach,
  where,
  onOpen,
}: {
  readonly coach: MobileCoach;
  readonly where: string;
  readonly onOpen: () => void;
}) {
  const haptics = useHaptics();
  const { colors, tokens } = useTheme();
  const large = useLargeText();
  const first = coach.services[0];
  const price = first ? coachServicePrice(first) : undefined;
  const offer =
    coach.services.length > 0
      ? `${coach.services.length} way${coach.services.length === 1 ? "" : "s"} to train`
      : coach.upcomingSessions.length > 0
        ? `${coach.upcomingSessions.length} upcoming session${coach.upcomingSessions.length === 1 ? "" : "s"}`
        : "Sessions coming soon";
  return (
    <Pressable
      accessibilityHint="Opens their profile"
      accessibilityLabel={`${coach.displayName}, ${coach.organizationName}. ${where}. ${offer}${price ? `, ${price}` : ""}`}
      accessibilityRole="button"
      onPress={() => {
        haptics.confirmed(0);
        onOpen();
      }}
      style={({ pressed }) => [
        styles.card,
        {
          borderRadius: tokens.radius.xl,
          padding: tokens.space["4"],
          gap: tokens.space["3"],
          marginBottom: tokens.space["3"],
          backgroundColor: colors.surface,
          borderColor: colors.line,
        },
        pressed ? PRESSED : null,
      ]}
      testID={`coach-${coach.personId}`}
    >
      <View
        style={[
          large ? styles.stacked : styles.top,
          { gap: tokens.space["3"] },
        ]}
      >
        <PersonAvatar
          name={coach.displayName}
          photoUrl={coach.avatarUrl}
          size={64}
        />
        <View style={[styles.flex, { gap: 2 }]}>
          <Text variant="phone-heading">{coach.displayName}</Text>
          <Text tone="text-2" variant="phone-meta">
            {coach.organizationName}
          </Text>
          <View style={[styles.where, { gap: tokens.space["1"] }]}>
            <Icon name="pin" size="chip" tone="text-2" />
            <Text tone="text-2" variant="phone-meta">
              {where}
            </Text>
          </View>
        </View>
        {large ? null : (
          <Icon name="chevron-right" size="inline" tone="text-3" />
        )}
      </View>
      {coach.bio ? (
        <Text numberOfLines={3} tone="text-2" variant="phone-body">
          {coach.bio}
        </Text>
      ) : null}
      <View style={[styles.chips, { gap: tokens.space["2"] }]}>
        {coach.playingExperience && coach.playingExperience !== "not-set" ? (
          <Chip label={coachExperienceLabel(coach.playingExperience)} />
        ) : null}
        <Chip icon="schedule" label={offer} />
        {price ? (
          <Chip label={price} tone="on-selected" wash="selected" />
        ) : null}
      </View>
    </Pressable>
  );
}

export function FindCoachScreen() {
  const runtime = usePlayerRuntime();
  const large = useLargeText();
  const shell = useShell();
  const edges = usePaneEdges();
  const { colors, tokens } = useTheme();
  const preview = runtime.mode === "preview";
  const coaches = useMemo(
    () => runtime.coaches ?? (preview ? previewCoaches() : []),
    [preview, runtime.coaches],
  );
  const venues = runtime.venues ?? [];
  const [filters, setFilters] = useState<CoachFilters>(NO_FILTERS);
  const [origin, setOrigin] = useState<DiscoveryCoordinates>();
  const [locationOff, setLocationOff] = useState(false);
  const [selected, setSelected] = useState<MobileCoach>();

  useEffect(() => {
    let mounted = true;
    void Location.requestForegroundPermissionsAsync()
      .then(async (permission) => {
        if (!permission.granted) {
          if (mounted) setLocationOff(true);
          return undefined;
        }
        return Location.getCurrentPositionAsync({
          accuracy: Location.Accuracy.Balanced,
        });
      })
      .then((position) => {
        if (mounted && position)
          setOrigin({
            latitude: position.coords.latitude,
            longitude: position.coords.longitude,
          });
      })
      .catch(() => {
        if (mounted) setLocationOff(true);
      });
    return () => {
      mounted = false;
    };
  }, []);

  const options = useMemo(() => filterOptions(coaches), [coaches]);
  const venueOf = (coach: MobileCoach) =>
    venues.find((venue) => venue.organizationId === coach.organizationId);
  const shown = visibleCoaches(coaches, filters, venueOf, origin);
  const loading = !preview && runtime.coaches === undefined;
  const set = (patch: Partial<CoachFilters>) =>
    setFilters((current) => ({ ...current, ...patch }));

  return (
    <>
      <ScrollView
        contentContainerStyle={{
          paddingBottom: edges.bottom + tokens.space["8"],
        }}
        keyboardDismissMode="on-drag"
        keyboardShouldPersistTaps="handled"
        style={{ backgroundColor: colors.ground }}
        testID="coaches-screen"
      >
        <ScreenBand
          band="tidewater"
          line="Lessons, clinics and coaches to book"
          testID="coaches-band"
          title="Coaches"
        >
          <ModeSwitch onChange={(mode) => set({ mode })} value={filters.mode} />
          <View
            style={[
              styles.search,
              {
                backgroundColor: "rgba(244,242,236,0.14)",
                borderRadius: tokens.radius.pill,
                paddingHorizontal: tokens.space["4"],
                gap: tokens.space["2"],
              },
            ]}
          >
            <Icon color={tokens.brand.salt} name="search" size="control" />
            <DunaTextInput
              accessibilityLabel="Search coaches"
              autoCapitalize="none"
              autoCorrect={false}
              clearButtonMode="while-editing"
              onChangeText={(query) => set({ query })}
              placeholder="Coach, skill, program or club"
              placeholderTextColor="rgba(244,242,236,0.7)"
              returnKeyType="search"
              style={[styles.flex, { color: tokens.brand.salt }]}
              testID="coaches-search"
              value={filters.query}
            />
          </View>
        </ScreenBand>

        <View
          style={{
            paddingTop: tokens.space["5"],
            paddingLeft: edges.left + tokens.space["4"],
            paddingRight: edges.right + tokens.space["4"],
            gap: tokens.space["4"],
          }}
        >
          {runtime.isOffline ? (
            <OfflineState
              compact
              lastFreshAt={
                runtime.lastSuccessfulSyncAt
                  ? new Date(runtime.lastSuccessfulSyncAt)
                  : null
              }
            />
          ) : null}
          {options.genders.length ? (
            <FilterRow
              label="Gender"
              onChange={(gender) => set({ gender })}
              options={options.genders.map((value) => ({
                id: value,
                name: value,
              }))}
              value={filters.gender}
            />
          ) : null}
          {options.experiences.length ? (
            <FilterRow
              label="Playing experience"
              onChange={(experience) => set({ experience })}
              options={options.experiences.map((value) => ({
                id: value,
                name: coachExperienceLabel(value).replace(" experience", ""),
              }))}
              value={filters.experience}
            />
          ) : null}
          {options.organizations.length > 1 ? (
            <FilterRow
              label="Club"
              onChange={(organizationId) => set({ organizationId })}
              options={options.organizations}
              value={filters.organizationId}
            />
          ) : null}

          <View
            style={[
              large ? styles.stacked : styles.count,
              { gap: tokens.space["2"] },
            ]}
          >
            <Text style={large ? null : styles.flex} variant="phone-heading">
              {filters.mode === "near" ? "Coaches near you" : "Coaching online"}
            </Text>
            {loading ? null : (
              <Text tabular tone="text-2" variant="phone-meta">
                {`${shown.length} found`}
              </Text>
            )}
          </View>
          {filters.mode === "near" && locationOff && !loading ? (
            <Text tone="text-2" variant="phone-meta">
              Location is off for Duna, so coaches are not sorted by distance.
              You can turn it on in Settings.
            </Text>
          ) : null}

          {loading ? (
            <LoadingState
              count={3}
              label="Loading coaches"
              loading
              skeleton="row"
            />
          ) : shown.length ? (
            <Rally>
              {shown.map((coach) => (
                <CoachRow
                  coach={coach}
                  key={`${coach.organizationId}:${coach.personId}`}
                  onOpen={() => setSelected(coach)}
                  where={coachWhere(
                    coach,
                    filters.mode,
                    discoveryDistance(origin, venueOf(coach) ?? {}),
                  )}
                />
              ))}
            </Rally>
          ) : (
            <EmptyState
              action={
                filtersActive(filters) || filters.mode === "virtual"
                  ? {
                      label: "Clear filters",
                      onPress: () => setFilters(NO_FILTERS),
                    }
                  : undefined
              }
              compact
              text={
                coaches.length === 0
                  ? "When clubs and coaches near you publish lessons and clinics on Duna, they appear here."
                  : "Try Near me, clear a filter or search a broader skill."
              }
              title={
                coaches.length === 0
                  ? "No coaches here yet"
                  : "No coaches match"
              }
            />
          )}
        </View>
      </ScrollView>
      <CoachProfileModal
        coach={selected}
        onClose={() => setSelected(undefined)}
        onOpenSession={(session) => {
          const events = runtime.dashboard?.events ?? demoEvents;
          const event = events.find((candidate) => candidate.id === session.id);
          if (event) {
            shell.openEvent(event);
            return;
          }
          void WebBrowser.openBrowserAsync(
            `${dunaWebUrl}/events/${encodeURIComponent(session.slug)}`,
          );
        }}
      />
    </>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  switch: { flexDirection: "row", padding: 3, alignSelf: "flex-start" },
  switchOption: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    minHeight: 40,
    paddingHorizontal: 16,
  },
  search: { flexDirection: "row", alignItems: "center", minHeight: 48 },
  filter: {
    minHeight: 36,
    paddingHorizontal: 14,
    justifyContent: "center",
    borderWidth: StyleSheet.hairlineWidth,
  },
  card: { borderWidth: StyleSheet.hairlineWidth },
  top: { flexDirection: "row", alignItems: "center" },
  stacked: { flexDirection: "column", alignItems: "flex-start" },
  where: { flexDirection: "row", alignItems: "center" },
  chips: { flexDirection: "row", flexWrap: "wrap" },
  count: { flexDirection: "row", alignItems: "baseline" },
});
