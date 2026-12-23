/**
 * A team page (`/app/teams/[teamId]`): the team's name and colour, the
 * program and club, the coaches, the teammates as the API returns them
 * (juniors as "Ada L."), the next practices, the quiet notices about the
 * team (a move, a coach change) and "Replay the reveal".
 */
import { Avatar, Button, Card, Icon } from "@duna/ui/tideline";
import type { CSSProperties } from "react";
import { AppLink } from "@/components/app-shell/navigation";
import { ComingList } from "./coming-list";
import {
  type ComingSession,
  dayLabel,
  nameHasDigits,
  type Notice,
  rosterCount,
  TEAMS_PATH,
  type TeamPage,
  teamColour,
  timeRange,
} from "./teams-model";

export function TeamView({
  team,
  replayHref,
  notices,
  coming = [],
  viewerTimeZone,
  whose,
}: {
  readonly team: TeamPage;
  /** "Replay the reveal": the result that put this person on the team. */
  readonly replayHref?: string;
  readonly notices: readonly Notice[];
  /** Sessions to answer; when there are none, the plain practice list. */
  readonly coming?: readonly ComingSession[];
  readonly viewerTimeZone: string;
  /** "Remy’s team" when it is a junior's; undefined for the person's own. */
  readonly whose?: string;
}) {
  const colour = teamColour(team.colourKey);
  return (
    <div
      className="pp tm-team"
      style={{ "--tm-team": colour.token } as CSSProperties}
    >
      <header className="tm-team__head">
        <span
          aria-label={`Team colour: ${colour.label}`}
          className="tm-team__swatch"
          role="img"
        />
        <div className="tm-team__heading">
          <p className="td-meta">{whose ?? "Your team"}</p>
          <h1
            className={`td-display pp-title${nameHasDigits(team.name) ? " tm-ui-face" : ""}`}
          >
            {team.name}
          </h1>
          <p className="td-lead">
            {team.programTitle} · {team.organizationName}
          </p>
        </div>
        {replayHref ? (
          <div className="pp-head__actions">
            <Button
              href={replayHref}
              icon={<Icon name="undo" size="control" />}
              variant="secondary"
            >
              Replay the reveal
            </Button>
          </div>
        ) : null}
      </header>

      {notices.length ? (
        <section aria-labelledby="tm-team-news" className="tm-section">
          <h2 className="td-heading" id="tm-team-news">
            What changed
          </h2>
          <ul className="tm-quiet">
            {notices.map((notice) => (
              <li className="tm-quiet__item" key={notice.id}>
                <Icon name="info" size="inline" />
                <span>
                  {notice.title}
                  <span className="td-meta">
                    {" "}
                    ·{" "}
                    <span className="td-num">
                      {dayLabel(notice.createdAt, viewerTimeZone)}
                    </span>
                  </span>
                </span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <div className="tm-team__grid">
        <section aria-labelledby="tm-team-coaches" className="tm-section">
          <h2 className="td-heading" id="tm-team-coaches">
            Coaches
          </h2>
          {team.headCoach || team.assistants.length ? (
            <ul className="tm-roster">
              {team.headCoach ? (
                <PersonItem person={team.headCoach} role="Head coach" />
              ) : null}
              {team.assistants.map((coach) => (
                <PersonItem
                  key={coach.personId}
                  person={coach}
                  role="Assistant coach"
                />
              ))}
            </ul>
          ) : (
            <p className="td-meta">The club hasn’t named the coaches yet.</p>
          )}
        </section>

        <section aria-labelledby="tm-team-practices" className="tm-section">
          <h2 className="td-heading" id="tm-team-practices">
            {coming.length ? "Coming up" : "Next practices"}
          </h2>
          {coming.length ? (
            <ComingList label="Coming up" sessions={coming} />
          ) : team.nextPractices.length ? (
            <ul className="tm-practices">
              {team.nextPractices.map((practice) => (
                <li key={practice.id}>
                  <Card compact variant="flat">
                    <div className="tm-practice">
                      <Icon name="schedule" size="control" />
                      <span className="tm-practice__text">
                        <strong className="td-num">
                          {dayLabel(practice.startsAt, practice.timezone)}
                        </strong>
                        <span className="td-num">
                          {timeRange(
                            practice.startsAt,
                            practice.endsAt,
                            practice.timezone,
                          )}
                        </span>
                        {practice.venueName ? (
                          <span className="td-meta">{practice.venueName}</span>
                        ) : null}
                      </span>
                    </div>
                  </Card>
                </li>
              ))}
            </ul>
          ) : (
            <p className="td-meta">
              No practices are on the calendar yet. The club adds them to the
              program.
            </p>
          )}
        </section>
      </div>

      <section aria-labelledby="tm-team-players" className="tm-section">
        <h2 className="td-heading" id="tm-team-players">
          Teammates{" "}
          <span className="td-meta td-num">
            · {rosterCount(team.players.length)}
          </span>
        </h2>
        {team.players.length ? (
          <ul className="tm-roster tm-roster--grid">
            {team.players.map((player) => (
              <PersonItem key={player.personId} person={player} />
            ))}
          </ul>
        ) : (
          <p className="td-meta">Nobody is on the roster yet.</p>
        )}
      </section>

      <p>
        <AppLink className="tm-back" href={TEAMS_PATH}>
          <Icon name="chevron-left" size="inline" />
          Tryouts and teams
        </AppLink>
      </p>
    </div>
  );
}

function PersonItem({
  person,
  role,
}: {
  readonly person: TeamPage["players"][number];
  readonly role?: string;
}) {
  return (
    <li className="tm-roster__item">
      <Avatar
        decorative
        name={person.displayName}
        size="md"
        {...(person.avatarUrl ? { src: person.avatarUrl } : {})}
      />
      <span className="tm-roster__text">
        <strong>{person.displayName}</strong>
        {role ? <span className="td-meta">{role}</span> : null}
      </span>
    </li>
  );
}
