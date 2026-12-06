"use client";

import { hqHref } from "@duna/core/hq-routes";
import { Icon } from "@duna/ui/icons";
import {
  Avatar,
  Button,
  Checkbox,
  Chip,
  Combobox,
  ConfirmSlot,
  Field,
  IconButton,
  Input,
  Notice,
  Select,
  Sheet,
  SheetContent,
  Textarea,
  useConfirm,
} from "@duna/ui/tideline";
import { localDateOf } from "@duna/scheduling";
import { useMemo, useState } from "react";
import {
  cancelItemAction,
  equipmentAction,
  rosterAction,
} from "@/app/(next)/(hq)/schedule/actions";
import { BookingSplit } from "../shared-bookings/booking-split";
import {
  BookingCancelForm,
  DeskPaymentForm,
  RemoveBlockForm,
} from "./desk-forms";
import { paymentStateWords, type DraftHandoff } from "./schedule-desk";
import {
  clock,
  clockRange,
  durationWords,
  longDate,
  MINUTE_MS,
  minuteOfPlaceDay,
  money,
  namesWords,
  placeDay,
  plural,
  type CourtFacts,
  type ItemPerson,
  type ScheduleItem,
} from "./schedule-model";
import {
  act,
  GroupChip,
  KindIcon,
  kindWords,
  reportError,
  useSheetSide,
} from "./schedule-parts";

export interface PanelPermissions {
  readonly change: boolean;
  readonly checkIn: boolean;
  /** Returns money (payments:write). */
  readonly refund: boolean;
  /** Sees amounts. */
  readonly money: boolean;
  /** Records desk payments (payments:collect). */
  readonly collect: boolean;
  /** This item may be moved (role, procedure and capability switch). */
  readonly move: boolean;
  /** This item may be cancelled from here (a booking needs its procedure). */
  readonly cancel: boolean;
  /** A desk payment can be recorded (capability switch). */
  readonly deskPayment: boolean;
  /** A block can be removed (capability switch). */
  readonly removeBlock: boolean;
}

/** The move the panel asks for: where, and whether to prepare a message. */
export interface MoveRequest {
  readonly startsAt: string;
  readonly endsAt: string;
  readonly courtId?: string;
  /** Court bookings: prepare a draft for the people booked (never sent). */
  readonly notify?: boolean;
}

/**
 * Anything on the calendar, opened in a side panel: what and when, the
 * people (with their initials) and their payment and check-in, and what can
 * be done, each at its confirmation tier. A court booking's cancellation
 * lists who gets what back exactly as the API plans it; a desk payment
 * says what it does and does not do; removing a block says what stays
 * cancelled. Check-in is immediate with Undo. Messages are never sent from
 * here: drafts and "Message" open Inbox, where a person reviews and sends.
 */
export function ItemPanel({
  item,
  courts,
  members,
  inventory,
  permissions,
  nowMs,
  onClose,
  onCheckIn,
  onMove,
  onChanged,
  onDrafted,
}: {
  readonly item: ScheduleItem | null;
  readonly courts: readonly CourtFacts[];
  readonly members: readonly { readonly id: string; readonly name: string }[];
  readonly inventory: readonly {
    readonly id: string;
    readonly label: string;
    readonly available: number;
  }[];
  readonly permissions: PanelPermissions;
  readonly nowMs: number;
  readonly onClose: () => void;
  readonly onCheckIn: (item: ScheduleItem, person: ItemPerson) => void;
  readonly onMove: (item: ScheduleItem, next: MoveRequest) => void;
  readonly onChanged: () => void;
  readonly onDrafted: (handoff: DraftHandoff) => void;
}) {
  const side = useSheetSide();
  const confirm = useConfirm({ presentation: "inline" });
  return (
    <Sheet
      side={side}
      {...confirm.hostProps}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      open={item !== null}
    >
      {item ? (
        <SheetContent
          description={`${kindWords(item)} · ${longDate(localDateOf(Date.parse(item.startsAt), item.timeZone))}`}
          title={item.title}
        >
          <ConfirmSlot confirm={confirm}>
            <PanelBody
              confirm={confirm}
              courts={courts}
              inventory={inventory}
              item={item}
              key={`${item.source}:${item.id}`}
              members={members}
              nowMs={nowMs}
              onChanged={onChanged}
              onCheckIn={onCheckIn}
              onClose={onClose}
              onDrafted={onDrafted}
              onMove={onMove}
              permissions={permissions}
            />
          </ConfirmSlot>
        </SheetContent>
      ) : null}
    </Sheet>
  );
}

