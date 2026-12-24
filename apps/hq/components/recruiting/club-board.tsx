"use client";

import type { RecruitingClubBoard, RecruitingClubPlayer } from "@duna/api";
import { hqHref } from "@duna/core/hq-routes";
import {
  collegeInterestLabel,
  interestRank,
  playerCollegeStageLabel,
  recruitingPositionLabel,
} from "@duna/core/recruiting";
import {
  Avatar,
  Button,
  calendarDay,
  Chip,
  Dialog,
  DialogActions,
  DialogContent,
  EmptyResults,
  EmptyState,
  Field,
  FilterChip,
  Input,
  Notice,
  PhoneInput,
  RowList,
  StatTile,
  useAction,
} from "@duna/ui/tideline";
import Link from "next/link";
import { useState } from "react";
import { saveRecruitingContactAction } from "@/app/(next)/(hq)/recruiting/actions";
import { reportFailure, unwrap } from "../people/people-result";
import { PageSection } from "../shell/page-header";
import { plural } from "./recruiting-model";

const statusWords = {
  none: "No recruiting page yet",
  draft: "Page not up yet",
  live: "Page is up",
  paused: "Page is paused",
} as const;

/** The strongest mark a named college made. */
function strongest(player: RecruitingClubPlayer) {
  return [...(player.interest?.named ?? [])].sort(
    (a, b) => interestRank(b.interest) - interestRank(a.interest),
  )[0]?.interest;
}

function interestWords(player: RecruitingClubPlayer): string {
  const interest = player.interest;
  if (!player.sharesWithClub) return "The family keeps this private";
  if (!interest) return "Starts once their page is up";
  if (interest.total === 0) return "No college interest yet";
  const names = interest.named.map((item) => item.college.name);
  if (!names.length) {
    return interest.nextNamedOn
      ? `Names from ${calendarDay(interest.nextNamedOn)}`
      : "Names follow when the rules allow";
  }
  return [
    names.slice(0, 2).join(", "),
    interest.total > Math.min(2, names.length)
      ? `and ${interest.total - Math.min(2, names.length)} more`
      : "",
  ]
    .filter(Boolean)
    .join(" ");
}

function PlayerRow({ player }: { readonly player: RecruitingClubPlayer }) {
  const top = strongest(player);
  return (
    <li className="recruit-row">
      <Avatar
        decorative
        name={player.person.displayName}
        src={player.person.avatarUrl}
      />
      <div className="recruit-row__who">
        <Link
          className="recruit-row__name"
          href={hqHref("member", { personId: player.person.personId })}
        >
          {player.person.displayName}
        </Link>
        <span className="recruit-row__meta">
          {[
            player.gradYear
              ? `Class of ${player.gradYear}`
              : "No graduation year",
            player.positions.map(recruitingPositionLabel).join(", "),
            player.teamName,
          ]
            .filter(Boolean)
            .join(" · ")}
        </span>
      </div>
      <div className="recruit-row__cell">
        <span className="recruit-row__label">Top schools</span>
        {!player.sharesWithClub ? (
          <span className="recruit-row__soft">Kept private</span>
        ) : player.topColleges.length ? (
          <ol className="recruit-row__schools">
            {player.topColleges.map((college) => (
              <li key={college.id}>
                <span>{college.name}</span>
                <span className="recruit-row__soft">
                  {[college.label, playerCollegeStageLabel(college.stage)]
                    .filter(Boolean)
                    .join(", ")}
                </span>
              </li>
            ))}
          </ol>
        ) : (
          <span className="recruit-row__soft">None on their list yet</span>
        )}
      </div>
      <div className="recruit-row__cell">
        <span className="recruit-row__label">College interest</span>
        <span className="recruit-row__strong">
          {player.interest
            ? plural(player.interest.total, "college")
            : player.sharesWithClub
              ? "None yet"
              : "Private"}
          {top ? (
            <Chip tone={top === "offer" ? "positive" : "neutral"}>
              {collegeInterestLabel(top)}
            </Chip>
          ) : null}
        </span>
        <span className="recruit-row__soft">{interestWords(player)}</span>
      </div>
      <div className="recruit-row__end">
        {player.commitment ? (
          <Chip tone="positive">
            {`${player.commitment.status === "signed" ? "Signed" : "Committed"}: ${player.commitment.collegeName}`}
          </Chip>
        ) : (
          <Chip tone={player.status === "live" ? "positive" : "neutral"}>
            {statusWords[player.status]}
          </Chip>
        )}
      </div>
    </li>
  );
}

