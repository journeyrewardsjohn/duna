"use client";

/**
 * "Is this your playing history?": unclaimed profiles Duna built from
 * imported results that may be the player's, as compact white cards in a
 * row that peeks sideways so the swipe is obvious. A card: name, region and
 * years on one header line; events, matches and best finish as three big
 * figures; the two most recent events; an avatar stack of usual partners;
 * "That's me" full width and "Not me" as a link. Picking moves to one line
 * of confirmation (legal name side by side on wider screens, the browser's
 * own date picker), then one request goes for review with every profile
 * picked, and a small powder burst marks it sent. Nothing names where the
 * results came from, and nothing is linked until Duna has reviewed it.
 *
 * The whole step (question, answers, actions) so the onboarding and
 * Settings → Find my playing history show the same thing.
 */
import type {
  PlayingHistoryCandidate,
  RatingOnboardingSubject,
} from "@duna/api";
import { report } from "@duna/observability";
import {
  Avatar,
  Button,
  Field,
  Icon,
  Input,
  PowderBurst,
  useAction,
} from "@duna/ui/tideline";
import { useState } from "react";
import { claimPlayingHistoryAction } from "@/app/(next)/(app)/app/onboarding/actions";
import { ActionError } from "../action-result";
import "./onboarding.css";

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

function settled<T>(
  answer:
    | { readonly ok: true; readonly result: T }
    | { readonly ok: false; readonly error: string },
): { readonly result: T } {
  if (!answer.ok) throw new ActionError(answer.error);
  return answer;
}

export function PlayingHistoryStep({
  candidates,
  subject,
  sent,
  onSent,
  onFinish,
  finishLabel = "Continue",
}: {
  readonly candidates: readonly PlayingHistoryCandidate[];
  readonly subject: ClaimSubject;
  readonly sent: readonly string[];
  readonly onSent: (handles: readonly string[]) => void;
  readonly onFinish: () => void;
  readonly finishLabel?: string;
}) {
  const [phase, setPhase] = useState<"cards" | "confirm" | "sent">(
    sent.length > 0 ? "sent" : "cards",
  );
  const [picked, setPicked] = useState<readonly string[]>([]);
  const [dismissed, setDismissed] = useState<readonly string[]>([]);
  const shown = candidates.filter(
    (candidate) => !dismissed.includes(candidate.handle),
  );
  const open = shown.filter(
    (candidate) => !candidate.requested && !sent.includes(candidate.handle),
  );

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

  if (phase === "confirm") {
    return (
      <HistoryConfirm
        candidates={candidates.filter((candidate) =>
          picked.includes(candidate.handle),
        )}
        handles={picked}
        onBack={() => setPhase("cards")}
        onSent={() => {
          onSent(picked);
          setPicked([]);
          setPhase("sent");
        }}
        subject={subject}
      />
    );
  }

  if (phase === "sent") {
    return (
      <div className="ro-pane">
        <div className="ro-head">
          <h1 className="ro-question" id="ro-question">
            Sent for review
          </h1>
          <p className="ro-lead">{HISTORY_SENT_COPY}</p>
        </div>
        <div className="ro-controls ro-sent">
          <PowderBurst className="ro-sent__powder" size={320} tone="golden" />
          <span className="ro-sent__mark" aria-hidden="true">
            <Icon name="verified" size="nav" />
          </span>
          <p className="ro-sent__line">
            We’ll let you know when it’s done. Nothing changes until then.
          </p>
        </div>
        <div className="ro-actions">
          <Button onClick={onFinish} size="lg" variant="light">
            {finishLabel}
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="ro-pane">
      <div className="ro-head">
        <h1 className="ro-question" id="ro-question">
          Is this your playing history?
        </h1>
        <p className="ro-lead">
          {shown.length > 1
            ? "Swipe through. Pick every one that’s you."
            : "Claim it and your results count toward your Duna Rating."}
        </p>
      </div>
      <div className="ro-controls ro-controls--rail">
        {shown.length === 0 ? (
          <p className="ro-note" aria-live="polite">
            <Icon name="info" size="inline" /> No problem. Your Duna Rating
            starts from your answers.
          </p>
        ) : (
          <ul
            aria-label="Playing histories that may be yours"
            className="ro-history__rail"
            data-single={shown.length === 1 ? "" : undefined}
          >
            {shown.map((candidate, index) => (
              <li
                className="ro-history__item"
                key={candidate.personId}
                style={{ "--ro-rise-delay": `${index * 60}ms` } as never}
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
                  waiting={
                    candidate.requested || sent.includes(candidate.handle)
                  }
                />
              </li>
            ))}
          </ul>
        )}
      </div>
      <div className="ro-actions">
        {picked.length > 0 ? (
          <Button onClick={() => setPhase("confirm")} size="lg" variant="light">
            {picked.length > 1
              ? `Confirm ${picked.length} profiles`
              : "Confirm it’s me"}
          </Button>
        ) : (
          <Button onClick={onFinish} size="lg" variant="ghost">
            {shown.length === 0 ? finishLabel : "None of these are me"}
          </Button>
        )}
      </div>
    </div>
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
      className="ro-history__card"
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
          <Icon name="check" size="inline" /> Sent for review
        </p>
      ) : (
        <div className="ro-history__actions">
          <Button
            aria-pressed={picked}
            icon={picked ? <Icon name="check" size="control" /> : undefined}
            onClick={onPick}
            variant="primary"
          >
            {picked ? "Picked" : "That’s me"}
          </Button>
          <button
            className="ro-text-link ro-text-link--ink"
            onClick={onNotMe}
            type="button"
          >
            Not me
          </button>
        </div>
      )}
    </article>
  );
}

