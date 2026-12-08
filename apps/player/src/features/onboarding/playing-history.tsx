/**
 * "Is this your playing history?" on native (the web's is
 * `apps/web/components/player/onboarding/playing-history.tsx`):
 *
 *   reveal   "We found your playing history" (or "your pro profile"): the
 *            celebration `OutcomeMoment` on Night court (the mark builds and
 *            a Golden hour powder blooms), the best finish and the big
 *            numbers counting up on glass, `confirmed(2)` as the mark lands.
 *   cards    white cards in a row that pages sideways and peeks the next
 *            card; "That's me" full width, "Not me" as text.
 *   confirm  what Duna holds, read-only (legal name with "Edit", date of
 *            birth); only what is missing is asked, with system autofill.
 *   sent     "That's you": the same moment again (powder and the mark) and
 *            a success haptic. A pro claim goes straight on to "Verify it's
 *            you".
 *   verify   pro claims only: Stripe's hosted check in the in-app browser
 *            (`useProIdentityCheck`); the claim waits for it. "Not now"
 *            sends it to review marked unverified, which a Super Admin may
 *            still approve. Its status is said in a `StatusChip`, with the
 *            Rally loader while a check is under way.
 *
 * Nothing names where the results came from, and nothing is linked until
 * Duna has reviewed it. `usePlayingHistoryStep` returns the step's title,
 * line, answers and actions (and, for the two celebration beats, its own
 * hero), so the onboarding and Profile → Find my playing history (an
 * adaptive native sheet) lay it out the same way.
 */
import { ScrollView, StyleSheet, View } from "react-native";
import type {
  PlayingHistoryCandidate,
  RatingOnboardingSubject,
} from "@duna/api";
import { report } from "@duna/observability";
import { StatusBar } from "expo-status-bar";
import {
  AdaptiveSheet,
  CloseControl,
  Glass,
  Icon,
  LoadingState,
  Numerals,
  OutcomeMoment,
  RallyLoader,
  Rise,
  StatusChip,
  Text,
  ThemeOverride,
  Title,
  useCountUp,
  useHaptics,
  useTheme,
  type StatusTone,
} from "@duna/ui/native";
import * as Crypto from "expo-crypto";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { DunaApiClient } from "../../../mobile-api";
import { displayError } from "../../shared/display-error";
import { PersonAvatar } from "../../shared/PersonAvatar";
import { BirthDateFields, EMPTY_BIRTH_DATE } from "./identity-fields";
import {
  PRO_IDENTITY_WHY,
  useProIdentityCheck,
} from "../identity/use-pro-identity-check";
import {
  formatBirthDate,
  parseBirthDate,
  type BirthDateParts,
} from "./onboarding-model";
import { ActionButton, Field, HeroCard, Note, Panel } from "./parts";

export const HISTORY_SENT_COPY =
  "Your results count once we’ve confirmed it’s you.";

/** What Duna already holds about the player claiming. */
export interface ClaimIdentity {
  readonly displayName: string;
  readonly legalGivenName: string | null;
  readonly legalFamilyName: string | null;
  readonly birthDate: string | null;
}

function yearSpan(snapshot: PlayingHistoryCandidate["snapshot"]) {
  const { firstYear, lastYear } = snapshot;
  if (firstYear === null) return null;
  return lastYear !== null && lastYear !== firstYear
    ? `${firstYear}–${String(lastYear).slice(2)}`
    : String(firstYear);
}

export interface HistoryStepView {
  readonly title: string;
  readonly lead: string;
  /**
   * The celebration beats bring their own hero (the `OutcomeMoment` with
   * the title on it); otherwise the caller draws `HeroCard` from `title`
   * and `lead`.
   */
  readonly hero?: ReactNode;
  readonly body: ReactNode;
  readonly footer: ReactNode;
}

/** The ID check's state in words, for its status chip. */
const ID_STATUS: Readonly<
  Record<string, { readonly label: string; readonly tone: StatusTone }>
> = {
  "not-started": { label: "Not started", tone: "neutral" },
  "in-progress": { label: "Being checked", tone: "warn" },
  verified: { label: "Verified", tone: "ok" },
  "needs-another-try": { label: "Needs another try", tone: "warn" },
};

type Phase = "reveal" | "cards" | "confirm" | "sent" | "verify";

