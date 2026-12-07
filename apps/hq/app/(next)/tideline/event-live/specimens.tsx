"use client";

import { CourtScoring } from "@/components/events/desk-scoring";
import {
  ConfirmResults,
  FinishEvent,
  ReopenResults,
  UnpublishEvent,
} from "@/components/events/event-finish";
import { EventPrizes } from "@/components/events/event-prizes";
import {
  SchedulePreview,
  SchedulePublished,
} from "@/components/events/event-publish";
import { demoEventIds } from "@/components/events/events-demo";
import {
  fixtureAwards,
  fixturePrizes,
  fixturePrizesNoMoney,
  fixtureScoring,
} from "@/components/events/live-fixture";
import { NO_PRIZE, STARTING_PLACES } from "@/components/events/studio-live";
import {
  LiveInfoNotice,
  PrizeEditor,
  PrizePoolTotal,
  PrizeTable,
} from "@/components/events/studio-live-parts";
import type { StudioLiveInfo } from "@/components/events/studio-parts";

const zone = "America/Los_Angeles";
const eventId = "7f000000-0000-4000-8000-000000000999";
const nothing = async () => undefined;

const info = (over: Partial<StudioLiveInfo> = {}): StudioLiveInfo => ({
  state: "ready",
  memberships: [],
  prizes: fixturePrizes,
  unsaved: [],
  retry: () => undefined,
  ...over,
});

function Specimen({
  title,
  children,
}: {
  readonly title: string;
  readonly children: React.ReactNode;
}) {
  return (
    <section aria-label={title} className="ev-live-specimen__one">
      <h2 className="ev-label">{title}</h2>
      {children}
    </section>
  );
}

