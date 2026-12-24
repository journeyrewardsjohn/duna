"use client";

import { hqHref } from "@duna/core/hq-routes";
import { Icon } from "@duna/ui/icons";
import {
  Avatar,
  Button,
  Chip,
  DatePicker,
  Dialog,
  DialogActions,
  DialogClose,
  DialogContent,
  EmptyState,
  EmptyResults,
  Field,
  Input,
  Menu,
  MenuContent,
  MenuItem,
  MenuTrigger,
  RadioGroup,
  RadioOption,
  SearchField,
  Select,
  Switch,
  Textarea,
  useAction,
  useAsyncSearch,
  useConfirm,
} from "@duna/ui/tideline";
import { minuteOfDayFromTime, wallTimeToInstant } from "@duna/scheduling";
import Link from "next/link";
import { type ReactNode, useMemo, useState } from "react";
import {
  addAttendeeAction,
  cancelTryoutAction,
  type ClubPersonMatch,
  createTryoutAction,
  markAttendanceAction,
  removeAttendeeAction,
  scoreAttendeeAction,
  searchClubPeopleAction,
  updateTryoutAction,
} from "@/app/(next)/(hq)/training/teams-actions";
import { unwrap } from "../money/money-action-result";
import { reportFailure } from "../team/team-report";
import {
  type Attendance,
  type Attendee,
  attendanceLabels,
  scoreOptions,
  sourceLabels,
  type Tryout,
  tryoutWhen,
  zoneName,
} from "./teams-model";
import {
  attendeeTermsWords,
  cancelWords,
  readTerms,
  type TermsForm,
  termsForm,
  termsLine,
  type TryoutChoices,
  wallParts,
} from "./tryout-model";
import { TryoutTermsFields } from "./tryout-terms";

const report = reportFailure("hq.training_teams.tryout_failed");

function tryoutHref(programId: string, tryoutId: string) {
  return `${hqHref("trainingProgramTryouts", { programId })}?tryout=${tryoutId}`;
}

/* ------------------------------------------------------------- the board */

/**
 * A program's tryouts (TEAMS-HQ): each dated session with its sign-ups,
 * and for the chosen one the list with attendance, coach score and a
 * private note. Scores and notes are staff-only: nothing here is shown to
 * a player or a guardian.
 */
