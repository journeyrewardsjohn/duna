"use client";

/**
 * "Is this your playing history?": unclaimed profiles Duna built from
 * imported results that may be the player's, one white card each with a
 * snapshot of the results (years, events, matches, best finish, recent
 * events with partner and finish, usual partners, home region). Cards sit in
 * a row that swipes on touch and scrolls with the keyboard. "That's me"
 * picks a card (several when the same player was imported twice), then one
 * request goes for review with the legal name and date of birth the review
 * checks. Nothing names where the results came from, and nothing is linked
 * until Duna has reviewed it.
 *
 * Used by the onboarding step and by Settings → Find my playing history.
 */
import type {
  PlayingHistoryCandidate,
  RatingOnboardingSubject,
} from "@duna/api";
import { report } from "@duna/observability";
import {
  Avatar,
  Button,
  Chip,
  Field,
  Icon,
  Input,
  useAction,
} from "@duna/ui/tideline";
import { useState } from "react";
import { claimPlayingHistoryAction } from "@/app/(next)/(app)/app/onboarding/actions";
import { ActionError } from "../action-result";
import "./onboarding.css";

export const HISTORY_SENT_COPY =
  "We’ll confirm it’s you. Once we have, your past results count toward your Duna Rating. Until the review is done, nothing changes.";

function yearSpan(snapshot: PlayingHistoryCandidate["snapshot"]) {
  const { firstYear, lastYear } = snapshot;
  if (firstYear === null) return null;
  return lastYear !== null && lastYear !== firstYear
    ? `${firstYear}–${lastYear}`
    : String(firstYear);
}

function eventYear(date: string | null) {
  return date ? date.slice(0, 4) : null;
}

function plural(count: number, word: string) {
  return `${count} ${word}${count === 1 ? "" : "s"}`;
}

