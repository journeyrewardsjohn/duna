import "@/components/player/player.css";
import "@/components/league/league.css";
import { Button, Chip, EmptyState } from "@duna/ui/tideline";
import type { Metadata } from "next";
import { AppLink } from "@/components/app-shell/navigation";
import {
  dateLine,
  seasonStatusLine,
  seasonStatusWords,
  timeLine,
} from "@/components/league/league-words";
import { ReadFailed } from "@/components/player/states";
import { getServerCaller } from "@/lib/api";
import { settleServerRead } from "@/lib/server-read";

export const metadata: Metadata = { title: "My leagues" };

/** My leagues (`/app/leagues`): every season I am in, with this week's match. */
export default async function MyLeaguesPage() {
  const caller = await getServerCaller();
  const loaded = await settleServerRead(
    () => caller.player.leagues.mySeasons(),
    "web.leagues.mine",
  );
  if (!loaded.ok) {
    return (
      <div className="pp">
        <h1 className="td-display pp-title">My leagues</h1>
        <ReadFailed
          busy={loaded.busy}
          reference={loaded.reference}
          what="Your leagues"
        />
      </div>
    );
  }
  const { seasons } = loaded.value;
  return (
    <div className="pp">
      <header className="pp-head">
        <div className="pp-head__text">
          <h1 className="td-display pp-title">My leagues</h1>
          <p className="td-lead">
            Your team, this week&rsquo;s match and the table.
          </p>
        </div>
      </header>
      {seasons.length === 0 ? (
        <EmptyState
          actions={
            <Button href="/app/discover" variant="primary">
              Find a league
            </Button>
          }
          description="Join a league from a club's page on Duna."
          icon="league"
          title="You are not in a league yet"
        />
      ) : (
        <ul className="lgw-cards">
          {seasons.map((entry) => {
            const status = seasonStatusWords[entry.season.status];
            return (
              <li className="lgw-card" key={entry.season.id}>
                <AppLink
                  className="lgw-card__name"
                  href={`/app/leagues/${entry.season.id}`}
                >
                  {entry.season.name}
                </AppLink>
                <span className="lgw-quiet">
                  {[
                    entry.teamName,
                    entry.registrationStatus === "pending-payment"
                      ? "Waiting on payment"
                      : entry.registrationStatus === "waitlisted"
                        ? "On the waitlist"
                        : null,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
                {entry.thisWeek ? (
                  <span>
                    {`Next: ${entry.thisWeek.teamAName ?? "TBD"} v ${entry.thisWeek.teamBName ?? "TBD"}${entry.thisWeek.startsAt ? `, ${dateLine(entry.thisWeek.startsAt.slice(0, 10))} ${timeLine(entry.thisWeek.startsAt, entry.season.timezone)}` : ""}${entry.thisWeek.courtLabel ? `, ${entry.thisWeek.courtLabel}` : ""}`}
                  </span>
                ) : null}
                <Chip tone={status.tone}>{seasonStatusLine(entry.season)}</Chip>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