/**
 * The step's phases (see the file comment): reveal → cards → confirm →
 * sent (→ verify for a pro claim). The caller lays out title, line, body
 * and footer, so the onboarding and the Profile sheet match.
 */
export function usePlayingHistoryStep({
  client,
  candidates,
  identity,
  sent,
  onSent,
  onFinish,
  finishLabel = "Continue",
}: {
  readonly client: DunaApiClient;
  readonly candidates: readonly PlayingHistoryCandidate[];
  readonly identity: ClaimIdentity;
  readonly sent: readonly string[];
  readonly onSent: (handles: readonly string[]) => void;
  readonly onFinish: () => void;
  readonly finishLabel?: string;
}): HistoryStepView {
  const { colors, tokens } = useTheme();
  const haptics = useHaptics();
  const [phase, setPhase] = useState<Phase>("reveal");
  const [picked, setPicked] = useState<readonly string[]>([]);
  const [dismissed, setDismissed] = useState<readonly string[]>([]);
  const [width, setWidth] = useState(0);
  const parts = identity.displayName.trim().split(/\s+/);
  const knownName = Boolean(
    identity.legalGivenName && identity.legalFamilyName,
  );
  const [editingName, setEditingName] = useState(!knownName);
  const [given, setGiven] = useState(identity.legalGivenName ?? parts[0] ?? "");
  const [family, setFamily] = useState(
    identity.legalFamilyName ?? parts.slice(1).join(" "),
  );
  const [birth, setBirth] = useState<BirthDateParts>(EMPTY_BIRTH_DATE);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [claim, setClaim] = useState<{
    readonly jobId: string;
    readonly professional: boolean;
  }>();
  const key = useRef(Crypto.randomUUID());

  const shown = candidates.filter(
    (candidate) => !dismissed.includes(candidate.handle),
  );
  const open = shown.filter(
    (candidate) => !candidate.requested && !sent.includes(candidate.handle),
  );
  const pro = candidates.some((candidate) => candidate.professional);
  const top = candidates[0];
  // The numbers count up on the moment's beat (reduced motion: final).
  const events = useCountUp(top?.snapshot.events ?? 0, {
    delay: 620,
    from: 0,
    still: phase !== "reveal",
  });
  const matches = useCountUp(top?.snapshot.matches ?? 0, {
    delay: 740,
    from: 0,
    still: phase !== "reveal",
  });
  const parsedBirth = parseBirthDate(birth);
  const ready =
    given.trim().length > 0 &&
    family.trim().length > 0 &&
    (Boolean(identity.birthDate) || parsedBirth.ok);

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
      const result =
        await client.player.ratingOnboarding.claimPlayingHistory.mutate({
          targetHandles: [...picked],
          ...(editingName || !knownName
            ? { legalGivenName: given.trim(), legalFamilyName: family.trim() }
            : {}),
          ...(!identity.birthDate && parsedBirth.ok
            ? { birthDate: parsedBirth.value }
            : {}),
          idempotencyKey: key.current,
        });
      haptics.confirmed(2);
      onSent(picked);
      setClaim({
        jobId: result.jobId,
        professional: result.identityVerification === "unverified",
      });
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

  // The ID check on a pro claim; nothing is read until there is one.
  const identityCheck = useProIdentityCheck({
    claimId: claim?.professional ? claim.jobId : undefined,
    client,
  });
  const verified = identityCheck.status === "verified";
  const identityUnavailable = identityCheck.view?.configured === false;
  const inReview = identityCheck.view?.claimStatus === "review-required";
  const lastIdentityStatus = useRef(identityCheck.status);
  useEffect(() => {
    if (lastIdentityStatus.current === identityCheck.status) return;
    lastIdentityStatus.current = identityCheck.status;
    if (identityCheck.status === "verified") haptics.confirmed(2);
    if (identityCheck.status === "needs-another-try") haptics.refused();
  }, [identityCheck.status, haptics]);
  const verifyNote = identityUnavailable
    ? "ID checks aren’t switched on yet. Duna reviews your claim without one."
    : identityCheck.status === "in-progress"
      ? "Your ID is being checked. This usually takes a minute."
      : identityCheck.status === "needs-another-try"
        ? "That check didn’t go through. Try again in good light with your whole ID in view."
        : inReview && !verified
          ? "Duna reviews your claim without an ID check."
          : identityCheck.error;
  // "Not now" (or finishing without a check) sends the claim to review,
  // marked unverified.
  const finishVerify = async () => {
    if (identityCheck.view?.claimStatus === "identity-required") {
      if (!(await identityCheck.sendWithoutVerifying())) return;
    }
    onFinish();
  };

  /** A celebration beat's hero: the mark builds, powder blooms, words first. */
  const moment = (
    title: string,
    lead: string,
    children: ReactNode,
    onBuilt?: () => void,
  ) => (
    <OutcomeMoment
      kind="won"
      onMarkBuilt={onBuilt}
      powder="golden"
      powderAmount="bloom"
      radius="panel"
      size="band"
      testID="playing-history-moment"
    >
      <View style={{ gap: tokens.space["2"], alignItems: "center" }}>
        <Title
          nativeID="rating-onboarding-question"
          size={28}
          style={{ color: colors["on-sf"], textAlign: "center" }}
        >
          {title}
        </Title>
        <Text
          style={{ color: colors["on-sf-muted"], textAlign: "center" }}
          variant="phone-body"
        >
          {lead}
        </Text>
        {children}
      </View>
    </OutcomeMoment>
  );

  if (phase === "reveal" && top) {
    const best = top.snapshot.bestFinish;
    const title = pro
      ? "We found your pro profile"
      : "We found your playing history";
    const lead = [top.displayName, top.region, yearSpan(top.snapshot)]
      .filter(Boolean)
      .join(" · ");
    return {
      title,
      lead,
      hero: moment(
        title,
        lead,
        <Glass style={{ alignSelf: "stretch", marginTop: tokens.space["3"] }}>
          <View style={{ gap: tokens.space["3"] }}>
            {best ? (
              <Rise>
                <View style={[styles.row, { gap: tokens.space["3"] }]}>
                  <Icon color={tokens.brand.dune} name="medal" size="nav" />
                  <View style={styles.fill}>
                    <Numerals
                      family="mono"
                      style={{
                        color: colors["on-sf"],
                        fontSize: 40,
                        lineHeight: 46,
                      }}
                      variant="figure-xl"
                      weight={600}
                    >
                      {best.label}
                    </Numerals>
                    <Text
                      style={{ color: colors["on-sf-muted"] }}
                      variant="phone-meta"
                    >
                      {`Best finish · ${best.event}${best.year ? `, ${best.year}` : ""}`}
                    </Text>
                  </View>
                </View>
              </Rise>
            ) : null}
            <View style={[styles.row, { gap: tokens.space["6"] }]}>
              {(
                [
                  ["events", events, top.snapshot.events],
                  ["matches", matches, top.snapshot.matches],
                ] as const
              ).map(([label, shownValue, total]) => (
                <View
                  accessibilityLabel={`${total} ${label}`}
                  accessible
                  key={label}
                >
                  <Numerals
                    family="ui"
                    style={{ color: colors["on-sf"] }}
                    variant="figure-xl"
                    weight={600}
                  >
                    {String(shownValue)}
                  </Numerals>
                  <Text
                    style={{ color: colors["on-sf-muted"] }}
                    variant="phone-meta"
                  >
                    {label}
                  </Text>
                </View>
              ))}
            </View>
          </View>
        </Glass>,
        () => haptics.confirmed(2),
      ),
      body: null,
      footer: (
        <ActionButton label="Take a look" onPress={() => setPhase("cards")} />
      ),
    };
  }

  if (phase === "sent") {
    const lead = claim?.professional
      ? "One more step: verify your ID."
      : HISTORY_SENT_COPY;
    return {
      title: "That’s you",
      lead,
      hero: moment(
        "That’s you",
        lead,
        <Text
          style={{
            color: colors["on-sf"],
            textAlign: "center",
            marginTop: tokens.space["2"],
          }}
          variant="phone-meta"
          weight={600}
        >
          {claim?.professional
            ? "It goes to review once you’ve verified your ID."
            : "Sent for review. We’ll let you know when it’s done."}
        </Text>,
      ),
      body: null,
      footer: claim?.professional ? (
        <ActionButton
          label="Verify it’s you"
          onPress={() => setPhase("verify")}
        />
      ) : (
        <ActionButton label={finishLabel} onPress={onFinish} />
      ),
    };
  }

  if (phase === "verify") {
    const settled = verified || inReview || identityUnavailable;
    const status = ID_STATUS[identityCheck.status] ?? ID_STATUS["not-started"]!;
    const checking =
      identityCheck.status === "in-progress" || identityCheck.busy;
    return {
      title: "Verify it’s you",
      lead: PRO_IDENTITY_WHY,
      body: (
        <View style={{ gap: tokens.space["3"] }}>
          <View
            accessibilityLiveRegion="polite"
            style={[styles.row, { gap: tokens.space["2"] }]}
          >
            {identityUnavailable ? (
              <StatusChip>Not switched on yet</StatusChip>
            ) : (
              <StatusChip tone={status.tone}>{status.label}</StatusChip>
            )}
            {checking && !verified ? (
              <RallyLoader label="Checking your ID" size={20} />
            ) : null}
          </View>
          {verifyNote ? (
            <Note icon="info" live tone="strong">
              {verifyNote}
            </Note>
          ) : null}
          {verified ? (
            <Note icon="verified" live tone="strong">
              Verified. Duna reviews your claim next.
            </Note>
          ) : verifyNote ? null : (
            <Panel>
              <View style={{ gap: tokens.space["3"] }}>
                <Note icon="member-card" tone="strong">
                  A passport or driver’s licence
                </Note>
                <Note icon="you" tone="strong">
                  A quick selfie to match it
                </Note>
              </View>
            </Panel>
          )}
        </View>
      ),
      footer: settled ? (
        <ActionButton
          busy={identityCheck.busy}
          label={finishLabel}
          onPress={() => void finishVerify()}
        />
      ) : (
        <>
          <ActionButton
            busy={identityCheck.busy}
            icon="verified"
            label={
              identityCheck.status === "needs-another-try"
                ? "Try again"
                : identityCheck.status === "in-progress"
                  ? "Continue the check"
                  : "Verify my ID"
            }
            onPress={() => void identityCheck.start()}
          />
          <ActionButton
            disabled={identityCheck.busy}
            kind="text"
            label="Not now"
            onPress={() => void finishVerify()}
          />
        </>
      ),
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
            <Panel compact key={candidate.personId}>
              <View style={[styles.row, { gap: tokens.space["3"] }]}>
                <PersonAvatar
                  name={candidate.displayName}
                  photoUrl={candidate.avatarUrl ?? undefined}
                  size={40}
                />
                <View style={styles.fill}>
                  <Text
                    numberOfLines={1}
                    style={{ color: colors.text }}
                    variant="phone-body"
                    weight={600}
                  >
                    {candidate.displayName}
                  </Text>
                  <Text
                    numberOfLines={1}
                    style={{ color: colors["text-2"] }}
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
            </Panel>
          ))}
          {editingName ? (
            <View
              style={
                sideBySide
                  ? [styles.row, { gap: tokens.space["3"] }]
                  : { gap: tokens.space["3"] }
              }
            >
              <Field
                autoComplete="given-name"
                label="Legal first name"
                onChangeText={setGiven}
                style={sideBySide ? styles.fill : undefined}
                textContentType="givenName"
                value={given}
              />
              <Field
                autoComplete="family-name"
                label="Legal last name"
                onChangeText={setFamily}
                style={sideBySide ? styles.fill : undefined}
                textContentType="familyName"
                value={family}
              />
            </View>
          ) : (
            <KnownRow
              action={{ label: "Edit", onPress: () => setEditingName(true) }}
              label="Legal name"
              value={`${given} ${family}`}
            />
          )}
          {identity.birthDate ? (
            <KnownRow
              label="Date of birth"
              value={formatBirthDate(identity.birthDate)}
            />
          ) : (
            <BirthDateFields onChange={setBirth} value={birth} />
          )}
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

