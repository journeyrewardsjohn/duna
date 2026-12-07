/**
 * The onboarding's answers that need Duna: the college search, the pro tour
 * picker, "Is this you?" among Duna's pro profiles (which starts the
 * reviewed claim and never links anything), and the Instagram lookup card.
 */
import { DateTimePicker } from "@expo/ui/community/datetime-picker";
import { PRO_TOURS, proTourById, type ProTourDiscipline } from "@duna/core";
import type {
  InstagramLookupResult,
  ProMatch,
  RatingOnboardingSubject,
  UniversityResult,
} from "@duna/api";
import { report } from "@duna/observability";
import { Icon, Numerals, Text, useHaptics, useTheme } from "@duna/ui/native";
import { ProBadge } from "@duna/ui/native/identity";
import * as Crypto from "expo-crypto";
import { useEffect, useRef, useState } from "react";
import { Platform, Pressable, StyleSheet, View } from "react-native";
import type { DunaApiClient } from "../../../mobile-api";
import { displayError } from "../../shared/display-error";
import { PersonAvatar } from "../../shared/PersonAvatar";
import { cleanHandle, compactCount } from "./onboarding-model";
import {
  ActionButton,
  ChoiceCard,
  Chip,
  GlassField,
  GlassPanel,
  Note,
} from "./parts";

const SEARCH_DEBOUNCE_MS = 220;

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
          <Icon color={tokens.brand.dune} name="check" size="control" />
          <Text
            style={[styles.fill, { color: colors["on-sf"] }]}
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
                  opacity: pressed ? 0.8 : 1,
                },
              ]}
            >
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
      <View style={[styles.grid, { gap: tokens.space["2"] }]}>
        {tours.map((tour) => {
          const on = selected.includes(tour.id);
          return (
            <View key={tour.id} style={styles.gridCell}>
              <ChoiceCard
                compact
                meta={`${tour.country === "INT" ? "International" : tour.country}${tour.status === "paused" ? " · paused" : ""}`}
                onPress={() =>
                  onChange(
                    on
                      ? selected.filter((id) => id !== tour.id)
                      : [...selected, tour.id],
                  )
                }
                role="checkbox"
                selected={on}
                title={tour.shortName}
              />
            </View>
          );
        })}
      </View>
    </View>
  );
}

function matchLine(match: ProMatch): string {
  return [
    match.tours.map((tour) => tour.shortName).join(", "),
    match.worldRank ? `World #${match.worldRank}` : null,
    match.recent.played > 0
      ? `${match.recent.won} won of last ${match.recent.played}`
      : null,
    match.recent.lastPlayedAt
      ? `Last played ${new Date(match.recent.lastPlayedAt).toLocaleDateString(
          "en-US",
          { month: "short", year: "numeric" },
        )}`
      : null,
  ]
    .filter(Boolean)
    .join(" · ");
}

/**
 * "Is this you?": Duna's pro profiles that look like the player. "That's
 * me" asks for the legal name (and date of birth when Duna has none) and
 * sends the claim for review; "Not me" hides the card. Self only.
 */
export function ProMatches({
  client,
  subject,
  tourIds,
  claimSent,
  onClaimed,
}: {
  readonly client: DunaApiClient;
  readonly subject: RatingOnboardingSubject;
  readonly tourIds: readonly string[];
  readonly claimSent?: string;
  readonly onClaimed: (handle: string) => void;
}) {
  const { colors, tokens } = useTheme();
  const [matches, setMatches] = useState<readonly ProMatch[]>([]);
  const [dismissed, setDismissed] = useState<readonly string[]>([]);
  const [open, setOpen] = useState<string>();
  const key = tourIds.join(",");

  useEffect(() => {
    if (!subject.self) return;
    let live = true;
    client.player.ratingOnboarding.proMatches
      .query({ tourIds: key ? key.split(",") : [] })
      .then((answer) => {
        if (live) setMatches(answer.matches);
      })
      .catch((reason: unknown) => {
        report(reason, {
          event: "player.rating_onboarding.pro_matches_failed",
        });
      });
    return () => {
      live = false;
    };
  }, [client, key, subject.self]);

  const shown = matches.filter((match) => !dismissed.includes(match.handle));
  if (!subject.self || shown.length === 0) return null;
  return (
    <View style={{ gap: tokens.space["3"] }}>
      <Text
        accessibilityRole="header"
        style={{ color: colors["on-sf"] }}
        variant="phone-heading"
        weight={600}
      >
        Is this you?
      </Text>
      <Note>
        Duna already has these pro profiles. Choose yours to ask to make it
        yours; Duna checks every claim before anything is linked.
      </Note>
      {shown.map((match) => (
        <GlassPanel key={match.personId}>
          <View style={{ gap: tokens.space["4"] }}>
            <View style={[styles.row, { gap: tokens.space["3"] }]}>
              <PersonAvatar
                name={match.displayName}
                photoUrl={match.avatarUrl ?? undefined}
                size={52}
              />
              <View style={[styles.fill, { gap: 2 }]}>
                <View style={[styles.row, { gap: tokens.space["2"] }]}>
                  <Text
                    numberOfLines={2}
                    style={[styles.shrink, { color: colors["on-sf"] }]}
                    variant="phone-body"
                    weight={600}
                  >
                    {match.displayName}
                  </Text>
                  <ProBadge rating={match.rating} />
                </View>
                <Text
                  style={{ color: colors["on-sf-muted"] }}
                  variant="phone-meta"
                >
                  {matchLine(match)}
                </Text>
              </View>
            </View>
            {claimSent === match.handle ? (
              <Note icon="check" live tone="strong">
                Sent for review. Duna will let you know.
              </Note>
            ) : open === match.handle ? (
              <ClaimDetails
                client={client}
                handle={match.handle}
                onSent={() => onClaimed(match.handle)}
                subject={subject}
              />
            ) : (
              <View style={[styles.wrap, { gap: tokens.space["2"] }]}>
                <ActionButton
                  disabled={Boolean(claimSent)}
                  kind="quiet"
                  label="That’s me"
                  onPress={() => setOpen(match.handle)}
                />
                <ActionButton
                  kind="text"
                  label="Not me"
                  onPress={() =>
                    setDismissed((current) => [...current, match.handle])
                  }
                />
              </View>
            )}
          </View>
        </GlassPanel>
      ))}
    </View>
  );
}

