"use client";

/**
 * A tryout result (`/app/teams/results/[resultId]`).
 *
 * - Placed, sealed: Night court with a sealed glass card, "Teams are out.",
 *   "Open it when you're ready.", who else got it, and one button. The
 *   person chooses the moment.
 * - Placed, opened: the ground crosses from Night court to the team's
 *   colour, the mark builds with one rally of rings and one throw of sand
 *   (`OutcomeMoment`), then the team, the coaches, the teammates one by one,
 *   the first practice and "Meet your team". Opening again replays it.
 * - Not placed: a plain First light page with the club's note and the next
 *   step. No seal, no rings, nothing to share.
 *
 * Motion never gates content: everything is in the page from the start and
 * readable by assistive technology; under reduced motion it all shows at
 * once with a 200 ms fade.
 */
import { report } from "@duna/observability";
import {
  Avatar,
  Button,
  CrestMark,
  Glass,
  Icon,
  OutcomeMoment,
  Surface,
  useAction,
} from "@duna/ui/tideline";
import { type CSSProperties, useEffect, useRef, useState } from "react";
import { AppLink } from "@/components/app-shell/navigation";
import { unwrap } from "../action-result";
import { openResultAction } from "./actions";
import { InvitationAnswer } from "./invitation";
import {
  dayLabel,
  firstName,
  type MadeReveal,
  messageClubHref,
  nameHasDigits,
  type NotPlacedReveal,
  publishedLine,
  type ResultCard,
  type Reveal,
  rosterCount,
  sealedCompanionLine,
  TEAMS_PATH,
  teamColour,
  teamPath,
  timeRange,
} from "./teams-model";

/** Teammates named on the reveal before "+N more". */
const MATES_SHOWN = 7;

/** When each beat of the reveal starts (ms), after the prototype. */
const BEAT = {
  title: 120,
  sub: 240,
  coaches: 900,
  matesLabel: 1400,
  mates: 1500,
  mateStagger: 120,
  practice: 2300,
  actions: 2420,
} as const;

const at = (ms: number) => ({ "--tm-d": `${ms}ms` }) as CSSProperties;

export function ResultView({
  card,
  initialReveal,
  viewerIsJunior,
  viewerTimeZone,
}: {
  readonly card: ResultCard;
  readonly initialReveal?: Reveal;
  readonly viewerIsJunior: boolean;
  readonly viewerTimeZone: string;
}) {
  const [reveal, setReveal] = useState<Reveal | undefined>(initialReveal);
  const open = useAction(
    async () => unwrap(await openResultAction({ resultId: card.resultId })),
    {
      messages: {
        error: (error) =>
          error instanceof Error
            ? error.message
            : "Your result didn’t open. Try again.",
      },
      onSuccess: setReveal,
      report: (error) =>
        report(error, { event: "web.teams.open_result_failed" }),
    },
  );

  if (!reveal) {
    return (
      <Sealed
        card={card}
        companion={sealedCompanionLine(card, viewerIsJunior)}
        open={open.buttonProps}
        viewerTimeZone={viewerTimeZone}
      />
    );
  }
  return reveal.outcome === "made" ? (
    <Made
      card={card}
      onAnswered={setReveal}
      reveal={reveal}
      viewerIsJunior={viewerIsJunior}
    />
  ) : (
    <NotPlaced card={card} reveal={reveal} />
  );
}

function Sealed({
  card,
  companion,
  open,
  viewerTimeZone,
}: {
  readonly card: ResultCard;
  readonly companion: string | undefined;
  readonly open: ReturnType<typeof useAction>["buttonProps"];
  readonly viewerTimeZone: string;
}) {
  return (
    <Surface
      as="section"
      aria-labelledby="tm-sealed-title"
      className="tm-stage tm-stage--sealed"
      variant="night-court"
    >
      <div className="tm-stage__content">
        <Glass className="tm-sealed tm-in" style={at(0)}>
          <span aria-hidden="true" className="tm-sealed__seam" />
          <span aria-hidden="true" className="tm-sealed__seal">
            <CrestMark micro />
          </span>
          <strong className="tm-sealed__program">{card.programTitle}</strong>
          <span className="tm-sealed__meta">
            {card.organizationName} ·{" "}
            <span className="td-num">
              {publishedLine(
                card.publishedAt,
                card.timezone ?? viewerTimeZone,
                viewerTimeZone,
              )}
            </span>
          </span>
          {card.actingAsGuardian ? (
            <span className="tm-sealed__meta">
              For {card.person.displayName}
            </span>
          ) : null}
        </Glass>
        <h1
          className="td-display tm-stage__title tm-in"
          id="tm-sealed-title"
          style={at(BEAT.title)}
        >
          Teams are out.
        </h1>
        <p className="tm-stage__sub tm-in" style={at(BEAT.sub)}>
          Open it when you’re ready.
        </p>
        {companion ? (
          <p className="tm-stage__line tm-in" style={at(480)}>
            {companion}
          </p>
        ) : null}
        <div className="tm-stage__actions tm-in" style={at(600)}>
          <Button {...open} size="lg" variant="light">
            See your team
          </Button>
        </div>
      </div>
    </Surface>
  );
}

