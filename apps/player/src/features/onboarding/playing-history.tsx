/**
 * "Is this your playing history?" on native (the web's is
 * `apps/web/components/player/onboarding/playing-history.tsx`), mobile
 * first: compact glass cards in a row that pages sideways and peeks the
 * next card so the swipe is obvious. A card: name, region and years on one
 * header line; events, matches and best finish (with a medal) as three big
 * figures; the two most recent events; an avatar stack of usual partners;
 * "That's me" full width and "Not me" as a text button. Picking moves to
 * one line of confirmation (legal names side by side on wider windows, the
 * system date picker), then one request goes for review with every profile
 * picked; it lands with a confirming haptic and a small powder burst.
 * Choices tick with a selection haptic; cards rise in once (a fade with
 * reduced motion). Nothing names where the results came from, and nothing
 * is linked until Duna has reviewed it.
 *
 * `usePlayingHistoryStep` returns the step's title, line, answers and
 * actions, so the onboarding and Profile → Find my playing history lay it
 * out the same way.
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
  PowderBurst,
  Rise,
  Surface,
  Text,
  Title,
  useHaptics,
  useTheme,
} from "@duna/ui/native";
import * as Crypto from "expo-crypto";
import { StatusBar } from "expo-status-bar";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { DunaApiClient } from "../../../mobile-api";
import { GlassIconButton } from "../../app/BrandBand";
import { displayError } from "../../shared/display-error";
import { PersonAvatar } from "../../shared/PersonAvatar";
import { ActionButton, GlassField, GlassPanel, Note } from "./parts";

export const HISTORY_SENT_COPY =
  "Your results count once we’ve confirmed it’s you.";

type ClaimSubject = Pick<
  RatingOnboardingSubject,
  "displayName" | "legalGivenName" | "legalFamilyName" | "hasBirthDate"
>;

function yearSpan(snapshot: PlayingHistoryCandidate["snapshot"]) {
  const { firstYear, lastYear } = snapshot;
  if (firstYear === null) return null;
  return lastYear !== null && lastYear !== firstYear
    ? `${firstYear}–${String(lastYear).slice(2)}`
    : String(firstYear);
}

function isoDay(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export interface HistoryStepView {
  readonly title: string;
  readonly lead: string;
  readonly body: ReactNode;
  readonly footer: ReactNode;
}

export function usePlayingHistoryStep({
  client,
  candidates,
  subject,
  sent,
  onSent,
  onFinish,
  finishLabel = "Continue",
}: {
  readonly client: DunaApiClient;
  readonly candidates: readonly PlayingHistoryCandidate[];
  readonly subject: ClaimSubject;
  readonly sent: readonly string[];
  readonly onSent: (handles: readonly string[]) => void;
  readonly onFinish: () => void;
  readonly finishLabel?: string;
}): HistoryStepView {
  const { colors, tokens } = useTheme();
  const haptics = useHaptics();
  const [phase, setPhase] = useState<"cards" | "confirm" | "sent">("cards");
  const [picked, setPicked] = useState<readonly string[]>([]);
  const [dismissed, setDismissed] = useState<readonly string[]>([]);
  const [width, setWidth] = useState(0);
  const parts = subject.displayName.trim().split(/\s+/);
  const [given, setGiven] = useState(subject.legalGivenName ?? parts[0] ?? "");
  const [family, setFamily] = useState(
    subject.legalFamilyName ?? parts.slice(1).join(" "),
  );
  const [birthDate, setBirthDate] = useState<Date | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const key = useRef(Crypto.randomUUID());

  const shown = candidates.filter(
    (candidate) => !dismissed.includes(candidate.handle),
  );
  const open = shown.filter(
    (candidate) => !candidate.requested && !sent.includes(candidate.handle),
  );
  const needsBirthDate = !subject.hasBirthDate;
  const ready =
    given.trim().length > 0 &&
    family.trim().length > 0 &&
    (!needsBirthDate || birthDate !== null);

  const pick = (handle: string) => {
    const next = picked.includes(handle)
      ? picked.filter((each) => each !== handle)
      : [...picked, handle];
    setPicked(next);
    // One card, or every card answered: straight to the confirmation.
    if (
      next.length > 0 &&
      open.every((candidate) => next.includes(candidate.handle))
    ) {
      setPhase("confirm");
    }
  };

  const send = async () => {
    setBusy(true);
    setError(undefined);
    try {
      await client.player.ratingOnboarding.claimPlayingHistory.mutate({
        targetHandles: [...picked],
        legalGivenName: given.trim(),
        legalFamilyName: family.trim(),
        ...(needsBirthDate && birthDate
          ? { birthDate: isoDay(birthDate) }
          : {}),
        idempotencyKey: key.current,
      });
      haptics.confirmed(1);
      onSent(picked);
      setPicked([]);
      setPhase("sent");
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

  if (phase === "sent") {
    return {
      title: "Sent for review",
      lead: HISTORY_SENT_COPY,
      body: (
        <View style={[styles.sent, { gap: tokens.space["4"] }]}>
          <PowderBurst amount="puff" style={styles.powder} tone="golden" />
          <View style={[styles.mark, { backgroundColor: tokens.brand.dune }]}>
            <Icon
              color={tokens.brand["night-court"]}
              name="verified"
              size="nav"
            />
          </View>
          <Text
            style={{ color: colors["on-sf"], textAlign: "center" }}
            variant="phone-body"
          >
            We’ll let you know when it’s done. Nothing changes until then.
          </Text>
        </View>
      ),
      footer: <ActionButton label={finishLabel} onPress={onFinish} />,
    };
  }

  if (phase === "confirm") {
    const chosen = candidates.filter((candidate) =>
      picked.includes(candidate.handle),
    );
    const sideBySide = width >= 480;
    return {
      title: "Confirm it’s you",
      lead: "We check this before anything’s added.",
      body: (
        <View
          onLayout={(event) => setWidth(event.nativeEvent.layout.width)}
          style={{ gap: tokens.space["3"] }}
        >
          {chosen.map((candidate) => (
            <GlassPanel compact key={candidate.personId}>
              <View style={[styles.row, { gap: tokens.space["3"] }]}>
                <PersonAvatar
                  name={candidate.displayName}
                  photoUrl={candidate.avatarUrl ?? undefined}
                  size={40}
                />
                <View style={styles.fill}>
                  <Text
                    numberOfLines={1}
                    style={{ color: colors["on-sf"] }}
                    variant="phone-body"
                    weight={600}
                  >
                    {candidate.displayName}
                  </Text>
                  <Text
                    numberOfLines={1}
                    style={{ color: colors["on-sf-muted"] }}
                    variant="phone-meta"
                  >
                    {[
                      `${candidate.snapshot.events} events`,
                      `${candidate.snapshot.matches} matches`,
                      yearSpan(candidate.snapshot),
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </Text>
                </View>
              </View>
            </GlassPanel>
          ))}
          <View
            style={
              sideBySide
                ? [styles.row, { gap: tokens.space["3"] }]
                : { gap: tokens.space["3"] }
            }
          >
            <GlassField
              autoComplete="given-name"
              label="Legal first name"
              onChangeText={setGiven}
              style={sideBySide ? styles.fill : undefined}
              textContentType="givenName"
              value={given}
            />
            <GlassField
              autoComplete="family-name"
              label="Legal last name"
              onChangeText={setFamily}
              style={sideBySide ? styles.fill : undefined}
              textContentType="familyName"
              value={family}
            />
          </View>
          {needsBirthDate ? (
            <View style={[styles.row, { gap: tokens.space["3"] }]}>
              <Text
                style={[styles.fill, { color: colors["on-sf"] }]}
                variant="phone-body"
                weight={600}
              >
                Date of birth
              </Text>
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
        </View>
      ),
      footer: (
        <>
          <ActionButton
            busy={busy}
            disabled={!ready}
            label={
              picked.length > 1
                ? `Send ${picked.length} for review`
                : "Send for review"
            }
            onPress={() => void send()}
          />
          <ActionButton
            kind="text"
            label="Back"
            onPress={() => setPhase("cards")}
          />
        </>
      ),
    };
  }

  const gap = tokens.space["3"];
  const cardWidth =
    shown.length > 1 ? Math.max(260, Math.round(width * 0.84)) : width;
  return {
    title: "Is this your playing history?",
    lead:
      shown.length > 1
        ? "Swipe through. Pick every one that’s you."
        : "Claim it and your results count toward your Duna Rating.",
    body:
      shown.length === 0 ? (
        <Note live>No problem. Your Duna Rating starts from your answers.</Note>
      ) : (
        <View onLayout={(event) => setWidth(event.nativeEvent.layout.width)}>
          {width > 0 ? (
            <ScrollView
              accessibilityLabel="Playing histories that may be yours"
              contentContainerStyle={{ gap }}
              decelerationRate="fast"
              horizontal
              showsHorizontalScrollIndicator={false}
              snapToAlignment="start"
              snapToInterval={cardWidth + gap}
              style={{ overflow: "visible" }}
            >
              {shown.map((candidate, index) => (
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
                    onPick={() => pick(candidate.handle)}
                    picked={picked.includes(candidate.handle)}
                    waiting={
                      candidate.requested || sent.includes(candidate.handle)
                    }
                    width={cardWidth}
                  />
                </Rise>
              ))}
            </ScrollView>
          ) : null}
        </View>
      ),
    footer:
      picked.length > 0 ? (
        <ActionButton
          label={
            picked.length > 1
              ? `Confirm ${picked.length} profiles`
              : "Confirm it’s me"
          }
          onPress={() => setPhase("confirm")}
        />
      ) : (
        <ActionButton
          kind="quiet"
          label={shown.length === 0 ? finishLabel : "None of these are me"}
          onPress={onFinish}
          testID="rating-onboarding-next"
        />
      ),
  };
}

function HistoryCard({
  candidate,
  picked,
  waiting,
  width,
  onPick,
  onNotMe,
}: {
  readonly candidate: PlayingHistoryCandidate;
  readonly picked: boolean;
  readonly waiting: boolean;
  readonly width: number;
  readonly onPick: () => void;
  readonly onNotMe: () => void;
}) {
  const { colors, tokens } = useTheme();
  const { snapshot } = candidate;
  const recent = snapshot.recentEvents.slice(0, 2);
  const partners = snapshot.partners.slice(0, 3);
  const stats: { label: string; value: string; medal?: boolean }[] = [
    { label: "Events", value: String(snapshot.events) },
    { label: "Matches", value: String(snapshot.matches) },
    {
      label: "Best",
      value: snapshot.bestFinish?.label ?? "–",
      medal: Boolean(snapshot.bestFinish),
    },
  ];
  return (
    <GlassPanel
      style={[
        { width },
        picked ? { borderColor: tokens.brand.dune, borderWidth: 2 } : null,
      ]}
    >
      <View style={{ gap: tokens.space["4"] }}>
        <View style={[styles.row, { gap: tokens.space["3"] }]}>
          <PersonAvatar
            name={candidate.displayName}
            photoUrl={candidate.avatarUrl ?? undefined}
            size={40}
          />
          <View style={styles.fill}>
            <Text
              accessibilityRole="header"
              numberOfLines={1}
              style={{ color: colors["on-sf"] }}
              variant="phone-body"
              weight={600}
            >
              {candidate.displayName}
            </Text>
            <Text
              numberOfLines={1}
              style={{ color: colors["on-sf-muted"] }}
              variant="phone-meta"
            >
              {[candidate.region, yearSpan(snapshot)]
                .filter(Boolean)
                .join(" · ")}
            </Text>
          </View>
        </View>

        <View
          style={[
            styles.stats,
            {
              paddingVertical: tokens.space["3"],
              borderColor: colors["glass-edge"],
            },
          ]}
        >
          {stats.map((stat) => (
            <View
              accessibilityLabel={`${stat.label} ${stat.value}`}
              accessible
              key={stat.label}
              style={styles.fill}
            >
              <Text
                style={{ color: colors["on-sf-muted"] }}
                variant="phone-meta"
              >
                {stat.label}
              </Text>
              <View style={[styles.row, { gap: 4 }]}>
                {stat.medal ? (
                  <Icon color={tokens.brand.dune} name="medal" size="inline" />
                ) : null}
                <Numerals
                  family="ui"
                  style={{ color: colors["on-sf"] }}
                  variant="figure"
                  weight={600}
                >
                  {stat.value}
                </Numerals>
              </View>
            </View>
          ))}
        </View>

        {recent.map((event, row) => (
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
              <View
                style={[
                  styles.finish,
                  { backgroundColor: colors["glass-fill"] },
                ]}
              >
                <Text
                  style={{ color: colors["on-sf"] }}
                  tabular
                  variant="phone-meta"
                  weight={600}
                >
                  {event.finish}
                </Text>
              </View>
            ) : null}
          </View>
        ))}

        {partners.length > 0 ? (
          <View style={[styles.row, { gap: tokens.space["2"] }]}>
            <View style={styles.row}>
              {partners.map((partner, index) => (
                <View
                  key={partner.name}
                  style={index > 0 ? { marginLeft: -8 } : undefined}
                >
                  <PersonAvatar name={partner.name} size={26} />
                </View>
              ))}
            </View>
            <Text
              numberOfLines={1}
              style={[styles.fill, { color: colors["on-sf-muted"] }]}
              variant="phone-meta"
            >
              {`With ${partners.map((partner) => partner.name).join(", ")}`}
            </Text>
          </View>
        ) : null}

        {waiting ? (
          <Note icon="check" tone="strong">
            Sent for review
          </Note>
        ) : (
          <View style={{ gap: tokens.space["1"] }}>
            <ActionButton
              icon={picked ? "check" : undefined}
              label={picked ? "Picked" : "That’s me"}
              onPress={onPick}
            />
            <ActionButton kind="text" label="Not me" onPress={onNotMe} />
          </View>
        )}
      </View>
    </GlassPanel>
  );
}

/**
 * Profile → Find my playing history: the same step on its own full screen,
 * for a player who skipped it or wants to look again. Ranked with the
 * answers already saved.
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

  const step = usePlayingHistoryStep({
    client,
    candidates: found ?? [],
    subject,
    sent,
    onSent: (handles) => setSent((current) => [...current, ...handles]),
    onFinish: onClose,
    finishLabel: "Done",
  });
  const empty = found !== undefined && found.length === 0;

  return (
    <Modal
      animationType="slide"
      onRequestClose={onClose}
      presentationStyle="fullScreen"
      statusBarTranslucent
      visible={visible}
    >
      <StatusBar style="light" />
      <Surface radius="none" style={styles.fillScreen} variant="night-court">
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
            padding: tokens.space["5"],
            gap: tokens.space["5"],
          }}
          keyboardShouldPersistTaps="handled"
        >
          <View style={{ gap: tokens.space["2"] }}>
            <Title style={{ color: colors["on-sf"] }}>
              {empty ? "Find my playing history" : step.title}
            </Title>
            <Text style={{ color: colors["on-sf-muted"] }} variant="phone-body">
              {empty
                ? "Nothing under your name yet. Check back as events come in."
                : step.lead}
            </Text>
          </View>
          {error ? (
            <Note icon="alert" live tone="strong">
              {error}
            </Note>
          ) : found === undefined ? (
            <Note live>Looking…</Note>
          ) : empty ? null : (
            step.body
          )}
        </ScrollView>
        <View
          style={{
            paddingHorizontal: tokens.space["5"],
            paddingTop: tokens.space["3"],
            paddingBottom: Math.max(insets.bottom, tokens.space["4"]),
            gap: tokens.space["2"],
          }}
        >
          {empty || error ? (
            <ActionButton label="Done" onPress={onClose} />
          ) : (
            step.footer
          )}
        </View>
      </Surface>
    </Modal>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, minWidth: 0 },
  fillScreen: { flex: 1 },
  row: { flexDirection: "row", alignItems: "center" },
  sheetHeader: { flexDirection: "row", justifyContent: "flex-end" },
  stats: {
    flexDirection: "row",
    borderTopWidth: StyleSheet.hairlineWidth,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  finish: {
    minWidth: 44,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    alignItems: "center",
  },
  sent: { alignItems: "center", justifyContent: "center", minHeight: 260 },
  powder: { position: "absolute" },
  mark: {
    width: 72,
    height: 72,
    borderRadius: 36,
    alignItems: "center",
    justifyContent: "center",
  },
});
