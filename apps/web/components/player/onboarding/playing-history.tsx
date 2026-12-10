"use client";

/**
 * "Is this your playing history?": unclaimed profiles Duna built from
 * imported results that may be the player's.
 *
 *   reveal   "We found your playing history" (or "your pro profile"): the
 *            mark Rallies with a Golden hour powder burst on the Night Court
 *            Surface, the best finish and the big numbers counting up
 *            (`celebrations.md`). A moment, not a form.
 *   cards    white cards in a row that peeks sideways, Rallying in once:
 *            name, region and years; events, matches and best finish; the
 *            two most recent events; a partner stack; "That's me" full
 *            width, "Not me" quiet.
 *   confirm  what we already hold, read-only (legal name, date of birth),
 *            with "Edit" for the name; only what is missing is asked.
 *   sent     the second beat: the mark and the powder again, "That's you".
 *            A pro claim goes straight on to "Verify it's you".
 *   verify   pro claims only: "Verify my ID" opens the hosted ID check in a
 *            new tab (`useProIdentityCheck`); its status is a StatusChip
 *            with the Rally loader while it runs. "Not now" sends it to
 *            review marked unverified, which a Super Admin may still approve.
 *
 * Nothing names where the results came from, and nothing is linked until
 * Duna has reviewed it. Used by the onboarding and Settings → Find my
 * playing history.
 */
import type { PlayingHistoryCandidate } from "@duna/api";
import { report } from "@duna/observability";
import {
  Avatar,
  Button,
  Field,
  Icon,
  Input,
  OUTCOME_TIMING,
  OutcomeMoment,
  RallyLoader,
  StatusChip,
  rallyStyle,
  riseClassName,
  useAction,
  useCountUp,
} from "@duna/ui/tideline";
import { useState } from "react";
import { claimPlayingHistoryAction } from "@/app/(next)/(app)/app/onboarding/actions";
import { ActionError } from "../action-result";
import {
  BirthDateInput,
  EMPTY_BIRTH_DATE,
  formatBirthDate,
  parseBirthDate,
  type BirthDateParts,
} from "./identity-fields";
import {
  PRO_IDENTITY_WHY,
  useProIdentityCheck,
} from "../identity/use-pro-identity-check";
import { MeshHero, Pane } from "./stage";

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

function settled<T>(
  answer:
    | { readonly ok: true; readonly result: T }
    | { readonly ok: false; readonly error: string },
): { readonly result: T } {
  if (!answer.ok) throw new ActionError(answer.error);
  return answer;
}

type Phase = "reveal" | "cards" | "confirm" | "sent" | "verify";

