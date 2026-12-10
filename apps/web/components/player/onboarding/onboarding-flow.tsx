"use client";

/**
 * Duna Rating onboarding (`/app/onboarding`): a few questions that set a new
 * player's starting Duna Rating, mobile first. Each step fits one phone
 * screen (390 × 844) without scrolling, in Duna Live's language: the page
 * ground, Back / CrestSteps / Skip on top, the question on a Night Court
 * Surface, the answers as white cards on the ground and one dark button.
 *
 *   intro (who it is for, when a guardian answers for juniors)
 *   → about you (legal name and a typed date of birth, the player
 *     themself, only what Duna doesn't hold; it can't be skipped: it keeps
 *     matches age-appropriate and juniors safe)
 *   → level (four cards with the icon set's podium, college, bracket and
 *     court; choosing moves on)
 *   → years (a big Geist numeral and a slider)
 *   → background (college search, and the SurfaceSwitch for beach or indoor
 *     tours)
 *   → "Is this your playing history?" (any level, the player themself;
 *     looked up quietly during the earlier answers and skipped when nothing
 *     matches; it starts the reviewed claim)
 *   → Instagram (an example card, then the live lookup; never for a minor)
 *   → the starting range on the RatingRing → saved.
 *
 * Every question can be skipped, and so can the whole flow. Steps Cross in;
 * cards Rally in once; CrestSteps grows a crest from the line per phase.
 */
import {
  COMPETITION_LEVELS,
  dunaRatingStartingRange,
  isDunaRatingPro,
  proTourStartingInputs,
  proTourById,
  proTourGroups,
  proTourSelectionSummary,
  type CompetitionLevel,
  type ProTourDiscipline,
} from "@duna/core";
import type {
  InstagramLookupResult,
  PlayingHistoryCandidate,
  RatingOnboardingSubject,
  UniversityResult,
} from "@duna/api";
import { report } from "@duna/observability";
import {
  Button,
  CrossingLoader,
  Field,
  Chip,
  FilterChip,
  Icon,
  Input,
  InstagramGlyph,
  PaneTransition,
  ProBadge,
  RatingRing,
  SEARCH_DEBOUNCE_MS,
  SearchField,
  Segmented,
  SurfaceSwitch,
  Switch,
  Textarea,
  UpdatingLine,
  rallyStyle,
  riseClassName,
  useAction,
  useAsyncSearch,
  useDebouncedValue,
  useLatest,
  type IconName,
} from "@duna/ui/tideline";
import { useRouter } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import {
  lookupInstagramAction,
  playingHistoryAction,
  saveDunaRatingAction,
  saveIdentityAction,
  searchUniversitiesAction,
  skipDunaRatingAction,
} from "@/app/(next)/(app)/app/onboarding/actions";
import { createGuardianInvitationAction } from "@/app/(next)/(app)/app/settings/actions";
import { AppLink } from "@/components/app-shell/navigation";
import { ActionError } from "../action-result";
import {
  BirthDateInput,
  EMPTY_BIRTH_DATE,
  formatBirthDate,
  parseBirthDate,
  type BirthDateParts,
} from "./identity-fields";
import { EXAMPLE_INSTAGRAM, InstagramCard } from "./instagram-card";
import { MeshHero, Pane, Stage } from "./stage";
import { HISTORY_SENT_COPY, PlayingHistoryStep } from "./playing-history";
import { VoiceStory } from "./voice-story";
import "./onboarding.css";

type Step =
  | "intro"
  | "you"
  | "level"
  | "years"
  | "background"
  | "history"
  | "instagram"
  | "summary"
  | "done";

const MAX_YEARS = 40;

/** CrestSteps' three phases and the steps in each. */
const PHASE_OF: Readonly<Record<Step, number | undefined>> = {
  intro: undefined,
  you: 0,
  level: 0,
  years: 1,
  background: 1,
  history: 1,
  instagram: 2,
  summary: 2,
  done: 3,
};

/** The icon set's glyph for each competition level. */
const LEVEL_ICONS: Readonly<Record<CompetitionLevel, IconName>> = {
  professional: "podium",
  collegiate: "college",
  "local-tournaments": "tournament",
  pickup: "court",
};

function rangeWords(level: CompetitionLevel | null, low: number, high: number) {
  if (!level) return "A wide start";
  const width = high - low;
  // The half-width is the engine's uncertainty (phi / 400): about 0.5 for
  // a pro start, 0.6 for college, 0.7–0.8 for local and pickup.
  return width <= 1
    ? "A good start"
    : width <= 1.2
      ? "A fair start"
      : "A rough start";
}

/** The ring's reliability band for a starting range: never full at the start. */
function startReliability(
  level: CompetitionLevel | null,
  low: number,
  high: number,
) {
  if (!level) return 0;
  return high - low <= 1 ? 2 : 1;
}

/** An onboarding action's answer, or its plain-words error thrown. */
function settled<T>(
  answer:
    | { readonly ok: true; readonly result: T }
    | { readonly ok: false; readonly error: string },
): { readonly result: T } {
  if (!answer.ok) throw new ActionError(answer.error);
  return answer;
}

