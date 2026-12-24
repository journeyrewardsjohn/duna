"use client";

import type { RecruitingTournament, RecruitingTournaments } from "@duna/api";
import { hqHref } from "@duna/core/hq-routes";
import { collegeInterestLabel } from "@duna/core/recruiting";
import {
  Avatar,
  AvatarStack,
  Button,
  Chip,
  EmptyState,
  Glass,
  Icon,
  Meter,
  recruitingPeriods,
  Segmented,
  Select,
  StatTile,
  Surface,
} from "@duna/ui/tideline";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState } from "react";
import { PageSection } from "../shell/page-header";
import { eventDays, plural, watchTone, watchWords } from "./recruiting-model";

/** Which tournaments are worth the trip: the ones where your favorites play. */
export function CollegeTrips({
  trips,
  lists,
  listId,
}: {
  readonly trips: RecruitingTournaments;
  readonly lists: readonly { readonly id: string; readonly name: string }[];
  readonly listId?: string;
}) {
  const router = useRouter();
  const path = usePathname();
  const [sort, setSort] = useState("best");
  const worth = trips.tournaments.filter((event) => event.marked.length);
  const rest = trips.tournaments.filter((event) => !event.marked.length);
  // They arrive best first, with the ones a coach can't watch at the end.
  const order = (items: readonly RecruitingTournament[]) =>
    sort === "best"
      ? items
      : [...items].sort((a, b) => a.startsAt.localeCompare(b.startsAt));
  const best = worth[0];
  if (!trips.markedPlayers) {
    return (
      <EmptyState
        actions={<Button href={hqHref("recruiting")}>Find players</Button>}
        description="Mark the players you want to see. This page then ranks every tournament ahead by how many of them will be there."
        icon="map"
        title="Start with your favorites"
      />
    );
  }
  return (
    <>
      {best ? <BestTrip event={best} total={trips.markedPlayers} /> : null}
      <div className="recruit-stats">
        <StatTile
          label={listId ? "Players on this list" : "Your favorites"}
          value={trips.markedPlayers}
        />
        <StatTile
          label="Tournaments with a favorite"
          note={`of ${trips.tournaments.length} ahead`}
          value={worth.length}
        />
        <StatTile
          label="No tournament on Duna yet"
          note="Or the family keeps it private"
          value={trips.withoutTournament}
        />
      </div>
      <div className="recruit-filters">
        <Select
          aria-label="Whose schedule"
          onValueChange={(value) =>
            router.replace(
              value && value !== "all" ? `${path}?list=${value}` : path,
            )
          }
          options={[
            { value: "all", label: "All favorites" },
            ...lists.map((list) => ({ value: list.id, label: list.name })),
          ]}
          value={listId ?? "all"}
        />
        <Segmented
          aria-label="Order"
          onValueChange={(value) => setSort(String(value))}
          options={[
            { value: "best", label: "Best trips" },
            { value: "soonest", label: "Soonest" },
          ]}
          value={sort}
        />
      </div>
      <PageSection flush id="recruit-worth" title="Worth the trip">
        {worth.length ? (
          <ol className="recruit-trips">
            {order(worth).map((event) => (
              <Trip
                event={event}
                key={event.sessionId}
                total={trips.markedPlayers}
              />
            ))}
          </ol>
        ) : (
          <p className="recruit-soft recruit-pad">
            None of these players is in a tournament on Duna yet.
          </p>
        )}
      </PageSection>
      {rest.length ? (
        <PageSection
          flush
          id="recruit-others"
          title="Others with players for your programs"
        >
          <ol className="recruit-trips">
            {order(rest).map((event) => (
              <Trip event={event} key={event.sessionId} total={0} />
            ))}
          </ol>
        </PageSection>
      ) : null}
      <p className="recruit-fine">
        Ranked by who is going and how strongly you marked them: an offer counts
        most. Entries change, so look again before you book travel.
      </p>
    </>
  );
}

