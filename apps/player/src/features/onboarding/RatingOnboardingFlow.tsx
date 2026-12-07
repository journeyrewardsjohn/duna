/**
 * Duna Rating onboarding on native (the web's is
 * `apps/web/components/player/onboarding/onboarding-flow.tsx`): a few
 * questions that set a new player's starting Duna Rating, full screen on
 * the Night court ground.
 *
 *   intro (who it is for, when a guardian answers for juniors)
 *   → level (four big glass choices; choosing moves on)
 *   → years (a big number with − and +, and quick answers)
 *   → background (collegiate: the college, and optionally pro tours;
 *     professional: Beach / Indoor tours)
 *   → "Is this your playing history?" (any level, the player themself;
 *     looked up quietly during the earlier answers and skipped when
 *     nothing matches)
 *   → Instagram (never for a minor)
 *   → the starting range → saved.
 *
 * Every question can be skipped ("Skip this question"), and so can the whole
 * flow ("Skip for now" asks first, with the same explanation, and calls
 * `skip` so it stops opening by itself). The question sits beside its
 * answers on the open Duo and a wide iPad window, above them on the Duo
 * propped half-open, and in one column everywhere else. Choices tick, the
 * save lands with a confirming haptic, and each question crosses in (a fade
 * with reduced motion).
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
  COMPETITION_LEVELS,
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
  Glass,
  Icon,
  Numerals,
  Rally,
  Rise,
  Surface,
  Text,
  Title,
  TitleRegion,
  useHaptics,
  useTheme,
  type GlyphName,
} from "@duna/ui/native";
import { ProBadge } from "@duna/ui/native/identity";
import * as Crypto from "expo-crypto";
import { StatusBar } from "expo-status-bar";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { dunaWebUrl, type DunaApiClient } from "../../../mobile-api";
import { GlassIconButton } from "../../app/BrandBand";
import { displayError } from "../../shared/display-error";
import {
  MAX_YEARS,
  WHY,
  YEAR_CHIPS,
  firstName,
  hasBackgroundQuestion,
  onboardingSteps,
  rangeAccuracy,
  rangeWords,
  type OnboardingStep,
} from "./onboarding-model";
import {
  ActionButton,
  ChoiceCard,
  Chip,
  GlassField,
  Note,
  ProgressDots,
  RoundButton,
  useFlowArrangement,
} from "./parts";
import { CollegePicker, InstagramLookup, TourPicker } from "./pickers";
import { HISTORY_SENT_COPY, PlayingHistoryCards } from "./playing-history";
import type { RatingOnboardingController } from "./rating-onboarding-context";

type Step = OnboardingStep | "done";

/** A choice shows its tick before the next question crosses in. */
const ADVANCE_MS = 220;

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
      <StatusBar style="light" />
      {client && subjects?.length ? (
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
      ) : null}
    </Modal>
  );
}

interface StepView {
  /** The question: its title, its lead and its big figure. */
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
  const { colors, tokens } = useTheme();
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

  const showInstagram = !subject.isMinor;
  const showBackground = hasBackgroundQuestion(level);
  const lookForHistory = subject.self && !subject.isMinor;
  const steps = onboardingSteps({
    level,
    isMinor: subject.isMinor,
    history: lookForHistory && history.length > 0,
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
      step === "level" ||
      step === "years" ||
      step === "background");
  useEffect(() => {
    if (!searching) return;
    let live = true;
    const [lvl, yrs, tourKey, collegeName] = historyKey.split("|");
    const timer = setTimeout(() => {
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
        });
    }, 350);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [client, historyKey, searching]);

