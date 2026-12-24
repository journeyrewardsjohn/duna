"use client";

/**
 * Duna Rating onboarding (`/app/onboarding`): a few questions that set a new
 * player's starting Duna Rating, mobile first. Each step fits one phone
 * screen (390 × 844) without scrolling: a full-bleed Night Court mesh, a
 * thin progress bar with Skip top right, and one glass panel holding the
 * question, one line under it, the answers and the action.
 *
 *   intro (who it is for, when a guardian answers for juniors)
 *   → about you (legal name and a typed date of birth, the player
 *     themself, only what Duna doesn't hold; it can't be skipped: it keeps
 *     matches age-appropriate and juniors safe)
 *   → level (four illustrated tiles, 2 × 2 on phones; choosing moves on)
 *   → years (a big numeral and a slider)
 *   → background (college search, and Beach / Indoor tour chips)
 *   → "Is this your playing history?" (any level, the player themself;
 *     looked up quietly during the earlier answers and skipped when nothing
 *     matches; it starts the reviewed claim)
 *   → Instagram (one compact "That's me" row; never for a minor)
 *   → the starting range on a 1–8 gauge → saved.
 *
 * Every question can be skipped, and so can the whole flow. Steps cross in
 * (a fade with reduced motion).
 */
import {
  COMPETITION_LEVELS,
  PRO_TOURS,
  dunaRatingStartingRange,
  isDunaRatingPro,
  proTourStartingInputs,
  proTourById,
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
  CollegeMark,
  Avatar,
  Button,
  Field,
  Glass,
  Icon,
  Input,
  PaneTransition,
  ProBadge,
  Segmented,
  Surface,
  Textarea,
  useAction,
} from "@duna/ui/tideline";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";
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
import { LevelArt, RangeGauge } from "./onboarding-art";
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