export function PlayingHistoryStep({
  candidates,
  identity,
  sent,
  onSent,
  onFinish,
  finishLabel = "Continue",
}: {
  readonly candidates: readonly PlayingHistoryCandidate[];
  readonly identity: ClaimIdentity;
  readonly sent: readonly string[];
  readonly onSent: (handles: readonly string[]) => void;
  readonly onFinish: () => void;
  readonly finishLabel?: string;
}) {
  const [phase, setPhase] = useState<Phase>(
    candidates.length > 0 ? "reveal" : "cards",
  );
  const [picked, setPicked] = useState<readonly string[]>([]);
  const [dismissed, setDismissed] = useState<readonly string[]>([]);
  const [claim, setClaim] = useState<{
    readonly jobId: string;
    readonly professional: boolean;
  }>();
  const shown = candidates.filter(
    (candidate) => !dismissed.includes(candidate.handle),
  );
  const open = shown.filter(
    (candidate) => !candidate.requested && !sent.includes(candidate.handle),
  );
  const pro = candidates.some((candidate) => candidate.professional);

  const pick = (handle: string) => {
    const nextPicked = picked.includes(handle)
      ? picked.filter((each) => each !== handle)
      : [...picked, handle];
    setPicked(nextPicked);
    // One card, or every card answered: straight to the confirmation.
    if (
      nextPicked.length > 0 &&
      open.every((candidate) => nextPicked.includes(candidate.handle))
    ) {
      setPhase("confirm");
    }
  };

  if (phase === "reveal" && candidates[0]) {
    return (
      <HistoryReveal
        candidate={candidates[0]}
        onNext={() => setPhase("cards")}
        pro={pro}
      />
    );
  }

  if (phase === "confirm") {
    const chosen = candidates.filter((candidate) =>
      picked.includes(candidate.handle),
    );
    return (
      <HistoryConfirm
        candidates={chosen}
        identity={identity}
        onBack={() => setPhase("cards")}
        onSent={(result) => {
          onSent(picked);
          setClaim({
            jobId: result.jobId,
            professional: result.identityVerification === "unverified",
          });
          setPicked([]);
          setPhase("sent");
        }}
      />
    );
  }

  if (phase === "sent") {
    return (
      <Pane
        actions={
          claim?.professional ? (
            <Button
              block
              onClick={() => setPhase("verify")}
              size="lg"
              variant="primary"
            >
              Verify it’s you
            </Button>
          ) : (
            <Button block onClick={onFinish} size="lg" variant="primary">
              {finishLabel}
            </Button>
          )
        }
        hero={
          <MeshHero
            chip={claim?.professional ? "ID check next" : "In review"}
            eyebrow="Playing history"
            figure={<OutcomeMoment kind="rally" powder="golden" size="md" />}
            line={
              claim?.professional
                ? "One more step: verify your ID."
                : HISTORY_SENT_COPY
            }
            panel={
              <p className="ro-mesh__note">
                <Icon name="verified" size="control" />
                {claim?.professional
                  ? "It goes to review once you’ve verified your ID."
                  : "Sent for review. We’ll let you know when it’s done."}
              </p>
            }
            title="That’s you"
          />
        }
      />
    );
  }

  if (phase === "verify" && claim) {
    return (
      <VerifyIdentity
        claimJobId={claim.jobId}
        finishLabel={finishLabel}
        onFinish={onFinish}
      />
    );
  }

  return (
    <Pane
      actions={
        picked.length > 0 ? (
          <Button
            block
            onClick={() => setPhase("confirm")}
            size="lg"
            variant="primary"
          >
            {picked.length > 1
              ? `Confirm ${picked.length} profiles`
              : "Confirm it’s me"}
          </Button>
        ) : (
          <Button block onClick={onFinish} size="lg" variant="ghost">
            {shown.length === 0 ? finishLabel : "None of these are me"}
          </Button>
        )
      }
      lead={
        shown.length > 1
          ? "Swipe through. Pick every one that’s you."
          : "Claim it and your results count toward your Duna Rating."
      }
      question="Is this your playing history?"
    >
      {shown.length === 0 ? (
        <p aria-live="polite" className="ro-card ro-note">
          <Icon name="info" size="control" />
          <span>No problem. Your Duna Rating starts from your answers.</span>
        </p>
      ) : (
        <ul
          aria-label="Playing histories that may be yours"
          className="ro-history__rail"
          data-single={shown.length === 1 ? "" : undefined}
        >
          {shown.map((candidate, index) => (
            <li
              className={riseClassName({}, "ro-history__item")}
              key={candidate.personId}
              style={rallyStyle(index)}
            >
              <HistoryCard
                candidate={candidate}
                onNotMe={() => {
                  setPicked((current) =>
                    current.filter((each) => each !== candidate.handle),
                  );
                  setDismissed((current) => [...current, candidate.handle]);
                }}
                onPick={() => pick(candidate.handle)}
                picked={picked.includes(candidate.handle)}
                waiting={candidate.requested || sent.includes(candidate.handle)}
              />
            </li>
          ))}
        </ul>
      )}
    </Pane>
  );
}

