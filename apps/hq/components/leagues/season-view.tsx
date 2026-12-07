"use client";

import type { LeagueFixture, LeagueSeasonDetail } from "@duna/api";
import {
  Button,
  Chip,
  EmptyState,
  Field,
  Input,
  Notice,
  Select,
  Tab,
  TabList,
  TabPanel,
  Tabs,
  useAction,
  useConfirm,
} from "@duna/ui/tideline";
import { useRouter } from "next/navigation";
import { useState } from "react";
import {
  addTeamAction,
  decideSubAction,
  enterResultAction,
  formTeamsAction,
  previewScheduleAction,
  promoteTeamAction,
  rainOutAction,
  sendReminderAction,
  transitionSeasonAction,
  withdrawTeamAction,
} from "@/app/(next)/(hq)/events/leagues/actions";
import { unwrap } from "../money/money-action-result";
import { PageSection } from "../shell/page-header";
import {
  actionCopy,
  dateLine,
  fixtureStatusCopy,
  nightsLine,
  parseSets,
  priceLine,
  scoreLine,
  statusCopy,
  timeLine,
  visibleActions,
  type SeasonAction,
} from "./league-model";
import { SeasonForm } from "./season-form";

type Season = LeagueSeasonDetail;

/**
 * One league season in HQ. The lifecycle control offers only what the
 * server says is possible now and names what blocks the next step; actions
 * that tell players (publishing, playoffs, reminders, rainouts, cancelling)
 * are confirmed first.
 */
export function SeasonView({
  season,
  canWrite,
  canPayRefunds,
}: {
  readonly season: Season;
  readonly canWrite: boolean;
  readonly canPayRefunds: boolean;
}) {
  const [tab, setTab] = useState(
    season.status === "in-season" || season.status === "playoffs"
      ? "schedule"
      : "overview",
  );
  const divisionName = Object.fromEntries(
    season.divisions.map((division) => [division.id, division.name]),
  );
  return (
    <Tabs onValueChange={(value) => setTab(String(value))} value={tab}>
      <TabList aria-label="Season">
        <Tab value="overview">Overview</Tab>
        <Tab count={season.teams.length} value="teams">
          Teams
        </Tab>
        <Tab value="schedule">Schedule</Tab>
        <Tab value="standings">Standings</Tab>
        {season.playoff ? <Tab value="playoffs">Playoffs</Tab> : null}
        {canWrite &&
        season.status !== "completed" &&
        season.status !== "cancelled" ? (
          <Tab value="edit">Edit</Tab>
        ) : null}
      </TabList>
      <TabPanel value="overview">
        <Overview
          canPayRefunds={canPayRefunds}
          canWrite={canWrite}
          season={season}
        />
      </TabPanel>
      <TabPanel value="teams">
        <Teams
          canWrite={canWrite}
          divisionName={divisionName}
          season={season}
        />
      </TabPanel>
      <TabPanel value="schedule">
        <Schedule
          canWrite={canWrite}
          divisionName={divisionName}
          season={season}
        />
      </TabPanel>
      <TabPanel value="standings">
        <Standings divisionName={divisionName} season={season} />
      </TabPanel>
      {season.playoff ? (
        <TabPanel value="playoffs">
          <Playoffs
            canWrite={canWrite}
            divisionName={divisionName}
            season={season}
          />
        </TabPanel>
      ) : null}
      {canWrite ? (
        <TabPanel value="edit">
          <SeasonForm
            mode="edit"
            onSaved={() => setTab("overview")}
            season={season}
            timeZone={season.timezone}
          />
        </TabPanel>
      ) : null}
    </Tabs>
  );
}

/* --------------------------------------------------------------- overview */