function compact(value: number | null): string {
  if (value === null) return "–";
  return new Intl.NumberFormat("en-US", {
    notation: value >= 1_000 ? "compact" : "standard",
    maximumFractionDigits: 1,
  }).format(value);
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

/** One step: the question, one line under it, the answers, the actions. */
export function Pane({
  question,
  lead,
  children,
  actions,
}: {
  readonly question: ReactNode;
  readonly lead?: ReactNode;
  readonly children?: ReactNode;
  readonly actions: ReactNode;
}) {
  return (
    <div className="ro-pane">
      <div className="ro-head">
        <h1 className="ro-question" id="ro-question">
          {question}
        </h1>
        {lead ? <p className="ro-lead">{lead}</p> : null}
      </div>
      <div className="ro-controls">{children}</div>
      <div className="ro-actions">{actions}</div>
    </div>
  );
}

/** The full-bleed Night Court stage with its progress bar and Skip. */
export function Stage({
  progress,
  onBack,
  onSkip,
  transitionKey,
  direction,
  children,
}: {
  readonly progress?: number;
  readonly onBack?: () => void;
  readonly onSkip?: () => void;
  readonly transitionKey: string;
  readonly direction: "forward" | "back";
  readonly children: ReactNode;
}) {
  return (
    <Surface
      aria-labelledby="ro-question"
      as="section"
      className="ro-stage"
      variant="night-court"
    >
      <header className="ro-top">
        <span className="ro-top__side">
          {onBack ? (
            <button
              aria-label="Back"
              className="ro-icon-button"
              onClick={onBack}
              type="button"
            >
              <Icon name="chevron-left" size="control" />
            </button>
          ) : null}
        </span>
        {progress === undefined ? (
          <span />
        ) : (
          <span
            aria-label="Progress"
            aria-valuemax={100}
            aria-valuemin={0}
            aria-valuenow={Math.round(progress * 100)}
            className="ro-bar"
            role="progressbar"
          >
            <span
              className="ro-bar__fill"
              style={{ inlineSize: `${Math.round(progress * 100)}%` }}
            />
          </span>
        )}
        <span className="ro-top__side ro-top__side--end">
          {onSkip ? (
            <button className="ro-skip-link" onClick={onSkip} type="button">
              Skip
            </button>
          ) : null}
        </span>
      </header>
      <div className="ro-body">
        <PaneTransition
          className="ro-transition"
          direction={direction}
          transitionKey={transitionKey}
        >
          <Glass className="ro-panel">{children}</Glass>
        </PaneTransition>
      </div>
    </Surface>
  );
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
      const answer = await playingHistoryAction({
        // A `?claimProfile` link's profile is always shown first.
        ...(claimHandle ? { handle: claimHandle } : {}),
        level: (lvl || null) as CompetitionLevel | null,
        yearsPlaying: yrs ? Number(yrs) : null,
        tourIds: tourKey ? tourKey.split(",") : [],
        collegeName: collegeName || null,
      });
      if (live && answer.ok) setHistory(answer.result.candidates);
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
      <Button onClick={next} size="lg" variant="light">
        Continue
      </Button>
    ) : (
      <Button onClick={next} size="lg" variant="ghost">
        {skipLabel}
      </Button>
    );
  const who = subject.self ? null : firstName(subject.displayName);
  const questions = steps.length - 1;
  const progress =
    step === "done" ? 1 : step === "intro" ? undefined : index / questions;

  let pane: ReactNode;
  if (askingSkip) {
    pane = (
      <Pane
        actions={
          <>
            <Button
              onClick={() => setAskingSkip(false)}
              size="lg"
              variant="light"
            >
              Keep going
            </Button>
            <Button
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
    pane = (
      <Pane
        actions={
          <Button onClick={next} size="lg" variant="light">
            Start
          </Button>
        }
        lead="A few quick questions, about a minute."
        question={
          who
            ? `Let’s set ${who}’s starting Duna Rating`
            : "Let’s set your starting Duna Rating"
        }
      >
        {subjects.length > 1 ? (
          <div
            aria-label="Who is this for?"
            className="ro-chips"
            role="radiogroup"
          >
            {subjects.map((candidate) => (
              <button
                aria-checked={candidate.personId === subject.personId}
                className="ro-chip"
                key={candidate.personId}
                onClick={() => {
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
                role="radio"
                type="button"
              >
                {candidate.self ? "Me" : candidate.displayName}
              </button>
            ))}
          </div>
        ) : null}
        <ul className="ro-asked">
          {askIdentity ? (
            <li>
              <Icon name="you" size="control" /> Your name and date of birth
            </li>
          ) : null}
          <li>
            <Icon name="level" size="control" /> The level you compete at
          </li>
          <li>
            <Icon name="clock" size="control" /> How long you’ve played
          </li>
          <li>
            <Icon name="tournament" size="control" /> Where you’ve played
          </li>
          {showInstagram ? (
            <li>
              <Icon name="highlight" size="control" /> Your Instagram, if you
              like
            </li>
          ) : null}
        </ul>
        {claimHandle ? (
          <p className="ro-note">
            <Icon name="verified" size="inline" /> Claiming @{claimHandle}. Duna
            checks it once you’ve answered.
          </p>
        ) : null}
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
          {COMPETITION_LEVELS.map((option) => (
            <button
              aria-checked={level === option.value}
              className="ro-level"
              key={option.value}
              onClick={() => {
                setLevel(option.value);
                window.setTimeout(() => {
                  setDirection("forward");
                  setStep("years");
                }, 220);
              }}
              role="radio"
              type="button"
            >
              <LevelArt level={option.value} />
              <span className="ro-level__title">{option.label}</span>
              <span className="ro-level__text">{option.description}</span>
              <span aria-hidden="true" className="ro-level__tick">
                <Icon name="check" size="inline" />
              </span>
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
        <div className="ro-years">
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
            <span>0</span>
            <span>10</span>
            <span>20</span>
            <span>30</span>
            <span>40+</span>
          </div>
        </div>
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
        <label className="ro-toggle">
          <input
            checked={touredInCollege}
            onChange={(event) =>
              setTouredInCollege(event.currentTarget.checked)
            }
            type="checkbox"
          />
          I’ve also played a pro tour or league
        </label>
        {touredInCollege ? (
          <TourPicker onChange={setTours} selected={tours} />
        ) : null}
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
      <Pane
        actions={nav(Boolean(instagram.handle))}
        lead="It shows on your profile so partners can find you."
        question="What’s your Instagram?"
      >
        <InstagramLookup
          confirmed={instagram.confirmed}
          handle={instagram.handle}
          onChange={(handle, confirmed) => setInstagram({ handle, confirmed })}
        />
      </Pane>
    );
  } else if (step === "summary") {
    pane = (
      <Pane
        actions={
          <Button
            loading={save.showPending}
            onClick={() => void save.run()}
            size="lg"
            variant="light"
          >
            Save my answers
          </Button>
        }
        lead="It settles as you play confirmed matches."
        question="Your starting Duna Rating"
      >
        <RangeCard
          accuracy={`${rangeWords(level, range.low, range.high)} · ±${((range.high - range.low) / 2).toFixed(1)}`}
          centre={range.centre}
          high={range.high}
          low={range.low}
          pro={isDunaRatingPro(range.high)}
        />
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
          <button
            className="ro-text-link"
            onClick={() => setStoryOpen(true)}
            type="button"
          >
            <Icon name="plus" size="inline" /> Add a note about how you play
          </button>
        )}
      </Pane>
    );
  } else {
    pane = (
      <Done
        historySent={historySent.length}
        range={range}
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
      {...(progress === undefined || askingSkip ? {} : { progress })}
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
      className="ro-pane"
      onSubmit={(event) => {
        event.preventDefault();
        if (ready) void save.run();
      }}
    >
      <div className="ro-head">
        <h1 className="ro-question" id="ro-question">
          About you
        </h1>
        <p className="ro-lead">
          We ask for age-appropriate matches and safety.
        </p>
      </div>
      <div className="ro-controls">
        <div className="ro-confirm">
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
          <div className="ro-confirm__dob">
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
      <div className="ro-actions">
        <Button
          disabled={!ready}
          loading={save.showPending}
          size="lg"
          type="submit"
          variant="light"
        >
          Continue
        </Button>
      </div>
    </form>
  );
}

function RangeCard({
  low,
  high,
  centre,
  accuracy,
  pro,
}: {
  readonly low: number;
  readonly high: number;
  readonly centre: number;
  readonly accuracy: string;
  readonly pro: boolean;
}) {
  return (
    <div className="ro-range">
      <RangeGauge centre={centre} high={high} low={low} />
      <p className="ro-range__figure">
        <span>{low.toFixed(1)}</span>
        <span aria-hidden="true" className="ro-range__dash">
          –
        </span>
        <span className="ro-sr"> to </span>
        <span>{high.toFixed(1)}</span>
      </p>
      <p className="ro-range__accuracy">{accuracy}</p>
      {pro ? (
        <p className="ro-range__pro">
          <ProBadge force size="md" />
          <span>The Pro badge shows from 6.0</span>
        </p>
      ) : null}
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
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<readonly UniversityResult[]>([]);
  const [error, setError] = useState<string>();
  const sequence = useRef(0);
  useEffect(() => {
    const term = query.trim();
    if (term.length < 2) {
      setResults([]);
      return;
    }
    const mine = ++sequence.current;
    const timer = window.setTimeout(async () => {
      const answer = await searchUniversitiesAction(term);
      if (mine !== sequence.current) return;
      if (answer.ok) {
        setResults(answer.result);
        setError(undefined);
      } else setError(answer.error);
    }, 180);
    return () => window.clearTimeout(timer);
  }, [query]);

  if (college) {
    return (
      <div className="ro-picked">
        <CollegeMark id={college.id} name={college.name} size="sm" />
        <span className="ro-picked__name">{college.name}</span>
        <Icon name="check" size="control" />
        <Button onClick={() => onChange(null)} size="sm" variant="ghost">
          Change
        </Button>
      </div>
    );
  }
  return (
    <div className="ro-search">
      <Input
        aria-label="Search for your college"
        autoComplete="off"
        onValueChange={(value) => setQuery(String(value ?? ""))}
        placeholder="University of…"
        value={query}
      />
      {error ? (
        <p className="ro-note" role="alert">
          {error}
        </p>
      ) : null}
      {results.length > 0 ? (
        <ul aria-label="Colleges" className="ro-results">
          {results.slice(0, 5).map((row) => (
            <li key={row.id}>
              <button
                className="ro-result"
                onClick={() => onChange(row)}
                type="button"
              >
                <CollegeMark id={row.id} name={row.name} size="sm" />
                <span className="ro-result__name">{row.name}</span>
                <span className="ro-result__meta">
                  {[row.state, row.country].filter(Boolean).join(", ")}
                </span>
              </button>
            </li>
          ))}
        </ul>
      ) : query.trim().length >= 2 ? (
        <p className="ro-note" aria-live="polite">
          No match yet. Try the full name.
        </p>
      ) : null}
    </div>
  );
}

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
  const tours = PRO_TOURS.filter((tour) => tour.discipline === discipline);
  return (
    <div className="ro-tours">
      <Segmented
        aria-label="Beach or indoor"
        onValueChange={(value) =>
          value && setDiscipline(value as ProTourDiscipline)
        }
        options={[
          { value: "beach", label: "Beach" },
          { value: "indoor", label: "Indoor" },
        ]}
        value={discipline}
      />
      <div aria-label="Tours" className="ro-tour-chips" role="group">
        {tours.map((tour) => {
          const on = selected.includes(tour.id);
          return (
            <button
              aria-pressed={on}
              className="ro-chip ro-chip--tour"
              key={tour.id}
              onClick={() =>
                onChange(
                  on
                    ? selected.filter((id) => id !== tour.id)
                    : [...selected, tour.id],
                )
              }
              title={tour.name}
              type="button"
            >
              {on ? <Icon name="check" size="chip" /> : null}
              {tour.shortName}
            </button>
          );
        })}
      </div>
    </div>
  );
}

function InstagramLookup({
  handle,
  confirmed,
  onChange,
}: {
  readonly handle: string;
  readonly confirmed: boolean;
  readonly onChange: (handle: string, confirmed: boolean) => void;
}) {
  const [value, setValue] = useState(handle ? `@${handle}` : "");
  const [result, setResult] = useState<InstagramLookupResult>();
  const [error, setError] = useState<string>();
  const lookup = useAction(
    async () => {
      const answer = await lookupInstagramAction(value);
      if (!answer.ok) {
        setError(answer.error);
        setResult(undefined);
        return answer;
      }
      setError(undefined);
      setResult(answer.result);
      const found =
        answer.result.status === "found"
          ? answer.result.profile.handle
          : answer.result.handle;
      onChange(found, false);
      return answer;
    },
    {
      report: (failure) =>
        report(failure, { event: "web.onboarding.instagram_failed" }),
    },
  );
  const profile = result?.status === "found" ? result.profile : undefined;
  return (
    <div className="ro-insta">
      <form
        className="ro-insta__form"
        onSubmit={(event) => {
          event.preventDefault();
          void lookup.run();
        }}
      >
        <Input
          aria-label="Instagram handle"
          autoCapitalize="none"
          autoComplete="off"
          onValueChange={(next) => {
            setValue(String(next ?? ""));
            setResult(undefined);
            onChange("", false);
          }}
          placeholder="@yourhandle"
          spellCheck={false}
          value={value}
        />
        <Button
          disabled={value.replace(/^@/, "").trim().length === 0}
          loading={lookup.showPending}
          type="submit"
          variant="secondary"
        >
          Find me
        </Button>
      </form>
      {error ? (
        <p className="ro-note" role="alert">
          {error}
        </p>
      ) : null}
      <div aria-live="polite">
        {profile ? (
          <div
            className="ro-lookup"
            data-confirmed={confirmed ? "" : undefined}
          >
            <Avatar
              decorative
              name={profile.name ?? profile.handle}
              size="md"
              {...(profile.avatarUrl ? { src: profile.avatarUrl } : {})}
            />
            <div className="ro-lookup__who">
              <p className="ro-lookup__name">@{profile.handle}</p>
              <p className="ro-lookup__meta">
                {compact(profile.followers)} followers ·{" "}
                {compact(profile.following)} following
              </p>
            </div>
            {confirmed ? (
              <span className="ro-lookup__tick" aria-label="Confirmed">
                <Icon name="check" size="control" />
              </span>
            ) : null}
            {confirmed ? null : (
              <div className="ro-lookup__actions">
                <Button
                  onClick={() => onChange(profile.handle, true)}
                  size="sm"
                  variant="primary"
                >
                  That’s me
                </Button>
                <button
                  className="ro-text-link ro-text-link--ink"
                  onClick={() => {
                    setResult(undefined);
                    onChange("", false);
                  }}
                  type="button"
                >
                  Not me
                </button>
              </div>
            )}
          </div>
        ) : result && result.status !== "found" ? (
          <p className="ro-note">
            <Icon name="info" size="inline" /> {result.message} We’ll save @
            {result.handle}.
          </p>
        ) : null}
      </div>
    </div>
  );
}

function Done({
  subject,
  status,
  historySent,
  range,
}: {
  readonly subject: RatingOnboardingSubject;
  readonly status?: "complete" | "guardian-required";
  readonly historySent: number;
  readonly range: {
    readonly low: number;
    readonly high: number;
    readonly centre: number;
  };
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
            className="td-btn td-btn--light td-btn--lg"
            href="/app/profile"
          >
            View profile
          </AppLink>
          <AppLink className="td-btn td-btn--ghost" href="/app">
            Go to Home
          </AppLink>
        </>
      }
      lead="It settles as you play confirmed matches."
      question={
        subject.self ? "You’re set" : `${firstName(subject.displayName)} is set`
      }
    >
      <RangeCard
        accuracy="Your starting range"
        centre={range.centre}
        high={range.high}
        low={range.low}
        pro={isDunaRatingPro(range.high)}
      />
      {historySent > 0 ? (
        <p className="ro-note">
          <Icon name="verified" size="inline" /> Playing history sent.{" "}
          {HISTORY_SENT_COPY}
        </p>
      ) : null}
      {status === "guardian-required" ? (
        <div className="ro-guardian">
          <p className="ro-note">
            A parent or guardian is needed before bookings, payments and coach
            messages turn on.
          </p>
          {guardianUrl ? (
            <div className="ro-insta__form">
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
