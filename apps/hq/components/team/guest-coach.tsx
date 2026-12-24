"use client";

import { hqHref } from "@duna/core/hq-routes";
import { Icon } from "@duna/ui/icons";
import {
  Button,
  Dialog,
  DialogActions,
  DialogClose,
  DialogContent,
  Field,
  Input,
  useAction,
  useConfirm,
} from "@duna/ui/tideline";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import {
  addGuestCoachAction,
  removeGuestCoachAction,
  renameGuestCoachAction,
} from "@/app/(next)/(hq)/team/actions";
import { unwrap } from "../money/money-action-result";
import { actionError } from "../money/money-client";
import { firstName, guestCoachNote } from "./team-model";
import { reportFailure } from "./team-report";

const nameProblem = (name: string) =>
  name.trim().length < 2 ? "Enter their name (at least 2 letters)." : undefined;

/**
 * "Add a guest coach": a name, nothing else. The dialog stays open so a club
 * can add the whole line-up for a clinic in one go.
 */
export function AddGuestCoach({
  size,
  onAdded,
}: {
  readonly size?: "sm";
  /** The new guest, before the page has read them. */
  readonly onAdded?: (guest: {
    readonly personId: string;
    readonly displayName: string;
  }) => void;
}) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [touched, setTouched] = useState(false);
  const [added, setAdded] = useState<string[]>([]);
  const problem = nameProblem(name);
  const add = useAction(
    async ({ idempotencyKey }) =>
      unwrap(
        await addGuestCoachAction({ displayName: name.trim(), idempotencyKey }),
      ),
    {
      report: reportFailure("hq.team.guest_add_failed"),
      onSuccess: (guest) => {
        setAdded((current) => [...current, guest.displayName]);
        setName("");
        setTouched(false);
        onAdded?.(guest);
        router.refresh();
        input.current?.focus();
      },
    },
  );
  const submit = () => {
    setTouched(true);
    if (problem || add.pending) return;
    void add.run();
  };
  return (
    <>
      <Button
        onClick={() => {
          setAdded([]);
          setName("");
          setTouched(false);
          add.reset();
          setOpen(true);
        }}
        size={size}
        variant="secondary"
      >
        Add a guest coach
      </Button>
      <Dialog onOpenChange={setOpen} open={open}>
        <DialogContent description={guestCoachNote} title="Add a guest coach">
          <form
            className="team-form"
            noValidate
            onSubmit={(event) => {
              event.preventDefault();
              submit();
            }}
          >
            <Field
              error={
                touched && problem
                  ? problem
                  : add.status === "error"
                    ? actionError(
                        add.error,
                        "They weren't added. Nothing changed; try again.",
                      )
                    : undefined
              }
              hint="Players see this name on the sessions they run."
              label="Name"
            >
              <Input
                autoComplete="off"
                maxLength={80}
                name="guest-coach"
                onChange={(event) => {
                  setName(event.currentTarget.value);
                  if (add.status === "error") add.reset();
                }}
                ref={input}
                value={name}
              />
            </Field>
            {added.length > 0 ? (
              <ul aria-label="Added" className="team-guests" role="status">
                {added.map((guest) => (
                  <li key={guest}>
                    <Icon name="check" size="inline" />
                    {guest}
                  </li>
                ))}
              </ul>
            ) : null}
            <DialogActions>
              <DialogClose>{added.length > 0 ? "Done" : "Cancel"}</DialogClose>
              <Button loading={add.pending} type="submit" variant="primary">
                {added.length > 0 ? "Add another" : "Add guest coach"}
              </Button>
            </DialogActions>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}

/** A guest coach's page: their name, and taking them off the team. */
export function GuestCoachDetails({
  personId,
  displayName,
}: {
  readonly personId: string;
  readonly displayName: string;
}) {
  const router = useRouter();
  const confirm = useConfirm();
  const [name, setName] = useState(displayName);
  const first = firstName(displayName);
  const problem = nameProblem(name);
  const rename = useAction(
    async ({ idempotencyKey }) =>
      unwrap(
        await renameGuestCoachAction({
          personId,
          displayName: name.trim(),
          idempotencyKey,
        }),
      ),
    {
      messages: {
        success: "Name saved",
        error: (error) =>
          actionError(error, "The name wasn't saved. Nothing changed."),
      },
      report: reportFailure("hq.team.guest_rename_failed"),
      onSuccess: () => router.refresh(),
    },
  );
  const remove = () =>
    void confirm
      .run({
        tier: "confirm",
        destructive: true,
        title: `Remove ${displayName}?`,
        description: `${first} leaves your team and can't be chosen for new sessions.`,
        affected:
          "Sessions they already ran keep their name. Adding the same name later brings them back.",
        verb: `Remove ${first}`,
        cancelLabel: "Keep them",
        agentConfirm: `Removes guest coach ${displayName} from the team`,
        perform: async ({ idempotencyKey }) =>
          unwrap(await removeGuestCoachAction({ personId, idempotencyKey })),
        success: `${displayName} is removed`,
      })
      .then((outcome) => {
        if (outcome.status === "done") router.push(hqHref("team"));
      });
  return (
    <div className="team-details">
      <Field error={problem} label="Name">
        <Input
          autoComplete="off"
          maxLength={80}
          name="guest-coach"
          onChange={(event) => setName(event.currentTarget.value)}
          value={name}
        />
      </Field>
      <div className="team-form__actions">
        <Button onClick={remove} variant="ghost">
          {`Remove ${first}`}
        </Button>
        <Button
          {...rename.buttonProps}
          disabled={Boolean(problem) || name.trim() === displayName}
          variant="primary"
        >
          Save name
        </Button>
      </div>
      {confirm.dialog}
    </div>
  );
}