/** A club's players and who is looking at them. */
export function ClubBoard({ board }: { readonly board: RecruitingClubBoard }) {
  const [year, setYear] = useState<number>();
  const [onlyInterest, setOnlyInterest] = useState(false);
  const years = [
    ...new Set(board.players.flatMap((player) => player.gradYear ?? [])),
  ].sort();
  const players = board.players.filter(
    (player) =>
      (!year || player.gradYear === year) &&
      (!onlyInterest || (player.interest?.total ?? 0) > 0),
  );
  if (!board.players.length) {
    return (
      <EmptyState
        actions={
          <Button href={hqHref("people")} variant="secondary">
            Go to People
          </Button>
        }
        description="Players show here once they are on a team with a graduation year, or once they start a recruiting page in their Duna account."
        icon="podium"
        title="No players to recruit yet"
      />
    );
  }
  return (
    <>
      <div className="recruit-stats">
        <StatTile
          label="Pages colleges can see"
          note={`of ${plural(board.players.length, "player")}`}
          value={board.summary.live}
        />
        <StatTile
          label="Players with interest"
          note="A college marked them"
          value={board.summary.withInterest}
        />
        <StatTile
          label="Colleges looking"
          note="Counted once per school"
          value={board.summary.colleges}
        />
        <StatTile
          label="Committed"
          note="Committed or signed"
          value={board.summary.committed}
        />
      </div>
      <ContactCard board={board} />
      <PageSection
        aside={
          <span className="recruit-soft">
            {plural(players.length, "player")}
          </span>
        }
        flush
        id="recruit-players"
        title="Players"
      >
        <div aria-label="Filters" className="recruit-chips" role="group">
          {years.map((item) => (
            <FilterChip
              key={item}
              onPressedChange={(pressed) => setYear(pressed ? item : undefined)}
              pressed={year === item}
            >
              {`Class of ${item}`}
            </FilterChip>
          ))}
          <FilterChip onPressedChange={setOnlyInterest} pressed={onlyInterest}>
            With college interest
          </FilterChip>
        </div>
        {players.length ? (
          <RowList className="recruit-rows" label="Players">
            {players.map((player) => (
              <PlayerRow key={player.person.personId} player={player} />
            ))}
          </RowList>
        ) : (
          <EmptyResults
            clearLabel="Show everyone"
            onClear={() => {
              setYear(undefined);
              setOnlyInterest(false);
            }}
          />
        )}
      </PageSection>
      <p className="recruit-fine">
        The rules decide when a college may write to a player. Until that day
        Duna shows you how many are looking, not who they are.
      </p>
    </>
  );
}

function ContactCard({ board }: { readonly board: RecruitingClubBoard }) {
  const [open, setOpen] = useState(false);
  const contact = board.contact;
  const [name, setName] = useState(contact?.name ?? "");
  const [title, setTitle] = useState(contact?.title ?? "");
  const [email, setEmail] = useState(contact?.email ?? "");
  const [phone, setPhone] = useState(contact?.phone ?? "");
  const save = useAction(
    async ({ idempotencyKey }: { idempotencyKey: string }) =>
      unwrap(
        await saveRecruitingContactAction({
          name,
          title,
          email,
          phone,
          idempotencyKey,
        }),
      ),
    {
      messages: {
        success: "Saved. Colleges will ask for this person.",
        error: "Could not save the contact.",
      },
      report: reportFailure("hq.recruiting.contact_failed"),
      onSuccess: () => setOpen(false),
    },
  );
  const change = board.canEdit ? (
    <Button
      onClick={() => setOpen(true)}
      size="sm"
      variant={contact ? "secondary" : "primary"}
    >
      {contact ? "Change" : "Add a contact"}
    </Button>
  ) : null;
  return (
    <>
      {contact ? (
        <section aria-label="Who colleges contact" className="recruit-contact">
          <Avatar decorative name={contact.name} />
          <div className="recruit-contact__text">
            <span className="recruit-row__label">
              Colleges contact this person about your players
            </span>
            <span className="recruit-contact__name">
              {[contact.name, contact.title].filter(Boolean).join(", ")}
            </span>
            <span className="recruit-soft">
              {[contact.email, contact.phone].filter(Boolean).join(" · ")}
            </span>
          </div>
          {change}
        </section>
      ) : (
        <Notice
          action={change}
          title="Say who colleges should contact"
          tone="attention"
        >
          Colleges often start with the club. Give them one person to ask for.
        </Notice>
      )}
      <Dialog onOpenChange={setOpen} open={open}>
        <DialogContent
          description="Confirmed colleges see this when they look up one of your players."
          title="Who colleges contact"
        >
          <form
            className="recruit-form"
            onSubmit={(event) => {
              event.preventDefault();
              void save.run();
            }}
          >
            <Field label="Name">
              <Input
                autoComplete="name"
                maxLength={120}
                name="name"
                onValueChange={setName}
                required
                value={name}
              />
            </Field>
            <Field
              hint="Like Recruiting director or 17s head coach"
              label="Role"
              optional
            >
              <Input
                autoComplete="organization-title"
                maxLength={80}
                name="title"
                onValueChange={setTitle}
                value={title}
              />
            </Field>
            <Field label="Email">
              <Input
                autoComplete="email"
                maxLength={254}
                name="email"
                onValueChange={setEmail}
                required
                type="email"
                value={email}
              />
            </Field>
            <Field label="Phone" optional>
              <PhoneInput
                autoComplete="tel"
                name="phone"
                onValueChange={setPhone}
                value={phone}
              />
            </Field>
            <DialogActions>
              <Button
                onClick={() => setOpen(false)}
                type="button"
                variant="ghost"
              >
                Cancel
              </Button>
              <Button
                done={save.buttonProps.done}
                loading={save.buttonProps.loading}
                type="submit"
              >
                Save contact
              </Button>
            </DialogActions>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
