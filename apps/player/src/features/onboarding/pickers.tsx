/**
 * The onboarding's answers that need Duna: the college search, the pro tour
 * picker and the Instagram lookup card. "Is this your playing history?" is
 * in ./playing-history.
 */
import { Image, Pressable, StyleSheet, View } from "react-native";
import { PRO_TOURS, proTourById, type ProTourDiscipline } from "@duna/core";
import type { InstagramLookupResult, UniversityResult } from "@duna/api";
import { report } from "@duna/observability";
import { Icon, Text, useHaptics, useTheme } from "@duna/ui/native";
import { useEffect, useRef, useState } from "react";
import type { DunaApiClient } from "../../../mobile-api";
import { displayError } from "../../shared/display-error";
import { PersonAvatar } from "../../shared/PersonAvatar";
import { cleanHandle, compactCount } from "./onboarding-model";
import { ActionButton, Chip, GlassField, GlassPanel, Note } from "./parts";

const SEARCH_DEBOUNCE_MS = 220;
const webUrl = (
  process.env.EXPO_PUBLIC_DUNA_WEB_URL?.trim() || "https://duna.coach"
).replace(/\/+$/, "");

/** A school's own mark on white. A cap of its initials stays when it has none. */
function SchoolMark({
  id,
  name,
}: {
  readonly id: string;
  readonly name: string;
}) {
  const { tokens } = useTheme();
  const [state, setState] = useState<"waiting" | "shown" | "none">("waiting");
  const initials = name
    .replace(/\b(?:of|the|at|and|for|in|de|la|du)\b/gi, " ")
    .trim()
    .split(/\s+/)
    .map((word) => word[0])
    .filter((_, index, all) => index === 0 || index === all.length - 1)
    .join("")
    .toUpperCase();
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[
        styles.mark,
        {
          borderRadius: tokens.radius.md,
          backgroundColor: tokens.brand.white,
        },
      ]}
    >
      {state === "shown" ? null : (
        <Text
          style={{ color: tokens.brand["night-court"] }}
          variant="phone-meta"
          weight={600}
        >
          {initials}
        </Text>
      )}
      {state === "none" ? null : (
        <Image
          onError={() => setState("none")}
          onLoad={() => setState("shown")}
          resizeMode="contain"
          source={{
            uri: `${webUrl}/api/college-logo/${encodeURIComponent(id)}`,
          }}
          style={styles.markImage}
        />
      )}
    </View>
  );
}

