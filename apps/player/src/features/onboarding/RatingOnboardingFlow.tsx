/**
 * Duna Rating onboarding on native (the web's is
 * `apps/web/components/player/onboarding/onboarding-flow.tsx`): a few
 * questions that set a new player's starting Duna Rating, full screen in
 * Duna Live's language: Back, `CrestSteps` and Skip on the ground, the
 * question on a Night court hero card, the answers as white cards below it
 * and one dark button.
 *
 *   intro (who it is for, when a guardian answers for juniors)
 *   → about you (legal name and a typed date of birth; can't be skipped)
 *   → level (four tiles with the icon set's glyphs; choosing moves on)
 *   → years (a big Geist figure over a ruler that snaps to each year)
 *   → background (collegiate: the college, and optionally pro tours;
 *     professional: the Beach / Indoor `SurfaceSwitch` and tour chips)
 *   → "Is this your playing history?" (any level, the player themself;
 *     looked up quietly during the earlier answers and skipped when
 *     nothing matches)
 *   → Instagram (never for a minor; Instagram's glyph, an example card,
 *     looked up as it is typed)
 *   → the starting Duna Rating (`RatingRing`, the range, the Pro badge
 *     preview from 6.0) → saved.
 *
 * Every question can be skipped ("Skip this question"), and so can the whole
 * flow ("Skip for now" asks first, with the same explanation, and calls
 * `skip` so it stops opening by itself). The question sits beside its
 * answers on the open Duo and a wide iPad window, above them on the Duo
 * propped half-open, and in one column everywhere else. `CrestSteps` groups
 * the questions into three phases (You, Your game, Your rating). Choices
 * tick, the save lands with a confirming haptic, each question Crosses in
 * and its cards Rally once (a fade with reduced motion).
 */
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  ScrollView,
  Share,
  StyleSheet,
  View,
} from "react-native";
import {
  dunaRatingStartingRange,
  isDunaRatingPro,
  proTourStartingInputs,
  type CompetitionLevel,
} from "@duna/core";
import type {
  PlayingHistoryCandidate,
  RatingOnboardingSubject,
  UniversityResult,
} from "@duna/api";
import { report } from "@duna/observability";
import {
  Cross,
  CrossingLoader,
  Icon,
  Rally,
  Text,
  ThemeOverride,
  TitleRegion,
  useHaptics,
  useTheme,
  type GlyphName,
} from "@duna/ui/native";
import { InstagramGlyph } from "@duna/ui/native/identity";
import * as Crypto from "expo-crypto";
import { StatusBar } from "expo-status-bar";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { dunaWebUrl, type DunaApiClient } from "../../../mobile-api";
import { displayError } from "../../shared/display-error";
import {
  firstName,
  formatBirthDate,
  hasBackgroundQuestion,
  onboardingSteps,
  parseBirthDate,
  rangeAccuracy,
  rangeWords,
  type BirthDateParts,
  type OnboardingStep,
} from "./onboarding-model";
import {
  ActionButton,
  AnswerCard,
  Field,
  FlowTopRow,
  HeroCard,
  MeshHero,
  Note,
  Panel,
  SwitchRow,
  ToggleChip,
  useFlowArrangement,
} from "./parts";
import { CollegePicker, InstagramLookup, TourPicker } from "./pickers";
import { BirthDateFields, EMPTY_BIRTH_DATE } from "./identity-fields";
import {
  LevelTiles,
  RatingCard,
  startingReliability,
  YearsRuler,
} from "./answers";
import { HISTORY_SENT_COPY, usePlayingHistoryStep } from "./playing-history";
import type { RatingOnboardingController } from "./rating-onboarding-context";

type Step = OnboardingStep | "done";

/** A choice shows its tick before the next question crosses in. */
const ADVANCE_MS = 220;
/** The years ruler runs to 40, read as "40 or more". */
const YEARS_MAX = 40;

/** Which of the three phases (You, Your game, Your rating) a step is in. */
function phaseOf(step: Step): number | undefined {
  if (step === "you" || step === "level") return 0;
  if (step === "years" || step === "background" || step === "history") return 1;
  if (step === "instagram" || step === "summary") return 2;
  if (step === "done") return 3;
  return undefined;
}