function Made({
  card,
  reveal,
  viewerIsJunior,
  onAnswered,
}: {
  readonly card: ResultCard;
  readonly reveal: MadeReveal;
  readonly viewerIsJunior: boolean;
  readonly onAnswered: (reveal: Reveal) => void;
}) {
  const { team, invitation } = reveal;
  // The family said no: the team is no longer theirs to look around in.
  const declined = invitation?.answer === "declined";
  const title = useRef<HTMLHeadingElement>(null);
  // The reveal replaces the sealed card: take focus to what it says.
  useEffect(() => {
    title.current?.focus({ preventScroll: true });
  }, []);
  const mates = team.players.filter(
    (player) => player.personId !== reveal.person.personId,
  );
  const shown = mates.slice(0, MATES_SHOWN);
  const more = mates.length - shown.length;
  const who = card.actingAsGuardian
    ? firstName(reveal.person.displayName)
    : "You";
  const practice = reveal.firstPractice;
  return (
    <Surface
      as="section"
      aria-labelledby="tm-made-title"
      className="tm-stage tm-stage--made"
      style={{ "--tm-team": teamColour(team.colourKey).token } as CSSProperties}
      variant="night-court"
    >
      <span aria-hidden="true" className="tm-stage__ground" />
      <div className="tm-stage__content">
        <OutcomeMoment
          className="tm-stage__mark"
          kind={declined ? "cross" : "rally"}
          // Saying yes plays the moment once more.
          replayKey={invitation?.answer ?? "made"}
          size="lg"
        />
        <h1
          className={`td-display tm-stage__title tm-in${nameHasDigits(team.name) ? " tm-ui-face" : ""}`}
          id="tm-made-title"
          ref={title}
          style={at(BEAT.title)}
          tabIndex={-1}
        >
          {declined
            ? `You turned down ${team.name}.`
            : `${who} made ${team.name}.`}
        </h1>
        <p className="tm-stage__sub tm-in" style={at(BEAT.sub)}>
          {team.programTitle} · {team.organizationName}
        </p>
        {declined ? null : (
          <div className="tm-stage__body">
            {team.headCoach || team.assistants.length ? (
              <Glass className="tm-coaches tm-in" style={at(BEAT.coaches)}>
                <h2 className="td-sr">Coaches</h2>
                <ul className="tm-coach-list">
                  {team.headCoach ? (
                    <CoachRow person={team.headCoach} role="Head coach" />
                  ) : null}
                  {team.assistants.map((coach) => (
                    <CoachRow
                      key={coach.personId}
                      person={coach}
                      role="Assistant coach"
                      small
                    />
                  ))}
                </ul>
              </Glass>
            ) : null}
            {mates.length > 0 ? (
              <Glass className="tm-mates">
                <h2
                  className="tm-mates__label tm-in"
                  style={at(BEAT.matesLabel)}
                >
                  Your teammates ·{" "}
                  <span className="td-num">
                    {rosterCount(team.players.length)}
                  </span>
                </h2>
                <ul className="tm-mates__grid">
                  {shown.map((mate, index) => (
                    <li
                      className="tm-mate tm-in"
                      key={mate.personId}
                      style={at(BEAT.mates + index * BEAT.mateStagger)}
                    >
                      <Avatar
                        decorative
                        name={mate.displayName}
                        size="sm"
                        {...(mate.avatarUrl ? { src: mate.avatarUrl } : {})}
                      />
                      <span>{mate.displayName}</span>
                    </li>
                  ))}
                  {more > 0 ? (
                    <li
                      className="tm-mate tm-mate--more tm-in"
                      style={at(BEAT.mates + shown.length * BEAT.mateStagger)}
                    >
                      <span aria-hidden="true" className="tm-mate__more td-num">
                        +{more}
                      </span>
                      <span>
                        <span className="td-sr">and {more} </span>more
                      </span>
                    </li>
                  ) : null}
                </ul>
              </Glass>
            ) : null}
            {practice ? (
              <Glass className="tm-next tm-in" style={at(BEAT.practice)}>
                <Icon name="schedule" size="control" />
                <div className="tm-next__text">
                  <strong>
                    First practice{" "}
                    <span className="td-num">
                      {dayLabel(practice.startsAt, practice.timezone)}
                    </span>
                  </strong>
                  <span className="td-num">
                    {timeRange(
                      practice.startsAt,
                      practice.endsAt,
                      practice.timezone,
                    )}
                    {practice.venueName ? ` · ${practice.venueName}` : ""}
                  </span>
                </div>
              </Glass>
            ) : null}
          </div>
        )}
        {invitation ? (
          <InvitationAnswer
            card={card}
            className="tm-in"
            invitation={invitation}
            onAnswered={onAnswered}
            reveal={reveal}
            style={at(BEAT.actions)}
            viewerIsJunior={viewerIsJunior}
          />
        ) : (
          <div className="tm-stage__actions tm-in" style={at(BEAT.actions)}>
            <Button
              href={teamPath(team.teamId, reveal.person.personId)}
              size="lg"
              variant="light"
            >
              Meet your team
            </Button>
          </div>
        )}
      </div>
    </Surface>
  );
}

