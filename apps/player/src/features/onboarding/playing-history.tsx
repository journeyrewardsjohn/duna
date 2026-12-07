/**
 * "Is this your playing history?" on native (the web's is
 * `apps/web/components/player/onboarding/playing-history.tsx`): unclaimed
 * profiles Duna built from imported results that may be the player's, one
 * glass card each in a row that pages with a swipe. A card shows the name
 * and photo, home region, years active, events, matches, best finish, the
 * most recent events with partner and finish, and usual partners. "That's
 * me" picks a card (several when the player was imported twice) with a
 * selection haptic; one request then goes for review with the legal name
 * and date of birth the review checks, landing with a confirming haptic.
 * Cards rise in once (a fade with reduced motion). Nothing names where the
 * results came from, and nothing is linked until Duna has reviewed it.
 */
import { Modal, Platform, ScrollView, StyleSheet, View } from "react-native";
import { DateTimePicker } from "@expo/ui/community/datetime-picker";
import type {
  PlayingHistoryCandidate,
  RatingOnboardingSubject,
} from "@duna/api";
import { report } from "@duna/observability";
import {
  Icon,
  Numerals,
  Rise,
  Surface,
  Text,
  Title,
  useHaptics,
  useTheme,
} from "@duna/ui/native";
import * as Crypto from "expo-crypto";
import { StatusBar } from "expo-status-bar";
import { useEffect, useRef, useState } from "react";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { DunaApiClient } from "../../../mobile-api";
import { displayError } from "../../shared/display-error";
import { PersonAvatar } from "../../shared/PersonAvatar";
import { GlassIconButton } from "../../app/BrandBand";
import { ActionButton, GlassField, GlassPanel, Note } from "./parts";

export const HISTORY_SENT_COPY =
  "We’ll confirm it’s you. Once we have, your past results count toward your Duna Rating. Until the review is done, nothing changes.";

function yearSpan(snapshot: PlayingHistoryCandidate["snapshot"]) {
  const { firstYear, lastYear } = snapshot;
  if (firstYear === null) return null;
  return lastYear !== null && lastYear !== firstYear
    ? `${firstYear}–${lastYear}`
    : String(firstYear);
}

type ClaimSubject = Pick<
  RatingOnboardingSubject,
  "displayName" | "legalGivenName" | "legalFamilyName" | "hasBirthDate"
>;

export function PlayingHistoryCards({
  client,
  candidates,
  subject,
  sent,
  onSent,
}: {
  readonly client: DunaApiClient;
  readonly candidates: readonly PlayingHistoryCandidate[];
  readonly subject: ClaimSubject;
  readonly sent: readonly string[];
  readonly onSent: (handles: readonly string[]) => void;
}) {
  const { tokens } = useTheme();
  const haptics = useHaptics();
  const [width, setWidth] = useState(0);
  const [picked, setPicked] = useState<readonly string[]>([]);
  const [dismissed, setDismissed] = useState<readonly string[]>([]);
  const shown = candidates.filter(
    (candidate) => !dismissed.includes(candidate.handle),
  );
  const gap = tokens.space["3"];
  const cardWidth =
    shown.length > 1 ? Math.max(260, Math.round(width * 0.88)) : width;

  if (shown.length === 0) {
    return (
      <Note live>
        No problem. Your Duna Rating starts from your answers and settles as you
        play.
      </Note>
    );
  }

  return (
    <View
      onLayout={(event) => setWidth(event.nativeEvent.layout.width)}
      style={{ gap: tokens.space["4"] }}
    >
      {width > 0 ? (
        <ScrollView
          accessibilityLabel="Playing histories that may be yours"
          contentContainerStyle={{ gap }}
          decelerationRate="fast"
          horizontal
          onMomentumScrollEnd={() => haptics.selection()}
          showsHorizontalScrollIndicator={false}
          snapToAlignment="start"
          snapToInterval={cardWidth + gap}
        >
          {shown.map((candidate, index) => {
            const on = picked.includes(candidate.handle);
            const waiting =
              candidate.requested || sent.includes(candidate.handle);
            return (
              <Rise delay={index * 60} key={candidate.personId}>
                <HistoryCard
                  candidate={candidate}
                  onNotMe={() => {
                    haptics.selection();
                    setPicked((current) =>
                      current.filter((each) => each !== candidate.handle),
                    );
                    setDismissed((current) => [...current, candidate.handle]);
                  }}
                  onToggle={() => {
                    haptics.selection();
                    setPicked((current) =>
                      current.includes(candidate.handle)
                        ? current.filter((each) => each !== candidate.handle)
                        : [...current, candidate.handle],
                    );
                  }}
                  picked={on}
                  waiting={waiting}
                  width={cardWidth}
                />
              </Rise>
            );
          })}
        </ScrollView>
      ) : null}
      {shown.length > 1 ? (
        <Note icon="chevron-right">
          Swipe to see each one. If more than one is you, pick them all: Duna
          reviews them together.
        </Note>
      ) : null}
      {picked.length > 0 ? (
        <HistoryClaim
          client={client}
          handles={picked}
          onSent={() => {
            onSent(picked);
            setPicked([]);
          }}
          subject={subject}
        />
      ) : null}
      {sent.length > 0 && picked.length === 0 ? (
        <Note icon="verified" live tone="strong">
          {`Sent for review. ${HISTORY_SENT_COPY}`}
        </Note>
      ) : null}
    </View>
  );
}