function PanelBody({
  item,
  courts,
  members,
  inventory,
  permissions,
  nowMs,
  confirm,
  onCheckIn,
  onMove,
  onChanged,
  onClose,
  onDrafted,
}: {
  readonly item: ScheduleItem;
  readonly courts: readonly CourtFacts[];
  readonly members: readonly { readonly id: string; readonly name: string }[];
  readonly inventory: readonly {
    readonly id: string;
    readonly label: string;
    readonly available: number;
  }[];
  readonly permissions: PanelPermissions;
  readonly nowMs: number;
  readonly confirm: ReturnType<typeof useConfirm>;
  readonly onCheckIn: (item: ScheduleItem, person: ItemPerson) => void;
  readonly onMove: (item: ScheduleItem, next: MoveRequest) => void;
  readonly onChanged: () => void;
  readonly onClose: () => void;
  readonly onDrafted: (handoff: DraftHandoff) => void;
}) {
  const [panel, setPanel] = useState<
    "home" | "move" | "cancel" | "pay" | "remove"
  >("home");
  const [reason, setReason] = useState("");
  const [query, setQuery] = useState("");
  const [adding, setAdding] = useState<string | null>(null);
  const [gear, setGear] = useState<string | null>(null);
  const zone = item.timeZone;
  const rosterEditable =
    permissions.change &&
    !item.cancelled &&
    !ended(item, nowMs) &&
    (item.kind === "session" || item.kind === "lesson") &&
    (item.source === "calendar-session" || item.source === "demo");
  const takeOff = (person: ItemPerson) => {
    void confirm
      .run({
        tier: "confirm",
        destructive: true,
        title: `Take ${person.name} off ${item.title}?`,
        description: `Their place opens again. Refunds, if any, are made in Money.`,
        affected: `${person.name} is told they are no longer booked.`,
        verb: `Take ${person.name.split(" ")[0]} off`,
        cancelLabel: "Keep them",
        agentConfirm: `Removes ${person.name} from ${item.title}`,
        perform: ({ idempotencyKey }) =>
          act(
            rosterAction({
              itemId: item.id,
              source: item.source,
              op: "remove",
              rowId: person.id,
              idempotencyKey,
            }),
          ),
        success: `${person.name} taken off ${item.title}`,
        report: reportError,
      })
      .then((outcome) => {
        if (outcome.status === "done") onChanged();
      });
  };
  const addPerson = () => {
    const member = members.find((candidate) => candidate.id === adding);
    if (!member) return;
    void confirm
      .run({
        tier: "confirm",
        title: `Add ${member.name} to ${item.title}?`,
        description: `${clockRange(item.startsAt, item.endsAt, zone)}${item.courtName ? ` on ${item.courtName}` : ""}.`,
        affected: `${member.name} is told they are booked.`,
        verb: `Add ${member.name.split(" ")[0]}`,
        agentConfirm: `Adds ${member.name} to ${item.title}`,
        perform: ({ idempotencyKey }) =>
          act(
            rosterAction({
              itemId: item.id,
              source: item.source,
              op: "add",
              personId: member.id,
              name: member.name,
              idempotencyKey,
            }),
          ),
        success: `${member.name} added to ${item.title}`,
        report: reportError,
      })
      .then((outcome) => {
        if (outcome.status === "done") {
          setAdding(null);
          onChanged();
        }
      });
  };
  const due = (item.amountMinor ?? 0) - (item.paidMinor ?? 0);
  const people = item.people;
  const isOver = ended(item, nowMs);
  const courtBooking =
    item.kind === "booking" &&
    (item.source === "court-booking" || item.source === "demo");
  const back = () => setPanel("home");
  const date = localDateOf(Date.parse(item.startsAt), zone);

  if (panel === "pay") {
    return (
      <DeskPaymentForm
        confirm={confirm}
        dueMinor={due}
        item={item}
        onBack={back}
        onDone={() => {
          onChanged();
          back();
        }}
      />
    );
  }

  if (panel === "remove") {
    return (
      <RemoveBlockForm
        confirm={confirm}
        date={date}
        item={item}
        onBack={back}
        onDone={() => {
          onChanged();
          onClose();
        }}
      />
    );
  }

  if (panel === "cancel" && courtBooking) {
    return (
      <BookingCancelForm
        confirm={confirm}
        item={item}
        money={permissions.money}
        onBack={back}
        onDone={(handoff) => {
          if (handoff) onDrafted(handoff);
          onChanged();
          onClose();
        }}
        refund={permissions.refund}
      />
    );
  }

  if (panel === "move") {
    return (
      <MoveForm
        courtBooking={courtBooking}
        courts={courts.filter(
          (court) => !item.placeId || court.placeId === item.placeId,
        )}
        item={item}
        onBack={() => setPanel("home")}
        onMove={(next) => onMove(item, next)}
      />
    );
  }

  if (panel === "cancel") {
    const names = people.map((person) => person.name);
    return (
      <form
        aria-label={`Cancel ${item.title}`}
        className="sch-form"
        onSubmit={(event) => {
          event.preventDefault();
          if (reason.trim().length < 3) return;
          void confirm
            .run({
              tier: "confirm",
              destructive: true,
              title: `Cancel ${item.title}?`,
              description: `${item.title} on ${longDate(localDateOf(Date.parse(item.startsAt), zone))}, ${clockRange(item.startsAt, item.endsAt, zone)}, comes off the schedule and ${item.courtName ?? "the court"} opens again.`,
              affected:
                names.length > 0
                  ? `${plural(names.length, "person", "people")} booked ${names.length === 1 ? "is" : "are"} told it is off, with your reason: ${namesWords(names)}.`
                  : "Nobody is booked yet.",
              verb:
                names.length > 0
                  ? `Cancel and tell ${plural(names.length, "person", "people")}`
                  : `Cancel ${item.title}`,
              cancelLabel: "Keep it",
              agentConfirm: `Cancels ${item.title} at ${clock(item.startsAt, zone)} and tells ${names.length} people`,
              perform: ({ idempotencyKey }) =>
                act(
                  cancelItemAction({
                    id: item.id,
                    source: item.source,
                    reason: reason.trim(),
                    idempotencyKey,
                  }),
                ),
              success: `${item.title} cancelled`,
              report: reportError,
            })
            .then((outcome) => {
              if (outcome.status === "done") {
                onChanged();
                onClose();
              }
            });
        }}
      >
        <Field
          error={
            reason.length > 0 && reason.trim().length < 3
              ? "Say why in a few words."
              : undefined
          }
          label="Reason, shown to the people booked"
        >
          <Textarea
            onChange={(event) => setReason(event.currentTarget.value)}
            rows={3}
            value={reason}
          />
        </Field>
        {people.some((person) => person.payment === "paid") ? (
          <Notice tone="info">
            Refunds are made in Money, where each sale shows what was paid and
            how it goes back.
          </Notice>
        ) : null}
        <div className="sch-actions">
          <Button onClick={() => setPanel("home")} variant="secondary">
            Back
          </Button>
          <Button
            disabled={reason.trim().length < 3}
            type="submit"
            variant="danger"
          >
            Cancel{" "}
            {item.kind === "booking"
              ? "booking"
              : item.kind === "lesson"
                ? "lesson"
                : "session"}
            …
          </Button>
        </div>
      </form>
    );
  }

  const startMs = Date.parse(item.startsAt);
  const live = !item.cancelled && startMs <= nowMs && !isOver;
  const minutes = Math.round((Date.parse(item.endsAt) - startMs) / MINUTE_MS);
  const status: {
    readonly tone: "danger" | "live" | "info" | "neutral";
    readonly words: string;
  } = item.cancelled
    ? { tone: "danger", words: "Cancelled" }
    : isOver
      ? { tone: "neutral", words: "Ended" }
      : live
        ? { tone: "live", words: "On now" }
        : { tone: "info", words: startsInWords(startMs - nowMs) };
  const checkedIn = people.filter((person) => person.checkedIn).length;
  const owing = people.filter((person) => person.payment === "due").length;
  const filled = item.booked ?? people.length;
  const reachable = [
    ...new Set(
      people
        .map((person) => person.personId)
        .filter((id): id is string => Boolean(id)),
    ),
  ];
  const messageEveryone =
    reachable.length > 1
      ? `${hqHref("inboxCreate")}?${new URLSearchParams({
          recipients: reachable.join(","),
          subject: `${item.title} · ${shortDate(date)}`.slice(0, 160),
        }).toString()}`
      : reachable.length === 1
        ? `${hqHref("inboxCreate")}?recipient=${encodeURIComponent(reachable[0]!)}`
        : undefined;
  const needle = query.trim().toLocaleLowerCase();
  const shown = needle
    ? people.filter((person) =>
        person.name.toLocaleLowerCase().includes(needle),
      )
    : people;
  const canCancel =
    permissions.change &&
    permissions.cancel &&
    item.kind !== "event" &&
    item.kind !== "block" &&
    !item.cancelled &&
    !isOver;

  return (
    <div className="sch-panel" data-testid="schedule-panel">
      <section aria-label="Summary" className="sch-sum">
        <div className="sch-sum__chips">
          <Chip kind="status" tone={status.tone}>
            {status.tone === "live" ? (
              <span aria-hidden="true" className="sch-sum__pulse" />
            ) : null}
            {status.words}
          </Chip>
          <Chip>
            <KindIcon kind={item.kind} /> {kindWords(item)}
          </Chip>
          {item.groupStatus ? <GroupChip item={item} /> : null}
        </div>
        <p className="sch-sum__when">
          <span className="sch-time">
            {clockRange(item.startsAt, item.endsAt, zone)}
          </span>
          <span className="sch-quiet"> · {durationWords(minutes)}</span>
        </p>
        <ul className="sch-sum__facts">
          {item.courtName || item.placeName ? (
            <li>
              <Icon name="court" size="inline" />
              <span>
                {[item.courtName, item.placeName].filter(Boolean).join(" · ")}
              </span>
            </li>
          ) : null}
          {item.coachName ? (
            <li>
              <Icon name="whistle" size="inline" />
              {item.coachId ? (
                <a
                  className="sch-sum__link"
                  href={hqHref("teamMember", { personId: item.coachId })}
                >
                  {item.coachName}
                </a>
              ) : (
                <span>{item.coachName}</span>
              )}
            </li>
          ) : null}
          {item.who && item.kind === "booking" && people.length === 0 ? (
            <li>
              <Icon name="users" size="inline" />
              <span>{item.who}</span>
            </li>
          ) : null}
          {item.reason && item.kind === "block" ? (
            <li>
              <Icon name="info" size="inline" />
              <span>{item.reason}</span>
            </li>
          ) : null}
        </ul>
        {item.groupLine ? <p className="sch-quiet">{item.groupLine}</p> : null}
      </section>

      {item.kind !== "block" ? (
        <dl className="sch-stats">
          {item.capacity !== undefined || people.length > 0 ? (
            <div className="sch-stat">
              <dt>Booked</dt>
              <dd>
                <span className="sch-time">
                  {filled}
                  {item.capacity !== undefined ? ` / ${item.capacity}` : ""}
                </span>
                {item.capacity ? (
                  <span aria-hidden="true" className="sch-stat__bar">
                    <span
                      style={{
                        transform: `scaleX(${Math.min(1, filled / item.capacity)})`,
                      }}
                    />
                  </span>
                ) : null}
                {item.minimum !== undefined && filled < item.minimum ? (
                  <small>Needs {item.minimum - filled} more to run</small>
                ) : item.capacity !== undefined && filled < item.capacity ? (
                  <small>{plural(item.capacity - filled, "place")} open</small>
                ) : item.capacity !== undefined ? (
                  <small>Full</small>
                ) : null}
              </dd>
            </div>
          ) : null}
          {people.length > 0 ? (
            <div className="sch-stat">
              <dt>Checked in</dt>
              <dd>
                <span className="sch-time">
                  {checkedIn} / {people.length}
                </span>
                <span aria-hidden="true" className="sch-stat__bar">
                  <span
                    style={{
                      transform: `scaleX(${checkedIn / people.length})`,
                    }}
                  />
                </span>
                <small>
                  {checkedIn === people.length
                    ? "Everyone is here"
                    : `${people.length - checkedIn} to go`}
                </small>
              </dd>
            </div>
          ) : null}
          {item.amountMinor !== undefined && permissions.money ? (
            <div className="sch-stat">
              <dt>Payment</dt>
              <dd>
                <span className="sch-time">
                  {due > 0
                    ? money(due, item.currency)
                    : money(item.amountMinor, item.currency)}
                </span>
                <Chip kind="status" tone={due > 0 ? "attention" : "positive"}>
                  {due > 0
                    ? item.paymentState === "part-paid"
                      ? paymentStateWords["part-paid"]
                      : paymentStateWords.unpaid
                    : item.paymentState
                      ? paymentStateWords[item.paymentState]
                      : paymentStateWords.paid}
                </Chip>
                {due > 0 ? (
                  <small>due of {money(item.amountMinor, item.currency)}</small>
                ) : null}
              </dd>
            </div>
          ) : owing > 0 && permissions.money ? (
            <div className="sch-stat">
              <dt>Payment</dt>
              <dd>
                <span className="sch-time">{owing}</span>
                <small>{owing === 1 ? "person owes" : "people owe"}</small>
              </dd>
            </div>
          ) : null}
        </dl>
      ) : null}

      {courtBooking && !item.cancelled ? (
        <BookingSplit
          canCollect={permissions.collect}
          confirm={confirm}
          item={item}
          onChanged={onChanged}
        />
      ) : null}
      <div className="sch-quick" role="group" aria-label="Actions">
        {permissions.collect &&
        permissions.deskPayment &&
        courtBooking &&
        due > 0 &&
        !item.cancelled ? (
          <Button
            icon={<Icon name="pay" size="control" />}
            onClick={() => setPanel("pay")}
            variant="primary"
          >
            Take payment
          </Button>
        ) : null}
        {messageEveryone ? (
          <Button
            href={messageEveryone}
            icon={<Icon name="message" size="control" />}
            variant="secondary"
          >
            {reachable.length === 1
              ? `Message ${people.find((person) => person.personId === reachable[0])?.name.split(" ")[0] ?? "them"}`
              : `Message all ${reachable.length}`}
          </Button>
        ) : null}
        {permissions.move && !isOver && !item.cancelled ? (
          <Button
            icon={<Icon name="clock" size="control" />}
            onClick={() => setPanel("move")}
            variant="secondary"
          >
            {courts.length > 1 && item.courtId
              ? "Change time or court"
              : "Change time"}
          </Button>
        ) : null}
        {item.href ? (
          <Button
            href={item.href}
            icon={<Icon name="chevron-right" size="control" />}
            variant="secondary"
          >
            {item.kind === "event" ? "Open the event" : "Open in Offerings"}
          </Button>
        ) : null}
        {canCancel ? (
          <Button onClick={() => setPanel("cancel")} variant="ghost">
            Cancel{" "}
            {item.kind === "booking"
              ? "booking"
              : item.kind === "lesson"
                ? "lesson"
                : "session"}
            …
          </Button>
        ) : null}
        {permissions.change &&
        permissions.removeBlock &&
        item.kind === "block" &&
        item.removable ? (
          <Button onClick={() => setPanel("remove")} variant="ghost">
            Remove block…
          </Button>
        ) : null}
      </div>

      {people.length > 0 ? (
        <section aria-label="People" className="sch-people">
          <header className="sch-people__head">
            <h3>
              People · <span className="sch-time">{people.length}</span>
            </h3>
            {people.length > 6 ? (
              <Input
                aria-label="Find someone on this list"
                className="sch-people__find"
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Find someone"
                type="search"
                value={query}
              />
            ) : null}
          </header>
          <ul className="sch-roster">
            {shown.map((person) => (
              <li data-in={person.checkedIn || undefined} key={person.id}>
                {person.personId ? (
                  <a
                    className="sch-roster__open"
                    href={hqHref("member", { personId: person.personId })}
                    title={`Open ${person.name}`}
                  >
                    <Avatar decorative name={person.name} size="sm" />
                    <span className="sch-roster__who">
                      <span className="sch-roster__name">{person.name}</span>
                      <PersonLine person={person} money={permissions.money} />
                    </span>
                    <Icon name="chevron-right" size="inline" />
                  </a>
                ) : (
                  <span className="sch-roster__open">
                    <Avatar decorative name={person.name} size="sm" />
                    <span className="sch-roster__who">
                      <span className="sch-roster__name">{person.name}</span>
                      <PersonLine person={person} money={permissions.money} />
                    </span>
                  </span>
                )}
                <span className="sch-actions">
                  {permissions.checkIn &&
                  !item.cancelled &&
                  !person.checkedIn ? (
                    <Button
                      aria-label={`Check in ${person.name}`}
                      onClick={() => onCheckIn(item, person)}
                      size="sm"
                      variant="secondary"
                    >
                      Check in
                    </Button>
                  ) : person.checkedIn ? (
                    <span className="sch-roster__here">
                      <Icon name="check" size="chip" /> Here
                    </span>
                  ) : null}
                  {person.personId ? (
                    <Button
                      aria-label={`Message ${person.name}`}
                      href={`${hqHref("inboxCreate")}?recipient=${encodeURIComponent(person.personId)}`}
                      size="sm"
                      title="Message"
                      variant="ghost"
                    >
                      <Icon name="message" size="inline" />
                    </Button>
                  ) : null}
                  {rosterEditable ? (
                    <IconButton
                      label={`Take ${person.name} off`}
                      onClick={() => takeOff(person)}
                      size="sm"
                      variant="ghost"
                    >
                      <Icon name="minus" size="inline" />
                    </IconButton>
                  ) : null}
                </span>
              </li>
            ))}
            {shown.length === 0 ? (
              <li className="sch-quiet">Nobody on this list by that name.</li>
            ) : null}
          </ul>
        </section>
      ) : item.kind !== "block" && item.kind !== "event" ? (
        <p className="sch-quiet">Nobody is booked yet.</p>
      ) : null}

      {rosterEditable && members.length > 0 ? (
        <div className="sch-add">
          <Field label="Add someone">
            <Combobox
              emptyText="Nobody by that name."
              onValueChange={setAdding}
              options={members
                .filter(
                  (member) =>
                    !people.some((person) => person.personId === member.id),
                )
                .map((member) => ({ value: member.id, label: member.name }))}
              placeholder="Search people"
              value={adding}
            />
          </Field>
          <Button disabled={!adding} onClick={addPerson} variant="secondary">
            Add to {item.kind === "lesson" ? "lesson" : "session"}
          </Button>
        </div>
      ) : null}

      {item.source === "calendar-session" &&
      (item.equipment?.length ||
        (permissions.change && inventory.length > 0)) ? (
        <section aria-label="Equipment">
          <h3>Equipment</h3>
          {item.equipment && item.equipment.length > 0 ? (
            <ul className="sch-roster">
              {item.equipment.map((row) => (
                <li key={row.id}>
                  <span>
                    {row.label}{" "}
                    <span className="sch-time">× {row.quantity}</span>
                  </span>
                  {permissions.change ? (
                    <Button
                      aria-label={`Release ${row.label}`}
                      onClick={() => {
                        void confirm
                          .run({
                            tier: "confirm",
                            title: `Release ${row.label}?`,
                            description:
                              "It goes back to the club's stock for others to reserve.",
                            verb: `Release ${row.label}`,
                            agentConfirm: `Releases ${row.label} from ${item.title}`,
                            perform: ({ idempotencyKey }) =>
                              act(
                                equipmentAction({
                                  itemId: item.id,
                                  op: "remove",
                                  reservationId: row.id,
                                  idempotencyKey,
                                }),
                              ),
                            success: `${row.label} released`,
                            report: reportError,
                          })
                          .then((outcome) => {
                            if (outcome.status === "done") onChanged();
                          });
                      }}
                      size="sm"
                      variant="ghost"
                    >
                      Release
                    </Button>
                  ) : null}
                </li>
              ))}
            </ul>
          ) : (
            <p className="sch-quiet">No equipment reserved.</p>
          )}
          {permissions.change && inventory.length > 0 && !item.cancelled ? (
            <div className="sch-form__row">
              <Field label="Reserve equipment">
                <Select
                  onValueChange={setGear}
                  options={inventory.map((row) => ({
                    value: row.id,
                    label: `${row.label} (${row.available} free)`,
                  }))}
                  value={gear}
                />
              </Field>
              <Button
                disabled={!gear}
                onClick={() => {
                  const row = inventory.find(
                    (candidate) => candidate.id === gear,
                  );
                  if (!row) return;
                  void confirm
                    .run({
                      tier: "confirm",
                      title: `Reserve ${row.label} for ${item.title}?`,
                      description:
                        "One is held for this session until it ends.",
                      verb: `Reserve ${row.label}`,
                      agentConfirm: `Reserves ${row.label} for ${item.title}`,
                      perform: ({ idempotencyKey }) =>
                        act(
                          equipmentAction({
                            itemId: item.id,
                            op: "add",
                            inventoryId: row.id,
                            quantity: 1,
                            idempotencyKey,
                          }),
                        ),
                      success: `${row.label} reserved`,
                      report: reportError,
                    })
                    .then((outcome) => {
                      if (outcome.status === "done") {
                        setGear(null);
                        onChanged();
                      }
                    });
                }}
                variant="secondary"
              >
                Reserve
              </Button>
            </div>
          ) : null}
        </section>
      ) : null}

      {!permissions.change ? (
        <p className="sch-quiet">
          You can see this; changing it is for the club's owner or front desk.
        </p>
      ) : null}
    </div>
  );
}

