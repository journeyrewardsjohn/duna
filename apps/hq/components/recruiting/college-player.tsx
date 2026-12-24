"use client";

import type { RecruitingContact, RecruitingPlayerDetail } from "@duna/api";
import {
  recruitingPositionLabel,
  recruitingProgramLabel,
  recruitingStateLabel,
  type RecruitingProgram,
} from "@duna/core/recruiting";
import {
  Avatar,
  Button,
  buttonClassName,
  calendarDay,
  Checkbox,
  Chip,
  ContactActions,
  feetInches,
  Field,
  Icon,
  Notice,
  Segmented,
  Switch,
  Textarea,
  useAction,
} from "@duna/ui/tideline";
import { useState } from "react";
import {
  markPlayerAction,
  playerContactAction,
  setListPlayerAction,
} from "@/app/(next)/(hq)/recruiting/actions";
import { reportFailure, unwrap } from "../people/people-result";
import { PageSection } from "../shell/page-header";
import { MarkMenu } from "./mark-menu";
import { eventDay, plural, watchTone, watchWords } from "./recruiting-model";

/** One player, as a confirmed college sees them. */
export function CollegePlayer({
  player,
  timeZone,
}: {
  readonly player: RecruitingPlayerDetail;
  readonly timeZone: string;
}) {
  const first = player.person.displayName.split(" ")[0]!;
  const facts = [
    ["Height", player.heightMm && feetInches(player.heightMm)],
    [
      "Standing reach",
      player.standingReachMm && feetInches(player.standingReachMm),
    ],
    ["Attack touch", player.attackTouchMm && feetInches(player.attackTouchMm)],
    ["Block touch", player.blockTouchMm && feetInches(player.blockTouchMm)],
    ["GPA", player.gpa?.toFixed(1)],
    ["Duna Rating", player.duna?.rating?.toFixed(2)],
  ].filter((row): row is [string, string] => Boolean(row[1]));
  return (
    <div className="recruit-player">
      <div className="recruit-player__main">
        <section aria-label="At a glance" className="recruit-card recruit-hero">
          <Avatar
            decorative
            name={player.person.displayName}
            size="lg"
            src={player.person.avatarUrl}
          />
          <div className="recruit-hero__text">
            <p className="recruit-hero__line">
              {player.positions.map(recruitingPositionLabel).join(", ") ||
                "Position not given"}
            </p>
            <p className="recruit-soft">
              {[
                [player.clubName, player.teamName].filter(Boolean).join(" "),
                player.highSchool,
                player.state && recruitingStateLabel(player.state),
              ]
                .filter(Boolean)
                .join(" · ")}
            </p>
            <div className="recruit-hero__chips">
              {player.programs.map((program) => (
                <Chip key={program} kind="taxonomy">
                  {recruitingProgramLabel(program)}
                </Chip>
              ))}
              {player.interestedInYou ? (
                <Chip tone="positive">Interested in you</Chip>
              ) : null}
              {player.commitment ? (
                <Chip tone="attention">{`${player.commitment.status === "signed" ? "Signed with" : "Committed to"} ${player.commitment.collegeName}`}</Chip>
              ) : null}
            </div>
          </div>
        </section>
        {facts.length ? (
          <dl className="recruit-facts">
            {facts.map(([label, value]) => (
              <div key={label}>
                <dt>{label}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
        ) : null}
        <PageSection id="recruit-film" title="Film">
          {player.films.length ? (
            <ul className="recruit-films">
              {player.films.map((film) => (
                <li key={film.url}>
                  <a href={film.url} rel="noreferrer" target="_blank">
                    <span aria-hidden="true" className="recruit-films__play">
                      <Icon name="media-play" />
                    </span>
                    <span>
                      <span className="recruit-films__title">{film.title}</span>
                      <span className="recruit-soft">
                        {new URL(film.url).hostname.replace(/^www\./, "")}
                      </span>
                    </span>
                  </a>
                </li>
              ))}
            </ul>
          ) : (
            <p className="recruit-soft">{`${first} has not added film yet.`}</p>
          )}
        </PageSection>
        {player.about || player.academicInterests ? (
          <PageSection id="recruit-about" title={`About ${first}`}>
            {player.about ? (
              <p className="recruit-body">{player.about}</p>
            ) : null}
            {player.academicInterests ? (
              <p className="recruit-soft">{`Wants to study: ${player.academicInterests}`}</p>
            ) : null}
          </PageSection>
        ) : null}
        <PageSection flush id="recruit-events" title="Tournaments ahead">
          {player.tournaments.length ? (
            <ul className="recruit-lines">
              {player.tournaments.map((event) => (
                <li key={event.sessionId}>
                  <span className="recruit-lines__day">
                    {eventDay(event.startsAt, timeZone)}
                  </span>
                  <span className="recruit-lines__text">
                    <span>{event.title}</span>
                    <span className="recruit-soft">
                      {[event.division, event.place]
                        .filter(Boolean)
                        .join(" · ")}
                    </span>
                  </span>
                  <Chip tone={watchTone[event.watch]}>
                    {watchWords[event.watch]}
                  </Chip>
                </li>
              ))}
            </ul>
          ) : (
            <p className="recruit-soft recruit-pad">
              Nothing on Duna yet, or the family keeps the schedule private.
            </p>
          )}
        </PageSection>
        {player.teams.length ? (
          <PageSection flush id="recruit-teams" title="Teams">
            <ul className="recruit-lines">
              {player.teams.map((team) => (
                <li key={`${team.name}-${team.from}`}>
                  <span className="recruit-lines__day">
                    {`${team.from.slice(0, 4)} to ${team.to ? team.to.slice(0, 4) : "now"}`}
                  </span>
                  <span className="recruit-lines__text">
                    <span>{`${team.club} ${team.name}`}</span>
                    {team.jerseyNumber === undefined ? null : (
                      <span className="recruit-soft">{`Number ${team.jerseyNumber}`}</span>
                    )}
                  </span>
                </li>
              ))}
            </ul>
          </PageSection>
        ) : null}
      </div>
      <aside className="recruit-player__side">
        <MarkCard key={player.favorite?.interest ?? "none"} player={player} />
        <ContactCard first={first} player={player} />
        <RulesCard player={player} />
      </aside>
    </div>
  );
}

function MarkCard({ player }: { readonly player: RecruitingPlayerDetail }) {
  const [note, setNote] = useState(player.note ?? "");
  const [shared, setShared] = useState(player.favorite?.shared ?? true);
  const [on, setOn] = useState(new Set(player.listIds));
  const report = reportFailure("hq.recruiting.mark_failed");
  const save = useAction(
    async (
      { idempotencyKey }: { idempotencyKey: string },
      next: { shared: boolean; note: string },
    ) =>
      unwrap(
        await markPlayerAction({
          personId: player.person.personId,
          interest: player.favorite?.interest ?? "watching",
          ...next,
          idempotencyKey,
        }),
      ),
    {
      messages: { success: "Saved", error: "Could not save that." },
      report,
    },
  );
  const list = useAction(
    async (
      { idempotencyKey }: { idempotencyKey: string },
      listId: string,
      add: boolean,
    ) =>
      unwrap(
        await setListPlayerAction({
          listId,
          personId: player.person.personId,
          on: add,
          idempotencyKey,
        }),
      ),
    {
      optimistic: {
        apply: (listId, add) => {
          const before = on;
          const next = new Set(before);
          if (add) next.add(listId);
          else next.delete(listId);
          setOn(next);
          return () => setOn(before);
        },
      },
      messages: { error: "Could not change the list." },
      report,
    },
  );
  return (
    <section aria-label="Your notes" className="recruit-card">
      <div className="recruit-card__head">
        <h2>Your staff&apos;s view</h2>
        <MarkMenu player={player} />
      </div>
      {player.lists.length ? (
        <div className="recruit-checks">
          {player.lists.map((item) => (
            <Checkbox
              checked={on.has(item.id)}
              key={item.id}
              label={item.name}
              onCheckedChange={(checked) =>
                void list.run(item.id, checked === true)
              }
            />
          ))}
        </div>
      ) : null}
      <form
        className="recruit-form"
        onSubmit={(event) => {
          event.preventDefault();
          void save.run({ shared, note: note.trim() });
        }}
      >
        <Field
          confirm={false}
          hint="Only your staff reads this."
          label="Notes"
          optional
        >
          <Textarea
            maxLength={2000}
            onValueChange={setNote}
            rows={3}
            value={note}
          />
        </Field>
        <Switch
          checked={shared}
          description="They see it once the rules let you write to them. Until then it only adds to a count."
          label="Let the player know you are interested"
          onCheckedChange={setShared}
        />
        <Button
          done={save.buttonProps.done}
          loading={save.buttonProps.loading}
          size="sm"
          type="submit"
          variant="secondary"
        >
          Save
        </Button>
      </form>
    </section>
  );
}

function ContactCard({
  player,
  first,
}: {
  readonly player: RecruitingPlayerDetail;
  readonly first: string;
}) {
  const [contact, setContact] = useState<RecruitingContact>();
  const look = useAction(
    async ({ idempotencyKey }: { idempotencyKey: string }) =>
      unwrap(
        await playerContactAction({
          personId: player.person.personId,
          idempotencyKey,
        }),
      ),
    {
      messages: { error: "Could not get the contact." },
      report: reportFailure("hq.recruiting.contact_lookup_failed"),
      onSuccess: setContact,
    },
  );
  const { route, clubName } = player.contact;
  // When every program that wants them has to wait for the club too.
  const club = player.rules.map((item) =>
    item.actions.find((action) => action.action === "club"),
  );
  const clubOpens = club.every((item) => item?.state === "closed")
    ? club.flatMap((item) => item?.opensOn ?? []).sort()[0]
    : undefined;
  return (
    <section aria-label="Contact" className="recruit-card">
      <h2>Get in touch</h2>
      {contact ? (
        <div aria-live="polite" className="recruit-reach">
          <p className="recruit-contact__name">
            {[contact.name, contact.title].filter(Boolean).join(", ")}
          </p>
          {contact.clubName ? (
            <p className="recruit-soft">{contact.clubName}</p>
          ) : null}
          <div className="recruit-reach__actions">
            <a
              className={buttonClassName({ variant: "primary", size: "sm" })}
              href={`mailto:${contact.email}`}
            >
              <Icon name="mail" size="sm" />
              {contact.email}
            </a>
            {contact.phone ? (
              <a
                className={buttonClassName({
                  variant: "secondary",
                  size: "sm",
                })}
                href={`tel:${contact.phone}`}
              >
                {contact.phone}
              </a>
            ) : null}
          </div>
        </div>
      ) : route === "none" ? (
        <p className="recruit-soft">
          {`${clubName ?? "Their club"} has not named a recruiting contact on Duna yet.`}
        </p>
      ) : (
        <>
          <p className="recruit-soft">
            {route === "family"
              ? `${first}'s family asked colleges to write to them directly. Your division may message this class now.`
              : clubOpens
                ? `You may talk to ${clubName ?? "the club"} about recruiting ${first} from ${calendarDay(clubOpens)}. Until then keep it to schedules and film, and ask compliance first.`
                : `Your rules let you talk to ${clubName ?? "the club"} about ${first} now.`}
          </p>
          <Button
            loading={look.buttonProps.loading}
            onClick={look.buttonProps.onClick}
            onKeyDown={look.buttonProps.onKeyDown}
            size="sm"
          >
            {route === "family"
              ? "Show the family's email"
              : "Show the club contact"}
          </Button>
          <p className="recruit-fine">
            Duna keeps a record of each time a contact is shown.
          </p>
        </>
      )}
    </section>
  );
}

function RulesCard({ player }: { readonly player: RecruitingPlayerDetail }) {
  const [program, setProgram] = useState<RecruitingProgram | undefined>(
    player.rules[0]?.program,
  );
  const rules = player.rules.find((item) => item.program === program);
  const opens = rules?.actions.find(
    (item) => item.action === "messages",
  )?.opensOn;
  return (
    <section aria-label="Rules today" className="recruit-card">
      <h2>What you may do today</h2>
      {player.rules.length > 1 ? (
        <Segmented
          aria-label="Program"
          block
          onValueChange={(value) => setProgram(value as RecruitingProgram)}
          options={player.rules.map((item) => ({
            value: item.program,
            label: recruitingProgramLabel(item.program).replace(
              " volleyball",
              "",
            ),
          }))}
          value={program}
        />
      ) : null}
      {rules ? (
        <>
          <p className="recruit-soft">
            {[
              rules.label,
              player.gradYear && `class of ${player.gradYear}`,
              player.schoolYear,
            ]
              .filter(Boolean)
              .join(", ")}
          </p>
          {opens ? (
            <Notice title={`You may write from ${calendarDay(opens)}`} />
          ) : null}
          <ContactActions actions={rules.actions} compact />
          <p className="recruit-fine">
            A planning guide. Your compliance office decides.
          </p>
        </>
      ) : (
        <p className="recruit-soft">
          None of your programs matches what this player plays.
        </p>
      )}
    </section>
  );
}
