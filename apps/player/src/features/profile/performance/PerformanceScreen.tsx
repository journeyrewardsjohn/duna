/**
 * Performance in depth (M-TOUR), in the Duna Live look: the Night court band
 * with the screen's one title, the player and their Duna Rating on glass,
 * then white cards on the reading ground: the record, the form report, the
 * rating line, sets and partners, the last twelve, what results move, pro
 * match figures, the results that stood out, where to watch next, and every
 * rated match. Below them, everything the old screen also reached: the club
 * card, My picks, the player bio, profile details and artwork, calendar,
 * tournament passes, Health, Wallet, the account pages on the web and
 * signing out.
 *
 * The data, the arithmetic and every action are the old screen's; the sums
 * live in `performance-model.ts`. A figure that does not exist is left out.
 */
import { demoPlayer } from "@duna/core/demo";
import { report } from "@duna/observability";
import * as WebBrowser from "expo-web-browser";
import { useEffect, useMemo, useState } from "react";
import { Image, ScrollView, StyleSheet, View } from "react-native";
import {
  ErrorState,
  LoadingState,
  NumberRoll,
  Rise,
  StatusChip,
  Text,
  useTheme,
} from "@duna/ui/native";
import { PlayerCalendarSettings } from "../../../../calendar-settings";
import { dunaWebUrl } from "../../../../mobile-api";
import { usePlayerRuntime } from "../../../../runtime";
import { TournamentPasses } from "../../../../tournament-passes";
import { BandGlass } from "../../../app/BrandBand";
import { ScreenBand } from "../../../app/ScreenBand";
import { Card, Row, SectionHead, usePaneEdges } from "../../../app/ui";
import { PersonAvatar } from "../../../shared/PersonAvatar";
import { MemberOrganizationCard } from "../../clubs/MemberOrganizationCard";
import type {
  MobilePlayerIntelligence,
  MobilePlayerPerformance,
} from "../../matches/performance-types";
import { Button, useLargeText } from "../../messages/parts";
import { ratingFigure } from "../../rating/rating-model";
import { Segmented, useReadableInset } from "../../score/parts";
import {
  CardHead,
  FactGrid,
  FormCard,
  ImpactCard,
  MomentCard,
  PartnerList,
  RatedMatchCard,
  RatingHistoryCard,
} from "./parts";
import {
  depthFacts,
  eventDateText,
  formReport,
  headlineFacts,
  movementText,
  performanceSummary,
  picksSummary,
  ratingText,
  RESULT_RANGES,
  SETTINGS_LINKS,
  type Fact,
  type ResultRange,
} from "./performance-model";
import { previewPerformanceHistory } from "./preview-performance";

export interface PerformanceScreenProps {
  readonly onArtwork: () => void;
  readonly onEditProfile: () => void;
  readonly onHealth: () => void;
  readonly onPredictions: () => void;
  /** The Duna Premium screen (the person's plan, and buying it on iPhone). */
  readonly onPremium?: () => void;
  readonly onWallet: () => void;
}

function openWeb(path: string) {
  void WebBrowser.openBrowserAsync(`${dunaWebUrl}${path}`);
}

