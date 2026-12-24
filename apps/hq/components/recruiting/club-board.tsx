"use client";

import type { RecruitingClubBoard, RecruitingClubPlayer } from "@duna/api";
import { hqHref } from "@duna/core/hq-routes";
import { formatPhone } from "@duna/core/phone";
import {
  collegeInterestSeenLabel,
  interestRank,
  playerCollegeStageLabel,
  recruitingPositionLabel,
} from "@duna/core/recruiting";
import {
  Avatar,
  Button,
  buttonClassName,
  calendarDay,
  Chip,
  CollegeMark,
  type DataColumn,
  DataTable,
  Dialog,
  DialogActions,
  DialogContent,
  EmptyResults,
  EmptyState,
  Field,
  FilterBar,
  Icon,
  Input,
  Notice,
  PhoneInput,
  StatTile,
  useAction,
} from "@duna/ui/tideline";
import Link from "next/link";
import { useState } from "react";
import { saveRecruitingContactAction } from "@/app/(next)/(hq)/recruiting/actions";
import { reportFailure, unwrap } from "../people/people-result";
import { plural } from "./recruiting-model";

const statusWords = {
  none: "No page yet",
  draft: "Not up yet",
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

const columns: DataColumn<RecruitingClubPlayer>[] = [
  {
    id: "player",
    header: "Player",
    sortValue: (player) => player.person.displayName,
    cell: (player) => (
      <span className="recruit-who">
        <Avatar
          decorative
          name={player.person.displayName}
          src={player.person.avatarUrl}
        />
        <span className="recruit-who__text">
          <Link
            className="recruit-who__name"
            href={hqHref("member", { personId: player.person.personId })}
          >
            {player.person.displayName}
          </Link>
          <span className="recruit-soft recruit-who__phone">
            {[
              player.gradYear,
              player.positions.map(recruitingPositionLabel).join(", "),
              player.teamName,
            ]
              .filter(Boolean)
              .join(" · ")}
          </span>
          <span className="recruit-soft recruit-who__phone">
            {player.interest?.total
              ? `${plural(player.interest.total, "college")} interested`
              : interestWords(player)}
          </span>
          <span className="recruit-soft recruit-who__wide">
            {[
              player.positions.map(recruitingPositionLabel).join(", "),
              player.teamName,
            ]
              .filter(Boolean)
              .join(" · ") || "No team yet"}
          </span>
        </span>
      </span>
    ),
  },
  {
    id: "class",
    header: "Class",
    sortValue: (player) => player.gradYear ?? 9999,
    hideOnPhone: true,
    cell: (player) =>
      player.gradYear ? (
        <b className="recruit-figure">{player.gradYear}</b>
      ) : (
        <span className="recruit-soft">Not given</span>
      ),
  },
  {
    id: "schools",
    header: "Top schools",
    hideOnPhone: true,
    cell: (player) =>
      !player.sharesWithClub ? (
        <span className="recruit-soft">Kept private</span>
      ) : player.topColleges.length ? (
        <ol className="recruit-schools">
          {player.topColleges.map((college) => (
            <li key={college.id}>
              <CollegeMark id={college.id} name={college.name} size="xs" />
              <span>{college.name}</span>
              <span className="recruit-soft">
                {playerCollegeStageLabel(college.stage)}
              </span>
            </li>
          ))}
        </ol>
      ) : (
        <span className="recruit-soft">None on their list yet</span>
      ),
  },
  {
    id: "interest",
    header: "College interest",
    sortValue: (player) => player.interest?.total ?? 0,
    hideOnPhone: true,
    cell: (player) => {
      const top = strongest(player);
      return (
        <span className="recruit-who__text">
          <span className="recruit-interest">
            {player.interest ? (
              <b className="recruit-figure">
                {plural(player.interest.total, "college")}
              </b>
            ) : null}
            {top ? (
              <Chip tone={top === "offer" ? "positive" : "neutral"}>
                {collegeInterestSeenLabel(top)}
              </Chip>
            ) : null}
          </span>
          <span className="recruit-soft">{interestWords(player)}</span>
        </span>
      );
    },
  },
  {
    id: "family",
    header: "Family contact",
    hideOnPhone: true,
    cell: (player) =>
      player.contacts.length ? (
        <ul className="recruit-family">
          {player.contacts.map((contact) => (
            <li key={contact.whose}>
              <span className="recruit-family__name">
                {contact.name}
                <span className="recruit-soft">
                  {contact.whose === "parent" ? "Parent" : "Player"}
                </span>
              </span>
              {contact.email ? (
                <a
                  aria-label={`Email ${contact.name}`}
                  className={buttonClassName({ variant: "ghost", size: "sm" })}
                  href={`mailto:${contact.email}`}
                  title={contact.email}
                >
                  <Icon name="mail" size="sm" />
                </a>
              ) : null}
              {contact.phone ? (
                <a
                  aria-label={`Call ${contact.name}`}
                  className={buttonClassName({ variant: "ghost", size: "sm" })}
                  href={`tel:${contact.phone}`}
                  title={formatPhone(contact.phone)}
                >
                  <Icon name="phone-bubble" size="sm" />
                </a>
              ) : null}
            </li>
          ))}
        </ul>
      ) : (
        <span className="recruit-soft">Not shared</span>
      ),
  },
  {
    id: "page",
    header: "Page",
    cell: (player) =>
      player.commitment ? (
        <span className="recruit-stack">
          <Chip tone="positive">
            {player.commitment.status === "signed" ? "Signed" : "Committed"}
          </Chip>
          <span className="recruit-soft">{player.commitment.collegeName}</span>
        </span>
      ) : (
        <Chip tone={player.status === "live" ? "positive" : "neutral"}>
          {statusWords[player.status]}
        </Chip>
      ),
  },
];

/** A club's players and who is looking at them. */
export function ClubBoard({ board }: { readonly board: RecruitingClubBoard }) {
  const [year, setYear] = useState<number>();
  const [onlyInterest, setOnlyInterest] = useState(false);
  const [text, setText] = useState("");
  const years = [
    ...new Set(board.players.flatMap((player) => player.gradYear ?? [])),
  ].sort();
  const players = board.players.filter(
    (player) =>
      (!year || player.gradYear === year) &&
      `${player.person.displayName} ${player.teamName ?? ""}`
        .toLowerCase()
        .includes(text.trim().toLowerCase()) &&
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
      <section aria-label="Players" className="recruit-find">
        <FilterBar
          filters={[
            {
              kind: "select",
              id: "class",
              label: "Class",
              anyLabel: "Every class",
              options: years.map((item) => ({
                value: String(item),
                label: `Class of ${item}`,
              })),
              value: year ? String(year) : null,
              onValueChange: (value) =>
                setYear(value ? Number(value) : undefined),
            },
            {
              kind: "toggle",
              id: "interest",
              label: "With college interest",
              value: onlyInterest,
              onValueChange: setOnlyInterest,
            },
          ]}
          label="Find players"
          result={plural(players.length, "player")}
          search={{
            label: "Search players and teams",
            placeholder: "Player or team",
            value: text,
            onValueChange: setText,
          }}
        />
        {players.length ? (
          <DataTable
            className="recruit-table"
            columns={columns}
            label="Players"
            rowId={(player) => player.person.personId}
            rows={players}
          />
        ) : (
          <EmptyResults
            clearLabel="Show everyone"
            onClear={() => {
              setYear(undefined);
              setOnlyInterest(false);
              setText("");
            }}
          />
        )}
      </section>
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
            <span className="recruit-soft">
              Colleges contact this person about your players
            </span>
            <span className="recruit-contact__name">
              {[contact.name, contact.title].filter(Boolean).join(", ")}
            </span>
            <span className="recruit-soft">
              {[contact.email, contact.phone && formatPhone(contact.phone)]
                .filter(Boolean)
                .join(" · ")}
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