export function RatingOnboardingFlow({
  controller,
  onViewProfile,
}: {
  readonly controller: RatingOnboardingController;
  readonly onViewProfile: () => void;
}) {
  const { visible, subjects, client, close } = controller;
  const ready = Boolean(visible && client && subjects?.length);
  const [session, setSession] = useState(0);
  const requestClose = useRef<() => void>(close);
  useEffect(() => {
    if (visible) setSession((current) => current + 1);
  }, [visible]);

  return (
    <Modal
      animationType="slide"
      onRequestClose={() => requestClose.current()}
      presentationStyle="fullScreen"
      statusBarTranslucent
      visible={ready}
    >
      {client && subjects?.length ? (
        // Always dark (owner, 8 December 2026), whatever the app's theme;
        // FlowBody's status bar follows the forced scheme, so it is light.
        <ThemeOverride theme="dark">
          <TitleRegion name="rating-onboarding">
            <FlowBody
              client={client}
              controller={controller}
              key={session}
              onViewProfile={onViewProfile}
              requestClose={requestClose}
              subjects={subjects}
            />
          </TitleRegion>
        </ThemeOverride>
      ) : null}
    </Modal>
  );
}

interface StepView {
  /** The question's header, or a rich moment's mesh hero. */
  readonly stage: ReactNode;
  /** The answers. */
  readonly controls?: ReactNode;
  /** What moves the flow on. */
  readonly footer: ReactNode;
}