function firstName(name: string) {
  return name.split(/\s+/)[0] ?? name;
}

export function OnboardingFlow({
  subjects,
  claimHandle,
  voiceConfigured,
}: {
  readonly subjects: readonly RatingOnboardingSubject[];
  readonly claimHandle?: string;
  readonly voiceConfigured: boolean;
}) {
  const router = useRouter();
  const [subjectId, setSubjectId] = useState(subjects[0]?.personId ?? "");
  const subject =
    subjects.find((candidate) => candidate.personId === subjectId) ??
    subjects[0]!;
  const [step, setStep] = useState<Step>("intro");
  const [direction, setDirection] = useState<"forward" | "back">("forward");
  const [level, setLevel] = useState<CompetitionLevel | null>(subject.level);
  const [years, setYears] = useState<number | null>(subject.yearsPlaying);
  const [college, setCollege] = useState<UniversityResult | null>(
    subject.collegeId && subject.collegeName
      ? { id: subject.collegeId, name: subject.collegeName, country: "" }
      : null,
  );
  const [tours, setTours] = useState<string[]>(
    subject.proTours.map((tour) => tour.tourId),
  );
  const [touredInCollege, setTouredInCollege] = useState(
    subject.level === "collegiate" && subject.proTours.length > 0,
  );
  const [instagram, setInstagram] = useState({
    handle: subject.instagram?.handle ?? "",
    confirmed: Boolean(subject.instagram?.confirmedAt),
  });
  const [story, setStory] = useState(subject.experienceSummary ?? "");
  const [storyOpen, setStoryOpen] = useState(false);
  const [askingSkip, setAskingSkip] = useState(false);
  const [history, setHistory] = useState<readonly PlayingHistoryCandidate[]>(
    [],
  );
  const [historySearching, setHistorySearching] = useState(false);
  const [historySent, setHistorySent] = useState<readonly string[]>([]);
  const [savedStatus, setSavedStatus] = useState<
    "complete" | "guardian-required"
  >();

  // About you: asked once, early, for the player themself, and only for
  // what Duna doesn't already hold. A junior's date of birth comes from the
  // guardian flow instead.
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
  const isMinor = identity.isMinor;
  const showInstagram = !isMinor;
  const showBackground = level === "collegiate" || level === "professional";
  const lookForHistory = subject.self && !isMinor;
  const showHistory = lookForHistory && history.length > 0;
  const steps: Step[] = [
    "intro",
    ...(askIdentity ? (["you"] as const) : []),
    "level",
    "years",
    ...(showBackground ? (["background"] as const) : []),
    ...(showHistory ? (["history"] as const) : []),
    ...(showInstagram ? (["instagram"] as const) : []),
    "summary",
  ];

  // "Is this your playing history?" is looked up quietly while the earlier
  // answers come in, so the step is ready (or skipped, when nothing
  // matches) by the time the player reaches it. It stops refreshing once
  // they are on it, so the cards never change under their hand.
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
  useEffect(() => {
    if (!searching) return;
    let live = true;
    const [lvl, yrs, tourKey, collegeName] = historyKey.split("|");
    const timer = window.setTimeout(async () => {
      setHistorySearching(true);
      const answer = await playingHistoryAction({
        // A `?claimProfile` link's profile is always shown first.
        ...(claimHandle ? { handle: claimHandle } : {}),
        level: (lvl || null) as CompetitionLevel | null,
        yearsPlaying: yrs ? Number(yrs) : null,
        tourIds: tourKey ? tourKey.split(",") : [],
        collegeName: collegeName || null,
      }).catch(() => undefined);
      if (!live) return;
      setHistorySearching(false);
      if (answer?.ok) setHistory(answer.result.candidates);
    }, 350);
    return () => {
      live = false;
      window.clearTimeout(timer);
    };
  }, [claimHandle, historyKey, searching]);
  const index = steps.indexOf(step);
  const go = (to: Step, way: "forward" | "back" = "forward") => {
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

  const save = useAction(
    async () =>
      settled(
        await saveDunaRatingAction({
          ...(subject.self ? {} : { subjectPersonId: subject.personId }),
          level,
          yearsPlaying: years,
          collegeId: showBackground ? (college?.id ?? null) : null,
          proTours:
            level === "professional" || touredInCollege
              ? tours.map((tourId) => ({ tourId }))
              : [],
          instagramHandle: showInstagram ? instagram.handle || null : null,
          instagramConfirmed: showInstagram && instagram.confirmed,
          experienceSummary: story.trim() || null,
        }),
      ),
    {
      onSuccess: (answer) => {
        setSavedStatus(answer.result.status);
        go("done");
        router.refresh();
      },
      report: (error) => report(error, { event: "web.onboarding.save_failed" }),
    },
  );
  const skip = useAction(
    async () =>
      settled(
        await skipDunaRatingAction(subject.self ? undefined : subject.personId),
      ),
    {
      onSuccess: () => router.push("/app"),
      report: (error) => report(error, { event: "web.onboarding.skip_failed" }),
    },
  );

  const nav = (answered: boolean, skipLabel = "Skip this question") =>
    answered ? (
      <Button block onClick={next} size="lg" variant="primary">
        Continue
      </Button>
    ) : (
      <Button block onClick={next} size="lg" variant="ghost">
        {skipLabel}
      </Button>
    );
  const who = subject.self ? null : firstName(subject.displayName);
  // A quiet line while the playing-history lookup runs on the steps before it.
  const historyNote =
    historySearching && (step === "years" || step === "background") ? (
      <p className="ro-quiet">
        <CrossingLoader label="Looking for your playing history" />
        <span aria-hidden="true">Looking for your playing history</span>
      </p>
    ) : null;

  let pane: ReactNode;
  if (askingSkip) {
    pane = (
      <Pane
        actions={
          <>
            <Button
              block
              onClick={() => setAskingSkip(false)}
              size="lg"
              variant="primary"
            >
              Keep going
            </Button>
            <Button
              block
              loading={skip.showPending}
              onClick={() => void skip.run()}
              variant="ghost"
            >
              Skip for now
            </Button>
          </>
        }
        lead="Without answers it starts wide and settles more slowly."
        question="Skip setting your Duna Rating?"
      />
    );
  } else if (step === "intro") {
    const asked: [IconName, string][] = [
      ...(askIdentity
        ? [["you", "Your name and date of birth"] as [IconName, string]]
        : []),
      ["level", "The level you compete at"],
      ["clock", "How long you’ve played"],
      ["tournament", "Where you’ve played"],
      ...(showInstagram
        ? [["highlight", "Your Instagram, if you like"] as [IconName, string]]
        : []),
    ];
    pane = (
      <Pane
        actions={
          <Button block onClick={next} size="lg" variant="primary">
            Start
          </Button>
        }
        heroDetail={
          claimHandle ? (
            <p className="ro-hero__note">
              <Icon name="verified" size="inline" /> Claiming @{claimHandle}.
              Duna checks it once you’ve answered.
            </p>
          ) : null
        }
        lead="A few quick questions, about a minute."
        question={
          who
            ? `Let’s set ${who}’s starting Duna Rating`
            : "Let’s set your starting Duna Rating"
        }
      >
        {subjects.length > 1 ? (
          <Segmented
            aria-label="Who is this for?"
            block
            onValueChange={(value) => {
              const candidate = subjects.find(
                (each) => each.personId === value,
              );
              if (!candidate) return;
              setSubjectId(candidate.personId);
              setLevel(candidate.level);
              setYears(candidate.yearsPlaying);
              setTours(candidate.proTours.map((tour) => tour.tourId));
              setCollege(null);
              setInstagram({
                handle: candidate.instagram?.handle ?? "",
                confirmed: false,
              });
            }}
            options={subjects.map((candidate) => ({
              value: candidate.personId,
              label: candidate.self ? "Me" : candidate.displayName,
            }))}
            value={subject.personId}
          />
        ) : null}
        <ul className="ro-list">
          {asked.map(([icon, text], row) => (
            <li className={riseClassName()} key={text} style={rallyStyle(row)}>
              <Icon name={icon} size="control" /> {text}
            </li>
          ))}
        </ul>
      </Pane>
    );
  } else if (step === "you") {
    pane = (
      <AboutYou
        identity={identity}
        onSaved={(saved) => {
          setIdentity(saved);
          next();
        }}
      />
    );
  } else if (step === "level") {
    pane = (
      <Pane
        actions={nav(level !== null)}
        lead="Pick the highest level you play now."
        question={
          who ? `At what level does ${who} compete?` : "What level do you play?"
        }
      >
        <div
          aria-labelledby="ro-question"
          className="ro-levels"
          role="radiogroup"
        >
          {COMPETITION_LEVELS.map((option, row) => (
            <button
              aria-checked={level === option.value}
              className={riseClassName({}, "ro-choice ro-level")}
              key={option.value}
              onClick={() => {
                setLevel(option.value);
                window.setTimeout(() => {
                  setDirection("forward");
                  setStep("years");
                }, 220);
              }}
              role="radio"
              style={rallyStyle(row)}
              type="button"
            >
              <span className="ro-level__top">
                <Icon name={LEVEL_ICONS[option.value]} size="nav" />
                <span aria-hidden="true" className="ro-choice__tick">
                  <Icon name="check" size="inline" />
                </span>
              </span>
              <span className="ro-level__title">{option.label}</span>
              <span className="ro-level__text">{option.description}</span>
            </button>
          ))}
        </div>
      </Pane>
    );
  } else if (step === "years") {
    pane = (
      <Pane
        actions={nav(years !== null)}
        lead="Beach or indoor, all of it counts."
        question={
          who
            ? `How many years has ${who} played?`
            : "How long have you played?"
        }
      >
        <div className="ro-card ro-years">
          <output aria-live="polite" className="ro-years__value">
            <span className="ro-years__number">
              {years === null
                ? "–"
                : years >= MAX_YEARS
                  ? `${MAX_YEARS}+`
                  : years}
            </span>
            <span className="ro-years__unit">
              {years === 1 ? "year" : "years"}
            </span>
          </output>
          <input
            aria-label="Years played"
            aria-valuetext={
              years === null
                ? "Not answered"
                : `${years >= MAX_YEARS ? `${MAX_YEARS} or more` : years} ${years === 1 ? "year" : "years"}`
            }
            className="ro-slider"
            data-unset={years === null ? "" : undefined}
            max={MAX_YEARS}
            min={0}
            onChange={(event) => setYears(Number(event.currentTarget.value))}
            step={1}
            style={
              {
                "--ro-fill": `${((years ?? 0) / MAX_YEARS) * 100}%`,
              } as never
            }
            type="range"
            value={Math.min(years ?? 0, MAX_YEARS)}
          />
          <div aria-hidden="true" className="ro-slider__scale">
            {[0, 10, 20, 30, 40].map((mark) => (
              <span key={mark} style={{ "--ro-at": mark / MAX_YEARS } as never}>
                {mark === MAX_YEARS ? `${mark}+` : mark}
              </span>
            ))}
          </div>
        </div>
        {historyNote}
      </Pane>
    );
  } else if (step === "background" && level === "collegiate") {
    pane = (
      <Pane
        actions={nav(Boolean(college))}
        lead="US schools come first."
        question="Where did you play in college?"
      >
        <CollegePicker college={college} onChange={setCollege} />
        <Switch
          checked={touredInCollege}
          className="ro-card ro-switch"
          label="I’ve also played a pro tour or league"
          onCheckedChange={(checked) => setTouredInCollege(checked)}
        />
        {touredInCollege ? (
          <TourPicker onChange={setTours} selected={tours} />
        ) : null}
        {historyNote}
      </Pane>
    );
  } else if (step === "background") {
    pane = (
      <Pane
        actions={nav(tours.length > 0)}
        lead="Choose every tour or league you’ve played."
        question="Which pro tours do you play?"
      >
        <TourPicker onChange={setTours} selected={tours} />
        {historyNote}
      </Pane>
    );
  } else if (step === "history") {
    pane = (
      <PlayingHistoryStep
        candidates={history}
        identity={{
          displayName: subject.displayName,
          legalGivenName: identity.given || null,
          legalFamilyName: identity.family || null,
          birthDate: identity.birthDate,
        }}
        onFinish={next}
        onSent={(handles) =>
          setHistorySent((current) => [...current, ...handles])
        }
        sent={historySent}
      />
    );
  } else if (step === "instagram") {
    pane = (
      <InstagramStep
        actions={nav(Boolean(instagram.handle))}
        confirmed={instagram.confirmed}
        handle={instagram.handle}
        onChange={(handle, confirmed) => setInstagram({ handle, confirmed })}
      />
    );
  } else if (step === "summary") {
    pane = (
      <Pane
        actions={
          <Button
            block
            loading={save.showPending}
            onClick={() => void save.run()}
            size="lg"
            variant="primary"
          >
            Save my answers
          </Button>
        }
        hero={
          <MeshHero
            chip={
              isDunaRatingPro(range.high) ? (
                <span className="ro-mesh__pro">
                  <ProBadge force size="sm" /> The Pro badge shows from 6.0
                </span>
              ) : (
                rangeWords(level, range.low, range.high)
              )
            }
            eyebrow="Duna Rating"
            figure={<RangeFigure high={range.high} low={range.low} />}
            line="It settles as you play confirmed matches."
            panel={
              <RangeCard
                accuracy={`${rangeWords(level, range.low, range.high)} · ±${((range.high - range.low) / 2).toFixed(1)}`}
                centre={range.centre}
                reliability={startReliability(level, range.low, range.high)}
              />
            }
            title="Your starting Duna Rating"
          />
        }
      >
        {storyOpen ? (
          <div className="ro-story">
            <Field label="Anything else about how you play?" optional>
              <Textarea
                maxLength={1500}
                onChange={(event) => setStory(event.currentTarget.value)}
                rows={3}
                value={story}
              />
            </Field>
            <VoiceStory
              configured={voiceConfigured}
              onStory={setStory}
              subjectPersonId={subject.personId}
            />
          </div>
        ) : (
          <Button
            icon={<Icon name="plus" size="inline" />}
            onClick={() => setStoryOpen(true)}
            size="sm"
            variant="ghost"
          >
            Add a note about how you play
          </Button>
        )}
      </Pane>
    );
  } else {
    pane = (
      <Done
        historySent={historySent.length}
        range={range}
        reliability={startReliability(level, range.low, range.high)}
        status={savedStatus}
        subject={subject}
      />
    );
  }

  return (
    <Stage
      direction={direction}
      onBack={
        !askingSkip && step !== "intro" && step !== "done" ? back : undefined
      }
      onSkip={
        !askingSkip && step !== "done" && !identityRequired
          ? () => setAskingSkip(true)
          : undefined
      }
      {...(askingSkip || PHASE_OF[step] === undefined
        ? {}
        : { phase: PHASE_OF[step] })}
      transitionKey={askingSkip ? "skip" : `${subject.personId}:${step}`}
    >
      {pane}
    </Stage>
  );
}

/**
 * About you: the legal name (for claims and payouts) and a typed date of
 * birth. Only what Duna doesn't hold is asked; a recorded date of birth is
 * shown, not asked again. It can't be skipped.
 */
function AboutYou({
  identity,
  onSaved,
}: {
  readonly identity: {
    readonly given: string;
    readonly family: string;
    readonly birthDate: string | null;
    readonly isMinor: boolean;
  };
  readonly onSaved: (identity: {
    readonly given: string;
    readonly family: string;
    readonly birthDate: string | null;
    readonly isMinor: boolean;
  }) => void;
}) {
  const [given, setGiven] = useState(identity.given);
  const [family, setFamily] = useState(identity.family);
  const [birth, setBirth] = useState<BirthDateParts>(EMPTY_BIRTH_DATE);
  const parsed = parseBirthDate(birth);
  const ready =
    given.trim().length > 0 &&
    family.trim().length > 0 &&
    (Boolean(identity.birthDate) || parsed.ok);
  const save = useAction(
    async () =>
      settled(
        await saveIdentityAction({
          legalGivenName: given.trim(),
          legalFamilyName: family.trim(),
          ...(!identity.birthDate && parsed.ok
            ? { birthDate: parsed.value }
            : {}),
        }),
      ),
    {
      onSuccess: (answer) =>
        onSaved({
          given: given.trim(),
          family: family.trim(),
          birthDate: answer.result.birthDate,
          isMinor: answer.result.isMinor,
        }),
      report: (error) =>
        report(error, { event: "web.onboarding.identity_failed" }),
    },
  );
  return (
    <form
      className="ro-form"
      onSubmit={(event) => {
        event.preventDefault();
        if (ready) void save.run();
      }}
    >
      <Pane
        actions={
          <Button
            block
            disabled={!ready}
            loading={save.showPending}
            size="lg"
            type="submit"
            variant="primary"
          >
            Continue
          </Button>
        }
        lead="We ask for age-appropriate matches and safety."
        question="About you"
      >
        <div className="ro-card ro-fields">
          <div className="ro-fields__pair">
            <Field label="Legal first name">
              <Input
                autoComplete="given-name"
                name="given-name"
                onValueChange={(v) => setGiven(String(v ?? ""))}
                required
                value={given}
              />
            </Field>
            <Field label="Legal last name">
              <Input
                autoComplete="family-name"
                name="family-name"
                onValueChange={(v) => setFamily(String(v ?? ""))}
                required
                value={family}
              />
            </Field>
          </div>
          {identity.birthDate ? (
            <dl className="ro-known">
              <div>
                <dt>Date of birth</dt>
                <dd>{formatBirthDate(identity.birthDate)}</dd>
              </div>
            </dl>
          ) : (
            <div className="ro-fields__dob">
              <p className="ro-field-label" id="ro-dob-label">
                Date of birth
              </p>
              <BirthDateInput
                labelId="ro-dob-label"
                onChange={setBirth}
                value={birth}
              />
            </div>
          )}
        </div>
      </Pane>
    </form>
  );
}

/** The starting range as the hero's figure: Geist Mono, never Jost. */
function RangeFigure({
  low,
  high,
}: {
  readonly low: number;
  readonly high: number;
}) {
  return (
    <span className="ro-range__figure">
      <span>{low.toFixed(1)}</span>
      <span aria-hidden="true">–</span>
      <span className="ro-sr"> to </span>
      <span>{high.toFixed(1)}</span>
    </span>
  );
}

/** The two-ring Duna Rating at the start, with its accuracy in words. */
function RangeCard({
  centre,
  accuracy,
  reliability,
}: {
  readonly centre: number;
  readonly accuracy: string;
  readonly reliability: number;
}) {
  return (
    <div className="ro-range">
      <RatingRing
        // The arc runs to the next half point; a start has reached nothing.
        goal={Math.floor(centre * 2) / 2 + 0.5}
        label="Starting"
        reliability={reliability}
        size={128}
        value={centre}
      />
      <p className="ro-range__accuracy">{accuracy}</p>
    </div>
  );
}

function CollegePicker({
  college,
  onChange,
}: {
  readonly college: UniversityResult | null;
  readonly onChange: (college: UniversityResult | null) => void;
}) {
  const search = useAsyncSearch<UniversityResult>({
    debounceMs: SEARCH_DEBOUNCE_MS,
    minLength: 2,
    search: async (term) => {
      const answer = await searchUniversitiesAction(term);
      if (!answer.ok) throw new ActionError(answer.error);
      return answer.result.slice(0, 6);
    },
  });

  if (college) {
    return (
      <div className="ro-card ro-picked">
        <Icon name="college" size="control" />
        <span className="ro-picked__text">
          <strong>{college.shortName ?? college.name}</strong>
          {college.city || college.program ? (
            <span>
              {[
                [college.city, college.state].filter(Boolean).join(", "),
                college.program,
              ]
                .filter(Boolean)
                .join(" · ")}
            </span>
          ) : null}
        </span>
        <Button onClick={() => onChange(null)} size="sm" variant="ghost">
          Change
        </Button>
      </div>
    );
  }
  return (
    <SearchField
      label="Search for your college"
      loader="line"
      messages={{
        empty: () => "No match yet. Try the full name.",
        success: () => "",
      }}
      onRetry={search.submit}
      onSubmit={search.submit}
      onValueChange={search.setQuery}
      placeholder="University of…"
      resultCount={search.results.length}
      stale={search.stale}
      status={search.status}
      value={search.query}
    >
      <ul aria-label="Colleges" className="ro-results">
        {search.results.map((row, at) => (
          <li className={riseClassName()} key={row.id} style={rallyStyle(at)}>
            <button
              className="ro-result"
              onClick={() => onChange(row)}
              type="button"
            >
              <span className="ro-result__name">
                <Highlight
                  query={search.query}
                  text={row.shortName ?? row.name}
                />
              </span>
              <span className="ro-result__meta">
                {[
                  [row.city, row.state].filter(Boolean).join(", ") ||
                    (row.program ? null : row.country),
                  row.shortName ? row.name : null,
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </span>
              {row.program ? (
                <Chip className="ro-result__program" kind="taxonomy">
                  {row.program}
                </Chip>
              ) : null}
            </button>
          </li>
        ))}
      </ul>
    </SearchField>
  );
}

/**
 * Pro tours and leagues by where they are played, the US first: each a row
 * with its full name, a region code, its tier and a line of context, and
 * the Beach Pro Tour's three levels as choices on one row
 * (`proTourGroups` in @duna/core). Selected rows take the ink ring and a
 * check. No tour logos: they are trademarks Duna has no licence for.
 */
function TourPicker({
  selected,
  onChange,
}: {
  readonly selected: readonly string[];
  readonly onChange: (tours: string[]) => void;
}) {
  const [discipline, setDiscipline] = useState<ProTourDiscipline>(
    proTourById(selected[0] ?? "")?.discipline ?? "beach",
  );
  const toggle = (tourId: string, on: boolean) =>
    onChange(
      on
        ? [...selected.filter((id) => id !== tourId), tourId]
        : selected.filter((id) => id !== tourId),
    );
  const summary = proTourSelectionSummary(selected);
  return (
    <div className="ro-tours">
      <SurfaceSwitch
        aria-label="Beach or indoor"
        block
        onChange={setDiscipline}
        options={[
          { value: "beach", label: "Beach" },
          { value: "indoor", label: "Indoor" },
        ]}
        value={discipline}
      />
      <p
        aria-live="polite"
        className="ro-tours__summary"
        data-count={summary ? "" : undefined}
      >
        {summary ?? "Choose any that apply."}
      </p>
      <PaneTransition
        className="ro-tours__groups"
        direction={discipline === "indoor" ? "forward" : "back"}
        transitionKey={discipline}
      >
        {proTourGroups(discipline).map((group) => (
          <section
            aria-label={group.title}
            className="ro-tours__group"
            key={group.title}
          >
            <h2 className="ro-tours__title">{group.title}</h2>
            <ul className="ro-tours__rows">
              {group.rows.map((row, at) => {
                const picked = row.choices.filter((choice) =>
                  selected.includes(choice.tourId),
                );
                const single = row.choices.length === 1 ? row.choices[0] : null;
                const body = (
                  <>
                    <span className="ro-tour__region">{row.region}</span>
                    <span className="ro-tour__words">
                      <span className="ro-tour__name">
                        {row.name}
                        {row.shortName ? (
                          <span className="ro-tour__short">
                            {row.shortName}
                          </span>
                        ) : null}
                      </span>
                      <span className="ro-tour__context">
                        {single ? (
                          <>
                            <span className="ro-tour__tier">{row.tier}</span>
                            {" · "}
                          </>
                        ) : null}
                        {row.context}
                      </span>
                    </span>
                    <span aria-hidden="true" className="ro-choice__tick">
                      <Icon name="check" size="inline" />
                    </span>
                  </>
                );
                return (
                  <li
                    className={riseClassName({}, "ro-tour")}
                    data-picked={picked.length > 0 ? "" : undefined}
                    key={row.key}
                    style={rallyStyle(at)}
                  >
                    {single ? (
                      <button
                        aria-pressed={picked.length > 0}
                        className="ro-tour__button"
                        onClick={() =>
                          toggle(single.tourId, picked.length === 0)
                        }
                        type="button"
                      >
                        {body}
                      </button>
                    ) : (
                      <div
                        className="ro-tour__button"
                        role="group"
                        aria-label={row.name}
                      >
                        {body}
                        <span className="ro-tour__choices">
                          {row.choices.map((choice) => (
                            <FilterChip
                              key={choice.tourId}
                              onPressedChange={(pressed) =>
                                toggle(choice.tourId, pressed)
                              }
                              pressed={selected.includes(choice.tourId)}
                            >
                              {selected.includes(choice.tourId) ? (
                                <Icon name="check" size="chip" />
                              ) : null}
                              {choice.label}
                              <span className="ro-tour__choice-tier">
                                {choice.tier}
                              </span>
                            </FilterChip>
                          ))}
                        </span>
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
      </PaneTransition>
    </div>
  );
}

/**
 * The query marked in a name, ignoring case, accents and apostrophes
 * ("hawaii" marks "Hawaiʻi").
 */
function Highlight({
  text,
  query,
}: {
  readonly text: string;
  readonly query: string;
}) {
  const skip = /[ʻ'’]/;
  const fold = (value: string) =>
    value
      .normalize("NFKD")
      .replaceAll(/[\u0300-\u036f]/g, "")
      .toLowerCase();
  const chars = [...text];
  // The folded name, and for each folded letter the index of its character.
  let folded = "";
  const from: number[] = [];
  chars.forEach((char, index) => {
    if (skip.test(char)) return;
    const letter = fold(char).charAt(0) || char;
    folded += letter;
    from.push(index);
  });
  const term = fold(
    [...query.trim()].filter((char) => !skip.test(char)).join(""),
  );
  const at = term ? folded.indexOf(term) : -1;
  if (at < 0) return <>{text}</>;
  const start = from[at] ?? 0;
  const end = (from[at + term.length - 1] ?? start) + 1;
  return (
    <>
      {chars.slice(0, start).join("")}
      <mark className="ro-mark">{chars.slice(start, end).join("")}</mark>
      {chars.slice(end).join("")}
    </>
  );
}

/**
 * Every Instagram lookup is a paid call, so the step is frugal: it waits
 * 700 ms after typing stops, looks up only a well-formed handle of three
 * characters or more, and never asks twice for one handle in a session
 * (the server keeps its own cache and rate limit too). Enter looks up at
 * once.
 */
const INSTAGRAM_LOOKUP_DEBOUNCE_MS = 700;
const INSTAGRAM_HANDLE = /^(?!\.)(?!.*\.\.)(?!.*\.$)[a-z0-9._]{1,30}$/;
const lookedUp = new Map<string, InstagramLookupResult>();

function instagramHandle(value: string) {
  return value.trim().replace(/^@/, "").toLowerCase();
}

function worthLookingUp(handle: string) {
  return handle.length >= 3 && INSTAGRAM_HANDLE.test(handle);
}

/**
 * The Instagram step: the example card on the Night Court surface first,
 * then, as the player types, the lookup (the line grows under the field
 * while it runs) and its answer in the same card.
 */
function InstagramStep({
  handle,
  confirmed,
  onChange,
  actions,
}: {
  readonly handle: string;
  readonly confirmed: boolean;
  readonly onChange: (handle: string, confirmed: boolean) => void;
  readonly actions: ReactNode;
}) {
  const [value, setValue] = useState(handle ? `@${handle}` : "");
  const [result, setResult] = useState<InstagramLookupResult | undefined>(() =>
    handle ? lookedUp.get(handle) : undefined,
  );
  const [error, setError] = useState<string>();
  const latest = useLatest();
  const typed = instagramHandle(value);
  const settledValue = useDebouncedValue(typed, INSTAGRAM_LOOKUP_DEBOUNCE_MS);

  const show = (found: InstagramLookupResult) => {
    setError(undefined);
    setResult(found);
    onChange(
      found.status === "found" ? found.profile.handle : found.handle,
      false,
    );
  };

  const lookUp = async (term: string, now = false) => {
    if (!(now ? INSTAGRAM_HANDLE.test(term) : worthLookingUp(term))) return;
    const known = lookedUp.get(term);
    if (known) {
      latest.abort();
      show(known);
      return;
    }
    const answer = await latest.run(() => lookupInstagramAction(term));
    if (answer.status === "stale") return;
    if (answer.status === "error") {
      report(answer.error, { event: "web.onboarding.instagram_failed" });
      setError("We couldn’t look that up just now. Try again.");
      setResult(undefined);
      return;
    }
    const found = answer.value;
    if (!found.ok) {
      setError(found.error);
      setResult(undefined);
      return;
    }
    lookedUp.set(term, found.result);
    show(found.result);
  };

  useEffect(() => {
    // The saved handle the step opens with is already known: no lookup.
    if (settledValue === handle && !result) return;
    void lookUp(settledValue);
    // The debounced text drives the lookup; lookUp reads the newest state.
  }, [settledValue]);

  const profile = result?.status === "found" ? result.profile : undefined;
  const waiting =
    latest.pending ||
    (worthLookingUp(typed) && typed !== settledValue && !result && !error);
  const phase =
    !typed || (!waiting && !result && !error)
      ? "example"
      : waiting
        ? "loading"
        : profile
          ? "found"
          : "message";

  let shown: ReactNode;
  if (phase === "example") {
    shown = <InstagramCard example profile={EXAMPLE_INSTAGRAM} />;
  } else if (phase === "loading") {
    shown = <InstagramCard loading />;
  } else if (profile) {
    shown = (
      <InstagramCard confirmed={confirmed} profile={profile}>
        {confirmed ? null : (
          <>
            <Button
              onClick={() => onChange(profile.handle, true)}
              size="sm"
              variant="secondary"
            >
              That’s me
            </Button>
            <Button
              onClick={() => {
                setResult(undefined);
                onChange("", false);
              }}
              size="sm"
              variant="ghost"
            >
              Not me
            </Button>
          </>
        )}
      </InstagramCard>
    );
  } else if (error) {
    shown = (
      <p className="ro-error" role="alert">
        <Icon name="alert" size="inline" /> {error}
      </p>
    );
  } else if (result && result.status !== "found") {
    shown = (
      <p className="ro-note">
        <Icon
          name={result.status === "not-configured" ? "key" : "info"}
          size="control"
        />
        <span>
          {result.message} We’ll save @{result.handle}.
        </span>
      </p>
    );
  }

  return (
    <Pane
      actions={actions}
      lead="It shows on your profile so partners can find you."
      mark={<InstagramGlyph className="ro-hero__mark" size={28} />}
      question="What’s your Instagram?"
      visual={
        <div aria-live="polite" className="ro-insta__shown">
          <PaneTransition transitionKey={phase}>{shown}</PaneTransition>
        </div>
      }
    >
      <form
        className="ro-insta__form"
        onSubmit={(event) => {
          event.preventDefault();
          void lookUp(typed, true);
        }}
      >
        <Input
          aria-label="Instagram handle"
          autoCapitalize="none"
          autoComplete="off"
          enterKeyHint="search"
          icon={<InstagramGlyph clearSpace={false} size={20} />}
          onValueChange={(next) => {
            const text = String(next ?? "");
            setValue(text);
            setError(undefined);
            // A handle already looked up answers at once, without a call.
            const known = lookedUp.get(instagramHandle(text));
            if (known) {
              latest.abort();
              show(known);
              return;
            }
            setResult(undefined);
            onChange("", false);
          }}
          placeholder="@yourhandle"
          spellCheck={false}
          value={value}
        />
        <UpdatingLine
          active={latest.pending}
          className="ro-insta__line"
          label={`Looking up @${typed}`}
        />
      </form>
    </Pane>
  );
}

function Done({
  subject,
  status,
  historySent,
  range,
  reliability,
}: {
  readonly subject: RatingOnboardingSubject;
  readonly status?: "complete" | "guardian-required";
  readonly historySent: number;
  readonly range: {
    readonly low: number;
    readonly high: number;
    readonly centre: number;
  };
  readonly reliability: number;
}) {
  const [guardianUrl, setGuardianUrl] = useState<string>();
  const guardian = useAction(
    async () =>
      settled(
        await createGuardianInvitationAction({
          ...(subject.self ? {} : { subjectPersonId: subject.personId }),
          relationship: "Parent or legal guardian",
        }),
      ),
    {
      onSuccess: (answer) => {
        const made = answer.result as { url?: string; inviteUrl?: string };
        setGuardianUrl(made.inviteUrl ?? made.url);
      },
    },
  );
  return (
    <Pane
      actions={
        <>
          <AppLink
            className="td-btn td-btn--primary td-btn--lg td-btn--block"
            href="/app/profile"
          >
            View profile
          </AppLink>
          <AppLink className="td-btn td-btn--ghost td-btn--block" href="/app">
            Go to Home
          </AppLink>
        </>
      }
      hero={
        <MeshHero
          chip={
            isDunaRatingPro(range.high) ? (
              <span className="ro-mesh__pro">
                <ProBadge force size="sm" /> The Pro badge shows from 6.0
              </span>
            ) : (
              "Your starting range"
            )
          }
          eyebrow="Saved"
          figure={<RangeFigure high={range.high} low={range.low} />}
          line="It settles as you play confirmed matches."
          panel={
            <RangeCard
              accuracy="Your starting range"
              centre={range.centre}
              reliability={reliability}
            />
          }
          title={
            subject.self
              ? "You’re set"
              : `${firstName(subject.displayName)} is set`
          }
        />
      }
    >
      {historySent > 0 ? (
        <p className="ro-card ro-note">
          <Icon name="verified" size="control" />
          <span>Playing history sent. {HISTORY_SENT_COPY}</span>
        </p>
      ) : null}
      {status === "guardian-required" ? (
        <div className="ro-card ro-guardian">
          <p>
            A parent or guardian is needed before bookings, payments and coach
            messages turn on.
          </p>
          {guardianUrl ? (
            <div className="ro-guardian__link">
              <Input aria-label="Guardian link" readOnly value={guardianUrl} />
              <Button
                onClick={() =>
                  void navigator.clipboard
                    ?.writeText(guardianUrl)
                    .catch(() => undefined)
                }
                variant="secondary"
              >
                Copy link
              </Button>
            </div>
          ) : (
            <Button
              loading={guardian.showPending}
              onClick={() => void guardian.run()}
              variant="secondary"
            >
              Make a guardian link
            </Button>
          )}
        </div>
      ) : null}
    </Pane>
  );
}