function CoachRow({
  person,
  role,
  small = false,
}: {
  readonly person: MadeReveal["team"]["assistants"][number];
  readonly role: string;
  readonly small?: boolean;
}) {
  return (
    <li className={`tm-coach${small ? " tm-coach--small" : ""}`}>
      <Avatar
        decorative
        name={person.displayName}
        size={small ? "sm" : "md"}
        {...(person.avatarUrl ? { src: person.avatarUrl } : {})}
      />
      <span className="tm-coach__text">
        <strong>{person.displayName}</strong>
        <span>{role}</span>
      </span>
    </li>
  );
}

function NotPlaced({
  card,
  reveal,
}: {
  readonly card: ResultCard;
  readonly reveal: NotPlacedReveal;
}) {
  const who = card.actingAsGuardian
    ? `${firstName(reveal.person.displayName)} was`
    : "You were";
  const message = messageClubHref(reveal);
  const next = reveal.nextProgram;
  return (
    <Surface
      as="section"
      aria-labelledby="tm-plain-title"
      className="tm-plain"
      variant="first-light"
    >
      <h1 className="td-display tm-plain__title" id="tm-plain-title">
        Tryout results are in.
      </h1>
      <p className="td-lead tm-plain__lead">
        {who} not placed on a team this season.
      </p>
      <p className="td-meta">
        {reveal.programTitle} · {reveal.organizationName}
      </p>
      <section aria-labelledby="tm-plain-note" className="tm-plain__block">
        <h2 className="tm-plain__label" id="tm-plain-note">
          A note from {reveal.organizationName}
        </h2>
        <p className="tm-plain__note">{reveal.note}</p>
      </section>
      {next ? (
        <section aria-labelledby="tm-plain-next" className="tm-plain__block">
          <h2 className="tm-plain__label" id="tm-plain-next">
            A next step
          </h2>
          <p className="tm-plain__next">
            <Icon name="lesson" size="control" />
            <span>
              {next.href ? (
                <AppLink href={next.href}>
                  <strong>{next.title}</strong>
                </AppLink>
              ) : (
                <strong>{next.title}</strong>
              )}
              <span className="td-meta">
                {next.href
                  ? "See what it involves and how to join."
                  : `Ask ${reveal.organizationName} about a place in it.`}
              </span>
            </span>
          </p>
        </section>
      ) : null}
      <p className="tm-plain__private td-meta">
        This result is private. Nothing about it is posted anywhere.
      </p>
      <div className="tm-plain__actions">
        {message ? (
          <Button href={message} variant="primary">
            Message coach
          </Button>
        ) : null}
        <Button href={TEAMS_PATH} variant={message ? "ghost" : "secondary"}>
          Back to tryouts and teams
        </Button>
      </div>
    </Surface>
  );
}