/** The reveal: the mark Rallies, the powder blooms and the numbers count up. */
function HistoryReveal({
  candidate,
  pro,
  onNext,
}: {
  readonly candidate: PlayingHistoryCandidate;
  readonly pro: boolean;
  readonly onNext: () => void;
}) {
  const { snapshot } = candidate;
  const count = { delayMs: OUTCOME_TIMING.rally, from: 0 };
  const events = useCountUp(snapshot.events, { ...count, duration: 900 });
  const matches = useCountUp(snapshot.matches, { ...count, duration: 1100 });
  const span = yearSpan(snapshot);
  const recent = snapshot.recentEvents[0];
  return (
    <Pane
      actions={
        <Button block onClick={onNext} size="lg" variant="primary">
          Take a look
        </Button>
      }
      hero={
        <MeshHero
          chip={[span, candidate.region].filter(Boolean).join(" · ") || null}
          eyebrow={candidate.displayName}
          figure={snapshot.bestFinish?.label ?? null}
          line={
            snapshot.bestFinish
              ? `Best finish · ${snapshot.bestFinish.event}${snapshot.bestFinish.year ? `, ${snapshot.bestFinish.year}` : ""}`
              : null
          }
          moment={<OutcomeMoment kind="rally" powder="golden" size="sm" />}
          panel={
            <div className="ro-reveal">
              <dl className="ro-reveal__stats">
                <div>
                  <dd aria-hidden="true">{events}</dd>
                  <dt>events</dt>
                  <dd className="ro-sr">{snapshot.events}</dd>
                </div>
                <div>
                  <dd aria-hidden="true">{matches}</dd>
                  <dt>matches</dt>
                  <dd className="ro-sr">{snapshot.matches}</dd>
                </div>
              </dl>
              {recent ? (
                <p className="ro-reveal__recent">
                  <span>
                    <span className="ro-reveal__recent-label">Most recent</span>
                    {recent.name}
                  </span>
                  {recent.finish ? <strong>{recent.finish}</strong> : null}
                </p>
              ) : null}
            </div>
          }
          title={
            pro ? "We found your pro profile" : "We found your playing history"
          }
        />
      }
    />
  );
}

/**
 * Pro claims: "Verify it's you". The hosted check opens in a new tab; this
 * pane reads the result when the player comes back. "Not now" sends the
 * claim to review marked unverified.
 */
function VerifyIdentity({
  claimJobId,
  finishLabel,
  onFinish,
}: {
  readonly claimJobId: string;
  readonly finishLabel: string;
  readonly onFinish: () => void;
}) {
  const check = useProIdentityCheck({ claimId: claimJobId, newTab: true });
  const { view, status } = check;
  const unavailable = view?.configured === false;
  const verified = status === "verified";
  const settledCheck =
    verified || view?.claimStatus === "review-required" || unavailable;
  const notNow = async () => {
    if (view?.claimStatus === "identity-required") {
      if (!(await check.sendWithoutVerifying())) return;
    }
    onFinish();
  };
  const message = unavailable
    ? "ID checks aren’t switched on yet. Duna reviews your claim without one."
    : status === "in-progress"
      ? "Your ID is being checked. This usually takes a minute."
      : status === "needs-another-try"
        ? "That check didn’t go through. Try again in good light with your whole ID in view."
        : view?.claimStatus === "review-required" && !verified
          ? "Duna reviews your claim without an ID check."
          : undefined;
  const chip = verified ? (
    <StatusChip tone="ok">Verified</StatusChip>
  ) : unavailable ? (
    <StatusChip>Not switched on yet</StatusChip>
  ) : status === "in-progress" ? (
    <StatusChip>Checking your ID</StatusChip>
  ) : status === "needs-another-try" ? (
    <StatusChip tone="warn">Needs another try</StatusChip>
  ) : null;
  return (
    <Pane
      actions={
        settledCheck ? (
          <Button
            block
            loading={check.busy}
            onClick={() => void notNow()}
            size="lg"
            variant="primary"
          >
            {finishLabel}
          </Button>
        ) : (
          <>
            <Button
              block
              loading={check.busy}
              onClick={() => void check.start()}
              size="lg"
              variant="primary"
            >
              {status === "needs-another-try"
                ? "Try again"
                : status === "in-progress"
                  ? "Continue the check"
                  : "Verify my ID"}
            </Button>
            <Button
              block
              disabled={check.busy}
              onClick={() => void notNow()}
              variant="ghost"
            >
              Not now
            </Button>
          </>
        )
      }
      lead={PRO_IDENTITY_WHY}
      question="Verify it’s you"
    >
      <div aria-live="polite" className="ro-card ro-verify">
        {chip || status === "in-progress" ? (
          <p className="ro-verify__status">
            {status === "in-progress" ? (
              <RallyLoader label="Checking your ID" size="sm" />
            ) : null}
            {chip}
          </p>
        ) : null}
        {verified ? (
          <p className="ro-verify__line">
            Verified. Duna reviews your claim next.
          </p>
        ) : message ? (
          <p className="ro-verify__line">{message}</p>
        ) : (
          <ul className="ro-list ro-list--plain">
            <li>
              <Icon name="member-card" size="control" /> A passport or driver’s
              licence
            </li>
            <li>
              <Icon name="you" size="control" /> A quick selfie to match it
            </li>
          </ul>
        )}
      </div>
      {check.error ? (
        <p className="ro-error" role="alert">
          <Icon name="alert" size="inline" /> {check.error}
        </p>
      ) : null}
    </Pane>
  );
}