function Overview({
  season,
  canWrite,
  canPayRefunds,
}: {
  readonly season: Season;
  readonly canWrite: boolean;
  readonly canPayRefunds: boolean;
}) {
  const router = useRouter();
  const confirm = useConfirm();
  const [reason, setReason] = useState("");
  const [preview, setPreview] = useState<
    Awaited<ReturnType<typeof previewScheduleAction>> | undefined
  >();
  const actions = visibleActions(season).filter(
    (entry) => entry.action !== "cancel",
  );
  const cancel = season.actions.find((entry) => entry.action === "cancel");
  const transition = async (action: SeasonAction, why?: string) =>
    unwrap(
      await transitionSeasonAction({
        seasonId: season.id,
        action,
        ...(why ? { reason: why } : {}),
      }),
    );

  const press = async (action: SeasonAction) => {
    const copy = actionCopy[action];
    if (copy.notifies) {
      await confirm.run({
        tier: "confirm",
        title: `${copy.label}?`,
        description: copy.notifies,
        verb: copy.label,
        agentConfirm: `${copy.label} for ${season.name} and notify its players`,
        perform: () => transition(action),
        success: (result) =>
          result.notified > 0
            ? `${copy.label}: ${result.notified} ${result.notified === 1 ? "player" : "players"} told`
            : `${copy.label}: done`,
      });
    } else {
      await transition(action);
    }
    router.refresh();
  };

  const previewSchedule = useAction(async () => {
    const result = await previewScheduleAction(season.id);
    setPreview(result);
    return result;
  });

  return (
    <div className="lg-stack">
      {confirm.dialog}
      <PageSection id="lifecycle" title="Where the season is">
        <p className="lg-lead">
          {statusCopy[season.status].label}
          {season.status === "in-season"
            ? `: week ${season.currentWeek} of ${season.weeks}`
            : ""}
        </p>
        {season.cancelReason ? (
          <Notice tone="warning">{season.cancelReason}</Notice>
        ) : null}
        {canWrite && actions.length > 0 ? (
          <ul aria-label="Next steps" className="lg-actions">
            {actions.map((entry) => (
              <li key={entry.action}>
                <Button
                  disabled={!entry.allowed}
                  onClick={() => press(entry.action)}
                  variant={
                    entry.allowed && actionCopy[entry.action].primary
                      ? "primary"
                      : "secondary"
                  }
                >
                  {actionCopy[entry.action].label}
                </Button>
                {!entry.allowed && entry.reason ? (
                  <span className="ev-quiet">{entry.reason}</span>
                ) : null}
              </li>
            ))}
          </ul>
        ) : null}
        {canWrite && season.status === "registration-closed" ? (
          <div>
            <Button {...previewSchedule.buttonProps} variant="ghost">
              Preview the schedule
            </Button>
            {preview && !preview.ok ? (
              <Notice tone="warning">{preview.message}</Notice>
            ) : null}
            {preview?.ok ? (
              <ol className="lg-preview">
                {preview.data.weeks.map((week) => (
                  <li key={week.week}>
                    <strong>{`Week ${week.week} · ${dateLine(week.date)}`}</strong>
                    <span className="ev-quiet">
                      {week.matches
                        .map(
                          (match) =>
                            `${match.time} ${match.court}: ${match.teamAName} v ${match.teamBName}`,
                        )
                        .join(" · ")}
                      {week.byes.length > 0
                        ? ` · Bye: ${week.byes.map((bye) => bye.teamName).join(", ")}`
                        : ""}
                    </span>
                  </li>
                ))}
              </ol>
            ) : null}
          </div>
        ) : null}
      </PageSection>

      <PageSection id="facts" title="The season">
        <dl className="lg-facts">
          <dt>Nights</dt>
          <dd>{nightsLine(season.nights)}</dd>
          <dt>Weeks</dt>
          <dd>{`${season.weeks}, from ${dateLine(season.startsOn)}`}</dd>
          <dt>Courts</dt>
          <dd>
            {season.settings.courts.map((court) => court.label).join(", ")}
          </dd>
          <dt>Teams</dt>
          <dd>
            {season.format === "fixed-teams"
              ? `Entered as teams of ${season.teamSize}`
              : `Formed by the club, ${season.teamSize} a side`}
            {`, up to ${season.settings.rosterMax} on a roster`}
          </dd>
          <dt>Price</dt>
          <dd>{`${priceLine(season)}${season.paidRegistrations > 0 ? ` · ${season.paidRegistrations} paid` : ""}`}</dd>
          <dt>Playoffs</dt>
          <dd>
            {season.playoff
              ? `Top ${season.playoff.teams}${season.playoff.thirdPlace ? ", with a third-place match" : ""}`
              : "None: the table decides"}
          </dd>
          <dt>Divisions</dt>
          <dd>
            {season.divisions
              .map(
                (division) =>
                  `${division.name} (${division.teams}${division.maxTeams ? ` of ${division.maxTeams}` : ""} teams${division.waitlisted ? `, ${division.waitlisted} waiting` : ""})${division.championTeamName ? `: champions ${division.championTeamName}` : ""}`,
              )
              .join("; ")}
          </dd>
        </dl>
      </PageSection>

      {canWrite && cancel?.allowed ? (
        <PageSection id="cancel" title="Cancel the season">
          <p className="ev-quiet">
            Every player is told, open matches are cancelled and paid entries
            are refunded to the original payment.
            {season.paidRegistrations > 0 && !canPayRefunds
              ? " Refunds need someone who manages money: ask an owner."
              : ""}
          </p>
          <Field label="Why (players see this)">
            <Input
              onChange={(event) => setReason(event.currentTarget.value)}
              value={reason}
            />
          </Field>
          <Button
            disabled={
              reason.trim().length < 5 ||
              (season.paidRegistrations > 0 && !canPayRefunds)
            }
            onClick={async () => {
              await confirm.run({
                tier: "strong",
                destructive: true,
                title: `Cancel ${season.name}?`,
                description:
                  "Open matches are cancelled and every player is told why.",
                consequence:
                  season.paidRegistrations > 0
                    ? `${season.paidRegistrations} paid ${season.paidRegistrations === 1 ? "entry is" : "entries are"} refunded. This cannot be undone.`
                    : "This cannot be undone.",
                verb: "Cancel season and notify players",
                cancelLabel: "Keep the season",
                agentConfirm: `Cancels ${season.name}, refunds paid entries and notifies players`,
                perform: () => transition("cancel", reason.trim()),
                success: (result) =>
                  result.refunds && result.refunds.failed > 0
                    ? `Season cancelled. ${result.refunds.failed} refunds need attention in Money.`
                    : "Season cancelled",
              });
              router.refresh();
            }}
            variant="danger"
          >
            Cancel season
          </Button>
        </PageSection>
      ) : null}

      {season.history.length > 0 ? (
        <PageSection id="history" title="History">
          <ol className="lg-history">
            {season.history.map((event) => (
              <li key={`${event.occurredAt}-${event.action}`}>
                <span>
                  {actionCopy[event.action as SeasonAction]?.label ??
                    event.action}
                </span>
                <span className="ev-quiet">
                  {new Date(event.occurredAt).toLocaleString("en-US", {
                    timeZone: season.timezone,
                  })}
                  {event.reason ? ` · ${event.reason}` : ""}
                </span>
              </li>
            ))}
          </ol>
        </PageSection>
      ) : null}
    </div>
  );
}