/** The one to book first, on a dark ground. */
function BestTrip({
  event,
  total,
}: {
  readonly event: RecruitingTournament;
  readonly total: number;
}) {
  return (
    <Surface
      aria-label="Best trip"
      as="section"
      className="recruit-hero"
      variant="night-court"
    >
      <div className="recruit-hero__head recruit-hero__head--plain">
        <div className="recruit-hero__text">
          <p className="recruit-eyebrow">Best trip ahead</p>
          <h2 className="recruit-hero__line">{event.title}</h2>
          <p className="recruit-soft">
            {[
              eventDays(event.startsAt, event.endsAt, event.timezone),
              event.place,
            ]
              .filter(Boolean)
              .join(" · ")}
          </p>
        </div>
        <AvatarStack
          label={plural(event.marked.length, "favorite")}
          people={event.marked.map((item) => ({
            name: item.person.displayName,
            src: item.person.avatarUrl,
          }))}
        />
      </div>
      <dl className="recruit-facts">
        {[
          ["Your players there", `${event.marked.length} of ${total}`],
          ["Others for your programs", String(event.others)],
          ["On those days", watchWords[event.watch]],
        ].map(([label, value]) => (
          <Glass key={label} variant="compact">
            <dt>{label}</dt>
            <dd>{value}</dd>
          </Glass>
        ))}
      </dl>
    </Surface>
  );
}

function Trip({
  event,
  total,
}: {
  readonly event: RecruitingTournament;
  readonly total: number;
}) {
  const days = eventDays(event.startsAt, event.endsAt, event.timezone);
  const players = `${hqHref("recruiting")}?event=${event.sessionId}`;
  return (
    <li className="recruit-trip">
      <div className="recruit-trip__head">
        <span className="recruit-trip__days">
          <b>{days.split(" ")[0]}</b>
          {days.split(" ").slice(1).join(" ")}
        </span>
        <div className="recruit-trip__text">
          <h3>{event.title}</h3>
          <span className="recruit-soft">{event.place}</span>
        </div>
        <div className="recruit-trip__who">
          {event.marked.length ? (
            <>
              <AvatarStack
                label={plural(event.marked.length, "favorite")}
                people={event.marked.map((item) => ({
                  name: item.person.displayName,
                  src: item.person.avatarUrl,
                }))}
              />
              <span className="recruit-trip__count">
                {`${event.marked.length} of ${total}`}
              </span>
              <Meter
                barOnly
                capacity={total}
                taken={event.marked.length}
                unit="favorites"
              />
            </>
          ) : null}
          <Chip tone={watchTone[event.watch]}>{watchWords[event.watch]}</Chip>
        </div>
      </div>
      {event.period ? (
        <p className="recruit-soft">
          {`${recruitingPeriods[event.period].label}. ${recruitingPeriods[event.period].means}`}
        </p>
      ) : null}
      <div className="recruit-trip__foot">
        {event.marked.length ? (
          <details className="recruit-trip__more">
            <summary>
              <Icon name="chevron-down" size="sm" />
              {`Who is going (${event.marked.length})`}
            </summary>
            <ul className="recruit-lines">
              {event.marked.map((item) => (
                <li key={item.person.personId}>
                  <Avatar
                    decorative
                    name={item.person.displayName}
                    size="sm"
                    src={item.person.avatarUrl}
                  />
                  <span className="recruit-lines__text">
                    <Link
                      className="recruit-who__name"
                      href={hqHref("recruitingPlayer", {
                        personId: item.person.personId,
                      })}
                    >
                      {item.person.displayName}
                    </Link>
                    <span className="recruit-soft">
                      {[item.gradYear, item.team, item.division]
                        .filter(Boolean)
                        .join(" · ")}
                    </span>
                  </span>
                  <Chip kind="taxonomy">
                    {collegeInterestLabel(item.interest)}
                  </Chip>
                </li>
              ))}
            </ul>
          </details>
        ) : null}
        {event.others ? (
          <Link className="recruit-trip__others" href={players}>
            {event.marked.length
              ? `${plural(event.others, "more player")} for your programs`
              : `${plural(event.others, "player")} for your programs`}
          </Link>
        ) : null}
      </div>
    </li>
  );
}
