"use client";

import { type FormEvent, useMemo, useState } from "react";
import { cx } from "../base/cx";
import { Icon } from "../base/icons";
import { Button } from "../button/button";
import { useConfirm } from "../confirm/confirm";
import {
  Dialog,
  DialogActions,
  DialogClose,
  DialogContent,
  DialogTrigger,
} from "../dialog/dialog";
import { Field, Input } from "../field/field";
import { errorMessage } from "../interactions/errors";
import { Chip, Notice } from "../surfaces/surfaces";
import { Checkbox } from "../toggles/toggles";
import { DunaBadge } from "./duna-badge";
import { count } from "./roster-core";

export interface InvitePerson {
  readonly personId: string;
  readonly displayName: string;
  readonly teamName: string;
  readonly jerseyNumber?: number;
  readonly recipient: "player" | "guardian";
  readonly recipientName?: string;
  readonly email?: string;
  readonly state:
    "needs-email" | "ready" | "queued" | "sent" | "failed" | "joined";
  readonly onDuna: boolean;
  readonly canSend: boolean;
  readonly lastSentAt?: string;
}

export interface InvitePreview {
  readonly subject: string;
  readonly html: string;
}

export interface InviteAddress {
  readonly personId: string;
  readonly recipient: "player" | "guardian";
  readonly recipientName?: string;
  readonly email: string;
}

export interface InviteListProps {
  people: readonly InvitePerson[];
  /** False: Duna can't send email here yet. */
  emailReady: boolean;
  preview: InvitePreview;
  onAddress: (address: InviteAddress) => Promise<void>;
  /** Resolves with how many went out; the caller refreshes `people`. */
  onSend: (
    personIds: string[],
    idempotencyKey: string,
  ) => Promise<{ sent: number; queued: number; failed: number }>;
  report?: (error: unknown) => void;
  className?: string;
}

/** Not written to yet, and can be. These are chosen from the start. */
export const firstInvites = (people: readonly InvitePerson[]): string[] =>
  people
    .filter(
      (person) =>
        person.canSend &&
        (person.state === "ready" || person.state === "failed"),
    )
    .map((person) => person.personId);

const stateWords = (person: InvitePerson): string => {
  switch (person.state) {
    case "joined":
      return "Joined";
    case "sent":
      return "Invited";
    case "queued":
      return "Sending";
    case "failed":
      return "Didn't arrive";
    case "needs-email":
      return "No email";
    default:
      return "Not invited yet";
  }
};

export function sentWords(result: {
  sent: number;
  queued: number;
  failed: number;
}): string {
  const going = result.sent + result.queued;
  const words = `${count(going, "invitation")} ${result.queued ? "on the way" : "sent"}`;
  return result.failed
    ? `${words}. ${result.failed} didn't go out: check those addresses.`
    : words;
}

/**
 * The players a club invites to Duna, each through the right person: a
 * junior's parent, or an adult player themselves. Shows who already has a
 * Duna account, asks for missing addresses in place, and sends only after
 * the director has seen who gets the email.
 */