function FlowBody({
  client,
  controller,
  subjects,
  onViewProfile,
  requestClose,
}: {
  readonly client: DunaApiClient;
  readonly controller: RatingOnboardingController;
  readonly subjects: readonly RatingOnboardingSubject[];
  readonly onViewProfile: () => void;
  readonly requestClose: { current: () => void };
}) {
  const { colors, scheme, tokens } = useTheme();
  const haptics = useHaptics();
  const insets = useSafeAreaInsets();
  const arrangement = useFlowArrangement();

  const [subjectId, setSubjectId] = useState(subjects[0]!.personId);
  const subject =
    subjects.find((candidate) => candidate.personId === subjectId) ??
    subjects[0]!;
  const [step, setStep] = useState<Step>("intro");
  const [direction, setDirection] = useState<"forward" | "back">("forward");
  const [level, setLevel] = useState<CompetitionLevel | null>(subject.level);
  const [years, setYears] = useState<number | null>(subject.yearsPlaying);
  const [college, setCollege] = useState<UniversityResult | null>(
    collegeOf(subject),
  );
  const [tours, setTours] = useState<string[]>(
    subject.proTours.map((tour) => tour.tourId),
  );
  const [touredInCollege, setTouredInCollege] = useState(
    subject.level === "collegiate" && subject.proTours.length > 0,
  );
  const [collegeToo, setCollegeToo] = useState(Boolean(subject.collegeId));
  const [instagram, setInstagram] = useState({
    handle: subject.instagram?.handle ?? "",
    confirmed: Boolean(subject.instagram?.confirmedAt),
  });
  const [story, setStory] = useState(subject.experienceSummary ?? "");
  const [storyOpen, setStoryOpen] = useState(
    Boolean(subject.experienceSummary),
  );
  const [askingSkip, setAskingSkip] = useState(false);
  const [history, setHistory] = useState<readonly PlayingHistoryCandidate[]>(
    [],
  );
  const [historySent, setHistorySent] = useState<readonly string[]>([]);
  const [savedStatus, setSavedStatus] = useState<
    "complete" | "guardian-required"
  >();
  const [busy, setBusy] = useState<"save" | "skip" | null>(null);
  const [error, setError] = useState<string>();
  const saveKey = useRef<{ fingerprint: string; key: string } | null>(null);
  const advance = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(advance.current), []);

  // About you: asked once, early, for the player themself, and only for
  // what Duna doesn't already hold (a junior's date of birth comes from the
  // guardian flow). It can't be skipped.
  const askIdentity =
    subject.self &&
    (!subject.legalGivenName ||
      !subject.legalFamilyName ||
      !subject.hasBirthDate);
  // A missing legal name starts from the display name, to correct.
  const [identity, setIdentity] = useState({
    given:
      subject.legalGivenName ??
      subject.displayName.trim().split(/\s+/)[0] ??
      "",
    family:
      subject.legalFamilyName ??
      subject.displayName.trim().split(/\s+/).slice(1).join(" "),
    birthDate: subject.birthDate,
    isMinor: subject.isMinor,
  });
  const identityRequired = askIdentity && !identity.birthDate;
  const showInstagram = !identity.isMinor;
  const showBackground = hasBackgroundQuestion(level);
  const lookForHistory = subject.self && !identity.isMinor;
  const steps = onboardingSteps({
    level,
    isMinor: identity.isMinor,
    history: lookForHistory && history.length > 0,
    identity: askIdentity,
  });
  const index = step === "done" ? steps.length : steps.indexOf(step);
  const go = (to: Step, way: "forward" | "back" = "forward") => {
    clearTimeout(advance.current);
    setError(undefined);
    setDirection(way);
    setStep(to);
  };
  const next = () => go(steps[index + 1] ?? "summary");
  const back = () => go(steps[Math.max(0, index - 1)] ?? "intro", "back");

  // The engine's own numbers: the centre is the rating that gets applied
  // and the range is one standard deviation of its uncertainty.
  const range = dunaRatingStartingRange({
    level: level ?? "not-set",
    yearsPlaying: years,
    ...proTourStartingInputs(tours.map((tourId) => ({ tourId }))),
  });

  // "Is this your playing history?" is looked up quietly while the earlier
  // answers come in, so the step is ready (or skipped, when nothing
  // matches) when the player reaches it, and stops refreshing once they
  // are on it so the cards never change under their thumb.
  const historyKey = [
    level ?? "",
    years ?? "",
    tours.join(","),
    college?.name ?? "",
  ].join("|");
  const searching =
    lookForHistory &&
    (step === "intro" ||
      step === "you" ||
      step === "level" ||
      step === "years" ||
      step === "background");
  const [lookingForHistory, setLookingForHistory] = useState(false);
  useEffect(() => {
    if (!searching) return;
    let live = true;
    const [lvl, yrs, tourKey, collegeName] = historyKey.split("|");
    const timer = setTimeout(() => {
      setLookingForHistory(true);
      client.player.ratingOnboarding.playingHistory
        .query({
          level: (lvl || null) as CompetitionLevel | null,
          yearsPlaying: yrs ? Number(yrs) : null,
          tourIds: tourKey ? tourKey.split(",") : [],
          collegeName: collegeName || null,
        })
        .then((answer) => {
          if (live) setHistory(answer.candidates);
        })
        .catch((reason: unknown) => {
          report(reason, {
            event: "player.rating_onboarding.playing_history_failed",
          });
        })
        .finally(() => {
          if (live) setLookingForHistory(false);
        });
    }, 350);
    return () => {
      live = false;
      clearTimeout(timer);
      setLookingForHistory(false);
    };
  }, [client, historyKey, searching]);

  const historyStep = usePlayingHistoryStep({
    client,
    candidates: history,
    identity: {
      displayName: subject.displayName,
      legalGivenName: identity.given || null,
      legalFamilyName: identity.family || null,
      birthDate: identity.birthDate,
    },
    sent: historySent,
    onSent: (handles) => setHistorySent((current) => [...current, ...handles]),
    onFinish: next,
  });

  const [identityDraft, setIdentityDraft] = useState({
    given: identity.given,
    family: identity.family,
  });
  const [birth, setBirth] = useState<BirthDateParts>(EMPTY_BIRTH_DATE);
  const parsedBirth = parseBirthDate(birth);
  const identityReady =
    identityDraft.given.trim().length > 0 &&
    identityDraft.family.trim().length > 0 &&
    (Boolean(identity.birthDate) || parsedBirth.ok);
  const saveIdentity = async () => {
    setBusy("save");
    setError(undefined);
    try {
      const saved = await client.player.ratingOnboarding.saveIdentity.mutate({
        legalGivenName: identityDraft.given.trim(),
        legalFamilyName: identityDraft.family.trim(),
        ...(!identity.birthDate && parsedBirth.ok
          ? { birthDate: parsedBirth.value }
          : {}),
      });
      haptics.confirmed(1);
      setIdentity({
        given: identityDraft.given.trim(),
        family: identityDraft.family.trim(),
        birthDate: saved.birthDate,
        isMinor: saved.isMinor,
      });
      next();
    } catch (reason) {
      haptics.refused();
      report(reason, { event: "player.rating_onboarding.identity_failed" });
      setError(displayError(reason));
    } finally {
      setBusy(null);
    }
  };

  // Android's back: a step back, or the skip question from the first one.
  useEffect(() => {
    requestClose.current = () => {
      if (step === "done") controller.close();
      else if (askingSkip) setAskingSkip(false);
      else if (index > 0) back();
      else if (!identityRequired) setAskingSkip(true);
    };
  });

  const chooseSubject = (candidate: RatingOnboardingSubject) => {
    setSubjectId(candidate.personId);
    setLevel(candidate.level);
    setYears(candidate.yearsPlaying);
    setCollege(collegeOf(candidate));
    setCollegeToo(Boolean(candidate.collegeId));
    setTours(candidate.proTours.map((tour) => tour.tourId));
    setTouredInCollege(
      candidate.level === "collegiate" && candidate.proTours.length > 0,
    );
    setInstagram({
      handle: candidate.instagram?.handle ?? "",
      confirmed: Boolean(candidate.instagram?.confirmedAt),
    });
    setStory(candidate.experienceSummary ?? "");
  };

  const save = async () => {
    const answers = {
      ...(subject.self ? {} : { subjectPersonId: subject.personId }),
      level,
      yearsPlaying: years,
      collegeId: showBackground ? (college?.id ?? null) : null,
      proTours:
        level === "professional" || (level === "collegiate" && touredInCollege)
          ? tours.map((tourId) => ({ tourId }))
          : [],
      instagramHandle: showInstagram ? instagram.handle || null : null,
      instagramConfirmed: showInstagram && instagram.confirmed,
      experienceSummary: story.trim() || null,
    };
    // The same answers retried keep their key; changed answers get a new one.
    const fingerprint = JSON.stringify(answers);
    if (saveKey.current?.fingerprint !== fingerprint) {
      saveKey.current = { fingerprint, key: Crypto.randomUUID() };
    }
    setBusy("save");
    setError(undefined);
    try {
      const answer = await client.player.ratingOnboarding.save.mutate({
        ...answers,
        idempotencyKey: saveKey.current.key,
      });
      haptics.confirmed(1);
      controller.settle(subject.personId);
      setSavedStatus(answer.status);
      go("done");
    } catch (reason) {
      haptics.refused();
      report(reason, { event: "player.rating_onboarding.save_failed" });
      setError(displayError(reason));
    } finally {
      setBusy(null);
    }
  };

  const skip = async () => {
    setBusy("skip");
    setError(undefined);
    try {
      await client.player.ratingOnboarding.skip.mutate(
        subject.self ? {} : { subjectPersonId: subject.personId },
      );
      haptics.confirmed(0);
      controller.settle(subject.personId);
      controller.close();
    } catch (reason) {
      haptics.refused();
      report(reason, { event: "player.rating_onboarding.skip_failed" });
      setError(displayError(reason));
    } finally {
      setBusy(null);
    }
  };

  const nav = (answered: boolean) => (
    <ActionButton
      kind={answered ? "primary" : "quiet"}
      label={answered ? "Continue" : "Skip this question"}
      onPress={next}
      testID="rating-onboarding-next"
    />
  );
  const hero = (title: string, lead?: string, accessory?: ReactNode) => (
    <HeroCard accessory={accessory} lead={lead} title={title} />
  );
  const who = subject.self ? null : firstName(subject.displayName);
  // The playing-history search, while it runs on the steps before it.
  const historyLine =
    lookingForHistory && (step === "years" || step === "background") ? (
      <View
        accessibilityLiveRegion="polite"
        style={[styles.row, { gap: tokens.space["2"] }]}
      >
        <CrossingLoader label="Looking for your playing history" size={28} />
        <Text style={{ color: colors["text-2"] }} variant="phone-meta">
          Looking for your playing history
        </Text>
      </View>
    ) : null;

  let view: StepView;
  if (askingSkip) {
    view = {
      stage: hero(
        "Skip setting your Duna Rating?",
        "Without answers it starts wide and settles more slowly.",
      ),
      controls: error ? (
        <Note icon="alert" live tone="strong">
          {error}
        </Note>
      ) : null,
      footer: (
        <>
          <ActionButton
            label="Keep going"
            onPress={() => setAskingSkip(false)}
          />
          <ActionButton
            busy={busy === "skip"}
            kind="text"
            label="Skip for now"
            onPress={() => void skip()}
            testID="rating-onboarding-skip-confirm"
          />
        </>
      ),
    };
  } else if (step === "intro") {
    view = {
      stage: hero(
        who
          ? `Let’s set ${who}’s starting Duna Rating`
          : "Let’s set your starting Duna Rating",
        "A few quick questions, about a minute.",
      ),
      controls: (
        <>
          {subjects.length > 1 ? (
            <View style={{ gap: tokens.space["2"] }}>
              <Text
                style={{ color: colors["text-2"] }}
                variant="phone-meta"
                weight={600}
              >
                Who is this for?
              </Text>
              <View
                accessibilityLabel="Who is this for?"
                accessibilityRole="radiogroup"
                style={[styles.wrap, { gap: tokens.space["2"] }]}
              >
                {subjects.map((candidate) => (
                  <ToggleChip
                    key={candidate.personId}
                    label={candidate.self ? "Me" : candidate.displayName}
                    onPress={() => chooseSubject(candidate)}
                    role="radio"
                    selected={candidate.personId === subject.personId}
                  />
                ))}
              </View>
            </View>
          ) : null}
          <Panel>
            <View style={{ gap: tokens.space["4"] }}>
              <Rally>
                {askIdentity ? (
                  <AskedLine icon="you" text="Your name and date of birth" />
                ) : null}
                <AskedLine icon="level" text="The level you compete at" />
                <AskedLine icon="clock" text="How long you’ve played" />
                <AskedLine
                  icon="tournament"
                  text="Where you’ve played: college and pro tours"
                />
                {showInstagram ? (
                  <AskedLine
                    icon="highlight"
                    text="Your Instagram, if you like"
                  />
                ) : null}
              </Rally>
            </View>
          </Panel>
        </>
      ),
      footer: (
        <ActionButton
          label="Start"
          onPress={next}
          testID="rating-onboarding-start"
        />
      ),
    };
  } else if (step === "you") {
    view = {
      stage: hero(
        "About you",
        "We ask for age-appropriate matches and safety.",
      ),
      controls: (
        <AboutYouFields
          birth={birth}
          birthDate={identity.birthDate}
          family={identityDraft.family}
          given={identityDraft.given}
          onBirth={setBirth}
          onFamily={(family) =>
            setIdentityDraft((current) => ({ ...current, family }))
          }
          onGiven={(given) =>
            setIdentityDraft((current) => ({ ...current, given }))
          }
          error={error}
        />
      ),
      footer: (
        <ActionButton
          busy={busy === "save"}
          disabled={!identityReady}
          label="Continue"
          onPress={() => void saveIdentity()}
          testID="rating-onboarding-identity"
        />
      ),
    };
  } else if (step === "level") {
    view = {
      stage: hero(
        who ? `At what level does ${who} compete?` : "What level do you play?",
        "Pick the highest level you play now.",
      ),
      controls: (
        <LevelTiles
          onChoose={(value) => {
            setLevel(value);
            clearTimeout(advance.current);
            advance.current = setTimeout(() => {
              setDirection("forward");
              setStep("years");
            }, ADVANCE_MS);
          }}
          value={level}
        />
      ),
      footer: nav(level !== null),
    };
  } else if (step === "years") {
    view = {
      stage: hero(
        who ? `How many years has ${who} played?` : "How long have you played?",
        "Beach or indoor, all of it counts.",
      ),
      controls: (
        <>
          <YearsRuler max={YEARS_MAX} onChange={setYears} value={years} />
          {historyLine}
        </>
      ),
      footer: nav(years !== null),
    };
  } else if (step === "background" && level === "collegiate") {
    view = {
      stage: hero(
        who
          ? `Where did ${who} play in college?`
          : "Where did you play in college?",
        "US schools come first.",
      ),
      controls: (
        <>
          <CollegePicker
            client={client}
            college={college}
            onChange={setCollege}
          />
          <SwitchRow
            onChange={setTouredInCollege}
            title="I’ve also played on a pro tour or in a pro league"
            value={touredInCollege}
          />
          {touredInCollege ? (
            <TourPicker onChange={setTours} selected={tours} />
          ) : null}
          {historyLine}
        </>
      ),
      footer: nav(Boolean(college)),
    };
  } else if (step === "background") {
    view = {
      stage: hero(
        who
          ? `Which pro tours does ${who} play?`
          : "Which pro tours do you play?",
        "Choose every tour or league you’ve played.",
      ),
      controls: (
        <>
          <TourPicker onChange={setTours} selected={tours} />
          <SwitchRow
            onChange={setCollegeToo}
            title="Played in college too?"
            value={collegeToo}
          />
          {collegeToo ? (
            <CollegePicker
              client={client}
              college={college}
              onChange={setCollege}
            />
          ) : null}
          {historyLine}
        </>
      ),
      footer: nav(tours.length > 0),
    };
  } else if (step === "history") {
    view = {
      stage: historyStep.hero ?? hero(historyStep.title, historyStep.lead),
      controls: historyStep.body,
      footer: historyStep.footer,
    };
  } else if (step === "instagram") {
    view = {
      stage: hero(
        "What’s your Instagram?",
        "It shows on your profile so partners can find you.",
        <InstagramGlyph size={28} />,
      ),
      controls: (
        <InstagramLookup
          client={client}
          confirmed={instagram.confirmed}
          handle={instagram.handle}
          onChange={(handle, confirmed) => setInstagram({ handle, confirmed })}
        />
      ),
      footer: nav(Boolean(instagram.handle)),
    };
  } else if (step === "summary") {
    view = {
      stage: (
        <MeshHero
          chip={
            isDunaRatingPro(range.high)
              ? "The Pro badge shows from 6.0"
              : rangeWords(level, range.low, range.high)
          }
          pro={isDunaRatingPro(range.high)}
          eyebrow="Duna Rating"
          figure={`${range.low.toFixed(1)}–${range.high.toFixed(1)}`}
          figureLabel={`Starting range ${range.low.toFixed(1)} to ${range.high.toFixed(1)}`}
          line="It settles as you play confirmed matches."
          panel={
            <RatingCard
              accuracy={`${rangeWords(level, range.low, range.high)} · ${rangeAccuracy(range.low, range.high)}`}
              bare
              centre={range.centre}
              high={range.high}
              low={range.low}
              reliability={startingReliability(level, range.low, range.high)}
            />
          }
          title="Your starting Duna Rating"
        />
      ),
      controls: (
        <>
          <AnswerCard
            compact
            onPress={() => setStoryOpen((current) => !current)}
            role="checkbox"
            selected={storyOpen}
            title="Anything else about how you play?"
          />
          {storyOpen ? (
            <Field
              label="In your own words (optional)"
              maxLength={1500}
              multiline
              onChangeText={setStory}
              placeholder="Positions, partners, the events you play…"
              value={story}
            />
          ) : null}
          {error ? (
            <Note icon="alert" live tone="strong">
              {error}
            </Note>
          ) : null}
        </>
      ),
      footer: (
        <ActionButton
          busy={busy === "save"}
          label="Save my answers"
          onPress={() => void save()}
          testID="rating-onboarding-save"
        />
      ),
    };
  } else {
    view = {
      stage: (
        <MeshHero
          chip={
            isDunaRatingPro(range.high)
              ? "The Pro badge shows from 6.0"
              : "Your starting range"
          }
          pro={isDunaRatingPro(range.high)}
          eyebrow="Saved"
          figure={`${range.low.toFixed(1)}–${range.high.toFixed(1)}`}
          figureLabel={`Starting range ${range.low.toFixed(1)} to ${range.high.toFixed(1)}`}
          line="It settles as you play confirmed matches."
          panel={
            <RatingCard
              accuracy="Your starting range"
              bare
              centre={range.centre}
              high={range.high}
              low={range.low}
              reliability={startingReliability(level, range.low, range.high)}
            />
          }
          title={who ? `${who} is set` : "You’re set"}
        />
      ),
      controls: (
        <>
          {historySent.length > 0 ? (
            <Note icon="verified" tone="strong">
              {`Playing history sent. ${HISTORY_SENT_COPY}`}
            </Note>
          ) : null}
          {savedStatus === "guardian-required" ? (
            <GuardianLink client={client} subject={subject} />
          ) : null}
        </>
      ),
      footer: (
        <>
          <ActionButton
            label="View profile"
            onPress={() => {
              controller.close();
              onViewProfile();
            }}
          />
          <ActionButton
            kind="text"
            label="Done"
            onPress={controller.close}
            testID="rating-onboarding-done"
          />
        </>
      ),
    };
  }

  const header =
    step === "done" ? (
      <FlowTopRow phase={3} />
    ) : (
      <FlowTopRow
        onBack={index > 0 && !askingSkip ? back : undefined}
        onSkip={
          askingSkip || identityRequired ? undefined : () => setAskingSkip(true)
        }
        phase={askingSkip ? undefined : phaseOf(step)}
      />
    );

  const crossKey = askingSkip ? "skip" : `${subject.personId}:${step}`;
  const stage = view.stage;
  const controls = view.controls ? (
    <View style={{ gap: tokens.space["4"] }}>{view.controls}</View>
  ) : null;
  const footer = (
    <View
      style={[
        styles.footer,
        {
          gap: tokens.space["2"],
          paddingTop: tokens.space["3"],
          paddingBottom: Math.max(insets.bottom, tokens.space["4"]),
        },
      ]}
    >
      {view.footer}
    </View>
  );
  const gutter = tokens.space["5"];

  let body: ReactNode;
  if (arrangement.kind === "tabletop") {
    // The Duo propped half-open: the question on the top pane, the answers
    // and the action on the bottom one.
    body = (
      <>
        <View
          style={{
            height: Math.max(0, arrangement.topHeight - insets.top - 56),
            paddingHorizontal: gutter,
            justifyContent: "center",
          }}
        >
          <Cross crossKey={crossKey} direction={direction}>
            {stage}
          </Cross>
        </View>
        <View style={{ height: arrangement.gap }} />
        <KeyboardAvoidingView
          behavior={Platform.OS === "ios" ? "padding" : undefined}
          style={styles.fill}
        >
          <ScrollView
            contentContainerStyle={{
              padding: gutter,
              gap: tokens.space["4"],
            }}
            keyboardShouldPersistTaps="handled"
          >
            <Cross crossKey={crossKey} direction={direction}>
              {controls}
            </Cross>
          </ScrollView>
          <View style={{ paddingHorizontal: gutter }}>{footer}</View>
        </KeyboardAvoidingView>
      </>
    );
  } else if (arrangement.kind === "split") {
    // The open Duo (split at the fold) and a wide iPad window: the question
    // beside its answers.
    body = (
      <View style={[styles.fill, styles.row]}>
        <View
          style={{
            width: arrangement.stageWidth,
            paddingLeft: Math.max(insets.left, gutter),
            paddingRight: gutter,
            justifyContent: "center",
          }}
        >
          <Cross crossKey={crossKey} direction={direction}>
            {stage}
          </Cross>
        </View>
        <View style={{ width: arrangement.gap }} />
        <KeyboardAvoidingView
          behavior={Platform.OS === "ios" ? "padding" : undefined}
          style={styles.fill}
        >
          <ScrollView
            contentContainerStyle={{
              paddingVertical: gutter,
              paddingLeft: gutter,
              paddingRight: Math.max(insets.right, gutter),
              gap: tokens.space["4"],
              flexGrow: 1,
              justifyContent: "center",
            }}
            keyboardShouldPersistTaps="handled"
          >
            <Cross crossKey={crossKey} direction={direction}>
              {controls}
            </Cross>
          </ScrollView>
          <View
            style={{
              paddingLeft: gutter,
              paddingRight: Math.max(insets.right, gutter),
            }}
          >
            {footer}
          </View>
        </KeyboardAvoidingView>
      </View>
    );
  } else {
    // One column, centred and capped on a larger window.
    const column = {
      width: arrangement.width,
      alignSelf: "center" as const,
      paddingLeft: Math.max(insets.left, tokens.space["5"]),
      paddingRight: Math.max(insets.right, tokens.space["5"]),
    };
    body = (
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : undefined}
        style={styles.fill}
      >
        <ScrollView
          contentContainerStyle={[
            column,
            { paddingVertical: tokens.space["2"], gap: tokens.space["4"] },
          ]}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="interactive"
        >
          <Cross crossKey={crossKey} direction={direction}>
            <View style={{ gap: tokens.space["4"] }}>
              {stage}
              {controls}
            </View>
          </Cross>
        </ScrollView>
        <View style={column}>{footer}</View>
      </KeyboardAvoidingView>
    );
  }

  return (
    <View
      style={[styles.fill, { backgroundColor: colors.ground }]}
      testID="rating-onboarding"
    >
      <StatusBar style={scheme === "dark" ? "light" : "dark"} />
      <View style={[styles.fill, { paddingTop: insets.top }]}>
        {header}
        {body}
      </View>
    </View>
  );
}