/* ------------------------------------------------------------------ teams */

function Teams({
  season,
  canWrite,
  divisionName,
}: {
  readonly season: Season;
  readonly canWrite: boolean;
  readonly divisionName: Readonly<Record<string, string>>;
}) {
  const router = useRouter();
  const [divisionId, setDivisionId] = useState(season.divisionIds[0] ?? "");
  const [name, setName] = useState("");
  const beforeSchedule = [
    "draft",
    "registration-open",
    "registration-closed",
  ].includes(season.status);
  const add = useAction(
    async () => {
      const result = unwrap(
        await addTeamAction({
          seasonId: season.id,
          divisionId,
          name: name.trim(),
          memberPersonIds: [],
        }),
      );
      setName("");
      router.refresh();
      return result;
    },
    { messages: { success: "Team added: share its code so players can join" } },
  );
  const act = async (perform: () => Promise<unknown>) => {
    await perform();
    router.refresh();
  };
  return (
    <div className="lg-stack">
      {season.divisions.map((division) => {
        const teams = season.teams.filter(
          (team) => team.divisionId === division.id,
        );
        const unplaced = season.unplaced.filter(
          (entry) => entry.divisionId === division.id,
        );
        return (
          <PageSection
            flush
            id={`division-${division.id}`}
            key={division.id}
            title={division.name}
          >
            {teams.length === 0 ? (
              <p className="ev-pad ev-quiet">No teams yet.</p>
            ) : (
              <ul aria-label={`${division.name} teams`} className="lg-rows">
                {teams.map((team) => (
                  <li className="lg-row" key={team.id}>
                    <div className="lg-row__main">
                      <span className="lg-row__name">{team.name}</span>
                      <span className="ev-quiet">
                        {team.roster.length === 0
                          ? "No players yet"
                          : team.roster
                              .map(
                                (entry) =>
                                  `${entry.displayName}${entry.role === "captain" ? " (captain)" : ""}${entry.status === "pending-payment" ? " · paying" : ""}`,
                              )
                              .join(", ")}
                        {` · Code ${team.joinCode}`}
                      </span>
                    </div>
                    <Chip
                      tone={
                        team.status === "registered"
                          ? "positive"
                          : team.status === "waitlisted"
                            ? "info"
                            : "attention"
                      }
                    >
                      {team.status === "registered"
                        ? team.seed
                          ? `Seed ${team.seed}`
                          : "In"
                        : team.status === "waitlisted"
                          ? "Waitlist"
                          : "Paying"}
                    </Chip>
                    {canWrite && beforeSchedule ? (
                      <span className="lg-row__actions">
                        {team.status === "waitlisted" ? (
                          <Button
                            onClick={() =>
                              act(async () =>
                                unwrap(await promoteTeamAction(team.id)),
                              )
                            }
                            size="sm"
                          >
                            Move in
                          </Button>
                        ) : null}
                        <Button
                          onClick={() =>
                            act(async () =>
                              unwrap(await withdrawTeamAction(team.id)),
                            )
                          }
                          size="sm"
                          variant="ghost"
                        >
                          Withdraw
                        </Button>
                      </span>
                    ) : null}
                  </li>
                ))}
              </ul>
            )}
            {unplaced.length > 0 ? (
              <div className="ev-pad lg-stack">
                <p className="ev-quiet">
                  {`Signed up, no team yet: ${unplaced.map((entry) => entry.displayName).join(", ")}`}
                </p>
                {canWrite && beforeSchedule ? (
                  <Button
                    onClick={() =>
                      act(async () =>
                        unwrap(await formTeamsAction(season.id, division.id)),
                      )
                    }
                    size="sm"
                  >
                    Form balanced teams
                  </Button>
                ) : null}
              </div>
            ) : null}
          </PageSection>
        );
      })}

      {canWrite && beforeSchedule ? (
        <PageSection id="add-team" title="Add a team">
          <p className="ev-quiet">
            For a team that paid at the desk or plays free. Its players join
            with the team code.
          </p>
          <div className="lg-grid">
            <Field label="Division">
              <Select
                onValueChange={(value) => setDivisionId(value ?? divisionId)}
                options={season.divisions.map((division) => ({
                  value: division.id,
                  label: division.name,
                }))}
                value={divisionId}
              />
            </Field>
            <Field label="Team name">
              <Input
                onChange={(event) => setName(event.currentTarget.value)}
                value={name}
              />
            </Field>
          </div>
          <Button
            {...add.buttonProps}
            disabled={name.trim().length < 2 || !divisionId}
          >
            Add team
          </Button>
        </PageSection>
      ) : null}

      {season.subPool.length > 0 || season.subs.length > 0 ? (
        <PageSection id="subs" title="Subs">
          {season.subPool.length > 0 ? (
            <p className="ev-quiet">{`On the sub list: ${season.subPool.map((entry) => entry.displayName).join(", ")}`}</p>
          ) : null}
          <ul className="lg-rows" aria-label="Sub requests">
            {season.subs.map((sub) => {
              const team = season.teams.find(
                (entry) => entry.id === sub.teamId,
              );
              const week = season.schedule.find(
                (entry) => entry.id === sub.weekId,
              );
              return (
                <li className="lg-row" key={sub.id}>
                  <div className="lg-row__main">
                    <span className="lg-row__name">{`${sub.displayName} for ${team?.name ?? "a team"}`}</span>
                    <span className="ev-quiet">
                      {week
                        ? `${divisionName[team?.divisionId ?? ""] ?? ""} · ${dateLine(week.playOn)}`
                        : ""}
                    </span>
                  </div>
                  <Chip
                    tone={
                      sub.status === "approved"
                        ? "positive"
                        : sub.status === "declined"
                          ? "neutral"
                          : "attention"
                    }
                  >
                    {sub.status === "requested"
                      ? "Asked"
                      : sub.status === "approved"
                        ? "Approved"
                        : "Declined"}
                  </Chip>
                  {canWrite && sub.status === "requested" ? (
                    <span className="lg-row__actions">
                      <Button
                        onClick={() =>
                          act(async () =>
                            unwrap(await decideSubAction(sub.id, true)),
                          )
                        }
                        size="sm"
                      >
                        Approve
                      </Button>
                      <Button
                        onClick={() =>
                          act(async () =>
                            unwrap(await decideSubAction(sub.id, false)),
                          )
                        }
                        size="sm"
                        variant="ghost"
                      >
                        Decline
                      </Button>
                    </span>
                  ) : null}
                </li>
              );
            })}
          </ul>
        </PageSection>
      ) : null}
    </div>
  );
}

