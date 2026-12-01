"use client";

import type { CheckInMatch } from "@duna/api";
import { Icon, type IconName } from "@duna/ui/icons";
import {
  Avatar,
  Button,
  Chip,
  Field,
  QrCode,
  Rise,
  Skeleton,
  Textarea,
} from "@duna/ui/tideline";
import { useEffect, useId, useRef, useState } from "react";
import {
  autoConfirmMatch,
  blockerLine,
  labelOf,
  membershipWords,
  outcomeWords,
  placeWords,
  startsWords,
  timeOf,
  timeRange,
  walkInHref,
} from "./check-in-model";
import type { CheckInView } from "./use-check-in";

interface CardProps {
  readonly view: CheckInView;
  readonly timeZone: string;
  readonly clubName: string;
  readonly onConfirm: (match: CheckInMatch, overrideReason?: string) => void;
  readonly onRetry: () => void;
  readonly onReset: () => void;
  /** What "idle" says: the station is listening, the sheet has nothing. */
  readonly idle?: React.ReactNode;
}

type Tone = "idle" | "positive" | "warning" | "danger";

const TONE_ICON: Record<Exclude<Tone, "idle">, IconName> = {
  positive: "success",
  warning: "alert",
  danger: "close",
};

function Banner({
  tone,
  title,
  children,
}: {
  readonly tone: Exclude<Tone, "idle">;
  readonly title: string;
  readonly children?: React.ReactNode;
}) {
  return (
    <div className={`ci-banner ci-banner--${tone}`}>
      <span aria-hidden="true" className="ci-banner__icon">
        <Icon name={TONE_ICON[tone]} />
      </span>
      <div>
        <p className="ci-banner__title">{title}</p>
        {children ? <p className="ci-banner__body">{children}</p> : null}
      </div>
    </div>
  );
}

/** What blocks one match, each with what to do about it. */
function Blockers({
  match,
  personId,
  timeZone,
  opensMinutesBefore,
}: {
  readonly match: CheckInMatch;
  readonly personId: string;
  readonly timeZone: string;
  readonly opensMinutesBefore: number;
}) {
  return (
    <ul className="ci-blockers">
      {match.blockers.map((blocker) => {
        const line = blockerLine(blocker, match, {
          personId,
          timeZone,
          opensMinutesBefore,
        });
        return (
          <li className="ci-blocker" key={blocker.code}>
            <span aria-hidden="true" className="ci-blocker__icon">
              <Icon name="alert" size="inline" />
            </span>
            <div className="ci-blocker__text">
              <strong>{line.words}</strong>
              {line.href ? (
                <Button href={line.href} size="sm" variant="secondary">
                  {line.todo}
                </Button>
              ) : line.todo ? (
                <span className="ci-quiet">{line.todo}</span>
              ) : null}
              {line.qr ? (
                <span className="ci-blocker__qr">
                  <QrCode label={line.qr.label} value={line.qr.url} />
                </span>
              ) : null}
            </div>
          </li>
        );
      })}
    </ul>
  );
}