export function PerformanceScreen({
  onArtwork,
  onEditProfile,
  onHealth,
  onPredictions,
  onPremium,
  onWallet,
}: PerformanceScreenProps) {
  const { client, dashboard, mode, predictionWallet, settings, signOut } =
    usePlayerRuntime();
  const edges = usePaneEdges();
  const inset = useReadableInset();
  const large = useLargeText();
  const { colors, tokens } = useTheme();
  const player = dashboard?.player ?? demoPlayer;
  const [intelligence, setIntelligence] = useState<MobilePlayerIntelligence>();
  const [performance, setPerformance] = useState<MobilePlayerPerformance>();
  const [resultRange, setResultRange] = useState<ResultRange>(12);
  const live = Boolean(client) && mode !== "preview";
  const [loading, setLoading] = useState(live);
  const [failure, setFailure] = useState<string>();
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!client || mode === "preview") return;
    let active = true;
    let failed: string | undefined;
    setLoading(true);
    void Promise.all([
      client.public.playerIntelligence
        .query({ handle: player.handle })
        .catch(() => undefined),
      client.public.playerPerformance
        .query({ handle: player.handle })
        .catch((reason: unknown) => {
          failed = report(reason, { event: "player.performance.load_failed" });
          return undefined;
        }),
    ]).then(([nextIntelligence, nextPerformance]) => {
      if (!active) return;
      setIntelligence(nextIntelligence);
      setPerformance(nextPerformance);
      setFailure(failed);
      setLoading(false);
    });
    return () => {
      active = false;
    };
  }, [attempt, client, mode, player.handle]);

  const profile = intelligence?.profile;
  const history =
    performance?.history ??
    (mode === "preview" ? previewPerformanceHistory : []);
  const participantProfiles = performance?.participantProfiles ?? [];
  const summary = performanceSummary({
    history,
    playerId: player.id,
    participantProfiles,
    playerRating: player.rating.display,
    playerDelta: player.rating.delta,
  });
  const worldRank = performance?.worldRanking;
  const professional = performance?.professionalStatistics;
  const visibleResults =
    resultRange === "all" ? history : history.slice(0, resultRange);
  const rating = history.length
    ? ratingText(summary.currentRating)
    : ratingFigure(player.rating);
  const movement = movementText(summary);
  const meta = [profile?.countryCode, profile?.playingRole, `@${player.handle}`]
    .filter(Boolean)
    .join(" · ");
  const photo = profile?.heroImageUrl ?? profile?.cutoutImageUrl;
  const headline = headlineFacts(summary, worldRank ?? undefined);
  const professionalFacts: Fact[] = professional
    ? (
        [
          ["Aces per set", professional.acesPerSet],
          ["Blocks per set", professional.blocksPerSet],
          ["Digs per set", professional.digsPerSet],
          ["Hitting efficiency", professional.hittingEfficiency],
        ] as const
      ).flatMap(([label, value]) =>
        typeof value === "number" ? [{ label, value: value.toFixed(2) }] : [],
      )
    : [];
  const picks = picksSummary(predictionWallet);
  const passPalette = useMemo(
    () => ({
      surface: colors.surface,
      surfaceAlt: colors["surface-sunken"],
      border: colors.line,
      text: colors.text,
      muted: colors["text-2"],
      playerAccent: colors.text,
      fanAccent: colors["text-2"],
      positive: colors.positive,
      warning: colors.warning,
      button: colors.action,
      onButton: colors["on-action"],
      qrBackground: colors.surface,
      qrForeground: colors.text,
    }),
    [colors],
  );
  const calendarPalette = useMemo(
    () => ({
      surface: colors.surface,
      border: colors.line,
      accentSurface: colors["surface-sunken"],
      accent: colors.text,
      text: colors.text,
      muted: colors["text-2"],
      positive: colors.positive,
      warningSurface: colors["warning-wash"],
      warning: colors.warning,
      onWarning: colors.text,
      primary: colors.action,
      onPrimary: colors["on-action"],
    }),
    [colors],
  );
  const bookings = dashboard?.bookings;
  const calendarBookings = useMemo(() => bookings ?? [], [bookings]);

  return (
    <ScrollView
      contentContainerStyle={{
        paddingBottom: edges.bottom + tokens.space["8"],
      }}
      style={{ backgroundColor: colors.ground }}
      testID="performance-screen"
    >
      <ScreenBand
        line={meta}
        testID="performance-band"
        title="Performance in depth"
      >
        <Rise delay={80}>
          <BandGlass style={{ gap: tokens.space["3"] }}>
            <View
              style={[
                large ? styles.stacked : styles.row,
                { gap: tokens.space["3"] },
              ]}
            >
              <PersonAvatar
                name={player.displayName}
                photoUrl={player.avatarUrl}
                ring
                size={64}
              />
              <View style={[styles.flex, { gap: tokens.space["2"] }]}>
                <Text numberOfLines={2} variant="phone-heading">
                  {player.displayName}
                </Text>
                <View style={[styles.wrap, { gap: tokens.space["2"] }]}>
                  <StatusChip>
                    {player.roles.includes("player") ? "Player" : "Member"}
                  </StatusChip>
                  {settings?.dunaPlus.kind === "complimentary" ? (
                    <StatusChip tone="ok">Complimentary Premium+</StatusChip>
                  ) : null}
                  {worldRank ? (
                    <StatusChip>{`World #${worldRank.rank}`}</StatusChip>
                  ) : null}
                </View>
              </View>
            </View>
            {photo ? (
              <Image
                accessibilityLabel={profile?.imageAlt ?? player.displayName}
                resizeMode={profile?.heroImageUrl ? "cover" : "contain"}
                source={{ uri: photo }}
                style={[
                  styles.photo,
                  {
                    borderRadius: tokens.radius.xl,
                    backgroundColor: colors["photo-placeholder"],
                  },
                ]}
              />
            ) : null}
          </BandGlass>
        </Rise>
        <Rise delay={160}>
          <BandGlass style={{ gap: tokens.space["1"] }}>
            <Text
              style={{ color: tokens.brand.dune }}
              variant="phone-meta"
              weight={600}
            >
              Duna Rating
            </Text>
            {rating ? (
              <NumberRoll
                label="Duna Rating"
                style={{ color: colors["on-sf"] }}
                value={rating}
                variant="figure-xl"
              />
            ) : (
              <Text variant="phone-heading">Not rated yet</Text>
            )}
            {rating ? (
              <Text
                style={{ color: colors["on-sf-muted"] }}
                variant="phone-meta"
              >
                {[movement, player.rating.confidence]
                  .filter(Boolean)
                  .join(" · ")}
              </Text>
            ) : null}
          </BandGlass>
        </Rise>
        <Button
          label="View public page"
          onPress={() => openWeb(`/players/${player.handle}`)}
          testID="performance-public-page"
        />
        <Button
          kind="quiet"
          label="Create artwork"
          onPress={onArtwork}
          testID="performance-artwork"
        />
      </ScreenBand>

      <View
        style={{
          paddingTop: tokens.space["5"],
          paddingLeft: edges.left + inset,
          paddingRight: edges.right + inset,
          gap: tokens.space["4"],
        }}
      >
        {failure ? (
          <ErrorState
            compact
            onRetry={() => {
              setFailure(undefined);
              setAttempt((value) => value + 1);
            }}
            reference={failure}
            text="Your rated matches could not load."
          />
        ) : null}
        {loading && !performance ? (
          <LoadingState
            count={3}
            label="Loading your performance"
            loading
            skeleton="card"
          />
        ) : null}

        {headline.length ? (
          <Card>
            <FactGrid facts={headline} />
          </Card>
        ) : null}

        <MemberOrganizationCard />

        <Card style={styles.rowCard}>
          <Row
            accessibilityHint="Opens your picks on pro matches"
            icon="podium"
            onPress={onPredictions}
            summary={picks}
            testID="performance-picks"
            title="My picks"
          />
        </Card>

        <Card>
          <CardHead title="Form report" />
          <Text tone="text-2">
            {profile?.shortBio ?? formReport(player.displayName, summary)}
          </Text>
          {profile?.sourceLabel ? (
            <Text tone="text-3" variant="micro">
              {`${profile.sourceLabel} · ${profile.evidenceCount} evidence ${profile.evidenceCount === 1 ? "source" : "sources"}`}
            </Text>
          ) : null}
        </Card>

        {loading && !performance ? null : (
          <RatingHistoryCard history={history} summary={summary} />
        )}

        {history.length ? (
          <Card>
            <CardHead title="More than wins and losses" />
            <FactGrid facts={depthFacts(summary)} />
            <PartnerList partners={summary.partners} />
          </Card>
        ) : null}

        <FormCard summary={summary} />

        {history.length ? <ImpactCard summary={summary} /> : null}

        {professional && professionalFacts.length ? (
          <Card>
            <CardHead title="Pro match figures" />
            <FactGrid facts={professionalFacts} />
            <Text tone="text-2" variant="phone-meta">
              {`Based on ${professional.matches} tracked professional ${professional.matches === 1 ? "match" : "matches"}.`}
            </Text>
          </Card>
        ) : null}

        {summary.biggestUpset || summary.toughestLoss ? (
          <View style={{ gap: tokens.space["2"] }}>
            <SectionHead title="Results that stood out" />
            <View style={[styles.wrap, { gap: tokens.space["3"] }]}>
              {summary.biggestUpset ? (
                <MomentCard
                  line="Won from the lower chance before the match."
                  match={summary.biggestUpset}
                  personId={player.id}
                  title="Biggest upset"
                />
              ) : null}
              {summary.toughestLoss ? (
                <MomentCard
                  line="Favored before the opening serve."
                  match={summary.toughestLoss}
                  personId={player.id}
                  title="Toughest loss"
                />
              ) : null}
            </View>
          </View>
        ) : null}

        {intelligence?.upcomingEvents.length ? (
          <View style={{ gap: tokens.space["2"] }}>
            <SectionHead title="Where to watch next" />
            <Card style={styles.rowCard}>
              {intelligence.upcomingEvents.map((event) => (
                <Row
                  accessibilityHint="Opens the event on the web"
                  icon="tournament"
                  key={event.id}
                  onPress={() => openWeb(`/events/${event.slug}`)}
                  summary={[
                    eventDateText(event.startsOn) ?? "Date to be announced",
                    [event.location, event.countryCode]
                      .filter(Boolean)
                      .join(", "),
                    event.watchOptions.length
                      ? `Watch on ${event.watchOptions.map((option) => option.label).join(" and ")}`
                      : null,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                  title={event.name}
                />
              ))}
            </Card>
          </View>
        ) : null}

        {history.length ? (
          <View style={{ gap: tokens.space["3"] }}>
            <SectionHead title="Rated matches" />
            <Segmented
              label="Matches shown"
              onChange={setResultRange}
              options={RESULT_RANGES.map((range) => ({
                value: range,
                label:
                  range === "all" ? `All ${history.length}` : `Last ${range}`,
              }))}
              testID="performance-range"
              value={resultRange}
            />
            {visibleResults.map((match) => (
              <RatedMatchCard
                key={match.id}
                match={match}
                participantProfiles={participantProfiles}
                personId={player.id}
              />
            ))}
          </View>
        ) : null}

        {profile?.biography || profile?.collegeName || profile?.hometown ? (
          <Card>
            <CardHead title="Player bio" />
            {profile.biography ? (
              <Text tone="text-2">{profile.biography}</Text>
            ) : null}
            {profile.hometown ? (
              <View>
                <Text tone="text-2" variant="phone-meta">
                  Hometown
                </Text>
                <Text weight={600}>{profile.hometown}</Text>
              </View>
            ) : null}
            {profile.collegeName ? (
              <View>
                <Text tone="text-2" variant="phone-meta">
                  College
                </Text>
                <Text weight={600}>{profile.collegeName}</Text>
              </View>
            ) : null}
          </Card>
        ) : null}

        <View style={{ gap: tokens.space["2"] }}>
          <SectionHead title="Your profile" />
          <Card style={styles.rowCard}>
            <View
              style={{
                paddingHorizontal: tokens.space["4"],
                paddingVertical: tokens.space["3"],
                gap: tokens.space["1"],
              }}
            >
              <Text weight={600}>
                {settings?.profile.onboardingStatus === "complete"
                  ? "Keep your story and artwork current"
                  : "Tell Duna how you play"}
              </Text>
              <Text tone="text-2" variant="phone-meta">
                Add playing details, connect match sources, and submit two to
                five high-resolution playing photos for your Duna artwork.
              </Text>
              {settings ? (
                <Text tone="text-2" variant="phone-meta">
                  {`Profile ${settings.profile.onboardingStatus.replaceAll("-", " ")} · ${settings.sourceConnections.length} match ${settings.sourceConnections.length === 1 ? "source" : "sources"} connected`}
                </Text>
              ) : null}
            </View>
            <Row
              icon="you"
              onPress={onEditProfile}
              summary="Playing details, identity and match sources"
              testID="performance-edit-profile"
              title="Edit player details"
            />
            <Row
              icon="highlight"
              onPress={onArtwork}
              summary="Your reviewable artwork package"
              title="Player artwork"
            />
          </Card>
        </View>

        <PlayerCalendarSettings
          bookings={calendarBookings}
          palette={calendarPalette}
        />

        <TournamentPasses palette={passPalette} />

        <View style={{ gap: tokens.space["2"] }}>
          <SectionHead title="More" />
          <Card style={styles.rowCard}>
            <Row
              accessibilityHint="Opens your private health and recovery timeline"
              icon="heart-rate"
              onPress={onHealth}
              summary="Private recovery context beside your matches. Never on your public profile."
              testID="performance-health"
              title="Health"
            />
            <Row icon="wallet" onPress={onWallet} title="Wallet and payments" />
            <Row
              icon="podium"
              onPress={onPredictions}
              summary={picks}
              title="My picks"
            />
            {SETTINGS_LINKS.map((link) =>
              // Premium has its own screen in the app; the rest are on the web.
              link.anchor === "#membership" && onPremium ? (
                <Row
                  icon={link.icon}
                  key={link.title}
                  onPress={onPremium}
                  title={link.title}
                />
              ) : (
                <Row
                  accessibilityHint="Opens on the web"
                  icon={link.icon}
                  key={link.title}
                  onPress={
                    mode === "preview"
                      ? undefined
                      : () => openWeb(`/app/settings${link.anchor}`)
                  }
                  summary={
                    mode === "preview" ? "Off in this preview build" : undefined
                  }
                  title={link.title}
                />
              ),
            )}
          </Card>
          {signOut ? (
            <Button
              kind="quiet"
              label="Sign out"
              onPress={() => void signOut()}
              testID="performance-sign-out"
            />
          ) : null}
        </View>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  row: { flexDirection: "row", alignItems: "center" },
  stacked: { flexDirection: "column", alignItems: "flex-start" },
  wrap: { flexDirection: "row", flexWrap: "wrap" },
  photo: { width: "100%", aspectRatio: 16 / 9 },
  rowCard: { padding: 4, gap: 0 },
});