/* --------------------------------------------------------------- schedule */

function ResultEntry({ fixture }: { readonly fixture: LeagueFixture }) {
  const router = useRouter();
  const [text, setText] = useState(
    fixture.sets.map((set) => `${set.a}-${set.b}`).join(", "),
  );
  const sets = parseSets(text);
  const save = useAction(
    async () => {
      const result = unwrap(
        await enterResultAction({ fixtureId: fixture.id, sets: sets ?? [] }),
      );
      router.refresh();
      return result;
    },
    { messages: { success: "Result saved" } },
  );
  return (
    <span className="lg-result">
      <Input
        aria-label={`Score, ${fixture.teamAName ?? "team A"} first`}
        className="lg-result__input"
        onChange={(event) => setText(event.currentTarget.value)}
        placeholder="21-15, 18-21"
        value={text}
      />
      <Button {...save.buttonProps} disabled={!sets} size="sm">
        {fixture.status === "final" ? "Correct" : "Save"}
      </Button>
    </span>
  );
}

function FixtureRow({
  fixture,
  season,
  divisionName,
  editable,
}: {
  readonly fixture: LeagueFixture;
  readonly season: Season;
  readonly divisionName: Readonly<Record<string, string>>;
  readonly editable: boolean;
}) {
  const status = fixtureStatusCopy[fixture.status];
  if (fixture.status === "bye") {
    return (
      <li className="lg-row lg-row--quiet">
        <div className="lg-row__main">
          <span>{`${fixture.teamAName ?? "A team"} has a bye`}</span>
          <span className="ev-quiet">{divisionName[fixture.divisionId]}</span>
        </div>
      </li>
    );
  }
  return (
    <li className="lg-row">
      <div className="lg-row__main">
        <span className="lg-row__name">
          {`${fixture.teamAName ?? "To be decided"} v ${fixture.teamBName ?? "To be decided"}`}
        </span>
        <span className="ev-quiet">
          {[
            fixture.bracketLabel,
            timeLine(fixture.startsAt, season.timezone),
            fixture.courtLabel,
            season.divisions.length > 1
              ? divisionName[fixture.divisionId]
              : undefined,
            scoreLine(fixture),
            fixture.status === "disputed" && fixture.disputeReason
              ? `Disputed: ${fixture.disputeReason}`
              : undefined,
          ]
            .filter(Boolean)
            .join(" · ")}
        </span>
      </div>
      <Chip tone={status.tone}>{status.label}</Chip>
      {editable &&
      fixture.teamAId &&
      fixture.teamBId &&
      fixture.status !== "cancelled" ? (
        <ResultEntry fixture={fixture} />
      ) : null}
    </li>
  );
}

