/**
 * The onboarding's answers that need Duna: the college search, the pro tour
 * picker and the Instagram lookup. "Is this your playing history?" is in
 * ./playing-history.
 */
import { Pressable, StyleSheet, View } from "react-native";
import { PRO_TOURS, proTourById, type ProTourDiscipline } from "@duna/core";
import type { InstagramLookupResult, UniversityResult } from "@duna/api";
import { report } from "@duna/observability";
import {
  Cross,
  CrossingLoader,
  Icon,
  Numerals,
  SEARCH_DEBOUNCE_MS,
  Skeleton,
  SurfaceSwitch,
  Text,
  UpdatingLine,
  useHaptics,
  useTheme,
} from "@duna/ui/native";
import { InstagramGlyph } from "@duna/ui/native/identity";
import { useEffect, useRef, useState, type ReactNode } from "react";
import type { DunaApiClient } from "../../../mobile-api";
import { displayError } from "../../shared/display-error";
import { PersonAvatar } from "../../shared/PersonAvatar";
import {
  INSTAGRAM_LOOKUP_DEBOUNCE_MS,
  cleanHandle,
  compactCount,
  instagramLookupAllowed,
  instagramLookupKey,
} from "./onboarding-model";
import { ActionButton, Field, Note, Panel, ToggleChip } from "./parts";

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
  const [searching, setSearching] = useState(false);
  const [error, setError] = useState<string>();
  const sequence = useRef(0);

  useEffect(() => {
    const term = query.trim();
    if (term.length < 2) {
      sequence.current += 1;
      setResults([]);
      setSearched("");
      setSearching(false);
      return;
    }
    const mine = ++sequence.current;
    const timer = setTimeout(() => {
      setSearching(true);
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
        })
        .finally(() => {
          if (mine === sequence.current) setSearching(false);
        });
    }, SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [client, query]);

  if (college) {
    return (
      <Panel compact selected>
        <View style={[styles.row, { gap: tokens.space["3"] }]}>
          <Icon color={colors.text} name="college" size="control" />
          <Text
            style={[styles.fill, { color: colors.text }]}
            variant="phone-body"
            weight={600}
          >
            {college.name}
          </Text>
          <ActionButton
            kind="text"
            label="Change"
            onPress={() => onChange(null)}
          />
        </View>
      </Panel>
    );
  }
  return (
    <View style={{ gap: tokens.space["3"] }}>
      <Field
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
      {searching ? (
        <View
          accessibilityLiveRegion="polite"
          style={[styles.row, { gap: tokens.space["2"] }]}
        >
          <CrossingLoader label="Searching colleges" size={32} />
          <Text style={{ color: colors["text-2"] }} variant="phone-meta">
            Searching…
          </Text>
        </View>
      ) : null}
      {error ? (
        <Note icon="alert" live>
          {error}
        </Note>
      ) : null}
      {results.length > 0 ? (
        <View
          accessibilityLabel="Colleges"
          style={{ gap: tokens.space["2"], opacity: searching ? 0.55 : 1 }}
        >
          {results.slice(0, 5).map((row) => (
            <Pressable
              accessibilityRole="button"
              key={row.id}
              onPress={() => {
                haptics.selection();
                onChange(row);
              }}
              style={({ pressed }) => [pressed ? styles.pressed : null]}
            >
              <Panel compact>
                <Text
                  style={{ color: colors.text }}
                  variant="phone-body"
                  weight={600}
                >
                  {row.name}
                </Text>
                <Text style={{ color: colors["text-2"] }} variant="phone-meta">
                  {[row.state, row.country].filter(Boolean).join(", ")}
                </Text>
              </Panel>
            </Pressable>
          ))}
        </View>
      ) : !searching && searched && query.trim() === searched ? (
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
      <SurfaceSwitch<ProTourDiscipline>
        accessibilityLabel="Beach or indoor"
        onChange={setDiscipline}
        options={[
          { value: "beach", label: "Beach" },
          { value: "indoor", label: "Indoor" },
        ]}
        style={styles.switch}
        testID="rating-onboarding-surface"
        value={discipline}
      />
      <Cross crossKey={discipline}>
        <View
          accessibilityLabel="Tours"
          style={[styles.wrap, { gap: tokens.space["2"] }]}
        >
          {tours.map((tour) => {
            const on = selected.includes(tour.id);
            return (
              <ToggleChip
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
      </Cross>
    </View>
  );
}

/** What the Instagram card shows: the counts are `null` when not known. */
export interface InstagramCardProfile {
  readonly handle: string;
  readonly name: string | null;
  readonly avatarUrl: string | null;
  readonly posts?: number | null;
  readonly followers: number | null;
  readonly following: number | null;
}

/**
 * A fictional player for the example card: what the step shows before a
 * handle is typed. Never a real person's handle or photo.
 */
export const EXAMPLE_INSTAGRAM: InstagramCardProfile = {
  handle: "sandy.setter",
  name: "Sandy Setter",
  avatarUrl: null,
  posts: 128,
  followers: 1200,
  following: 310,
};

/**
 * One Instagram profile as a card: photo (or initials), name, @handle and
 * posts / followers / following. The example and the real lookup result
 * are the same card; the example is marked "Example" and stands back.
 */
export function InstagramCard({
  profile,
  example = false,
  confirmed = false,
  children,
}: {
  readonly profile: InstagramCardProfile;
  readonly example?: boolean;
  readonly confirmed?: boolean;
  readonly children?: ReactNode;
}) {
  const { colors, tokens } = useTheme();
  const counts: readonly [string, number | null | undefined][] = [
    ["posts", profile.posts],
    ["followers", profile.followers],
    ["following", profile.following],
  ];
  const spoken = counts
    .filter(([, value]) => value !== null && value !== undefined)
    .map(([label, value]) => `${compactCount(value ?? null)} ${label}`)
    .join(", ");
  return (
    <Panel selected={confirmed} style={example ? styles.example : undefined}>
      <View style={{ gap: tokens.space["3"] }}>
        <View
          accessibilityLabel={`${example ? "Example: " : ""}${profile.name ? `${profile.name}, ` : ""}@${profile.handle}${spoken ? `, ${spoken}` : ""}`}
          accessible
          style={[styles.row, { gap: tokens.space["3"] }]}
        >
          <PersonAvatar
            name={profile.name ?? profile.handle}
            photoUrl={profile.avatarUrl ?? undefined}
            size={48}
          />
          <View style={[styles.fill, { gap: 2 }]}>
            <Text
              numberOfLines={1}
              style={{ color: colors.text }}
              variant="phone-body"
              weight={600}
            >
              {profile.name ?? `@${profile.handle}`}
            </Text>
            <Text
              numberOfLines={1}
              style={{ color: colors["text-2"] }}
              variant="phone-meta"
            >
              {`@${profile.handle}`}
            </Text>
          </View>
          {example ? (
            <Text
              style={[
                styles.exampleLabel,
                {
                  color: colors["text-2"],
                  borderColor: colors.line,
                  borderRadius: tokens.radius.pill,
                },
              ]}
              variant="micro"
              weight={600}
            >
              Example
            </Text>
          ) : confirmed ? (
            <Icon color={colors.text} name="success" size="control" />
          ) : null}
        </View>
        <View
          importantForAccessibility="no-hide-descendants"
          style={[
            styles.counts,
            {
              borderTopColor: colors.line,
              paddingTop: tokens.space["3"],
            },
          ]}
        >
          {counts.map(([label, value]) => (
            <View key={label} style={styles.fill}>
              <Numerals
                family="ui"
                style={{ color: colors.text }}
                variant="figure-sm"
                weight={600}
              >
                {value === null || value === undefined
                  ? "–"
                  : compactCount(value)}
              </Numerals>
              <Text style={{ color: colors["text-2"] }} variant="phone-meta">
                {label}
              </Text>
            </View>
          ))}
        </View>
        {children}
      </View>
    </Panel>
  );
}

/** The lookup's card while it loads: the card's shape, sand shimmer. */
function InstagramCardLoading() {
  const { tokens } = useTheme();
  return (
    <Panel>
      <View style={{ gap: tokens.space["3"] }}>
        <Skeleton count={1} kind="row" label="Looking up your Instagram" />
        <Skeleton count={1} kind="lines" />
      </View>
    </Panel>
  );
}

/** Handles looked up this session, so none is paid for twice. */
const lookedUp = new Map<string, InstagramLookupResult>();

type LookupView =
  | { readonly kind: "idle" }
  | { readonly kind: "example" }
  | { readonly kind: "loading" }
  | { readonly kind: "error"; readonly message: string }
  | { readonly kind: "result"; readonly result: InstagramLookupResult };

/**
 * Instagram: the handle with Instagram's glyph in front, looked up as it is
 * typed (after a short pause, the line under the field growing while it
 * looks). Before anything is typed an example card shows what comes back;
 * once typing starts it Crosses to the live states: loading, the found
 * card with "That's me" and "Not me", or the lookup's own message (no
 * profile, unavailable, not switched on). The handle saves either way.
 * Never mounted for a minor.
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
  const { tokens } = useTheme();
  const haptics = useHaptics();
  const [value, setValue] = useState(handle ? `@${handle}` : "");
  // A handle already on the profile waits for the player; an empty field
  // shows the example.
  const [view, setView] = useState<LookupView>(
    handle ? { kind: "idle" } : { kind: "example" },
  );
  const sequence = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  const show = (answer: InstagramLookupResult) => {
    setView({ kind: "result", result: answer });
    onChange(
      answer.status === "found" ? answer.profile.handle : answer.handle,
      false,
    );
  };

  const lookup = async (typed: string) => {
    const key = instagramLookupKey(typed);
    const known = lookedUp.get(key);
    if (known) {
      sequence.current += 1;
      show(known);
      return;
    }
    const mine = ++sequence.current;
    setView({ kind: "loading" });
    try {
      const answer =
        await client.player.ratingOnboarding.instagramLookup.mutate({
          handle: typed,
        });
      if (mine !== sequence.current) return;
      lookedUp.set(key, answer);
      show(answer);
      if (answer.status === "found") haptics.confirmed(0);
    } catch (reason) {
      if (mine !== sequence.current) return;
      setView({ kind: "error", message: displayError(reason) });
      report(reason, { event: "player.rating_onboarding.instagram_failed" });
    }
  };

  const typedNow = (next: string) => {
    setValue(next);
    clearTimeout(timer.current);
    sequence.current += 1;
    const typed = cleanHandle(next);
    // A typed handle saves even without a lookup.
    onChange(typed, false);
    if (!typed) {
      setView({ kind: "example" });
      return;
    }
    const key = instagramLookupKey(typed);
    const known = lookedUp.get(key);
    if (known) {
      // Already looked up this session: answer at once, without a call.
      show(known);
      return;
    }
    if (!instagramLookupAllowed(key)) {
      setView({ kind: "example" });
      return;
    }
    setView({ kind: "loading" });
    timer.current = setTimeout(
      () => void lookup(typed),
      INSTAGRAM_LOOKUP_DEBOUNCE_MS,
    );
  };

  const profile =
    view.kind === "result" && view.result.status === "found"
      ? view.result.profile
      : undefined;
  let card: ReactNode = null;
  if (view.kind === "idle") {
    card = null;
  } else if (view.kind === "example") {
    card = <InstagramCard example profile={EXAMPLE_INSTAGRAM} />;
  } else if (view.kind === "loading") {
    card = <InstagramCardLoading />;
  } else if (view.kind === "error") {
    card = (
      <Note icon="alert" live tone="strong">
        {view.message}
      </Note>
    );
  } else if (profile) {
    card = (
      <InstagramCard confirmed={confirmed} profile={profile}>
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
                setValue("");
                setView({ kind: "example" });
                onChange("", false);
              }}
            />
          </View>
        )}
      </InstagramCard>
    );
  } else if (view.result.status !== "found") {
    card = (
      <Note
        live
      >{`${view.result.message} We’ll save @${view.result.handle}.`}</Note>
    );
  }

  return (
    <View style={{ gap: tokens.space["3"] }}>
      <View accessibilityLiveRegion="polite">
        <Cross crossKey={view.kind}>{card}</Cross>
      </View>
      <View style={{ gap: 4 }}>
        <Field
          autoCapitalize="none"
          autoComplete="off"
          autoCorrect={false}
          hideLabel
          label="Instagram handle"
          leading={<InstagramGlyph clearSpace={false} size={20} />}
          onChangeText={typedNow}
          onSubmitEditing={() => {
            const typed = cleanHandle(value);
            if (!instagramLookupAllowed(instagramLookupKey(typed), true)) {
              return;
            }
            clearTimeout(timer.current);
            void lookup(typed);
          }}
          placeholder="@yourhandle"
          returnKeyType="search"
          spellCheck={false}
          testID="rating-onboarding-instagram"
          value={value}
        />
        <UpdatingLine
          active={view.kind === "loading"}
          label="Looking up your Instagram"
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, minWidth: 0 },
  row: { flexDirection: "row", alignItems: "center" },
  wrap: { flexDirection: "row", flexWrap: "wrap", alignItems: "center" },
  pressed: { opacity: 0.8 },
  switch: { alignSelf: "stretch" },
  example: { opacity: 0.55 },
  exampleLabel: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: "hidden",
  },
  counts: {
    flexDirection: "row",
    borderTopWidth: StyleSheet.hairlineWidth,
  },
});