function collegeOf(subject: RatingOnboardingSubject): UniversityResult | null {
  return subject.collegeId && subject.collegeName
    ? { id: subject.collegeId, name: subject.collegeName, country: "" }
    : null;
}

/** One line of what the questions ask, on the intro. */
function AskedLine({
  icon,
  text,
}: {
  readonly icon: GlyphName;
  readonly text: string;
}) {
  const { colors, tokens } = useTheme();
  return (
    <View style={[styles.row, { gap: tokens.space["3"] }]}>
      <View
        style={[
          styles.askedIcon,
          { backgroundColor: colors["surface-sunken"] },
        ]}
      >
        <Icon color={colors.text} name={icon} size="control" />
      </View>
      <Text style={[styles.fill, { color: colors.text }]} variant="phone-body">
        {text}
      </Text>
    </View>
  );
}

/** About you: legal name with name autofill, and a typed date of birth. */
function AboutYouFields({
  given,
  family,
  birthDate,
  birth,
  onGiven,
  onFamily,
  onBirth,
  error,
}: {
  readonly given: string;
  readonly family: string;
  readonly birthDate: string | null;
  readonly birth: BirthDateParts;
  readonly onGiven: (value: string) => void;
  readonly onFamily: (value: string) => void;
  readonly onBirth: (value: BirthDateParts) => void;
  readonly error?: string;
}) {
  const { colors, tokens } = useTheme();
  return (
    <View style={{ gap: tokens.space["4"] }}>
      <Field
        autoCapitalize="words"
        autoComplete="given-name"
        label="Legal first name"
        onChangeText={onGiven}
        returnKeyType="next"
        textContentType="givenName"
        value={given}
      />
      <Field
        autoCapitalize="words"
        autoComplete="family-name"
        label="Legal last name"
        onChangeText={onFamily}
        returnKeyType="next"
        textContentType="familyName"
        value={family}
      />
      {birthDate ? (
        <Panel compact>
          <Text style={{ color: colors["text-2"] }} variant="phone-meta">
            Date of birth
          </Text>
          <Text
            style={{ color: colors.text }}
            variant="phone-body"
            weight={600}
          >
            {formatBirthDate(birthDate)}
          </Text>
        </Panel>
      ) : (
        <View style={{ gap: tokens.space["2"] }}>
          <Text
            style={{ color: colors["text-2"] }}
            variant="phone-meta"
            weight={600}
          >
            Date of birth
          </Text>
          <BirthDateFields onChange={onBirth} value={birth} />
        </View>
      )}
      {error ? (
        <Note icon="alert" live tone="strong">
          {error}
        </Note>
      ) : null}
    </View>
  );
}