function Schedule({
  season,
  canWrite,
  divisionName,
}: {
  readonly season: Season;
  readonly canWrite: boolean;
  readonly divisionName: Readonly<Record<string, string>>;
}) {
  const router = useRouter();
  const confirm = useConfirm();
  const [notes, setNotes] = useState<Record<string, string>>({});
  const regular = season.schedule.filter((week) => week.phase === "regular");
  if (regular.length === 0) {
    return (
      <EmptyState
        description="The schedule is built from the teams in each division when you publish it, after registration closes."
        icon="calendar"
        title="No schedule yet"
      />
    );
  }
  const running = ["scheduled", "in-season", "playoffs"].includes(
    season.status,
  );
  return (
    <div className="lg-stack">
      {confirm.dialog}
      {regular.map((week) => {
        const current =
          season.status === "in-season" &&
          week.weekNumber === season.currentWeek;
        const editable =
          canWrite &&
          season.status === "in-season" &&
          week.weekNumber <= season.currentWeek;
        const played = week.fixtures.some(
          (fixture) =>
            fixture.status === "final" || fixture.status === "reported",
        );
        return (
          <PageSection
            aside={current ? <Chip tone="live">This week</Chip> : undefined}
            flush
            id={`week-${week.id}`}
            key={week.id}
            title={`Week ${week.weekNumber} · ${dateLine(week.playOn)}`}
          >
            {week.originalPlayOn ? (
              <p className="ev-pad ev-quiet">
                {`Moved from ${dateLine(week.originalPlayOn)}${week.note ? `: ${week.note}` : ""}`}
              </p>
            ) : null}
            <ul
              aria-label={`Week ${week.weekNumber} matches`}
              className="lg-rows"
            >
              {week.fixtures.map((fixture) => (
                <FixtureRow
                  divisionName={divisionName}
                  editable={editable}
                  fixture={fixture}
                  key={fixture.id}
                  season={season}
                />
              ))}
            </ul>
            {canWrite && running && !played ? (
              <div className="ev-pad lg-week-tools">
                <Field label="Rained out? Say why">
                  <Input
                    onChange={(event) => {
                      const value = event.currentTarget.value;
                      setNotes((current) => ({ ...current, [week.id]: value }));
                    }}
                    value={notes[week.id] ?? ""}
                  />
                </Field>
                <Button
                  disabled={(notes[week.id] ?? "").trim().length < 2}
                  onClick={async () => {
                    await confirm.run({
                      tier: "confirm",
                      title: `Move week ${week.weekNumber} and every week after it?`,
                      description:
                        "Each week moves back seven days, and its players are told.",
                      verb: "Move the weeks and notify players",
                      agentConfirm: `Rains out week ${week.weekNumber} of ${season.name} and notifies players`,
                      perform: async () =>
                        unwrap(
                          await rainOutAction({
                            seasonId: season.id,
                            weekId: week.id,
                            note: notes[week.id]!.trim(),
                          }),
                        ),
                      success: (result) =>
                        `${result.weeksMoved} weeks moved back`,
                    });
                    router.refresh();
                  }}
                  size="sm"
                >
                  Rain out
                </Button>
                <Button
                  onClick={async () => {
                    await confirm.run({
                      tier: "confirm",
                      title: `Send week ${week.weekNumber}'s reminder?`,
                      description:
                        "Players with a match this week are reminded of their court and time. It goes once.",
                      verb: "Send reminder",
                      agentConfirm: `Sends the week ${week.weekNumber} reminder for ${season.name}`,
                      perform: async () =>
                        unwrap(await sendReminderAction(season.id, week.id)),
                      success: (result) =>
                        `Reminder sent to ${result.notified} players`,
                    });
                  }}
                  size="sm"
                  variant="ghost"
                >
                  Send reminder
                </Button>
              </div>
            ) : null}
          </PageSection>
        );
      })}
    </div>
  );
}