export function CollegePicker({
  client,
  college,
  onChange,
}: {
  readonly client: DunaApiClient;
  readonly college: UniversityResult | null;
  readonly onChange: (college: UniversityResult | null) => void;
}) {
  const { colors, tokens } = useTheme();
  const haptics = useHaptics();
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<readonly UniversityResult[]>([]);
  const [searched, setSearched] = useState("");
  const [error, setError] = useState<string>();
  const sequence = useRef(0);

  useEffect(() => {
    const term = query.trim();
    if (term.length < 2) {
      setResults([]);
      setSearched("");
      return;
    }
    const mine = ++sequence.current;
    const timer = setTimeout(() => {
      client.player.ratingOnboarding.universities
        .query({ query: term })
        .then((rows) => {
          if (mine !== sequence.current) return;
          setResults(rows);
          setSearched(term);
          setError(undefined);
        })
        .catch((reason: unknown) => {
          if (mine !== sequence.current) return;
          setError(displayError(reason));
        });
    }, SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [client, query]);

  if (college) {
    return (
      <GlassPanel compact>
        <View style={[styles.row, { gap: tokens.space["3"] }]}>
          <SchoolMark id={college.id} name={college.name} />
          <Text
            style={[styles.fill, { color: colors["on-sf"] }]}
            variant="phone-body"
            weight={600}
          >
            {college.name}
          </Text>
          <Icon color={tokens.brand.dune} name="check" size="control" />
          <ActionButton
            kind="text"
            label="Change"
            onPress={() => onChange(null)}
          />
        </View>
      </GlassPanel>
    );
  }
  return (
    <View style={{ gap: tokens.space["3"] }}>
      <GlassField
        autoCapitalize="words"
        autoCorrect={false}
        hideLabel
        label="Search for your college"
        leading="search"
        onChangeText={setQuery}
        placeholder="University of…"
        returnKeyType="search"
        value={query}
      />
      {error ? (
        <Note icon="alert" live>
          {error}
        </Note>
      ) : null}
      {results.length > 0 ? (
        <View accessibilityLabel="Colleges" style={{ gap: tokens.space["2"] }}>
          {results.map((row) => (
            <Pressable
              accessibilityRole="button"
              key={row.id}
              onPress={() => {
                haptics.selection();
                onChange(row);
              }}
              style={({ pressed }) => [
                styles.result,
                {
                  borderRadius: tokens.radius.field,
                  backgroundColor: colors["glass-fill"],
                  borderColor: colors["glass-edge"],
                  paddingHorizontal: tokens.space["4"],
                  gap: tokens.space["3"],
                  opacity: pressed ? 0.8 : 1,
                },
              ]}
            >
              <SchoolMark id={row.id} name={row.name} />
              <View style={styles.fill}>
                {" "}
                <Text
                  style={{ color: colors["on-sf"] }}
                  variant="phone-body"
                  weight={600}
                >
                  {row.name}
                </Text>
                <Text
                  style={{ color: colors["on-sf-muted"] }}
                  variant="phone-meta"
                >
                  {[row.state, row.country].filter(Boolean).join(", ")}
                </Text>
              </View>{" "}
            </Pressable>
          ))}
        </View>
      ) : searched && query.trim() === searched ? (
        <Note live>No match yet. Try the university’s full name.</Note>
      ) : null}
    </View>
  );
}

export function TourPicker({
  selected,
  onChange,
}: {
  readonly selected: readonly string[];
  readonly onChange: (tours: string[]) => void;
}) {
  const { tokens } = useTheme();
  const [discipline, setDiscipline] = useState<ProTourDiscipline>(
    proTourById(selected[0] ?? "")?.discipline ?? "beach",
  );
  const tours = PRO_TOURS.filter((tour) => tour.discipline === discipline);
  return (
    <View style={{ gap: tokens.space["3"] }}>
      <View
        accessibilityLabel="Beach or indoor"
        accessibilityRole="tablist"
        style={[styles.wrap, { gap: tokens.space["2"] }]}
      >
        {(["beach", "indoor"] as const).map((value) => (
          <Chip
            key={value}
            label={value === "beach" ? "Beach" : "Indoor"}
            onPress={() => setDiscipline(value)}
            role="tab"
            selected={discipline === value}
          />
        ))}
      </View>
      <View style={[styles.wrap, { gap: tokens.space["2"] }]}>
        {tours.map((tour) => {
          const on = selected.includes(tour.id);
          return (
            <Chip
              accessibilityLabel={tour.name}
              key={tour.id}
              label={tour.shortName}
              onPress={() =>
                onChange(
                  on
                    ? selected.filter((id) => id !== tour.id)
                    : [...selected, tour.id],
                )
              }
              selected={on}
            />
          );
        })}
      </View>
    </View>
  );
}

/**
 * Instagram: the handle, "Find me", and the card that comes back (photo,
 * name, @handle, followers and following) with "That's me" and "Not me".
 * When the lookup cannot answer, its message shows and the handle still
 * saves. Never mounted for a minor.
 */
export function InstagramLookup({
  client,
  handle,
  confirmed,
  onChange,
}: {
  readonly client: DunaApiClient;
  readonly handle: string;
  readonly confirmed: boolean;
  readonly onChange: (handle: string, confirmed: boolean) => void;
}) {
  const { colors, tokens } = useTheme();
  const haptics = useHaptics();
  const [value, setValue] = useState(handle ? `@${handle}` : "");
  const [result, setResult] = useState<InstagramLookupResult>();
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);

  const lookup = async () => {
    const typed = cleanHandle(value);
    if (!typed) return;
    setBusy(true);
    setError(undefined);
    try {
      const answer =
        await client.player.ratingOnboarding.instagramLookup.mutate({
          handle: typed,
        });
      setResult(answer);
      onChange(
        answer.status === "found" ? answer.profile.handle : answer.handle,
        false,
      );
      if (answer.status === "found") haptics.confirmed(0);
    } catch (reason) {
      setResult(undefined);
      setError(displayError(reason));
      report(reason, { event: "player.rating_onboarding.instagram_failed" });
    } finally {
      setBusy(false);
    }
  };

  const profile = result?.status === "found" ? result.profile : undefined;
  return (
    <View style={{ gap: tokens.space["3"] }}>
      <GlassField
        autoCapitalize="none"
        autoComplete="off"
        autoCorrect={false}
        hideLabel
        label="Instagram handle"
        onChangeText={(next) => {
          setValue(next);
          setResult(undefined);
          // A typed handle saves even without a lookup.
          onChange(cleanHandle(next), false);
        }}
        onSubmitEditing={() => void lookup()}
        placeholder="@yourhandle"
        returnKeyType="search"
        spellCheck={false}
        value={value}
      />
      <ActionButton
        busy={busy}
        disabled={cleanHandle(value).length === 0}
        icon="search"
        kind="quiet"
        label="Find me"
        onPress={() => void lookup()}
      />
      {error ? (
        <Note icon="alert" live tone="strong">
          {error}
        </Note>
      ) : null}
      {profile ? (
        <GlassPanel compact>
          <View
            accessibilityLiveRegion="polite"
            style={{ gap: tokens.space["3"] }}
          >
            <View style={[styles.row, { gap: tokens.space["3"] }]}>
              <PersonAvatar
                name={profile.name ?? profile.handle}
                photoUrl={profile.avatarUrl ?? undefined}
                size={48}
              />
              <View
                accessibilityLabel={`@${profile.handle}, ${compactCount(profile.followers)} followers, ${compactCount(profile.following)} following`}
                accessible
                style={[styles.fill, { gap: 2 }]}
              >
                <Text
                  numberOfLines={1}
                  style={{ color: colors["on-sf"] }}
                  variant="phone-body"
                  weight={600}
                >
                  {`@${profile.handle}`}
                </Text>
                <Text
                  numberOfLines={1}
                  style={{ color: colors["on-sf-muted"] }}
                  variant="phone-meta"
                >
                  {`${compactCount(profile.followers)} followers · ${compactCount(profile.following)} following`}
                </Text>
              </View>
              {confirmed ? (
                <Icon color={tokens.brand.dune} name="success" size="control" />
              ) : null}
            </View>
            {confirmed ? null : (
              <View style={[styles.wrap, { gap: tokens.space["2"] }]}>
                <ActionButton
                  kind="quiet"
                  label="That’s me"
                  onPress={() => {
                    haptics.confirmed(0);
                    onChange(profile.handle, true);
                  }}
                />
                <ActionButton
                  kind="text"
                  label="Not me"
                  onPress={() => {
                    haptics.selection();
                    setResult(undefined);
                    setValue("");
                    onChange("", false);
                  }}
                />
              </View>
            )}
          </View>
        </GlassPanel>
      ) : result && result.status !== "found" ? (
        <Note live>{`${result.message} We’ll save @${result.handle}.`}</Note>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, minWidth: 0 },
  shrink: { flexShrink: 1 },
  row: { flexDirection: "row", alignItems: "center" },
  wrap: { flexDirection: "row", flexWrap: "wrap", alignItems: "center" },
  mark: {
    width: 32,
    height: 32,
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
  },
  markImage: { position: "absolute", top: 4, right: 4, bottom: 4, left: 4 },
  result: {
    minHeight: 56,
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 10,
    borderWidth: 1,
  },
});