function HistoryConfirm({
  candidates,
  handles,
  subject,
  onSent,
  onBack,
}: {
  readonly candidates: readonly PlayingHistoryCandidate[];
  readonly handles: readonly string[];
  readonly subject: ClaimSubject;
  readonly onSent: () => void;
  readonly onBack: () => void;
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
        await claimPlayingHistoryAction({
          targetHandles: handles,
          legalGivenName: given.trim(),
          legalFamilyName: family.trim(),
          ...(birthDate ? { birthDate } : {}),
        }),
      ),
    {
      onSuccess: onSent,
      report: (error) =>
        report(error, { event: "web.onboarding.history_claim_failed" }),
    },
  );
  return (
    <form
      className="ro-pane"
      onSubmit={(event) => {
        event.preventDefault();
        void claim.run();
      }}
    >
      <div className="ro-head">
        <h1 className="ro-question" id="ro-question">
          Confirm it’s you
        </h1>
        <p className="ro-lead">We check this before anything’s added.</p>
      </div>
      <div className="ro-controls">
        {candidates.map((candidate) => (
          <p className="ro-confirm__picked" key={candidate.personId}>
            <Avatar
              decorative
              name={candidate.displayName}
              size="sm"
              {...(candidate.avatarUrl ? { src: candidate.avatarUrl } : {})}
            />
            <span className="ro-confirm__picked-text">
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
        <div className="ro-confirm">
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
          {subject.hasBirthDate ? null : (
            <Field className="ro-confirm__wide" label="Date of birth">
              <Input
                autoComplete="bday"
                onValueChange={(v) => setBirthDate(String(v ?? ""))}
                required
                type="date"
                value={birthDate}
              />
            </Field>
          )}
        </div>
      </div>
      <div className="ro-actions">
        <Button
          loading={claim.showPending}
          size="lg"
          type="submit"
          variant="light"
        >
          {handles.length > 1
            ? `Send ${handles.length} for review`
            : "Send for review"}
        </Button>
        <Button onClick={onBack} variant="ghost">
          Back
        </Button>
      </div>
    </form>
  );
}