/** "Check in anyway", with the reason the audit log keeps. */
function Override({
  busy,
  onConfirm,
}: {
  readonly busy: boolean;
  readonly onConfirm: (reason: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const ready = reason.trim().length >= 3;
  if (!open) {
    return (
      <Button onClick={() => setOpen(true)} variant="ghost">
        Check in anyway…
      </Button>
    );
  }
  return (
    <div className="ci-override">
      <Field
        hint="Kept in the audit log with your name. No money changes hands."
        label="Why are you checking them in anyway?"
      >
        <Textarea
          autoFocus
          maxLength={300}
          onChange={(event) => setReason(event.target.value)}
          rows={2}
          value={reason}
        />
      </Field>
      <div className="ci-row">
        <Button
          disabled={!ready}
          loading={busy}
          onClick={() => onConfirm(reason.trim())}
          variant="primary"
        >
          Check in anyway
        </Button>
        <Button onClick={() => setOpen(false)} variant="ghost">
          Go back
        </Button>
      </div>
    </div>
  );
}

function MatchFacts({
  match,
  timeZone,
  now,
}: {
  readonly match: CheckInMatch;
  readonly timeZone: string;
  readonly now: number;
}) {
  const place = placeWords(match);
  return (
    <p className="ci-facts">
      <span className="ci-num">{timeRange(match, timeZone)}</span>
      {place ? <span>{place}</span> : null}
      <span>{startsWords(match, now, timeZone)}</span>
    </p>
  );
}

/**
 * The result of one scan: who it is, the best thing to check them in to
 * with one large button, anything in the way with what to do, and the other
 * things it could be. Used by the scan station and by the sheet that pops
 * anywhere in HQ.
 */
export function CheckInCard({
  view,
  timeZone,
  clubName,
  onConfirm,
  onRetry,
  onReset,
  idle,
}: CardProps) {
  const headingId = useId();
  const [now, setNow] = useState(() => Date.now());
  const resolve = view.kind === "result" ? view.resolve : undefined;
  const auto =
    resolve && view.kind === "result" && !view.confirming && !view.refused
      ? autoConfirmMatch(resolve)
      : undefined;
  const [countdown, setCountdown] = useState<number | null>(null);
  const [autoStopped, setAutoStopped] = useState(false);
  const confirmRef = useRef(onConfirm);
  useEffect(() => {
    confirmRef.current = onConfirm;
  });

  // A new scan starts its own countdown.
  const resolvedAt = resolve?.resolvedAt;
  useEffect(() => {
    setAutoStopped(false);
    setNow(Date.now());
  }, [resolvedAt]);

  const autoKey = auto && !autoStopped ? auto.target.id : undefined;
  const seconds = resolve?.settings.autoConfirmSeconds ?? 3;
  useEffect(() => {
    if (!autoKey || !auto) {
      setCountdown(null);
      return;
    }
    setCountdown(seconds);
    const started = Date.now();
    const timer = window.setInterval(() => {
      const left = seconds - Math.floor((Date.now() - started) / 1000);
      if (left <= 0) {
        window.clearInterval(timer);
        setCountdown(null);
        confirmRef.current(auto);
      } else {
        setCountdown(left);
      }
    }, 200);
    return () => window.clearInterval(timer);
    // `auto` is the same match for as long as `autoKey` is the same id.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoKey, seconds]);

  if (view.kind === "idle") {
    return <div className="ci-card ci-card--idle">{idle}</div>;
  }

  if (view.kind === "reading") {
    return (
      <div aria-busy="true" className="ci-card ci-card--reading">
        <Skeleton label="Reading the pass" lines={3} />
      </div>
    );
  }

  if (view.kind === "problem") {
    return (
      <Rise className="ci-card ci-card--warning" role="alert">
        <Banner
          tone="warning"
          title={view.offline ? "You're offline" : "Can't check in right now"}
        >
          {view.message}
          {view.reference ? ` Reference ${view.reference}.` : ""}
        </Banner>
        <div className="ci-row">
          {view.kept ? (
            <Button onClick={onRetry} variant="primary">
              Try again
            </Button>
          ) : null}
          <Button onClick={onReset} variant="ghost">
            {view.kept ? "Drop this scan" : "Done"}
          </Button>
        </div>
      </Rise>
    );
  }

  if (view.kind === "done") {
    return (
      <Rise
        className={`ci-card ci-card--${view.already ? "warning" : "positive"}`}
        role="status"
      >
        <Banner
          tone={view.already ? "warning" : "positive"}
          title={
            view.already
              ? `${view.person.displayName} was already checked in`
              : `${view.person.displayName} is checked in`
          }
        >
          {view.match.role === "coach"
            ? `Arrived at ${timeOf(view.checkedInAt, timeZone)} · ${view.match.title}`
            : `${view.match.title} · ${timeRange(view.match, timeZone)}`}
        </Banner>
        <div className="ci-row">
          <Button onClick={onReset} variant="secondary">
            Next person
          </Button>
        </div>
      </Rise>
    );
  }

  const answer = view.resolve;
  if (answer.outcome !== "matched" || !answer.person) {
    const words = outcomeWords(
      answer.outcome === "matched" ? "not-found" : answer.outcome,
    );
    return (
      <Rise className="ci-card ci-card--danger" role="alert">
        <Banner tone="danger" title={words.title}>
          {words.body}
        </Banner>
        <div className="ci-row">
          <Button onClick={onReset} variant="secondary">
            Next person
          </Button>
        </div>
      </Rise>
    );
  }

  const { person } = answer;
  const membership = membershipWords(answer.membership);
  const [best, ...others] = answer.matches;
  const busy = (match: CheckInMatch) =>
    view.confirming?.target.id === match.target.id &&
    view.confirming.target.kind === match.target.kind;
  const tone: Tone = !best
    ? "warning"
    : best.state === "ready"
      ? "positive"
      : "warning";

  return (
    <Rise
      aria-labelledby={headingId}
      className={`ci-card ci-card--${tone}`}
      role="region"
    >
      <div className="ci-person">
        <Avatar
          decorative
          name={person.displayName}
          size="lg"
          src={person.photoUrl}
        />
        <div className="ci-person__text">
          <h2 className="ci-name" id={headingId}>
            {person.displayName}
          </h2>
          <div className="ci-chips">
            <Chip kind="status" tone={membership.tone}>
              {membership.words}
            </Chip>
            {person.isJunior ? <Chip kind="taxonomy">Junior</Chip> : null}
            {answer.codeFreshness === "stale" ? (
              <Chip kind="status" tone="warning">
                Old code (a screenshot?)
              </Chip>
            ) : null}
          </div>
        </div>
      </div>

      {view.refused ? (
        <p className="ci-refused" role="alert">
          {view.refused}
        </p>
      ) : null}

      {!best ? (
        <div className="ci-best">
          <Banner tone="warning" title="Not booked on anything">
            {`${person.displayName} has nothing at ${clubName} around now.`}
          </Banner>
          <div className="ci-row">
            {answer.canBook ? (
              <Button href={walkInHref} variant="primary">
                Book them in
              </Button>
            ) : null}
            <Button onClick={onReset} variant="ghost">
              Next person
            </Button>
          </div>
        </div>
      ) : (
        <div className="ci-best">
          <p className="ci-kicker">{labelOf(best)}</p>
          <p className="ci-title">{best.title}</p>
          <MatchFacts match={best} now={now} timeZone={timeZone} />
          {best.state === "checked-in" ? (
            <Banner tone="positive" title="Already checked in">
              {best.checkedInAt
                ? `At ${timeOf(best.checkedInAt, timeZone)}. Nothing more to do.`
                : "Nothing more to do."}
            </Banner>
          ) : best.state === "blocked" ? (
            <>
              <Blockers
                match={best}
                opensMinutesBefore={answer.settings.opensMinutesBefore}
                personId={person.id}
                timeZone={timeZone}
              />
              {answer.canOverride ? (
                <Override
                  busy={busy(best)}
                  onConfirm={(reason) => onConfirm(best, reason)}
                />
              ) : null}
            </>
          ) : (
            <div className="ci-row">
              <Button
                className="ci-go"
                loading={busy(best)}
                onClick={() => {
                  setAutoStopped(true);
                  onConfirm(best);
                }}
                size="lg"
                variant="primary"
              >
                {best.role === "coach" ? "Mark arrived" : "Check in"}
              </Button>
              {countdown !== null && auto?.target.id === best.target.id ? (
                <span className="ci-auto" role="status">
                  <span>
                    Checking in by itself in{" "}
                    <span className="ci-num">{countdown}</span>
                  </span>
                  <Button
                    onClick={() => setAutoStopped(true)}
                    size="sm"
                    variant="ghost"
                  >
                    Stop
                  </Button>
                </span>
              ) : null}
            </div>
          )}
        </div>
      )}

      {others.length > 0 ? (
        <section aria-label="Other things today" className="ci-others">
          <h3 className="ci-h">It could also be</h3>
          <ul className="ci-list">
            {others.map((match) => (
              <li
                className="ci-other"
                key={`${match.target.kind}:${match.target.id}`}
              >
                <div className="ci-other__text">
                  <strong>{match.title}</strong>
                  <MatchFacts match={match} now={now} timeZone={timeZone} />
                  {match.state === "blocked" ? (
                    <Blockers
                      match={match}
                      opensMinutesBefore={answer.settings.opensMinutesBefore}
                      personId={person.id}
                      timeZone={timeZone}
                    />
                  ) : null}
                </div>
                {match.state === "ready" ? (
                  <Button
                    aria-label={`Check in to ${match.title}`}
                    loading={busy(match)}
                    onClick={() => {
                      setAutoStopped(true);
                      onConfirm(match);
                    }}
                    variant="secondary"
                  >
                    {match.role === "coach" ? "Mark arrived" : "Check in"}
                  </Button>
                ) : match.state === "checked-in" ? (
                  <Chip kind="status" tone="positive">
                    Checked in
                  </Chip>
                ) : null}
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </Rise>
  );
}