/* -------------------------------------------------------------- standings */

function Standings({
  season,
  divisionName,
}: {
  readonly season: Season;
  readonly divisionName: Readonly<Record<string, string>>;
}) {
  const played = season.standings.some((division) =>
    division.rows.some((row) => row.played > 0),
  );
  if (!played) {
    // No podium or 0-0 rows before anyone has played.
    return (
      <EmptyState
        description="The table fills in as results are confirmed each week."
        icon="league"
        title="No results yet"
      />
    );
  }
  return (
    <div className="lg-stack">
      {season.standings.map((division) => (
        <PageSection
          flush
          id={`standings-${division.divisionId}`}
          key={division.divisionId}
          title={divisionName[division.divisionId] ?? "Division"}
        >
          <table className="lg-table">
            <caption className="ev-sr">{`${divisionName[division.divisionId] ?? "Division"} standings`}</caption>
            <thead>
              <tr>
                <th scope="col">#</th>
                <th scope="col">Team</th>
                <th scope="col">Played</th>
                <th scope="col">Won</th>
                <th scope="col">Lost</th>
                <th scope="col">Sets</th>
                <th scope="col">Points</th>
              </tr>
            </thead>
            <tbody>
              {division.rows.map((row) => (
                <tr key={row.teamId}>
                  <td className="ev-num">{row.rank}</td>
                  <th scope="row">
                    {row.teamName}
                    {row.tiebreak.length > 0 ? (
                      <span className="ev-quiet">{` · ${row.tiebreak[0]}`}</span>
                    ) : null}
                  </th>
                  <td className="ev-num">{row.played}</td>
                  <td className="ev-num">{row.wins}</td>
                  <td className="ev-num">{row.losses}</td>
                  <td className="ev-num">{`${row.setsFor}–${row.setsAgainst}`}</td>
                  <td className="ev-num">{`${row.pointsFor}–${row.pointsAgainst}`}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </PageSection>
      ))}
    </div>
  );
}

/* --------------------------------------------------------------- playoffs */

function Playoffs({
  season,
  canWrite,
  divisionName,
}: {
  readonly season: Season;
  readonly canWrite: boolean;
  readonly divisionName: Readonly<Record<string, string>>;
}) {
  if (season.playoffs.length === 0) {
    return (
      <EmptyState
        description={`The top ${season.playoff?.teams ?? 0} teams of each division are seeded from the standings when the regular season ends.`}
        icon="tournament"
        title="Playoffs not started"
      />
    );
  }
  const names = Object.fromEntries(
    season.teams.map((team) => [team.id, team.name]),
  );
  return (
    <div className="lg-stack">
      {season.playoffs.map((division) => (
        <PageSection
          aside={
            division.championTeamId && season.status === "completed" ? (
              <Chip tone="positive">{`Champions: ${names[division.championTeamId] ?? ""}`}</Chip>
            ) : undefined
          }
          flush
          id={`playoffs-${division.divisionId}`}
          key={division.divisionId}
          title={divisionName[division.divisionId] ?? "Division"}
        >
          <ul className="lg-rows" aria-label="Playoff matches">
            {division.fixtures.map((fixture) => (
              <FixtureRow
                divisionName={divisionName}
                editable={canWrite && season.status === "playoffs"}
                fixture={fixture}
                key={fixture.id}
                season={season}
              />
            ))}
          </ul>
        </PageSection>
      ))}
    </div>
  );
}