/** Something Duna already holds, shown rather than asked again. */
function KnownRow({
  label,
  value,
  action,
}: {
  readonly label: string;
  readonly value: string;
  readonly action?: { readonly label: string; readonly onPress: () => void };
}) {
  const { colors, tokens } = useTheme();
  return (
    <Panel compact>
      <View style={[styles.row, { gap: tokens.space["3"] }]}>
        <View style={styles.fill}>
          <Text style={{ color: colors["text-2"] }} variant="phone-meta">
            {label}
          </Text>
          <Text
            style={{ color: colors.text }}
            variant="phone-body"
            weight={600}
          >
            {value}
          </Text>
        </View>
        {action ? (
          <ActionButton
            kind="text"
            label={action.label}
            onPress={action.onPress}
          />
        ) : null}
      </View>
    </Panel>
  );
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
    <Panel selected={picked} style={{ width }}>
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
              style={{ color: colors.text }}
              variant="phone-body"
              weight={600}
            >
              {candidate.displayName}
            </Text>
            <Text
              numberOfLines={1}
              style={{ color: colors["text-2"] }}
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
              borderColor: colors.line,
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
              <Text style={{ color: colors["text-2"] }} variant="phone-meta">
                {stat.label}
              </Text>
              <View style={[styles.row, { gap: 4 }]}>
                {stat.medal ? (
                  <Icon color={colors.text} name="medal" size="inline" />
                ) : null}
                <Numerals
                  family="ui"
                  style={{ color: colors.text }}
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
                style={{ color: colors.text }}
                variant="phone-meta"
                weight={600}
              >
                {event.name}
              </Text>
              <Text
                numberOfLines={1}
                style={{ color: colors["text-2"] }}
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
                  { backgroundColor: colors["surface-sunken"] },
                ]}
              >
                <Text
                  style={{ color: colors.text }}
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
              style={[styles.fill, { color: colors["text-2"] }]}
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
    </Panel>
  );
}

