"use client";

import type { EventDeskArrivals } from "@duna/api";
import { Icon } from "@duna/ui/icons";
import { Button, Notice, StatusChip, useConfirm } from "@duna/ui/tideline";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { messageEntrantsAction } from "@/app/(next)/(hq)/events/actions";
import { teamArrivalsAction } from "@/app/(next)/(hq)/events/live-actions";
import { unwrap } from "../money/money-action-result";
import { missingMessageWords, missingTeams } from "./desk-model";
import { failed } from "./event-actions";

type Division = EventDeskArrivals["divisions"][number];
type Team = Division["teams"][number];

/** "5 here · 2 on the way · 1 not yet". */
export function divisionArrivalLine(division: Division): string {
  const total = division.teams.length;
  if (total === 0) return "No teams entered yet";
  if (division.here === total) {
    return `All ${total} ${total === 1 ? "team" : "teams"} here`;
  }
  return [
    `${division.here} here`,
    ...(division.onTheWay > 0 ? [`${division.onTheWay} on the way`] : []),
    ...(division.notYet > 0 ? [`${division.notYet} not yet`] : []),
  ].join(" · ");
}

/** The whole event in one line: "14 of 22 teams here · 3 on the way". */
export function arrivalsLine(divisions: readonly Division[]): string {
  const sum = (count: (division: Division) => number) =>
    divisions.reduce((total, division) => total + count(division), 0);
  const total = sum(
    (division) => division.here + division.onTheWay + division.notYet,
  );
  const here = sum((division) => division.here);
  const onTheWay = sum((division) => division.onTheWay);
  if (here === total)
    return `All ${total} ${total === 1 ? "team" : "teams"} here`;
  return `${here} of ${total} teams here${onTheWay > 0 ? ` · ${onTheWay} on the way` : ""}`;
}

export function teamArrivalWords(team: Team): string {
  if (team.state === "here") return "Here";
  const partly =
    team.checkedIn > 0 ? `${team.checkedIn} of ${team.size} checked in` : null;
  if (team.state === "on-the-way") {
    return (
      [partly, team.etaMinutes ? `about ${team.etaMinutes} min` : null]
        .filter(Boolean)
        .join(" · ") || "On the way"
    );
  }
  return "Not yet";
}

/**
 * Team arrivals on the event-day desk (ARRIVAL): one line for the event,
 * which opens to each division: how many
 * teams are here, on the way and not yet, the missing first, and "Ready to
 * start" when every team of a pool or round is checked in. A director
 * drafts a message to the missing teams only (their ids go with it, so the
 * Send review reaches their players and nobody else) through the existing
 * message path: it opens as a Send review in the Inbox, where a person
 * sends it. A team shares a bucket of minutes at most, never where it is;
 * nothing here is money.
 */
export function DeskArrivals({
  eventId,
  version,
  fixture,
}: {
  readonly eventId: string;
  /** The desk's version: arrivals are read again when the desk moves. */
  readonly version: string | undefined;
  /** The component gallery: what to show, with nothing read. */
  readonly fixture?: EventDeskArrivals;
}) {
  const router = useRouter();
  const confirm = useConfirm();
  const [arrivals, setArrivals] = useState<EventDeskArrivals | undefined>(
    fixture,
  );
  const [failure, setFailure] = useState<{
    readonly message: string;
    readonly reference?: string;
  }>();
  const reload = useCallback(async () => {
    if (fixture) return;
    const answer = await teamArrivalsAction({ sessionId: eventId });
    if (answer.ok) {
      setArrivals(answer.data);
      setFailure(undefined);
    } else if (answer.code !== "denied") {
      setFailure({ message: answer.message, reference: answer.reference });
    }
  }, [eventId, fixture]);
  useEffect(() => {
    void reload();
    const timer = window.setInterval(() => void reload(), 30_000);
    return () => window.clearInterval(timer);
  }, [reload, version]);

  if (!arrivals) {
    return failure ? (
      <Notice title="Team arrivals could not be loaded" tone="warning">
        {failure.message}
        {failure.reference ? ` Reference ${failure.reference}.` : ""}
      </Notice>
    ) : null;
  }
  const divisions = arrivals.divisions.filter(
    (division) => division.teams.length > 0,
  );
  if (divisions.length === 0) return null;

  const message = (division: Division) => {
    const words = missingMessageWords(division, missingTeams(division));
    return void confirm
      .run({
        tier: "confirm",
        title: words.title,
        description: division.missingMessage ?? "",
        affected: words.affected,
        verb: "Create the Send review",
        agentConfirm: `Drafts a check-in message to ${words.teamIds.length} missing teams of ${division.name} for review in the Inbox`,
        perform: async ({ idempotencyKey }) =>
          unwrap(
            await messageEntrantsAction({
              sessionId: eventId,
              divisionId: division.id,
              teamIds: words.teamIds,
              body: division.missingMessage ?? "",
              idempotencyKey,
            }),
          ),
        success: "The Send review is in the Inbox",
        report: failed("hq.events.arrivals_message_failed"),
      })
      .then((outcome) => {
        if (outcome.status === "done") router.push("/inbox");
      });
  };

  return (
    <details className="ev-desk__arrivals" data-testid="desk-arrivals">
      <summary>
        <h2>Team arrivals</h2>
        <span className="ev-num">{arrivalsLine(divisions)}</span>
        {arrivals.everyoneHere ? (
          <StatusChip size="sm" tone="ok">
            Ready to start
          </StatusChip>
        ) : null}
        <Icon name="chevron-down" size="inline" />
      </summary>
      <div className="ev-desk__arrivalcols">
        {divisions.map((division) => {
          const missing = missingTeams(division);
          return (
            <div className="ev-desk__arrival" key={division.id}>
              <p className="ev-desk__arrivalname">{division.name}</p>
              <p className="ev-desk__arrivalline ev-num">
                {divisionArrivalLine(division)}
              </p>
              {division.readyToStart.length > 0 && !arrivals.everyoneHere ? (
                <StatusChip tone="ok">
                  Ready to start: {division.readyToStart.join(", ")}
                </StatusChip>
              ) : null}
              {missing.length > 0 ? (
                <ul
                  aria-label={`Teams of ${division.name} still to check in`}
                  className="ev-desk__arrivallist"
                >
                  {missing.slice(0, 8).map((team) => (
                    <li key={team.id}>
                      <span>{team.name}</span>
                      <span className="ev-num" data-state={team.state}>
                        {teamArrivalWords(team)}
                      </span>
                    </li>
                  ))}
                  {missing.length > 8 ? (
                    <li>
                      <span>and {missing.length - 8} more</span>
                    </li>
                  ) : null}
                </ul>
              ) : null}
              {division.missingMessage && missing.length > 0 ? (
                <Button onClick={() => message(division)} size="sm">
                  {missingMessageWords(division, missing).button}
                </Button>
              ) : null}
            </div>
          );
        })}
      </div>
      {confirm.dialog}
    </details>
  );
}