function HistoryCard({
  candidate,
  picked,
  waiting,
  width,
  onToggle,
  onNotMe,
}: {
  readonly candidate: PlayingHistoryCandidate;
  readonly picked: boolean;
  readonly waiting: boolean;
  readonly width: number;
  readonly onToggle: () => void;
  readonly onNotMe: () => void;
}) {
  const { colors, tokens } = useTheme();
  const { snapshot } = candidate;
  const span = yearSpan(snapshot);
  const stats = [
    span ? { label: "Years", value: span } : null,
    { label: "Events", value: String(snapshot.events) },
    { label: "Matches", value: String(snapshot.matches) },
    snapshot.bestFinish
      ? { label: "Best finish", value: snapshot.bestFinish.label }
      : null,
  ].filter((stat): stat is { label: string; value: string } => stat !== null);
  return (
    <GlassPanel
      style={[
        { width },
        picked ? { borderColor: tokens.brand.dune, borderWidth: 2 } : undefined,
      ]}
    >
      <View style={{ gap: tokens.space["4"] }}>
        <View style={[styles.row, { gap: tokens.space["3"] }]}>
          <PersonAvatar
            name={candidate.displayName}
            photoUrl={candidate.avatarUrl ?? undefined}
            size={56}
          />
          <View style={[styles.fill, { gap: 2 }]}>
            <Text
              accessibilityRole="header"
              numberOfLines={2}
              style={{ color: colors["on-sf"] }}
              variant="phone-body"
              weight={600}
            >
              {candidate.displayName}
            </Text>
            {candidate.region ? (
              <View style={[styles.row, { gap: tokens.space["1"] }]}>
                <Icon color={colors["on-sf-muted"]} name="pin" size="chip" />
                <Text
                  numberOfLines={1}
                  style={[styles.shrink, { color: colors["on-sf-muted"] }]}
                  variant="phone-meta"
                >
                  {candidate.region}
                </Text>
              </View>
            ) : null}
          </View>
          {picked ? (
            <Icon color={tokens.brand.dune} name="success" size="control" />
          ) : null}
        </View>

        <View
          style={[
            styles.stats,
            {
              gap: tokens.space["3"],
              paddingVertical: tokens.space["3"],
              borderColor: colors["glass-edge"],
            },
          ]}
        >
          {stats.map((stat) => (
            <View key={stat.label} style={styles.stat}>
              <Text
                style={{ color: colors["on-sf-muted"] }}
                variant="phone-meta"
              >
                {stat.label}
              </Text>
              <Numerals
                family="ui"
                style={{ color: colors["on-sf"] }}
                variant="figure-sm"
                weight={600}
              >
                {stat.value}
              </Numerals>
            </View>
          ))}
        </View>

        {snapshot.bestFinish ? (
          <Note icon="medal" tone="strong">
            {`${snapshot.bestFinish.label} at ${snapshot.bestFinish.event}${snapshot.bestFinish.year ? `, ${snapshot.bestFinish.year}` : ""}`}
          </Note>
        ) : null}

        {snapshot.recentEvents.length > 0 ? (
          <View style={{ gap: tokens.space["2"] }}>
            <Text
              style={{ color: colors["on-sf-muted"] }}
              variant="phone-meta"
              weight={600}
            >
              Most recent
            </Text>
            {snapshot.recentEvents.map((event, row) => (
              <View
                key={`${event.name}-${event.date}-${row}`}
                style={[styles.row, { gap: tokens.space["3"] }]}
              >
                <View style={styles.fill}>
                  <Text
                    numberOfLines={1}
                    style={{ color: colors["on-sf"] }}
                    variant="phone-meta"
                    weight={600}
                  >
                    {event.name}
                  </Text>
                  <Text
                    numberOfLines={1}
                    style={{ color: colors["on-sf-muted"] }}
                    variant="phone-meta"
                  >
                    {[
                      event.date?.slice(0, 4),
                      event.partner ? `with ${event.partner}` : null,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </Text>
                </View>
                {event.finish ? (
                  <Numerals
                    family="ui"
                    style={{ color: colors["on-sf"] }}
                    variant="figure-sm"
                    weight={600}
                  >
                    {event.finish}
                  </Numerals>
                ) : null}
              </View>
            ))}
          </View>
        ) : null}

        {snapshot.partners.length > 0 ? (
          <Note icon="partner">
            {`Usually with ${snapshot.partners.map((partner) => partner.name).join(", ")}`}
          </Note>
        ) : null}

        {waiting ? (
          <Note icon="check" tone="strong">
            Sent for review
          </Note>
        ) : (
          <View style={[styles.wrap, { gap: tokens.space["2"] }]}>
            <ActionButton
              icon={picked ? "check" : undefined}
              kind={picked ? "primary" : "quiet"}
              label="That’s me"
              onPress={onToggle}
            />
            <ActionButton kind="text" label="Not me" onPress={onNotMe} />
          </View>
        )}
      </View>
    </GlassPanel>
  );
}

function isoDay(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function HistoryClaim({
  client,
  handles,
  subject,
  onSent,
}: {
  readonly client: DunaApiClient;
  readonly handles: readonly string[];
  readonly subject: ClaimSubject;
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
      await client.player.ratingOnboarding.claimPlayingHistory.mutate({
        targetHandles: [...handles],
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
      report(reason, {
        event: "player.rating_onboarding.history_claim_failed",
      });
      setError(displayError(reason));
      key.current = Crypto.randomUUID();
    } finally {
      setBusy(false);
    }
  };

  return (
    <GlassPanel>
      <View style={{ gap: tokens.space["3"] }}>
        <Note>
          {`Duna checks your legal name${needsBirthDate ? " and date of birth" : ""} before anything is added to your profile. Once it’s confirmed, these results count toward your Duna Rating.`}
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
          label={
            handles.length > 1
              ? `Send ${handles.length} profiles for review`
              : "Send for review"
          }
          onPress={() => void send()}
        />
      </View>
    </GlassPanel>
  );
}

/**
 * Profile → Find my playing history: the same cards on their own full
 * screen, for a player who skipped the onboarding step or wants to look
 * again. Ranked with the answers already saved.
 */
export function PlayingHistorySheet({
  client,
  subject,
  visible,
  onClose,
}: {
  readonly client: DunaApiClient;
  readonly subject: RatingOnboardingSubject;
  readonly visible: boolean;
  readonly onClose: () => void;
}) {
  const { colors, tokens } = useTheme();
  const insets = useSafeAreaInsets();
  const [found, setFound] = useState<
    readonly PlayingHistoryCandidate[] | undefined
  >();
  const [error, setError] = useState<string>();
  const [sent, setSent] = useState<readonly string[]>([]);

  useEffect(() => {
    if (!visible) return;
    let live = true;
    setFound(undefined);
    setError(undefined);
    client.player.ratingOnboarding.playingHistory
      .query({
        level: subject.level,
        yearsPlaying: subject.yearsPlaying,
        tourIds: subject.proTours.map((tour) => tour.tourId),
        collegeName: subject.collegeName,
      })
      .then((answer) => {
        if (live) setFound(answer.candidates);
      })
      .catch((reason: unknown) => {
        report(reason, { event: "player.playing_history.load_failed" });
        if (live) setError(displayError(reason));
      });
    return () => {
      live = false;
    };
  }, [client, subject, visible]);

  return (
    <Modal
      animationType="slide"
      onRequestClose={onClose}
      presentationStyle="fullScreen"
      statusBarTranslucent
      visible={visible}
    >
      <StatusBar style="light" />
      <Surface radius="none" style={styles.fill} variant="night-court">
        <View
          style={[
            styles.sheetHeader,
            {
              paddingTop: insets.top + tokens.space["2"],
              paddingHorizontal: tokens.space["4"],
            },
          ]}
        >
          <GlassIconButton icon="close" label="Close" onPress={onClose} />
        </View>
        <ScrollView
          contentContainerStyle={{
            padding: tokens.space["6"],
            paddingBottom: Math.max(insets.bottom, tokens.space["6"]),
            gap: tokens.space["4"],
          }}
          keyboardShouldPersistTaps="handled"
        >
          <Title style={{ color: colors["on-sf"] }}>
            {found && found.length === 0
              ? "Find my playing history"
              : "Is this your playing history?"}
          </Title>
          <Text style={{ color: colors["on-sf-muted"] }} variant="phone-body">
            {found && found.length === 0
              ? "We haven’t found results under your name yet. As more events come into Duna, check back here."
              : "We found results that may be yours. If they are, they’ll count toward your Duna Rating once we’ve confirmed it’s you."}
          </Text>
          {error ? (
            <Note icon="alert" live tone="strong">
              {error}
            </Note>
          ) : found === undefined ? (
            <Note live>Looking…</Note>
          ) : found.length > 0 ? (
            <PlayingHistoryCards
              candidates={found}
              client={client}
              onSent={(handles) =>
                setSent((current) => [...current, ...handles])
              }
              sent={sent}
              subject={subject}
            />
          ) : null}
          <ActionButton kind="text" label="Done" onPress={onClose} />
        </ScrollView>
      </Surface>
    </Modal>
  );
}

const styles = StyleSheet.create({
  sheetHeader: { flexDirection: "row", justifyContent: "flex-end" },
  fill: { flex: 1, minWidth: 0 },
  shrink: { flexShrink: 1 },
  row: { flexDirection: "row", alignItems: "center" },
  wrap: { flexDirection: "row", flexWrap: "wrap", alignItems: "center" },
  stats: {
    flexDirection: "row",
    flexWrap: "wrap",
    borderTopWidth: StyleSheet.hairlineWidth,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  stat: { flexGrow: 1, flexBasis: "22%", minWidth: 64 },
});