/**
 * Profile → Find my playing history: the same step on its own full screen,
 * for a player who skipped it or wants to look again. Ranked with the
 * answers already saved.
 */
interface PlayingHistorySheetProps {
  readonly client: DunaApiClient;
  readonly subject: RatingOnboardingSubject;
  readonly visible: boolean;
  readonly onClose: () => void;
}

/** Always dark, like the onboarding it belongs to, with a light status bar. */
export function PlayingHistorySheet(props: PlayingHistorySheetProps) {
  return (
    <ThemeOverride theme="dark">
      {props.visible ? <StatusBar style="light" /> : null}
      <PlayingHistorySheetBody {...props} />
    </ThemeOverride>
  );
}

function PlayingHistorySheetBody({
  client,
  subject,
  visible,
  onClose,
}: PlayingHistorySheetProps) {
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
    identity: {
      displayName: subject.displayName,
      legalGivenName: subject.legalGivenName,
      legalFamilyName: subject.legalFamilyName,
      birthDate: subject.birthDate,
    },
    sent,
    onSent: (handles) => setSent((current) => [...current, ...handles]),
    onFinish: onClose,
    finishLabel: "Done",
  });
  const empty = found !== undefined && found.length === 0;

  return (
    <AdaptiveSheet
      accessibilityLabel="Find my playing history"
      kind="dialog"
      onClose={onClose}
      visible={visible}
    >
      <View
        style={[styles.fillScreen, { backgroundColor: colors.ground }]}
        testID="playing-history-sheet"
      >
        <View
          style={[
            styles.sheetHeader,
            {
              paddingTop: tokens.space["3"],
              paddingHorizontal: tokens.space["4"],
            },
          ]}
        >
          <CloseControl onPress={onClose} />
        </View>
        <ScrollView
          contentContainerStyle={{
            padding: tokens.space["5"],
            gap: tokens.space["5"],
          }}
          keyboardShouldPersistTaps="handled"
        >
          {step.hero && !empty && !error ? (
            step.hero
          ) : (
            <HeroCard
              lead={
                empty
                  ? "Nothing under your name yet. Check back as events come in."
                  : step.lead
              }
              title={empty ? "Find my playing history" : step.title}
            />
          )}
          {error ? (
            <Note icon="alert" live tone="strong">
              {error}
            </Note>
          ) : (
            <LoadingState
              label="Looking for your playing history"
              loading={found === undefined}
              skeleton="card"
            >
              {empty ? null : step.body}
            </LoadingState>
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
      </View>
    </AdaptiveSheet>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, minWidth: 0 },
  fillScreen: { flex: 1 },
  row: { flexDirection: "row", alignItems: "center" },
  center: { alignItems: "center" },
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
});