function isoDay(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function ClaimDetails({
  client,
  handle,
  subject,
  onSent,
}: {
  readonly client: DunaApiClient;
  readonly handle: string;
  readonly subject: RatingOnboardingSubject;
  readonly onSent: () => void;
}) {
  const { tokens } = useTheme();
  const haptics = useHaptics();
  const parts = subject.displayName.trim().split(/\s+/);
  const [given, setGiven] = useState(subject.legalGivenName ?? parts[0] ?? "");
  const [family, setFamily] = useState(
    subject.legalFamilyName ?? parts.slice(1).join(" "),
  );
  const [birthDate, setBirthDate] = useState<Date | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const key = useRef(Crypto.randomUUID());
  const needsBirthDate = !subject.hasBirthDate;
  const ready =
    given.trim().length > 0 &&
    family.trim().length > 0 &&
    (!needsBirthDate || birthDate !== null);

  const send = async () => {
    setBusy(true);
    setError(undefined);
    try {
      await client.player.ratingOnboarding.claimProProfile.mutate({
        targetHandle: handle,
        legalGivenName: given.trim(),
        legalFamilyName: family.trim(),
        ...(needsBirthDate && birthDate
          ? { birthDate: isoDay(birthDate) }
          : {}),
        idempotencyKey: key.current,
      });
      haptics.confirmed(1);
      onSent();
    } catch (reason) {
      haptics.refused();
      report(reason, { event: "player.rating_onboarding.claim_failed" });
      setError(displayError(reason));
      key.current = Crypto.randomUUID();
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={{ gap: tokens.space["3"] }}>
      <Note>
        {`Duna checks your legal name${needsBirthDate ? " and date of birth" : ""} against the official record. Nothing is linked until Duna has looked.`}
      </Note>
      <GlassField
        autoComplete="given-name"
        label="Legal first name"
        onChangeText={setGiven}
        textContentType="givenName"
        value={given}
      />
      <GlassField
        autoComplete="family-name"
        label="Legal last name"
        onChangeText={setFamily}
        textContentType="familyName"
        value={family}
      />
      {needsBirthDate ? (
        <View style={{ gap: tokens.space["2"] }}>
          <Note icon="schedule" tone="strong">
            {birthDate
              ? `Date of birth: ${birthDate.toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" })}`
              : "Date of birth"}
          </Note>
          <DateTimePicker
            accentColor={tokens.brand.dune}
            display={Platform.OS === "ios" ? "compact" : "default"}
            maximumDate={new Date()}
            mode="date"
            onValueChange={(_event, date) => {
              haptics.selection();
              setBirthDate(date);
            }}
            presentation="inline"
            themeVariant="dark"
            value={birthDate ?? new Date(2000, 0, 1)}
          />
        </View>
      ) : null}
      {error ? (
        <Note icon="alert" live tone="strong">
          {error}
        </Note>
      ) : null}
      <ActionButton
        busy={busy}
        disabled={!ready}
        kind="quiet"
        label="Send for review"
        onPress={() => void send()}
      />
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
        <GlassPanel>
          <View
            accessibilityLiveRegion="polite"
            style={{ gap: tokens.space["4"] }}
          >
            <View style={[styles.row, { gap: tokens.space["3"] }]}>
              <PersonAvatar
                name={profile.name ?? profile.handle}
                photoUrl={profile.avatarUrl ?? undefined}
                size={64}
              />
              <View style={[styles.fill, { gap: 2 }]}>
                <Text
                  style={{ color: colors["on-sf"] }}
                  variant="phone-heading"
                  weight={600}
                >
                  {profile.name ?? `@${profile.handle}`}
                </Text>
                <Text
                  style={{ color: colors["on-sf-muted"] }}
                  variant="phone-meta"
                >
                  {`@${profile.handle}`}
                </Text>
              </View>
            </View>
            <View style={[styles.row, { gap: tokens.space["6"] }]}>
              {(
                [
                  ["Followers", profile.followers],
                  ["Following", profile.following],
                ] as const
              ).map(([label, count]) => (
                <View
                  accessibilityLabel={`${label} ${compactCount(count)}`}
                  accessible
                  key={label}
                >
                  <Numerals
                    family="ui"
                    style={{ color: colors["on-sf"] }}
                    variant="figure-sm"
                    weight={600}
                  >
                    {compactCount(count)}
                  </Numerals>
                  <Text
                    style={{ color: colors["on-sf-muted"] }}
                    variant="micro"
                  >
                    {label}
                  </Text>
                </View>
              ))}
            </View>
            {confirmed ? (
              <Note icon="check" live tone="strong">
                Confirmed. It’s saved with your answers.
              </Note>
            ) : (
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
  grid: { flexDirection: "row", flexWrap: "wrap" },
  gridCell: { flexGrow: 1, flexBasis: "46%" },
  result: {
    minHeight: 56,
    justifyContent: "center",
    paddingVertical: 10,
    borderWidth: 1,
  },
});