function HistoryCard({
  candidate,
  picked,
  waiting,
  onPick,
  onNotMe,
}: {
  readonly candidate: PlayingHistoryCandidate;
  readonly picked: boolean;
  readonly waiting: boolean;
  readonly onPick: () => void;
  readonly onNotMe: () => void;
}) {
  const { snapshot } = candidate;
  const span = yearSpan(snapshot);
  const recent = snapshot.recentEvents.slice(0, 2);
  const partners = snapshot.partners.slice(0, 3);
  return (
    <article
      aria-labelledby={`ro-history-${candidate.personId}`}
      className="ro-card ro-history__card"
      data-picked={picked ? "" : undefined}
    >
      <header className="ro-history__who">
        <Avatar
          decorative
          name={candidate.displayName}
          size="sm"
          {...(candidate.avatarUrl ? { src: candidate.avatarUrl } : {})}
        />
        <p className="ro-history__line">
          <span
            className="ro-history__name"
            id={`ro-history-${candidate.personId}`}
          >
            {candidate.displayName}
          </span>
          <span className="ro-history__meta">
            {[candidate.region, span].filter(Boolean).join(" · ")}
          </span>
        </p>
      </header>

      <dl className="ro-history__stats">
        <div>
          <dt>Events</dt>
          <dd>{snapshot.events}</dd>
        </div>
        <div>
          <dt>Matches</dt>
          <dd>{snapshot.matches}</dd>
        </div>
        <div>
          <dt>Best</dt>
          <dd>
            {snapshot.bestFinish ? (
              <>
                <Icon name="medal" size="inline" />
                {snapshot.bestFinish.label}
              </>
            ) : (
              "–"
            )}
          </dd>
        </div>
      </dl>

      {recent.length > 0 ? (
        <ol aria-label="Most recent events" className="ro-history__events">
          {recent.map((event, row) => (
            <li key={`${event.name}-${event.date}-${row}`}>
              <span className="ro-history__event">
                <span className="ro-history__event-name">{event.name}</span>
                <span className="ro-history__event-meta">
                  {[
                    event.date?.slice(0, 4),
                    event.partner ? `with ${event.partner}` : null,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
              </span>
              {event.finish ? (
                <span className="ro-history__finish">
                  <span className="ro-sr">Finished </span>
                  {event.finish}
                </span>
              ) : null}
            </li>
          ))}
        </ol>
      ) : null}

      {partners.length > 0 ? (
        <p className="ro-history__partners">
          <span aria-hidden="true" className="ro-history__stack">
            {partners.map((partner) => (
              <Avatar
                decorative
                key={partner.name}
                name={partner.name}
                size="xs"
              />
            ))}
          </span>
          <span className="ro-history__partners-text">
            With {partners.map((partner) => partner.name).join(", ")}
          </span>
        </p>
      ) : null}

      {waiting ? (
        <p className="ro-history__waiting">
          <StatusChip tone="ok">Sent for review</StatusChip>
        </p>
      ) : (
        <div className="ro-history__actions">
          <Button
            aria-pressed={picked}
            block
            icon={picked ? <Icon name="check" size="control" /> : undefined}
            onClick={onPick}
            variant={picked ? "primary" : "secondary"}
          >
            {picked ? "Picked" : "That’s me"}
          </Button>
          <Button onClick={onNotMe} size="sm" variant="ghost">
            Not me
          </Button>
        </div>
      )}
    </article>
  );
}

function HistoryConfirm({
  candidates,
  identity,
  onSent,
  onBack,
}: {
  readonly candidates: readonly PlayingHistoryCandidate[];
  readonly identity: ClaimIdentity;
  readonly onSent: (result: {
    readonly jobId: string;
    readonly identityVerification: "unverified" | "verified" | "not-required";
  }) => void;
  readonly onBack: () => void;
}) {
  const parts = identity.displayName.trim().split(/\s+/);
  const knownName = Boolean(
    identity.legalGivenName && identity.legalFamilyName,
  );
  const [editing, setEditing] = useState(!knownName);
  const [given, setGiven] = useState(identity.legalGivenName ?? parts[0] ?? "");
  const [family, setFamily] = useState(
    identity.legalFamilyName ?? parts.slice(1).join(" "),
  );
  const [birth, setBirth] = useState<BirthDateParts>(EMPTY_BIRTH_DATE);
  const parsedBirth = parseBirthDate(birth);
  const ready =
    given.trim().length > 0 &&
    family.trim().length > 0 &&
    (Boolean(identity.birthDate) || parsedBirth.ok);
  const claim = useAction(
    async () =>
      settled(
        await claimPlayingHistoryAction({
          targetHandles: candidates.map((candidate) => candidate.handle),
          ...(editing || !knownName
            ? { legalGivenName: given.trim(), legalFamilyName: family.trim() }
            : {}),
          ...(!identity.birthDate && parsedBirth.ok
            ? { birthDate: parsedBirth.value }
            : {}),
        }),
      ),
    {
      onSuccess: (answer) => onSent(answer.result),
      report: (error) =>
        report(error, { event: "web.onboarding.history_claim_failed" }),
    },
  );
  return (
    <form
      className="ro-form"
      onSubmit={(event) => {
        event.preventDefault();
        if (ready) void claim.run();
      }}
    >
      <Pane
        actions={
          <>
            <Button
              block
              disabled={!ready}
              loading={claim.showPending}
              size="lg"
              type="submit"
              variant="primary"
            >
              {candidates.length > 1
                ? `Send ${candidates.length} for review`
                : "Send for review"}
            </Button>
            <Button block onClick={onBack} variant="ghost">
              Back
            </Button>
          </>
        }
        lead="We check this before anything’s added."
        question="Confirm it’s you"
      >
        <div className="ro-card ro-fields">
          {candidates.map((candidate) => (
            <p className="ro-picked" key={candidate.personId}>
              <Avatar
                decorative
                name={candidate.displayName}
                size="sm"
                {...(candidate.avatarUrl ? { src: candidate.avatarUrl } : {})}
              />
              <span className="ro-picked__text">
                <strong>{candidate.displayName}</strong>
                <span>
                  {[
                    `${candidate.snapshot.events} events`,
                    `${candidate.snapshot.matches} matches`,
                    yearSpan(candidate.snapshot),
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
              </span>
            </p>
          ))}
          <dl className="ro-known">
            {editing ? null : (
              <div>
                <dt>Legal name</dt>
                <dd>
                  {given} {family}
                  <Button
                    onClick={() => setEditing(true)}
                    size="sm"
                    variant="ghost"
                  >
                    Edit
                  </Button>
                </dd>
              </div>
            )}
            {identity.birthDate ? (
              <div>
                <dt>Date of birth</dt>
                <dd>{formatBirthDate(identity.birthDate)}</dd>
              </div>
            ) : null}
          </dl>
          {editing ? (
            <div className="ro-fields__pair">
              <Field label="Legal first name">
                <Input
                  autoComplete="given-name"
                  onValueChange={(v) => setGiven(String(v ?? ""))}
                  required
                  value={given}
                />
              </Field>
              <Field label="Legal last name">
                <Input
                  autoComplete="family-name"
                  onValueChange={(v) => setFamily(String(v ?? ""))}
                  required
                  value={family}
                />
              </Field>
            </div>
          ) : null}
          {identity.birthDate ? null : (
            <div className="ro-fields__dob">
              <p className="ro-field-label" id="ro-claim-dob">
                Date of birth
              </p>
              <BirthDateInput
                labelId="ro-claim-dob"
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
