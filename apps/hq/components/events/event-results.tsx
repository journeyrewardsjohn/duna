import { Notice } from "@duna/ui/tideline";
import { PageSection } from "../shell/page-header";
import { CorrectionsLog } from "./event-correction";
import { EventPrizes, FinalPlacings } from "./event-prizes";
import type { LiveFacts } from "./live-event-data";
import { PHASE_WORDS } from "./live-words";

const dateWords = (instant: string, timeZone: string) => {
  const date = new Date(instant);
  return Number.isNaN(date.getTime())
    ? ""
    : new Intl.DateTimeFormat("en-US", {
        timeZone,
        weekday: "short",
        month: "short",
        day: "numeric",
        hour: "numeric",
        minute: "2-digit",
      }).format(date);
};

function DemoNote({ live }: { readonly live: LiveFacts }) {
  return live.demoSlug ? (
    <Notice tone="info">
      The demo club shows the results, corrections and prize money of its Duna
      Live demo event. Changes answer what they would do and are not saved.
    </Notice>
  ) : null;
}

/**
 * An event's results on Overview (H-LIVE-2): where the results stand
 * (open or confirmed), the final placings once confirmed, and prize money:
 * the published table and pool for everyone who can open the event, and
 * for people who see the club's money the awards. Nothing moves money.
 */
export function EventResultsPanel({
  eventId,
  live,
  timeZone,
}: {
  readonly eventId: string;
  readonly live: LiveFacts;
  readonly timeZone: string;
}) {
  const over = live.phase === "finished" || live.phase === "confirmed";
  return (
    <div className="ev-stack ev-outcome">
      <DemoNote live={live} />
      {over && live.phase ? (
        <PageSection flush id="results" title="Results">
          <p className="ev-quiet">
            <strong>{PHASE_WORDS[live.phase].label}</strong>
            {live.phase === "confirmed" && live.confirmedAt
              ? ` ${dateWords(live.confirmedAt, timeZone)}`
              : ""}
            . {PHASE_WORDS[live.phase].detail}
          </p>
          {live.phase === "confirmed" ? (
            <FinalPlacings divisions={live.placings} />
          ) : null}
        </PageSection>
      ) : null}
      <EventPrizes
        canChange={live.can.prizes}
        eventId={eventId}
        timeZone={timeZone}
      />
    </div>
  );
}

/** Under the brackets: the final placings, and the corrections log for staff. */
export function EventCorrections({
  live,
  timeZone,
}: {
  readonly live: LiveFacts;
  readonly timeZone: string;
}) {
  return (
    <div className="ev-stack ev-outcome">
      <DemoNote live={live} />
      {live.phase === "confirmed" ? (
        <PageSection flush id="final-placings" title="Final placings">
          <FinalPlacings divisions={live.placings} />
        </PageSection>
      ) : null}
      {live.corrections ? (
        <PageSection flush id="corrections" title="Corrections">
          <p className="ev-quiet">
            Every corrected result, with its reason. Players and the public see
            a small "corrected" mark with the time, never the reason.
          </p>
          <CorrectionsLog entries={live.corrections} timeZone={timeZone} />
        </PageSection>
      ) : null}
    </div>
  );
}