/**
 * A junior's answers are saved, and a parent or guardian is needed: make the
 * guardian link and hand it to the person's own share sheet (Duna does not
 * send it).
 */
function GuardianLink({
  client,
  subject,
}: {
  readonly client: DunaApiClient;
  readonly subject: RatingOnboardingSubject;
}) {
  const { colors, tokens } = useTheme();
  const haptics = useHaptics();
  const [url, setUrl] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const key = useRef(Crypto.randomUUID());

  const make = async () => {
    setBusy(true);
    setError(undefined);
    try {
      const made = await client.player.createGuardianInvitation.mutate({
        ...(subject.self ? {} : { subjectPersonId: subject.personId }),
        relationship: "Parent or legal guardian",
        applicationOrigin: dunaWebUrl,
        idempotencyKey: key.current,
      });
      haptics.confirmed(1);
      setUrl(made.inviteUrl);
    } catch (reason) {
      haptics.refused();
      report(reason, { event: "player.rating_onboarding.guardian_failed" });
      setError(displayError(reason));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Panel>
      <View style={{ gap: tokens.space["3"] }}>
        <Text
          accessibilityRole="header"
          style={{ color: colors.text }}
          variant="phone-heading"
          weight={600}
        >
          A parent or guardian is needed
        </Text>
        <Note>
          Bookings, payments, waivers and direct messages from coaches stay off
          until an adult accepts the link and Duna checks the relationship.
        </Note>
        {error ? (
          <Note icon="alert" live tone="strong">
            {error}
          </Note>
        ) : null}
        {url ? (
          <ActionButton
            icon="send"
            kind="quiet"
            label="Share the guardian link"
            onPress={() =>
              void Share.share({
                message: `Please confirm you're ${firstName(subject.displayName)}'s parent or guardian on Duna: ${url}`,
              }).catch(() => undefined)
            }
          />
        ) : (
          <ActionButton
            busy={busy}
            kind="quiet"
            label="Make a guardian link"
            onPress={() => void make()}
          />
        )}
      </View>
    </Panel>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  row: { flexDirection: "row", alignItems: "center" },
  wrap: { flexDirection: "row", flexWrap: "wrap", alignItems: "center" },
  askedIcon: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: "center",
    justifyContent: "center",
  },
  footer: { flexDirection: "column", alignItems: "stretch" },
});