export function TryoutsBoard({
  programId,
  programTitle,
  timezone,
  tryouts: initial,
  selectedId,
  attendees,
  attendeesState,
  choices,
}: {
  readonly programId: string;
  readonly programTitle: string;
  readonly timezone: string;
  readonly tryouts: readonly Tryout[];
  readonly selectedId?: string;
  /** The chosen tryout's list. */
  readonly attendees?: readonly Attendee[];
  /** Instead of the list: the block that says why it is missing. */
  readonly attendeesState?: ReactNode;
  /** The club's waivers, programs and currency, for a tryout's terms. */
  readonly choices: TryoutChoices;
}) {
  const [tryouts, setTryouts] = useState<readonly Tryout[]>(initial);
  const [editing, setEditing] = useState<Tryout | "new" | undefined>();
  const [cancelling, setCancelling] = useState<Tryout | undefined>();
  const selected =
    tryouts.find((tryout) => tryout.id === selectedId) ?? undefined;
  const upsert = (tryout: Tryout) =>
    setTryouts((list) =>
      list.some((item) => item.id === tryout.id)
        ? list.map((item) => (item.id === tryout.id ? tryout : item))
        : [...list, tryout].sort((a, b) =>
            a.startsAt.localeCompare(b.startsAt),
          ),
    );
  const signup = useAction<[Tryout], Tryout>(
    async (_context, tryout) =>
      unwrap(
        await updateTryoutAction({
          tryoutId: tryout.id,
          signupOpen: !tryout.signupOpen,
        }),
      ),
    {
      messages: {
        success: (tryout) =>
          tryout.signupOpen ? "Sign-up is open" : "Sign-up is closed",
        error: "Could not change sign-up.",
      },
      onSuccess: upsert,
      report,
    },
  );

  return (
    <div className="tt-tryouts">
      <section aria-labelledby="tryouts-title" className="hqs-section">
        <header className="tt-section-head">
          <h2 className="tr-h2" id="tryouts-title">
            Tryouts
          </h2>
          <Button onClick={() => setEditing("new")} size="sm" variant="primary">
            <Icon name="plus" />
            New tryout
          </Button>
        </header>
        {tryouts.length === 0 ? (
          <EmptyState
            description={`Add a dated session for ${programTitle}. Players sign up from the Duna app, a guardian signs up a junior, and you can add anyone in the club by hand.`}
            icon="whistle"
            title="No tryouts yet"
          />
        ) : (
          <ul aria-label="Tryouts" className="tr-rows tt-tryout-list">
            {tryouts.map((tryout) => {
              const current = tryout.id === selected?.id;
              return (
                <li
                  className="tr-row tt-tryout"
                  data-current={current || undefined}
                  key={tryout.id}
                >
                  <div className="tr-row__main">
                    <Link
                      aria-current={current ? "true" : undefined}
                      className="tr-row__name"
                      href={tryoutHref(programId, tryout.id)}
                      scroll={false}
                    >
                      {tryout.title}
                    </Link>
                    <span className="tr-row__line tt-num-line">
                      {tryoutWhen(tryout)}
                    </span>
                    <span className="tr-quiet">
                      {[tryout.venueName, tryout.placeNote]
                        .filter(Boolean)
                        .join(" · ") || "No place set"}
                    </span>
                    {termsLine(tryout) ? (
                      <span className="tr-quiet tt-num-line">
                        {termsLine(tryout)}
                      </span>
                    ) : null}
                    {tryout.status === "cancelled" &&
                    tryout.cancellationReason ? (
                      <span className="tr-quiet">{`Cancelled: ${tryout.cancellationReason}`}</span>
                    ) : null}
                  </div>
                  <div className="tt-tryout__side">
                    <span className="tt-counts">
                      <span className="tr-num">
                        {tryout.capacity
                          ? `${tryout.counts.signedUp} of ${tryout.capacity}`
                          : tryout.counts.signedUp}
                      </span>{" "}
                      signed up ·{" "}
                      {tryout.counts.paying > 0 ? (
                        <>
                          <span className="tr-num">{tryout.counts.paying}</span>{" "}
                          paying ·{" "}
                        </>
                      ) : null}
                      <span className="tr-num">{tryout.counts.attended}</span>{" "}
                      came
                    </span>
                    {tryout.status === "cancelled" ? (
                      <Chip tone="neutral">Cancelled</Chip>
                    ) : tryout.signupOpen ? (
                      <Chip tone="positive">Sign-up open</Chip>
                    ) : (
                      <Chip tone="neutral">Sign-up closed</Chip>
                    )}
                    {tryout.status === "scheduled" ? (
                      <Menu
                        onAction={(value) => {
                          if (value === "edit") setEditing(tryout);
                          if (value === "signup") void signup.run(tryout);
                          if (value === "cancel") setCancelling(tryout);
                        }}
                      >
                        <MenuTrigger
                          aria-label={`More for ${tryout.title}`}
                          iconOnly
                          size="sm"
                          variant="ghost"
                        >
                          <Icon name="more" />
                        </MenuTrigger>
                        <MenuContent>
                          <MenuItem value="edit">Edit</MenuItem>
                          <MenuItem value="signup">
                            {tryout.signupOpen
                              ? "Close sign-up"
                              : "Open sign-up"}
                          </MenuItem>
                          <MenuItem value="cancel">Cancel tryout…</MenuItem>
                        </MenuContent>
                      </Menu>
                    ) : null}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {selected ? (
        attendees ? (
          <AttendeeList
            attendees={attendees}
            key={selected.id}
            tryout={selected}
          />
        ) : (
          <section className="hqs-section">{attendeesState}</section>
        )
      ) : null}

      <TryoutForm
        choices={choices}
        onClose={() => setEditing(undefined)}
        onSaved={upsert}
        programId={programId}
        programTitle={programTitle}
        timezone={timezone}
        tryout={editing}
      />
      <CancelTryout
        onClose={() => setCancelling(undefined)}
        onCancelled={upsert}
        tryout={cancelling}
      />
    </div>
  );
}

/* ------------------------------------------------------- create and edit */

function TryoutForm({
  tryout,
  choices,
  programId,
  programTitle,
  timezone,
  onSaved,
  onClose,
}: {
  readonly tryout: Tryout | "new" | undefined;
  readonly choices: TryoutChoices;
  readonly programId: string;
  readonly programTitle: string;
  readonly timezone: string;
  readonly onSaved: (tryout: Tryout) => void;
  readonly onClose: () => void;
}) {
  const existing = tryout && tryout !== "new" ? tryout : undefined;
  return (
    <Dialog
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      open={tryout !== undefined}
    >
      {tryout !== undefined ? (
        <DialogContent
          className="tt-tryout-form"
          description={`Times are in the program's time zone (${zoneName(timezone)}).`}
          title={existing ? `Edit ${existing.title}` : "New tryout"}
        >
          <TryoutFields
            choices={choices}
            existing={existing}
            key={existing?.id ?? "new"}
            onClose={onClose}
            onSaved={onSaved}
            programId={programId}
            programTitle={programTitle}
            timezone={existing?.timezone ?? timezone}
          />
        </DialogContent>
      ) : null}
    </Dialog>
  );
}

function TryoutFields({
  existing,
  choices,
  programId,
  programTitle,
  timezone,
  onSaved,
  onClose,
}: {
  readonly existing?: Tryout;
  readonly choices: TryoutChoices;
  readonly programId: string;
  readonly programTitle: string;
  readonly timezone: string;
  readonly onSaved: (tryout: Tryout) => void;
  readonly onClose: () => void;
}) {
  const start = existing ? wallParts(existing.startsAt, timezone) : undefined;
  const end = existing ? wallParts(existing.endsAt, timezone) : undefined;
  const [title, setTitle] = useState(existing?.title ?? "");
  const [date, setDate] = useState<string | null>(start?.date ?? null);
  const [from, setFrom] = useState(start?.time ?? "17:00");
  const [to, setTo] = useState(end?.time ?? "19:00");
  const [placeNote, setPlaceNote] = useState(existing?.placeNote ?? "");
  const [note, setNote] = useState(existing?.note ?? "");
  const [signupOpen, setSignupOpen] = useState(existing?.signupOpen ?? true);
  const [terms, setTerms] = useState<TermsForm>(() => termsForm(existing));
  const [problem, setProblem] = useState<string | undefined>();

  const save = useAction(
    async () => {
      if (!date) throw new Error("Choose the tryout's date.");
      const startsAt = new Date(
        wallTimeToInstant(date, minuteOfDayFromTime(from), timezone),
      ).toISOString();
      const endsAt = new Date(
        wallTimeToInstant(date, minuteOfDayFromTime(to), timezone),
      ).toISOString();
      const read = readTerms(terms);
      if (!read.ok) throw new Error(read.problem);
      const fields = {
        ...read.input,
        startsAt,
        endsAt,
        signupOpen,
        ...(title.trim() ? { title: title.trim() } : {}),
      };
      return unwrap(
        existing
          ? await updateTryoutAction({
              tryoutId: existing.id,
              ...fields,
              placeNote: placeNote.trim() || null,
              note: note.trim() || null,
            })
          : await createTryoutAction({
              programId,
              ...fields,
              ...(placeNote.trim() ? { placeNote: placeNote.trim() } : {}),
              ...(note.trim() ? { note: note.trim() } : {}),
            }),
      );
    },
    {
      messages: {
        success: (tryout) =>
          existing ? `${tryout.title} saved` : `${tryout.title} added`,
        error: existing
          ? "Could not save the tryout."
          : "Could not add the tryout.",
      },
      onSuccess: (tryout) => {
        onSaved(tryout);
        onClose();
      },
      report,
    },
  );

  return (
    <form
      className="tt-form"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        if (!date) return setProblem("Choose the tryout's date.");
        if (to <= from) return setProblem("A tryout ends after it starts.");
        const read = readTerms(terms);
        if (!read.ok) return setProblem(read.problem);
        setProblem(undefined);
        void save.run();
      }}
    >
      <Field
        hint={`Leave empty for "${programTitle} tryout".`}
        label="Name"
        optional
      >
        <Input
          maxLength={120}
          onChange={(event) => setTitle(event.currentTarget.value)}
          placeholder={`${programTitle} tryout`}
          value={title}
        />
      </Field>
      <div className="tt-form__when">
        <Field label="Date">
          <DatePicker onValueChange={setDate} required value={date} />
        </Field>
        <Field label="Starts">
          <Input
            onChange={(event) => setFrom(event.currentTarget.value)}
            required
            type="time"
            value={from}
          />
        </Field>
        <Field label="Ends">
          <Input
            onChange={(event) => setTo(event.currentTarget.value)}
            required
            type="time"
            value={to}
          />
        </Field>
      </div>
      <Field hint="Which courts, where to meet." label="Place" optional>
        <Input
          maxLength={240}
          onChange={(event) => setPlaceNote(event.currentTarget.value)}
          value={placeNote}
        />
      </Field>
      <Field
        hint="Players and guardians see this when they sign up."
        label="Note for players"
        optional
      >
        <Textarea
          maxLength={2000}
          onChange={(event) => setNote(event.currentTarget.value)}
          rows={3}
          value={note}
        />
      </Field>
      <TryoutTermsFields
        choices={choices}
        onChange={(next) => setTerms((current) => ({ ...current, ...next }))}
        programId={programId}
        value={terms}
      />
      <Switch
        checked={signupOpen}
        description="Players can sign up from the Duna app until you close it."
        label="Sign-up open"
        onCheckedChange={setSignupOpen}
      />
      {problem ? (
        <p className="tt-problem" role="alert">
          {problem}
        </p>
      ) : null}
      <DialogActions>
        <DialogClose>Cancel</DialogClose>
        <Button loading={save.pending} type="submit" variant="primary">
          {existing ? "Save tryout" : "Add tryout"}
        </Button>
      </DialogActions>
    </form>
  );
}

/* ---------------------------------------------------------------- cancel */

function CancelTryout({
  tryout,
  onCancelled,
  onClose,
}: {
  readonly tryout: Tryout | undefined;
  readonly onCancelled: (tryout: Tryout) => void;
  readonly onClose: () => void;
}) {
  const [reason, setReason] = useState("");
  const [problem, setProblem] = useState<string | undefined>();
  const cancel = useAction(
    async () => {
      if (!tryout) throw new Error("No tryout chosen.");
      return unwrap(
        await cancelTryoutAction({
          tryoutId: tryout.id,
          reason: reason.trim(),
        }),
      );
    },
    {
      messages: {
        success: (done) => `${done.title} cancelled`,
        error: "Could not cancel the tryout.",
      },
      onSuccess: (done) => {
        onCancelled(done);
        setReason("");
        onClose();
      },
      report,
    },
  );
  return (
    <Dialog
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      open={tryout !== undefined}
    >
      {tryout ? (
        <DialogContent
          description="Sign-up closes. The tryout, its list and your reason are kept."
          title={`Cancel ${tryout.title}?`}
        >
          <form
            className="tt-form"
            noValidate
            onSubmit={(event) => {
              event.preventDefault();
              if (!reason.trim()) return setProblem("Say why it is cancelled.");
              setProblem(undefined);
              void cancel.run();
            }}
          >
            <p className="tt-affected">{cancelWords(tryout)}</p>
            <Field error={problem} label="Reason">
              <Textarea
                maxLength={500}
                onChange={(event) => setReason(event.currentTarget.value)}
                rows={3}
                value={reason}
              />
            </Field>
            <DialogActions>
              <DialogClose>Keep tryout</DialogClose>
              <Button
                data-agent-confirm={`Cancels the tryout ${tryout.title} and closes its sign-up`}
                loading={cancel.pending}
                type="submit"
                variant="danger"
              >
                Cancel tryout
              </Button>
            </DialogActions>
          </form>
        </DialogContent>
      ) : null}
    </Dialog>
  );
}

/* -------------------------------------------------------- the list itself */

function AttendeeList({
  tryout,
  attendees: initial,
}: {
  readonly tryout: Tryout;
  readonly attendees: readonly Attendee[];
}) {
  const [attendees, setAttendees] = useState<readonly Attendee[]>(initial);
  const [query, setQuery] = useState("");
  const [adding, setAdding] = useState(false);
  const [noting, setNoting] = useState<Attendee | undefined>();
  const shown = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return needle
      ? attendees.filter((item) =>
          item.person.displayName.toLowerCase().includes(needle),
        )
      : attendees;
  }, [attendees, query]);
  const counts = useMemo(
    () => ({
      came: attendees.filter((item) => item.attendance === "attended").length,
      absent: attendees.filter((item) => item.attendance === "absent").length,
      unmarked: attendees.filter((item) => item.attendance === "unmarked")
        .length,
    }),
    [attendees],
  );
  const replace = (next: Attendee) =>
    setAttendees((list) =>
      list.some((item) => item.person.personId === next.person.personId)
        ? list.map((item) =>
            item.person.personId === next.person.personId ? next : item,
          )
        : [...list, next],
    );
  const remove = (personId: string) =>
    setAttendees((list) =>
      list.filter((item) => item.person.personId !== personId),
    );
  const cancelled = tryout.status === "cancelled";

  return (
    <section aria-labelledby="attendees-title" className="hqs-section">
      <header className="tt-section-head">
        <div className="tt-section-head__text">
          <h2 className="tr-h2" id="attendees-title">
            {`Sign-ups for ${tryout.title}`}
          </h2>
          <p className="tr-quiet tt-num-line">
            <span className="tr-num">{attendees.length}</span> signed up ·{" "}
            <span className="tr-num">{counts.came}</span> came ·{" "}
            <span className="tr-num">{counts.absent}</span> did not attend ·{" "}
            <span className="tr-num">{counts.unmarked}</span> not marked
          </p>
        </div>
        <Button
          disabled={cancelled}
          onClick={() => setAdding(true)}
          size="sm"
          variant="secondary"
        >
          <Icon name="user-plus" />
          Add a player
        </Button>
      </header>
      <p className="tr-quiet">
        Scores (1 to 5) and notes are for staff only. Players and guardians
        never see them.
      </p>
      {attendees.length === 0 ? (
        <EmptyState
          description="People who sign up from the Duna app appear here. Add anyone in the club by hand."
          icon="users"
          title="Nobody has signed up yet"
        />
      ) : (
        <>
          <SearchField
            label="Find someone on the list"
            onValueChange={setQuery}
            placeholder="A name"
            value={query}
          />
          {shown.length === 0 ? (
            <EmptyResults onClear={() => setQuery("")} query={query} />
          ) : (
            <ul aria-label="Sign-ups" className="tr-rows tt-attendees">
              {shown.map((attendee) => (
                <AttendeeRow
                  attendee={attendee}
                  key={attendee.person.personId}
                  onChange={replace}
                  onNote={() => setNoting(attendee)}
                  onRemoved={() => remove(attendee.person.personId)}
                  tryoutId={tryout.id}
                />
              ))}
            </ul>
          )}
        </>
      )}
      <AddPlayer
        onAdded={replace}
        onClose={() => setAdding(false)}
        open={adding}
        onList={new Set(attendees.map((item) => item.person.personId))}
        tryoutId={tryout.id}
      />
      <NoteDialog
        attendee={noting}
        onClose={() => setNoting(undefined)}
        onSaved={replace}
        tryoutId={tryout.id}
      />
    </section>
  );
}

function AttendeeRow({
  attendee,
  tryoutId,
  onChange,
  onRemoved,
  onNote,
}: {
  readonly attendee: Attendee;
  readonly tryoutId: string;
  readonly onChange: (attendee: Attendee) => void;
  readonly onRemoved: () => void;
  readonly onNote: () => void;
}) {
  const name = attendee.person.displayName;
  const personId = attendee.person.personId;
  const mark = useAction<[Attendance], Attendee>(
    async (_context, attendance) =>
      unwrap(await markAttendanceAction({ tryoutId, personId, attendance })),
    {
      optimistic: {
        apply: (attendance) => {
          const before = attendee;
          onChange({ ...attendee, attendance });
          return () => onChange(before);
        },
      },
      messages: { error: `Could not mark ${name}.` },
      onSuccess: onChange,
      report,
    },
  );
  const score = useAction<[number | null], Attendee>(
    async (_context, value) =>
      unwrap(await scoreAttendeeAction({ tryoutId, personId, score: value })),
    {
      optimistic: {
        apply: (value) => {
          const before = attendee;
          const rest = { ...attendee };
          delete rest.score;
          onChange(value === null ? rest : { ...rest, score: value });
          return () => onChange(before);
        },
      },
      messages: { error: `Could not save ${name}'s score.` },
      onSuccess: onChange,
      report,
    },
  );
  const confirm = useConfirm();
  return (
    <li className="tr-row tt-attendee">
      <div className="tt-person">
        <Avatar
          decorative
          name={name}
          size="sm"
          {...(attendee.person.avatarUrl
            ? { src: attendee.person.avatarUrl }
            : {})}
        />
        <div className="tr-row__main">
          <span className="tr-row__name">{name}</span>
          <span className="tr-quiet">
            {[
              attendee.isMinor ? "Junior" : undefined,
              sourceLabels[attendee.source],
            ]
              .filter(Boolean)
              .join(" · ")}
          </span>
          {attendeeTermsWords(attendee).length > 0 ? (
            <span className="tr-quiet tt-num-line">
              {attendeeTermsWords(attendee).join(" · ")}
            </span>
          ) : null}
          {attendee.note ? (
            <span className="tt-note-line">{attendee.note}</span>
          ) : null}
        </div>
      </div>
      <div className="tt-attendee__controls">
        <RadioGroup
          aria-label={`Attendance for ${name}`}
          className="tt-attendance"
          inline
          onValueChange={(value) => {
            if (value !== attendee.attendance) {
              void mark.run(value as Attendance);
            }
          }}
          value={attendee.attendance}
        >
          {(["unmarked", "attended", "absent"] as const).map((value) => (
            <RadioOption
              key={value}
              label={attendanceLabels[value]}
              value={value}
            />
          ))}
        </RadioGroup>
        <Select
          aria-label={`Coach score for ${name}`}
          className="tt-score"
          onValueChange={(value) => {
            const next = !value || value === "none" ? null : Number(value);
            if (next !== (attendee.score ?? null)) void score.run(next);
          }}
          options={scoreOptions}
          value={attendee.score === undefined ? "none" : String(attendee.score)}
        />
        <Menu
          onAction={(value) => {
            if (value === "note") onNote();
            if (value === "remove") {
              void confirm
                .run({
                  tier: "confirm",
                  destructive: true,
                  title: `Take ${name} off the list?`,
                  description: `Their attendance, score and note for this tryout are removed. You can add them again by hand.${attendee.payment?.state === "paid" ? " Their fee is not sent back: refund it in Money." : ""}`,
                  affected: "Nobody is notified.",
                  verb: "Take off the list",
                  cancelLabel: "Keep",
                  agentConfirm: `Removes ${name} from the tryout list`,
                  perform: async () =>
                    unwrap(await removeAttendeeAction({ tryoutId, personId })),
                  success: `${name} is off the list`,
                  report,
                })
                .then((outcome) => {
                  if (outcome.status === "done") onRemoved();
                });
            }
          }}
        >
          <MenuTrigger
            aria-label={`More for ${name}`}
            iconOnly
            size="sm"
            variant="ghost"
          >
            <Icon name="more" />
          </MenuTrigger>
          <MenuContent>
            <MenuItem value="note">
              {attendee.note ? "Edit the note" : "Add a note"}
            </MenuItem>
            <MenuItem value="remove">Take off the list…</MenuItem>
          </MenuContent>
        </Menu>
        {score.pending || mark.pending ? (
          <span className="tr-sr" role="status">
            Saving
          </span>
        ) : null}
      </div>
      {confirm.dialog}
    </li>
  );
}

function NoteDialog({
  attendee,
  tryoutId,
  onSaved,
  onClose,
}: {
  readonly attendee: Attendee | undefined;
  readonly tryoutId: string;
  readonly onSaved: (attendee: Attendee) => void;
  readonly onClose: () => void;
}) {
  return (
    <Dialog
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      open={attendee !== undefined}
    >
      {attendee ? (
        <DialogContent
          description="Staff only. Players and guardians never see it."
          title={`Note on ${attendee.person.displayName}`}
        >
          <NoteFields
            attendee={attendee}
            key={attendee.person.personId}
            onClose={onClose}
            onSaved={onSaved}
            tryoutId={tryoutId}
          />
        </DialogContent>
      ) : null}
    </Dialog>
  );
}

function NoteFields({
  attendee,
  tryoutId,
  onSaved,
  onClose,
}: {
  readonly attendee: Attendee;
  readonly tryoutId: string;
  readonly onSaved: (attendee: Attendee) => void;
  readonly onClose: () => void;
}) {
  const [note, setNote] = useState(attendee.note ?? "");
  const save = useAction(
    async () =>
      unwrap(
        await scoreAttendeeAction({
          tryoutId,
          personId: attendee.person.personId,
          note: note.trim() || null,
        }),
      ),
    {
      messages: {
        success: note.trim() ? "Note saved" : "Note cleared",
        error: "Could not save the note.",
      },
      onSuccess: (saved) => {
        onSaved(saved);
        onClose();
      },
      report,
    },
  );
  return (
    <form
      className="tt-form"
      onSubmit={(event) => {
        event.preventDefault();
        void save.run();
      }}
    >
      <Field label="Private note" optional>
        <Textarea
          maxLength={2000}
          onChange={(event) => setNote(event.currentTarget.value)}
          rows={4}
          value={note}
        />
      </Field>
      <DialogActions>
        <DialogClose>Cancel</DialogClose>
        <Button loading={save.pending} type="submit" variant="primary">
          Save note
        </Button>
      </DialogActions>
    </form>
  );
}

function AddPlayer({
  open,
  tryoutId,
  onList,
  onAdded,
  onClose,
}: {
  readonly open: boolean;
  readonly tryoutId: string;
  readonly onList: ReadonlySet<string>;
  readonly onAdded: (attendee: Attendee) => void;
  readonly onClose: () => void;
}) {
  const search = useAsyncSearch<ClubPersonMatch>({
    minLength: 2,
    getKey: (person) => person.personId,
    search: async (query) => [...unwrap(await searchClubPeopleAction(query))],
  });
  const add = useAction<[ClubPersonMatch], Attendee>(
    async (_context, person) =>
      unwrap(await addAttendeeAction({ tryoutId, personId: person.personId })),
    {
      messages: {
        success: (_added, person) => `${person.displayName} added to the list`,
        error: "Could not add them to the list.",
      },
      onSuccess: (added, person) => {
        // Demo mode answers with a stand-in row; keep the name that was chosen.
        onAdded({
          ...added,
          person: { ...added.person, displayName: person.displayName },
          isMinor: person.isMinor,
        });
        onClose();
      },
      report,
    },
  );
  return (
    <Dialog
      holdsInput={false}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      open={open}
    >
      {open ? (
        <DialogContent
          description="Anyone in the club. They are added as signed up by staff; nobody is notified."
          title="Add a player"
        >
          <SearchField
            label="Find someone in the club"
            messages={{ empty: () => "Nobody in the club matches." }}
            onSubmit={search.submit}
            onValueChange={search.setQuery}
            placeholder="A name"
            resultCount={search.results.length}
            stale={search.stale}
            status={search.status}
            value={search.query}
          >
            {search.results.length > 0 ? (
              <ul aria-label="People in the club" className="tr-rows tt-found">
                {search.results.map((person) => (
                  <li className="tr-row" key={person.personId}>
                    <div className="tr-row__main">
                      <span className="tr-row__name">{person.displayName}</span>
                      {person.line ? (
                        <span className="tr-quiet">{person.line}</span>
                      ) : null}
                    </div>
                    {onList.has(person.personId) ? (
                      <Chip tone="neutral">On the list</Chip>
                    ) : (
                      <Button
                        aria-label={`Add ${person.displayName}`}
                        loading={add.pending}
                        onClick={() => void add.run(person)}
                        size="sm"
                        variant="secondary"
                      >
                        Add
                      </Button>
                    )}
                  </li>
                ))}
              </ul>
            ) : null}
          </SearchField>
          <DialogActions>
            <DialogClose>Done</DialogClose>
          </DialogActions>
        </DialogContent>
      ) : null}
    </Dialog>
  );
}
