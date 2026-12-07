"use client";

/**
 * Duna Rating onboarding (`/app/onboarding`): a few questions that set a new
 * player's starting Duna Rating. Who it is for (when a guardian answers for
 * a junior), the level they compete at, years playing, their college or pro
 * tours (with "Is this you?" among Duna's pro profiles, which starts the
 * reviewed claim), Instagram with a "That's me" lookup card (never for a
 * minor), then a summary of the starting range. Every question can be
 * skipped, and so can the whole flow, with the same explanation.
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
  ProMatch,
  RatingOnboardingSubject,
  UniversityResult,
} from "@duna/api";
import { report } from "@duna/observability";
import {
  Avatar,
  Button,
  Field,
  GlassCard,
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
import { useEffect, useMemo, useRef, useState } from "react";
import {
  claimProProfileAction,
  lookupInstagramAction,
  proMatchesAction,
  saveDunaRatingAction,
  searchUniversitiesAction,
  skipDunaRatingAction,
} from "@/app/(next)/(app)/app/onboarding/actions";
import { createGuardianInvitationAction } from "@/app/(next)/(app)/app/settings/actions";
import { AppLink } from "@/components/app-shell/navigation";
import { ActionError } from "../action-result";
import { VoiceStory } from "./voice-story";
import "./onboarding.css";

type Step =
  "intro" | "level" | "years" | "background" | "instagram" | "summary" | "done";

const WHY =
  "Your Duna Rating may affect which matches you can join, and it helps keep you improving: it moves with every confirmed match you play.";

const YEAR_CHIPS = [1, 3, 5, 10, 15] as const;

function rangeWords(low: number, high: number) {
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
    notation: value >= 10_000 ? "compact" : "standard",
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
  const [askingSkip, setAskingSkip] = useState(false);
  const [claimSent, setClaimSent] = useState<string | undefined>();
  const [savedStatus, setSavedStatus] = useState<
    "complete" | "guardian-required"
  >();

  const showInstagram = !subject.isMinor;
  const showBackground = level === "collegiate" || level === "professional";
  const steps: Step[] = [
    "intro",
    "level",
    "years",
    ...(showBackground ? (["background"] as const) : []),
    ...(showInstagram ? (["instagram"] as const) : []),
    "summary",
  ];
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

  const total = steps.length - 1;
  const position = Math.max(0, index);

  return (
    <Surface
      aria-labelledby="ro-question"
      as="section"
      className="ro-stage"
      variant="night-court"
    >
      {step !== "done" ? (
        <header className="ro-top">
          {step === "intro" ? (
            <span />
          ) : (
            <div
              aria-label={`Question ${position} of ${total - 1}`}
              className="ro-progress"
              role="img"
            >
              {steps.slice(1, -1).map((name, i) => (
                <span
                  className="ro-progress__dot"
                  data-done={i < position ? "" : undefined}
                  data-current={i === position - 1 ? "" : undefined}
                  key={name}
                />
              ))}
            </div>
          )}
          <Button onClick={() => setAskingSkip(true)} size="sm" variant="ghost">
            Skip for now
          </Button>
        </header>
      ) : null}

      {askingSkip ? (
        <Glass
          className="ro-skip"
          role="alertdialog"
          aria-labelledby="ro-skip-title"
        >
          <h2 className="ro-skip__title" id="ro-skip-title">
            Skip setting your Duna Rating?
          </h2>
          <p className="ro-lead">
            {WHY} Without these answers it starts wide and takes longer to
            settle. You can come back to this from your profile.
          </p>
          <div className="ro-actions">
            <Button onClick={() => setAskingSkip(false)} variant="light">
              Keep going
            </Button>
            <Button
              loading={skip.showPending}
              onClick={() => void skip.run()}
              variant="ghost"
            >
              Skip for now
            </Button>
          </div>
        </Glass>
      ) : (
        <PaneTransition direction={direction} transitionKey={step}>
          {step === "intro" ? (
            <div className="ro-pane">
              <h1 className="ro-question" id="ro-question">
                {subject.self
                  ? "Let’s set your starting Duna Rating"
                  : `Let’s set ${firstName(subject.displayName)}’s starting Duna Rating`}
              </h1>
              <p className="ro-lead">
                A few quick questions, about a minute. {WHY}
              </p>
              {subjects.length > 1 ? (
                <div
                  className="ro-who"
                  role="radiogroup"
                  aria-label="Who is this for?"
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
              {claimHandle ? (
                <p className="ro-note">
                  <Icon name="verified" size="inline" /> You’re claiming @
                  {claimHandle}. Duna will check it once you’ve answered.
                </p>
              ) : null}
              <div className="ro-actions">
                <Button onClick={next} size="lg" variant="light">
                  Start
                </Button>
              </div>
            </div>
          ) : null}

          {step === "level" ? (
            <div className="ro-pane">
              <h1 className="ro-question" id="ro-question">
                At what level do you compete?
              </h1>
              <p className="ro-lead">Pick the highest level you play now.</p>
              <div
                className="ro-choices"
                role="radiogroup"
                aria-labelledby="ro-question"
              >
                {COMPETITION_LEVELS.map((option) => (
                  <button
                    aria-checked={level === option.value}
                    className="td-glass ro-choice"
                    key={option.value}
                    onClick={() => {
                      setLevel(option.value);
                      window.setTimeout(() => {
                        setDirection("forward");
                        setStep("years");
                      }, 180);
                    }}
                    role="radio"
                    type="button"
                  >
                    <span className="ro-choice__title">{option.label}</span>
                    <span className="ro-choice__text">
                      {option.description}
                    </span>
                    <span aria-hidden="true" className="ro-choice__tick">
                      <Icon name="check" size="control" />
                    </span>
                  </button>
                ))}
              </div>
              <Nav back={back} next={next} skipLabel="Skip this question" />
            </div>
          ) : null}

          {step === "years" ? (
            <div className="ro-pane">
              <h1 className="ro-question" id="ro-question">
                How many years have you played?
              </h1>
              <p className="ro-lead">Beach or indoor, all of it counts.</p>
              <div className="ro-years">
                <Button
                  aria-label="One year fewer"
                  disabled={(years ?? 0) <= 0}
                  icon={<Icon name="minus" size="control" />}
                  onClick={() => setYears(Math.max(0, (years ?? 1) - 1))}
                  variant="ghost"
                />
                <output aria-live="polite" className="ro-years__value">
                  {years ?? <span className="ro-years__unknown">–</span>}
                  <span className="ro-years__unit">
                    {years === 1 ? "year" : "years"}
                  </span>
                </output>
                <Button
                  aria-label="One year more"
                  disabled={(years ?? 0) >= 80}
                  icon={<Icon name="plus" size="control" />}
                  onClick={() => setYears(Math.min(80, (years ?? 0) + 1))}
                  variant="ghost"
                />
              </div>
              <div className="ro-chips">
                {YEAR_CHIPS.map((value) => (
                  <button
                    aria-pressed={years === value}
                    className="ro-chip"
                    key={value}
                    onClick={() => setYears(value)}
                    type="button"
                  >
                    {value === 15 ? "15+" : value}
                  </button>
                ))}
              </div>
              <Nav
                back={back}
                next={next}
                primary={years !== null}
                skipLabel="Skip this question"
              />
            </div>
          ) : null}

          {step === "background" && level === "collegiate" ? (
            <div className="ro-pane">
              <h1 className="ro-question" id="ro-question">
                Where did you play in college?
              </h1>
              <p className="ro-lead">
                Search every university. US schools come first.
              </p>
              <CollegePicker college={college} onChange={setCollege} />
              <label className="ro-toggle">
                <input
                  checked={touredInCollege}
                  onChange={(event) =>
                    setTouredInCollege(event.currentTarget.checked)
                  }
                  type="checkbox"
                />
                I’ve also played on a pro tour or in a pro league
              </label>
              {touredInCollege ? (
                <TourPicker onChange={setTours} selected={tours} />
              ) : null}
              {touredInCollege && tours.length > 0 ? (
                <ProMatches
                  claimSent={claimSent}
                  subject={subject}
                  tourIds={tours}
                  onClaimed={setClaimSent}
                />
              ) : null}
              <Nav
                back={back}
                next={next}
                primary={Boolean(college)}
                skipLabel="Skip this question"
              />
            </div>
          ) : null}

          {step === "background" && level === "professional" ? (
            <div className="ro-pane">
              <h1 className="ro-question" id="ro-question">
                Which pro tours do you play?
              </h1>
              <p className="ro-lead">
                Choose every tour or league you’ve played.
              </p>
              <TourPicker onChange={setTours} selected={tours} />
              <ProMatches
                claimSent={claimSent}
                initialClaim={claimHandle}
                subject={subject}
                tourIds={tours}
                onClaimed={setClaimSent}
              />
              <details className="ro-more">
                <summary>Played in college too?</summary>
                <CollegePicker college={college} onChange={setCollege} />
              </details>
              <Nav
                back={back}
                next={next}
                primary={tours.length > 0}
                skipLabel="Skip this question"
              />
            </div>
          ) : null}

          {step === "instagram" ? (
            <div className="ro-pane">
              <h1 className="ro-question" id="ro-question">
                What’s your Instagram?
              </h1>
              <p className="ro-lead">
                It shows on your profile, linked, so partners and clubs can find
                you. Your profile’s privacy setting still applies.
              </p>
              <InstagramLookup
                confirmed={instagram.confirmed}
                handle={instagram.handle}
                onChange={(handle, confirmed) =>
                  setInstagram({ handle, confirmed })
                }
              />
              <Nav
                back={back}
                next={next}
                primary={Boolean(instagram.handle)}
                skipLabel="Skip this question"
              />
            </div>
          ) : null}

          {step === "summary" ? (
            <div className="ro-pane">
              <h1 className="ro-question" id="ro-question">
                Your starting Duna Rating
              </h1>
              <Glass className="ro-range">
                <p className="ro-range__figure">
                  <span>{range.low.toFixed(1)}</span>
                  <span aria-hidden="true" className="ro-range__dash">
                    –
                  </span>
                  <span className="ro-sr"> to </span>
                  <span>{range.high.toFixed(1)}</span>
                </p>
                <p className="ro-range__accuracy">
                  {level ? rangeWords(range.low, range.high) : "A wide start"}
                  {" · "}±{((range.high - range.low) / 2).toFixed(1)}
                </p>
                {level === "professional" && isDunaRatingPro(range.centre) ? (
                  <p className="ro-range__pro">
                    <ProBadge force size="lg" />
                    <span>From 6.0, the Pro badge shows beside your name.</span>
                  </p>
                ) : null}
              </Glass>
              <p className="ro-lead">
                This is where your rating starts. It may affect which matches
                you can join. It settles as you play confirmed matches: after
                about ten, your results decide it, and it keeps you improving
                from there.
              </p>
              <details className="ro-more">
                <summary>Anything else about how you play?</summary>
                <Field label="In your own words" optional>
                  <Textarea
                    maxLength={1500}
                    onChange={(event) => setStory(event.currentTarget.value)}
                    rows={4}
                    value={story}
                  />
                </Field>
                <VoiceStory
                  configured={voiceConfigured}
                  onStory={setStory}
                  subjectPersonId={subject.personId}
                />
              </details>
              <div className="ro-actions">
                <Button
                  loading={save.showPending}
                  onClick={() => void save.run()}
                  size="lg"
                  variant="light"
                >
                  Save my answers
                </Button>
                <Button onClick={back} variant="ghost">
                  Back
                </Button>
              </div>
            </div>
          ) : null}

          {step === "done" ? (
            <Done
              claimSent={claimSent}
              range={range}
              status={savedStatus}
              subject={subject}
            />
          ) : null}
        </PaneTransition>
      )}
    </Surface>
  );
}

function Nav({
  back,
  next,
  primary = false,
  skipLabel,
}: {
  readonly back: () => void;
  readonly next: () => void;
  readonly primary?: boolean;
  readonly skipLabel: string;
}) {
  return (
    <div className="ro-actions">
      {primary ? (
        <Button onClick={next} size="lg" variant="light">
          Continue
        </Button>
      ) : (
        <Button onClick={next} variant="ghost">
          {skipLabel}
        </Button>
      )}
      <Button
        icon={<Icon name="chevron-left" size="control" />}
        onClick={back}
        variant="ghost"
      >
        Back
      </Button>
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
      <GlassCard className="ro-picked">
        <Icon name="check" size="control" />
        <span className="ro-picked__name">{college.name}</span>
        <Button onClick={() => onChange(null)} size="sm" variant="ghost">
          Change
        </Button>
      </GlassCard>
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
          {results.map((row) => (
            <li key={row.id}>
              <button
                className="ro-result"
                onClick={() => onChange(row)}
                type="button"
              >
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
          No match yet. Try the university’s full name.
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
      <div className="ro-tours__grid">
        {tours.map((tour) => {
          const on = selected.includes(tour.id);
          return (
            <button
              aria-pressed={on}
              className="td-glass ro-tour"
              key={tour.id}
              onClick={() =>
                onChange(
                  on
                    ? selected.filter((id) => id !== tour.id)
                    : [...selected, tour.id],
                )
              }
              type="button"
            >
              <span className="ro-tour__name">{tour.shortName}</span>
              <span className="ro-tour__meta">
                {tour.country === "INT" ? "International" : tour.country}
                {tour.status === "paused" ? " · paused" : ""}
              </span>
              <span aria-hidden="true" className="ro-choice__tick">
                <Icon name="check" size="inline" />
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

function ProMatches({
  subject,
  tourIds,
  initialClaim,
  claimSent,
  onClaimed,
}: {
  readonly subject: RatingOnboardingSubject;
  readonly tourIds: readonly string[];
  readonly initialClaim?: string;
  readonly claimSent?: string;
  readonly onClaimed: (handle: string) => void;
}) {
  const [matches, setMatches] = useState<readonly ProMatch[]>([]);
  const [dismissed, setDismissed] = useState<readonly string[]>([]);
  const [open, setOpen] = useState<string | undefined>(initialClaim);
  const key = tourIds.join(",");
  useEffect(() => {
    if (!subject.self) return;
    let live = true;
    void proMatchesAction({ tourIds: key ? key.split(",") : [] }).then(
      (answer) => {
        if (live && answer.ok) setMatches(answer.result.matches);
      },
    );
    return () => {
      live = false;
    };
  }, [key, subject.self]);
  const shown = matches.filter((match) => !dismissed.includes(match.handle));
  if (!subject.self || shown.length === 0) return null;
  return (
    <section aria-labelledby="ro-matches" className="ro-matches">
      <h2 className="ro-subhead" id="ro-matches">
        Is this you?
      </h2>
      <p className="ro-note">
        Duna already has these pro profiles. Choose yours to ask to make it
        yours; Duna checks every claim before anything is linked.
      </p>
      <ul className="ro-match-list">
        {shown.map((match) => (
          <li key={match.personId}>
            <GlassCard className="ro-match">
              <div className="ro-match__who">
                <Avatar
                  decorative
                  name={match.displayName}
                  size="md"
                  {...(match.avatarUrl ? { src: match.avatarUrl } : {})}
                />
                <div className="ro-match__text">
                  <p className="ro-match__name">
                    {match.displayName}
                    <ProBadge rating={match.rating} />
                  </p>
                  <p className="ro-match__meta">
                    {[
                      match.tours.map((tour) => tour.shortName).join(", "),
                      match.worldRank ? `World #${match.worldRank}` : null,
                      match.recent.played > 0
                        ? `${match.recent.won} won of last ${match.recent.played}`
                        : null,
                      match.recent.lastPlayedAt
                        ? `Last played ${new Date(match.recent.lastPlayedAt).toLocaleDateString("en-US", { month: "short", year: "numeric" })}`
                        : null,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </p>
                </div>
              </div>
              {claimSent === match.handle ? (
                <p className="ro-match__sent">
                  <Icon name="check" size="inline" /> Sent for review. Duna will
                  let you know.
                </p>
              ) : open === match.handle ? (
                <ClaimDetails
                  handle={match.handle}
                  subject={subject}
                  onSent={() => onClaimed(match.handle)}
                />
              ) : (
                <div className="ro-match__actions">
                  <Button
                    disabled={Boolean(claimSent)}
                    onClick={() => setOpen(match.handle)}
                    size="sm"
                    variant="secondary"
                  >
                    That’s me
                  </Button>
                  <Button
                    onClick={() =>
                      setDismissed((current) => [...current, match.handle])
                    }
                    size="sm"
                    variant="ghost"
                  >
                    Not me
                  </Button>
                </div>
              )}
            </GlassCard>
          </li>
        ))}
      </ul>
    </section>
  );
}

function ClaimDetails({
  handle,
  subject,
  onSent,
}: {
  readonly handle: string;
  readonly subject: RatingOnboardingSubject;
  readonly onSent: () => void;
}) {
  const parts = subject.displayName.trim().split(/\s+/);
  const [given, setGiven] = useState(subject.legalGivenName ?? parts[0] ?? "");
  const [family, setFamily] = useState(
    subject.legalFamilyName ?? parts.slice(1).join(" "),
  );
  const [birthDate, setBirthDate] = useState("");
  const claim = useAction(
    async () =>
      settled(
        await claimProProfileAction({
          targetHandle: handle,
          legalGivenName: given.trim(),
          legalFamilyName: family.trim(),
          ...(birthDate ? { birthDate } : {}),
        }),
      ),
    {
      onSuccess: onSent,
      report: (error) =>
        report(error, { event: "web.onboarding.claim_failed" }),
    },
  );
  return (
    <form
      className="ro-claim"
      onSubmit={(event) => {
        event.preventDefault();
        void claim.run();
      }}
    >
      <p className="ro-claim__lead">
        Duna checks your legal name
        {subject.hasBirthDate ? "" : " and date of birth"} against the official
        record. Nothing is linked until Duna has looked.
      </p>
      <div className="ro-claim__fields">
        <Field label="Legal first name">
          <Input
            onValueChange={(v) => setGiven(String(v ?? ""))}
            required
            value={given}
          />
        </Field>
        <Field label="Legal last name">
          <Input
            onValueChange={(v) => setFamily(String(v ?? ""))}
            required
            value={family}
          />
        </Field>
        {subject.hasBirthDate ? null : (
          <Field label="Date of birth">
            <Input
              onValueChange={(v) => setBirthDate(String(v ?? ""))}
              required
              type="date"
              value={birthDate}
            />
          </Field>
        )}
      </div>
      <Button loading={claim.showPending} type="submit" variant="primary">
        Send for review
      </Button>
    </form>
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
  const counts = useMemo(
    () =>
      profile
        ? [
            { label: "Followers", value: profile.followers },
            { label: "Following", value: profile.following },
          ]
        : [],
    [profile],
  );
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
          <GlassCard className="ro-lookup">
            <div className="ro-lookup__who">
              <Avatar
                decorative
                name={profile.name ?? profile.handle}
                size="lg"
                {...(profile.avatarUrl ? { src: profile.avatarUrl } : {})}
              />
              <div>
                <p className="ro-lookup__name">
                  {profile.name ?? `@${profile.handle}`}
                </p>
                <p className="ro-lookup__handle">@{profile.handle}</p>
              </div>
            </div>
            <dl className="ro-lookup__counts">
              {counts.map((count) => (
                <div key={count.label}>
                  <dt>{count.label}</dt>
                  <dd>{compact(count.value)}</dd>
                </div>
              ))}
            </dl>
            {confirmed ? (
              <p className="ro-lookup__confirmed">
                <Icon name="check" size="inline" /> Confirmed. It’s saved with
                your answers.
              </p>
            ) : (
              <div className="ro-match__actions">
                <Button
                  onClick={() => onChange(profile.handle, true)}
                  size="sm"
                  variant="primary"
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
              </div>
            )}
          </GlassCard>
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
  claimSent,
  range,
}: {
  readonly subject: RatingOnboardingSubject;
  readonly status?: "complete" | "guardian-required";
  readonly claimSent?: string;
  readonly range: { readonly low: number; readonly high: number };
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
    <div className="ro-pane">
      <h1 className="ro-question" id="ro-question">
        {subject.self
          ? "You’re set"
          : `${firstName(subject.displayName)} is set`}
      </h1>
      <p className="ro-lead">
        Duna is setting the starting Duna Rating from these answers now. Play
        confirmed matches and it settles to how you really play.
      </p>
      <Glass className="ro-range" variant="compact">
        <p className="ro-range__accuracy">Starting range</p>
        <p className="ro-range__figure ro-range__figure--sm">
          {range.low.toFixed(1)}
          <span aria-hidden="true" className="ro-range__dash">
            –
          </span>
          <span className="ro-sr"> to </span>
          {range.high.toFixed(1)}
        </p>
      </Glass>
      {claimSent ? (
        <p className="ro-note">
          <Icon name="verified" size="inline" /> Your claim of @{claimSent} is
          with Duna for review.
        </p>
      ) : null}
      {status === "guardian-required" ? (
        <Glass className="ro-guardian">
          <h2 className="ro-subhead">A parent or guardian is needed</h2>
          <p className="ro-note">
            Bookings, payments, waivers and direct messages from coaches stay
            off until an adult accepts the link and Duna checks the
            relationship.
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
        </Glass>
      ) : null}
      <div className="ro-actions">
        <AppLink
          className="td-btn td-btn--light td-btn--lg"
          href="/app/profile"
        >
          View profile
        </AppLink>
        <AppLink className="td-btn td-btn--ghost" href="/app">
          Go to Home
        </AppLink>
      </div>
    </div>
  );
}