export function InviteList({
  people,
  emailReady,
  preview,
  onAddress,
  onSend,
  report,
  className,
}: InviteListProps) {
  // What the person ticked or unticked; the rest follows the list.
  const [picked, setPicked] = useState<Record<string, boolean>>({});
  const [editing, setEditing] = useState<InvitePerson>();
  const confirm = useConfirm();
  const first = useMemo(() => new Set(firstInvites(people)), [people]);
  const isPicked = (person: InvitePerson) =>
    person.canSend && (picked[person.personId] ?? first.has(person.personId));
  const chosen = people.filter(isPicked);
  const groups = useMemo(() => {
    const teams = new Map<string, InvitePerson[]>();
    for (const person of people) {
      const group = teams.get(person.teamName);
      if (group) group.push(person);
      else teams.set(person.teamName, [person]);
    }
    return [...teams];
  }, [people]);
  const tally = (state: InvitePerson["state"]) =>
    people.filter((person) => person.state === state).length;
  const joined = tally("joined");
  const guardians = chosen.filter((p) => p.recipient === "guardian").length;
  const who =
    guardians === chosen.length
      ? count(chosen.length, "family", "families")
      : guardians === 0
        ? count(chosen.length, "player")
        : count(chosen.length, "person", "people");

  const send = () =>
    confirm.run({
      tier: "confirm",
      title: `Invite ${who}?`,
      description: `Each gets one email, “${preview.subject}”, with their own link to register.`,
      affected: guardians
        ? "For players under 18, it goes to their parent or guardian."
        : undefined,
      verb: `Send ${count(chosen.length, "invitation")}`,
      agentConfirm: `Emails ${count(chosen.length, "invitation")} to join Duna`,
      cancelLabel: "Not yet",
      perform: async ({ idempotencyKey }) => {
        const result = await onSend(
          chosen.map((person) => person.personId),
          idempotencyKey,
        );
        setPicked({});
        return result;
      },
      success: sentWords,
      errorMessage: "The invitations didn't go out. Nobody was emailed twice.",
      report,
    });

  return (
    <div className={cx("td-invites", className)}>
      <div className="td-invites__top">
        <p className="td-roster__sumline">
          <strong>
            {joined} of {people.length} joined
          </strong>
          {tally("sent") + tally("queued") ? (
            <span>{tally("sent") + tally("queued")} invited</span>
          ) : null}
          {tally("needs-email") ? (
            <span>{tally("needs-email")} without an email</span>
          ) : null}
        </p>
        <PreviewDialog preview={preview} />
      </div>
      {emailReady ? null : (
        <Notice title="Email isn’t set up here yet" tone="info">
          Addresses are kept, and you can send the invitations once it is.
        </Notice>
      )}
      {groups.map(([team, members]) => (
        <section aria-label={team} className="td-invites__team" key={team}>
          <h3 className="td-invites__heading">{team}</h3>
          <ul className="td-rosterlist">
            {members.map((person) => (
              <li className="td-inviterow" key={person.personId}>
                {person.canSend ? (
                  <Checkbox
                    aria-label={`Invite ${person.displayName}`}
                    checked={isPicked(person)}
                    onCheckedChange={(checked) =>
                      setPicked((current) => ({
                        ...current,
                        [person.personId]: checked === true,
                      }))
                    }
                  />
                ) : (
                  <span aria-hidden="true" className="td-inviterow__mark">
                    {person.state === "joined" ? <Icon name="check" /> : null}
                  </span>
                )}
                <span className="td-rosterrow__who">
                  <span className="td-rosterrow__name">
                    {person.displayName}
                    {person.onDuna ? <DunaBadge /> : null}
                  </span>
                  <span className="td-rosterrow__meta">
                    {person.email
                      ? `${person.recipient === "guardian" ? `${person.recipientName ?? "Parent"}, ` : ""}${person.email}`
                      : person.state === "joined"
                        ? "On your team"
                        : person.recipient === "guardian"
                          ? "Needs a parent’s email"
                          : "Needs an email"}
                  </span>
                </span>
                <Chip
                  kind="status"
                  tone={
                    person.state === "joined"
                      ? "positive"
                      : person.state === "failed"
                        ? "warning"
                        : "neutral"
                  }
                >
                  {stateWords(person)}
                </Chip>
                {person.state === "joined" ? null : (
                  <Button
                    aria-label={`${person.email ? "Change" : "Add"} email for ${person.displayName}`}
                    onClick={() => setEditing(person)}
                    size="sm"
                    variant={person.email ? "ghost" : "secondary"}
                  >
                    {person.email ? "Change" : "Add email"}
                  </Button>
                )}
              </li>
            ))}
          </ul>
        </section>
      ))}
      <div className="td-roster__end">
        <p className="td-roster__note">
          Players who already use Duna{" "}
          <DunaBadge label="" className="td-dunabadge--inline" /> join with one
          tap.
        </p>
        <div className="td-roster__actions">
          <Button
            disabled={!chosen.length || !emailReady}
            icon={<Icon name="mail" />}
            onClick={() => void send()}
            size="lg"
            variant="primary"
          >
            {chosen.length ? `Invite ${who}` : "Choose who to invite"}
          </Button>
        </div>
      </div>
      {confirm.dialog}
      <Dialog
        holdsInput
        onOpenChange={(open) => {
          if (!open) setEditing(undefined);
        }}
        open={Boolean(editing)}
      >
        {editing ? (
          <AddressForm
            key={editing.personId}
            onDone={() => setEditing(undefined)}
            onSave={onAddress}
            person={editing}
          />
        ) : null}
      </Dialog>
    </div>
  );
}

function PreviewDialog({ preview }: { preview: InvitePreview }) {
  return (
    <Dialog>
      <DialogTrigger size="sm" variant="secondary">
        See the email
      </DialogTrigger>
      <DialogContent
        className="td-invitepreview"
        description={preview.subject}
        title="The invitation"
      >
        {/* Sandboxed with no permissions: a picture of the email. */}
        <iframe
          className="td-invitepreview__frame"
          sandbox=""
          srcDoc={preview.html}
          title={`Preview: ${preview.subject}`}
        />
      </DialogContent>
    </Dialog>
  );
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

function AddressForm({
  person,
  onSave,
  onDone,
}: {
  person: InvitePerson;
  onSave: InviteListProps["onAddress"];
  onDone: () => void;
}) {
  const guardian = person.recipient === "guardian";
  const [name, setName] = useState(person.recipientName ?? "");
  const [email, setEmail] = useState(person.email ?? "");
  const [problem, setProblem] = useState<string>();
  const [saving, setSaving] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (saving) return;
    if (!EMAIL.test(email.trim())) {
      setProblem("Enter an email address, like name@example.com.");
      return;
    }
    setSaving(true);
    setProblem(undefined);
    try {
      await onSave({
        personId: person.personId,
        recipient: person.recipient,
        ...(guardian && name.trim() ? { recipientName: name.trim() } : {}),
        email: email.trim(),
      });
      onDone();
    } catch (error) {
      setProblem(errorMessage(error, "That address wasn't saved. Try again."));
      setSaving(false);
    }
  };

  return (
    <DialogContent
      description={`${person.teamName}. ${guardian ? "Players under 18 are invited through a parent or guardian." : "Their invitation goes here."}`}
      title={person.displayName}
    >
      <form className="td-rosterform" noValidate onSubmit={submit}>
        {guardian ? (
          <Field label="Parent or guardian" optional>
            <Input
              autoComplete="off"
              maxLength={120}
              onChange={(event) => setName(event.currentTarget.value)}
              value={name}
            />
          </Field>
        ) : null}
        <Field error={problem} label={guardian ? "Parent email" : "Email"}>
          <Input
            autoComplete="off"
            onChange={(event) => setEmail(event.currentTarget.value)}
            required
            type="email"
            value={email}
          />
        </Field>
        <DialogActions>
          <DialogClose>Cancel</DialogClose>
          <Button loading={saving} type="submit" variant="primary">
            Save email
          </Button>
        </DialogActions>
      </form>
    </DialogContent>
  );
}