function ended(item: ScheduleItem, nowMs: number) {
  return Date.parse(item.endsAt) <= nowMs;
}

/** "Starts in 25 min", "Starts in 3 h", "Starts in 2 days". */
function startsInWords(ms: number): string {
  const minutes = Math.max(1, Math.round(ms / MINUTE_MS));
  if (minutes < 60) return `Starts in ${minutes} min`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `Starts in ${hours} h`;
  const days = Math.round(hours / 24);
  return `Starts in ${days} ${days === 1 ? "day" : "days"}`;
}

function shortDate(date: string): string {
  return new Intl.DateTimeFormat("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  }).format(new Date(`${date}T12:00:00Z`));
}

/** A roster row's second line: check-in, payment (only with money access), junior. */
function PersonLine({
  person,
  money: canSeeMoney,
}: {
  readonly person: ItemPerson;
  readonly money: boolean;
}) {
  return (
    <small>
      {[
        person.checkedIn
          ? "Checked in"
          : person.noShow
            ? "No-show"
            : "Not checked in",
        canSeeMoney && person.payment === "due"
          ? "Payment due"
          : canSeeMoney && person.payment === "paid"
            ? "Paid"
            : undefined,
        person.minor ? "Junior" : undefined,
      ]
        .filter(Boolean)
        .join(" · ")}
    </small>
  );
}

function MoveForm({
  item,
  courts,
  courtBooking,
  onBack,
  onMove,
}: {
  readonly item: ScheduleItem;
  readonly courts: readonly CourtFacts[];
  readonly courtBooking: boolean;
  readonly onBack: () => void;
  readonly onMove: (next: MoveRequest) => void;
}) {
  const [notify, setNotify] = useState(true);
  const told = item.people.filter((person) => !person.noShow);
  const zone = item.timeZone;
  const day = useMemo(
    () => placeDay(localDateOf(Date.parse(item.startsAt), zone), zone),
    [item.startsAt, zone],
  );
  const length =
    (Date.parse(item.endsAt) - Date.parse(item.startsAt)) / MINUTE_MS;
  const [start, setStart] = useState(minuteOfPlaceDay(item.startsAt, day));
  const [courtId, setCourtId] = useState(item.courtId ?? "");
  const options = useMemo(() => {
    const result: { value: string; label: string }[] = [];
    for (let minute = 0; minute + length <= day.minutes; minute += 15) {
      result.push({
        value: String(minute),
        label: clock(day.startMs + minute * MINUTE_MS, zone),
      });
    }
    return result;
  }, [day, length, zone]);
  return (
    <form
      aria-label={`Move ${item.title}`}
      className="sch-form"
      onSubmit={(event) => {
        event.preventDefault();
        const startsAt = new Date(
          day.startMs + start * MINUTE_MS,
        ).toISOString();
        onMove({
          startsAt,
          endsAt: new Date(
            Date.parse(startsAt) + length * MINUTE_MS,
          ).toISOString(),
          ...(courtId ? { courtId } : {}),
          ...(courtBooking ? { notify: notify && told.length > 0 } : {}),
        });
      }}
    >
      <div className="sch-form__row">
        <Field label="New start">
          <Select
            onValueChange={(value) => value && setStart(Number(value))}
            options={options}
            value={String(start)}
          />
        </Field>
        {courts.length > 1 && item.courtId ? (
          <Field label="Court">
            <Select
              onValueChange={(value) => value && setCourtId(value)}
              options={courts.map((court) => ({
                value: court.id,
                label: court.name,
              }))}
              value={courtId}
            />
          </Field>
        ) : null}
      </div>
      <p className="sch-quiet">
        Same length ({clockRange(item.startsAt, item.endsAt, zone)} now). You
        can also drag it on the calendar.
      </p>
      {courtBooking && told.length > 0 ? (
        <Checkbox
          checked={notify}
          description="A draft opens in Inbox for you to review. Nothing is sent from here."
          label={`Prepare a message for ${namesWords(told.map((person) => person.name))}`}
          onCheckedChange={(checked) => setNotify(checked === true)}
        />
      ) : null}
      <div className="sch-actions">
        <Button onClick={onBack} variant="secondary">
          Back
        </Button>
        <Button type="submit" variant="primary">
          Review the move
        </Button>
      </div>
    </form>
  );
}