  // Android's back: a step back, or the skip question from the first one.
  useEffect(() => {
    requestClose.current = () => {
      if (step === "done") controller.close();
      else if (askingSkip) setAskingSkip(false);
      else if (index > 0) back();
      else setAskingSkip(true);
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
  const historyNav = () => (
    <ActionButton
      kind="quiet"
      label="None of these are me"
      onPress={next}
      testID="rating-onboarding-next"
    />
  );
  const lead = (words: string) => (
    <Text style={{ color: colors["on-sf-muted"] }} variant="phone-body">
      {words}
    </Text>
  );
  const question = (words: string) => (
    <Title
      nativeID="rating-onboarding-question"
      style={{ color: colors["on-sf"] }}
    >
      {words}
    </Title>
  );
  const who = subject.self ? null : firstName(subject.displayName);

  let view: StepView;
  if (askingSkip) {
    view = {
      stage: (
        <>
          {question("Skip setting your Duna Rating?")}
          {lead(
            `${WHY} Without these answers it starts wide and takes longer to settle. You can come back to this from your profile.`,
          )}
        </>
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
      stage: (
        <>
          {question(
            who
              ? `Let’s set ${who}’s starting Duna Rating`
              : "Let’s set your starting Duna Rating",
          )}
          {lead(`A few quick questions, about a minute. ${WHY}`)}
        </>
      ),
      controls: (
        <>
          {subjects.length > 1 ? (
            <View style={{ gap: tokens.space["2"] }}>
              <Text
                style={{ color: colors["on-sf-muted"] }}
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
                  <Chip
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
          <Glass>
            <View style={{ gap: tokens.space["4"] }}>
              <Rally>
                <AskedLine icon="level" text="The level you compete at" />
                <AskedLine icon="clock" text="How long you’ve played" />
                <AskedLine
                  icon="tournament"
                  text="Where you’ve played: college and pro tours"
                />
                {showInstagram ? (
                  <AskedLine icon="you" text="Your Instagram, if you like" />
                ) : null}
              </Rally>
            </View>
          </Glass>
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
  } else if (step === "level") {
    view = {
      stage: (
        <>
          {question(
            who
              ? `At what level does ${who} compete?`
              : "At what level do you compete?",
          )}
          {lead("Pick the highest level you play now.")}
        </>
      ),
      controls: (
        <View
          accessibilityLabel="Competition level"
          accessibilityRole="radiogroup"
          style={{ gap: tokens.space["3"] }}
        >
          <Rally>
            {COMPETITION_LEVELS.map((option) => (
              <ChoiceCard
                key={option.value}
                onPress={() => {
                  setLevel(option.value);
                  clearTimeout(advance.current);
                  advance.current = setTimeout(() => {
                    setDirection("forward");
                    setStep("years");
                  }, ADVANCE_MS);
                }}
                selected={level === option.value}
                testID={`rating-level-${option.value}`}
                text={option.description}
                title={option.label}
              />
            ))}
          </Rally>
        </View>
      ),
      footer: nav(level !== null),
    };
  } else if (step === "years") {
    view = {
      stage: (
        <>
          {question(
            who
              ? `How many years has ${who} played?`
              : "How many years have you played?",
          )}
          {lead("Beach or indoor, all of it counts.")}
          <View style={[styles.years, { gap: tokens.space["4"] }]}>
            <RoundButton
              disabled={(years ?? 0) <= 0}
              icon="minus"
              label="One year fewer"
              onPress={() => setYears(Math.max(0, (years ?? 1) - 1))}
            />
            <View
              accessibilityLabel={
                years === null
                  ? "Not answered yet"
                  : `${years} ${years === 1 ? "year" : "years"}`
              }
              accessibilityLiveRegion="polite"
              accessible
              style={styles.yearsValue}
            >
              <Rise appear={false} trigger={years}>
                <Numerals
                  family="ui"
                  style={{ color: colors["on-sf"] }}
                  variant="figure-xl"
                  weight={600}
                >
                  {years === null ? "–" : String(years)}
                </Numerals>
              </Rise>
              <Text
                style={{ color: colors["on-sf-muted"] }}
                variant="phone-meta"
                weight={600}
              >
                {years === 1 ? "year" : "years"}
              </Text>
            </View>
            <RoundButton
              disabled={(years ?? 0) >= MAX_YEARS}
              icon="plus"
              label="One year more"
              onPress={() => setYears(Math.min(MAX_YEARS, (years ?? 0) + 1))}
            />
          </View>
        </>
      ),
      controls: (
        <View style={[styles.wrap, styles.center, { gap: tokens.space["2"] }]}>
          {YEAR_CHIPS.map((value) => (
            <Chip
              accessibilityLabel={
                value === 15 ? "15 years or more" : `${value} years`
              }
              key={value}
              label={value === 15 ? "15+" : String(value)}
              onPress={() => setYears(value)}
              selected={years === value}
            />
          ))}
        </View>
      ),
      footer: nav(years !== null),
    };
  } else if (step === "background" && level === "collegiate") {
    view = {
      stage: (
        <>
          {question(
            who
              ? `Where did ${who} play in college?`
              : "Where did you play in college?",
          )}
          {lead("Search every university. US schools come first.")}
        </>
      ),
      controls: (
        <>
          <CollegePicker
            client={client}
            college={college}
            onChange={setCollege}
          />
          <ChoiceCard
            compact
            onPress={() => setTouredInCollege((current) => !current)}
            role="checkbox"
            selected={touredInCollege}
            title="I’ve also played on a pro tour or in a pro league"
          />
          {touredInCollege ? (
            <TourPicker onChange={setTours} selected={tours} />
          ) : null}
        </>
      ),
      footer: nav(Boolean(college)),
    };
  } else if (step === "background") {
    view = {
      stage: (
        <>
          {question(
            who
              ? `Which pro tours does ${who} play?`
              : "Which pro tours do you play?",
          )}
          {lead("Choose every tour or league you’ve played.")}
        </>
      ),
      controls: (
        <>
          <TourPicker onChange={setTours} selected={tours} />
          <ChoiceCard
            compact
            onPress={() => setCollegeToo((current) => !current)}
            role="checkbox"
            selected={collegeToo}
            title="Played in college too?"
          />
          {collegeToo ? (
            <CollegePicker
              client={client}
              college={college}
              onChange={setCollege}
            />
          ) : null}
        </>
      ),
      footer: nav(tours.length > 0),
    };
  } else if (step === "history") {
    view = {
      stage: (
        <>
          {question("Is this your playing history?")}
          {lead(
            "We found results that may be yours. If they are, they’ll count toward your Duna Rating once we’ve confirmed it’s you.",
          )}
        </>
      ),
      controls: (
        <PlayingHistoryCards
          candidates={history}
          client={client}
          onSent={(handles) =>
            setHistorySent((current) => [...current, ...handles])
          }
          sent={historySent}
          subject={subject}
        />
      ),
      footer: historySent.length > 0 ? nav(true) : historyNav(),
    };
  } else if (step === "instagram") {
    view = {
      stage: (
        <>
          {question("What’s your Instagram?")}
          {lead(
            "It shows on your profile, linked, so partners and clubs can find you. Your profile’s privacy setting still applies.",
          )}
        </>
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
        <>
          {question("Your starting Duna Rating")}
          <RangeCard
            accuracy={`${rangeWords(level, range.low, range.high)} · ${rangeAccuracy(range.low, range.high)}`}
            high={range.high}
            low={range.low}
            pro={level === "professional" && isDunaRatingPro(range.centre)}
          />
        </>
      ),
      controls: (
        <>
          {lead(
            "This is where your rating starts. It may affect which matches you can join. It settles as you play confirmed matches: after about ten, your results decide it, and it keeps you improving from there.",
          )}
          <ChoiceCard
            compact
            onPress={() => setStoryOpen((current) => !current)}
            role="checkbox"
            selected={storyOpen}
            title="Anything else about how you play?"
          />
          {storyOpen ? (
            <GlassField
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
        <>
          {question(who ? `${who} is set` : "You’re set")}
          {lead(
            "Duna is setting the starting Duna Rating from these answers now. Play confirmed matches and it settles to how you really play.",
          )}
          <RangeCard compact high={range.high} low={range.low} />
        </>
      ),
      controls: (
        <>
          {historySent.length > 0 ? (
            <Note icon="verified" tone="strong">
              {`Your playing history is with Duna for review. ${HISTORY_SENT_COPY}`}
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

  const questions = steps.length - 1;
  const header =
    step === "done" ? (
      <View style={styles.headerSpacer} />
    ) : (
      <View
        style={[
          styles.header,
          {
            paddingHorizontal: tokens.space["4"],
            gap: tokens.space["3"],
          },
        ]}
      >
        <View style={styles.headerSide}>
          {index > 0 && !askingSkip ? (
            <GlassIconButton
              icon="chevron-left"
              label="Back"
              onPress={back}
              testID="rating-onboarding-back"
            />
          ) : null}
        </View>
        {index > 0 && !askingSkip ? (
          <ProgressDots count={questions} current={index - 1} />
        ) : (
          <View />
        )}
        <View style={[styles.headerSide, styles.headerEnd]}>
          {askingSkip ? null : (
            <ActionButton
              kind="text"
              label="Skip for now"
              onPress={() => setAskingSkip(true)}
              testID="rating-onboarding-skip"
            />
          )}
        </View>
      </View>
    );

  const crossKey = askingSkip ? "skip" : `${subject.personId}:${step}`;
  const stage = <View style={{ gap: tokens.space["3"] }}>{view.stage}</View>;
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
  const gutter = tokens.space["6"];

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
            { paddingVertical: tokens.space["4"], gap: tokens.space["6"] },
          ]}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="interactive"
        >
          <Cross crossKey={crossKey} direction={direction}>
            <View style={{ gap: tokens.space["6"] }}>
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
    <Surface
      radius="none"
      style={styles.fill}
      testID="rating-onboarding"
      variant="night-court"
    >
      <View style={[styles.fill, { paddingTop: insets.top }]}>
        {header}
        {body}
      </View>
    </Surface>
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
          {
            backgroundColor: colors["glass-fill"],
            borderColor: colors["glass-edge"],
          },
        ]}
      >
        <Icon color={tokens.brand.dune} name={icon} size="control" />
      </View>
      <Text
        style={[styles.fill, { color: colors["on-sf"] }]}
        variant="phone-body"
      >
        {text}
      </Text>
    </View>
  );
}

/** The starting range, large: "6.6–7.4", how sure it is, and the Pro note. */
function RangeCard({
  low,
  high,
  accuracy,
  pro = false,
  compact = false,
}: {
  readonly low: number;
  readonly high: number;
  readonly accuracy?: string;
  readonly pro?: boolean;
  readonly compact?: boolean;
}) {
  const { colors, tokens } = useTheme();
  const words = `${low.toFixed(1)} to ${high.toFixed(1)}`;
  return (
    <Rise>
      <Glass variant={compact ? "compact" : "pane"}>
        <View style={{ gap: tokens.space["2"] }}>
          {compact ? (
            <Text
              style={{ color: colors["on-sf-muted"] }}
              variant="phone-meta"
              weight={600}
            >
              Starting range
            </Text>
          ) : null}
          <Numerals
            accessibilityLabel={`Starting range ${words}`}
            family="ui"
            style={{ color: colors["on-sf"] }}
            variant={compact ? "figure" : "figure-xl"}
            weight={600}
          >
            {`${low.toFixed(1)}–${high.toFixed(1)}`}
          </Numerals>
          {accuracy ? (
            <Text
              style={{ color: tokens.brand.dune }}
              variant="phone-meta"
              weight={600}
            >
              {accuracy}
            </Text>
          ) : null}
          {pro ? (
            <View
              style={[
                styles.row,
                { gap: tokens.space["3"], marginTop: tokens.space["2"] },
              ]}
            >
              <ProBadge force size="lg" />
              <Text
                style={[styles.fill, { color: colors["on-sf"] }]}
                variant="phone-meta"
              >
                From 6.0, the Pro badge shows beside your name.
              </Text>
            </View>
          ) : null}
        </View>
      </Glass>
    </Rise>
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
    <Glass>
      <View style={{ gap: tokens.space["3"] }}>
        <Text
          accessibilityRole="header"
          style={{ color: colors["on-sf"] }}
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
    </Glass>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  row: { flexDirection: "row", alignItems: "center" },
  wrap: { flexDirection: "row", flexWrap: "wrap", alignItems: "center" },
  center: { justifyContent: "center" },
  header: {
    minHeight: 56,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  headerSpacer: { height: 16 },
  headerSide: { flex: 1, minWidth: 48, flexDirection: "row" },
  headerEnd: { justifyContent: "flex-end" },
  years: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 8,
  },
  yearsValue: { alignItems: "center", minWidth: 120 },
  askedIcon: {
    width: 40,
    height: 40,
    borderRadius: 20,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  footer: { flexDirection: "column", alignItems: "stretch" },
});