export function EventLiveSpecimens({ show }: { readonly show: string }) {
  const [men, , juniors] = fixturePrizes.divisions;
  const on = (name: string) => show === "all" || show === name;
  return (
    <div className="ev-live-specimen__grid">
      {on("prizes") ? (
        <>
          <Specimen title="A percentage pool, projected">
            <PrizeTable division={men!} />
            <PrizePoolTotal prizes={fixturePrizes} />
          </Specimen>
          <Specimen title="Setting prize money (owner or director)">
            <PrizeEditor
              canSet
              currency="USD"
              info={info()}
              junior={false}
              name="Men's Open"
              onChange={() => undefined}
              prize={{
                mode: "percent_of_fees",
                poolPercent: 60,
                places: STARTING_PLACES.map((place, index) =>
                  index === 2 ? { ...place, percent: 15 } : place,
                ),
              }}
              error="The places add up to 95%. They must add up to 100%."
              saved={men}
            />
          </Specimen>
          <Specimen title="A role that reads the published table only">
            <PrizeEditor
              canSet={false}
              currency="USD"
              info={info()}
              junior={false}
              name="Men's Open"
              onChange={() => undefined}
              prize={NO_PRIZE}
              saved={men}
            />
          </Specimen>
          <Specimen title="A prize division that became a junior division">
            <PrizeEditor
              canSet
              currency="USD"
              info={info()}
              junior
              name="Juniors 16U"
              onChange={() => undefined}
              prize={{
                mode: "fixed",
                poolPercent: null,
                places: STARTING_PLACES,
              }}
              saved={juniors}
            />
          </Specimen>
          <Specimen title="Settings that were not saved, and not loaded">
            <LiveInfoNotice
              info={info({
                unsaved: [
                  "Men's Open prize money: Reopen the results before changing prize money. Nothing was changed.",
                ],
                reference: "req_4f1c9a7e2b",
              })}
            />
            <LiveInfoNotice
              info={info({
                state: "failed",
                message:
                  "Something went wrong on our side. Nothing was changed; try again.",
                reference: "req_8d03b61f5a",
              })}
            />
          </Specimen>
        </>
      ) : null}
      {on("awards") ? (
        <>
          <Specimen title="Prize awards after a second confirmation">
            <EventPrizes
              canChange
              eventId={eventId}
              initial={{ state: "ready", data: fixtureAwards }}
              timeZone={zone}
            />
          </Specimen>
          <Specimen title="The same event for a coach: no fee totals, no awards">
            <EventPrizes
              canChange={false}
              eventId={eventId}
              initial={{ state: "ready", data: fixturePrizesNoMoney }}
              timeZone={zone}
            />
          </Specimen>
          <Specimen title="Loading, and failed with a reference">
            <EventPrizes
              canChange
              eventId={eventId}
              initial={{ state: "loading" }}
              timeZone={zone}
            />
            <EventPrizes
              canChange
              eventId={eventId}
              initial={{
                state: "failed",
                message:
                  "Something went wrong on our side. Nothing was changed; try again.",
                reference: "req_2c7e90d4aa",
              }}
              timeZone={zone}
            />
          </Specimen>
        </>
      ) : null}
      {show === "publish" ? (
        <>
          <Specimen title="Publish schedule: ready">
            <div className="ev-form ev-finish">
              <SchedulePreview
                preview={{
                  phase: "upcoming",
                  divisions: [
                    {
                      id: "d1",
                      name: "Men's Open",
                      matches: 15,
                      scheduled: 15,
                      withCourt: 15,
                    },
                    {
                      id: "d2",
                      name: "Women's Open",
                      matches: 12,
                      scheduled: 12,
                      withCourt: 9,
                    },
                  ],
                  blockers: [],
                  peopleTold: 108,
                  canPublish: true,
                  previewHash: "fixture-ready",
                }}
                timeZone={zone}
              />
            </div>
          </Specimen>
          <Specimen title="Publish schedule: something is missing">
            <div className="ev-form ev-finish">
              <SchedulePreview
                preview={{
                  phase: "upcoming",
                  divisions: [
                    {
                      id: "d1",
                      name: "Men's Open",
                      matches: 15,
                      scheduled: 11,
                      withCourt: 8,
                    },
                    {
                      id: "d3",
                      name: "Juniors 16U",
                      matches: 0,
                      scheduled: 0,
                      withCourt: 0,
                    },
                  ],
                  blockers: [
                    "Men's Open: schedule all 15 matches (11 ready).",
                    "Juniors 16U: finalize the draw or pools.",
                  ],
                  peopleTold: 64,
                  canPublish: false,
                  previewHash: "fixture-blocked",
                }}
                timeZone={zone}
              />
            </div>
          </Specimen>
          <Specimen title="Publish schedule: already published">
            <div className="ev-form ev-finish">
              <SchedulePreview
                preview={{
                  phase: "upcoming",
                  publishedAt: "2026-12-04T18:30:00.000Z",
                  divisions: [
                    {
                      id: "d1",
                      name: "Men's Open",
                      matches: 15,
                      scheduled: 15,
                      withCourt: 15,
                    },
                  ],
                  blockers: [],
                  peopleTold: 60,
                  canPublish: false,
                  previewHash: "fixture-published",
                }}
                timeZone={zone}
              />
            </div>
            <p className="ev-stage__words">
              <SchedulePublished
                at="2026-12-04T18:30:00.000Z"
                timeZone={zone}
              />
            </p>
          </Specimen>
        </>
      ) : null}
      {show === "finish" ? (
        <Specimen title="Finish, confirm, reopen, unpublish (the demo events)">
          <div className="ev-desk__row">
            <FinishEvent
              facts={{ id: demoEventIds.live, title: "Golden Hour Open" }}
            />
            <ConfirmResults
              facts={{
                id: demoEventIds.finished,
                title: "Golden Hour Classic",
              }}
              variant="secondary"
            />
            <ReopenResults
              facts={{
                id: demoEventIds.finished,
                title: "Golden Hour Classic",
              }}
            />
            <UnpublishEvent
              facts={{
                id: demoEventIds.draftDoubles,
                title: "Thursday Night Doubles",
              }}
            />
          </div>
        </Specimen>
      ) : null}
      {on("scoring") ? (
        <>
          {fixtureScoring.matches.map((match, index) => (
            <Specimen
              key={match.id}
              title={
                [
                  "A player keeping score, gone quiet",
                  "A scorekeeper hidden from event search",
                  "Locked to staff, taken over, corrected after play",
                  "Nobody keeping score yet",
                ][index]!
              }
            >
              <CourtScoring
                canAssign
                canScore
                eventId={eventId}
                match={match}
                nowMs={fixtureScoring.nowMs}
                onDone={nothing}
                timeZone={zone}
              />
            </Specimen>
          ))}
          <Specimen title="A coach: the line, no actions">
            <CourtScoring
              canAssign={false}
              canScore={false}
              eventId={eventId}
              match={fixtureScoring.matches[0]}
              nowMs={fixtureScoring.nowMs}
              onDone={nothing}
              timeZone={zone}
            />
          </Specimen>
        </>
      ) : null}
    </div>
  );
}