export function PlayingHistoryCards({
  candidates,
  subject,
  sent,
  onSent,
}: {
  readonly candidates: readonly PlayingHistoryCandidate[];
  readonly subject: Pick<
    RatingOnboardingSubject,
    "displayName" | "legalGivenName" | "legalFamilyName" | "hasBirthDate"
  >;
  readonly sent: readonly string[];
  readonly onSent: (handles: readonly string[]) => void;
}) {
  const [picked, setPicked] = useState<readonly string[]>([]);
  const [dismissed, setDismissed] = useState<readonly string[]>([]);
  const shown = candidates.filter(
    (candidate) => !dismissed.includes(candidate.handle),
  );
  const waiting = (candidate: PlayingHistoryCandidate) =>
    candidate.requested || sent.includes(candidate.handle);
  const toggle = (handle: string) =>
    setPicked((current) =>
      current.includes(handle)
        ? current.filter((each) => each !== handle)
        : [...current, handle],
    );

  if (shown.length === 0) {
    return (
      <p className="ro-note" aria-live="polite">
        <Icon name="info" size="inline" /> No problem. Your Duna Rating starts
        from your answers and settles as you play.
      </p>
    );
  }

  return (
    <div className="ro-history">
      <ul
        aria-label="Playing histories that may be yours"
        className="ro-history__rail"
        data-single={shown.length === 1 ? "" : undefined}
      >
        {shown.map((candidate, index) => {
          const on = picked.includes(candidate.handle);
          const span = yearSpan(candidate.snapshot);
          const { snapshot } = candidate;
          return (
            <li
              className="ro-history__item"
              key={candidate.personId}
              style={{ "--ro-rise-delay": `${index * 60}ms` } as never}
            >
              <article
                aria-labelledby={`ro-history-${candidate.personId}`}
                className="ro-history__card"
                data-picked={on ? "" : undefined}
              >
                <header className="ro-history__who">
                  <Avatar
                    decorative
                    name={candidate.displayName}
                    size="lg"
                    {...(candidate.avatarUrl
                      ? { src: candidate.avatarUrl }
                      : {})}
                  />
                  <div className="ro-history__id">
                    <h3
                      className="ro-history__name"
                      id={`ro-history-${candidate.personId}`}
                    >
                      {candidate.displayName}
                    </h3>
                    {candidate.region ? (
                      <p className="ro-history__region">
                        <Icon name="pin" size="inline" />
                        {candidate.region}
                      </p>
                    ) : null}
                  </div>
                  {on ? (
                    <span className="ro-history__tick" aria-hidden="true">
                      <Icon name="check" size="control" />
                    </span>
                  ) : null}
                </header>

                <dl className="ro-history__stats">
                  {span ? (
                    <div>
                      <dt>Years</dt>
                      <dd>{span}</dd>
                    </div>
                  ) : null}
                  <div>
                    <dt>Events</dt>
                    <dd>{snapshot.events}</dd>
                  </div>
                  <div>
                    <dt>Matches</dt>
                    <dd>{snapshot.matches}</dd>
                  </div>
                  {snapshot.bestFinish ? (
                    <div>
                      <dt>Best finish</dt>
                      <dd>{snapshot.bestFinish.label}</dd>
                    </div>
                  ) : null}
                </dl>
                {snapshot.bestFinish ? (
                  <p className="ro-history__best">
                    <Icon name="medal" size="inline" />
                    {snapshot.bestFinish.label} at {snapshot.bestFinish.event}
                    {snapshot.bestFinish.year
                      ? `, ${snapshot.bestFinish.year}`
                      : ""}
                  </p>
                ) : null}

                {snapshot.recentEvents.length > 0 ? (
                  <section className="ro-history__section">
                    <h4 className="ro-history__label">Most recent</h4>
                    <ol className="ro-history__events">
                      {snapshot.recentEvents.map((event, row) => (
                        <li key={`${event.name}-${event.date}-${row}`}>
                          <span className="ro-history__event">
                            <span className="ro-history__event-name">
                              {event.name}
                            </span>
                            <span className="ro-history__event-meta">
                              {[
                                eventYear(event.date),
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
                  </section>
                ) : null}

                {snapshot.partners.length > 0 ? (
                  <section className="ro-history__section">
                    <h4 className="ro-history__label">Usually with</h4>
                    <p className="ro-history__partners">
                      {snapshot.partners.map((partner) => (
                        <Chip
                          avatar={
                            <Avatar decorative name={partner.name} size="xs" />
                          }
                          key={partner.name}
                          kind="identity"
                        >
                          {partner.name}
                        </Chip>
                      ))}
                    </p>
                  </section>
                ) : null}

                {waiting(candidate) ? (
                  <p className="ro-match__sent">
                    <Icon name="check" size="inline" /> Sent for review
                  </p>
                ) : (
                  <div className="ro-match__actions">
                    <Button
                      aria-pressed={on}
                      icon={
                        on ? <Icon name="check" size="control" /> : undefined
                      }
                      onClick={() => toggle(candidate.handle)}
                      size="sm"
                      variant={on ? "primary" : "secondary"}
                    >
                      That’s me
                    </Button>
                    <Button
                      onClick={() => {
                        setPicked((current) =>
                          current.filter((each) => each !== candidate.handle),
                        );
                        setDismissed((current) => [
                          ...current,
                          candidate.handle,
                        ]);
                      }}
                      size="sm"
                      variant="ghost"
                    >
                      Not me
                    </Button>
                  </div>
                )}
              </article>
            </li>
          );
        })}
      </ul>
      {shown.length > 1 ? (
        <p className="ro-note">
          Swipe to see each one. If more than one is you, pick them all: Duna
          reviews them together.
        </p>
      ) : null}
      {picked.length > 0 ? (
        <HistoryClaim
          handles={picked}
          onSent={() => {
            onSent(picked);
            setPicked([]);
          }}
          subject={subject}
        />
      ) : null}
      {sent.length > 0 && picked.length === 0 ? (
        <p className="ro-history__done" aria-live="polite">
          <Icon name="verified" size="inline" />
          <span>
            <strong>Sent for review.</strong> {HISTORY_SENT_COPY}
          </span>
        </p>
      ) : null}
    </div>
  );
}

function settled<T>(
  answer:
    | { readonly ok: true; readonly result: T }
    | { readonly ok: false; readonly error: string },
): { readonly result: T } {
  if (!answer.ok) throw new ActionError(answer.error);
  return answer;
}

function HistoryClaim({
  handles,
  subject,
  onSent,
}: {
  readonly handles: readonly string[];
  readonly subject: Pick<
    RatingOnboardingSubject,
    "displayName" | "legalGivenName" | "legalFamilyName" | "hasBirthDate"
  >;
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
      aria-label="Send for review"
      className="ro-history__claim"
      onSubmit={(event) => {
        event.preventDefault();
        void claim.run();
      }}
    >
      <p className="ro-claim__lead">
        Duna checks your legal name
        {subject.hasBirthDate ? "" : " and date of birth"} before anything is
        added to your profile. Once it’s confirmed, these results count toward
        your Duna Rating.
      </p>
      <div className="ro-claim__fields">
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
          <Field label="Date of birth">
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
      <Button loading={claim.showPending} type="submit" variant="primary">
        {handles.length > 1
          ? `Send ${plural(handles.length, "profile")} for review`
          : "Send for review"}
      </Button>
    </form>
  );
}
