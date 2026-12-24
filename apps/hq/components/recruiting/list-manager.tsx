"use client";

import type { RecruitingLists } from "@duna/api";
import {
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  Field,
  Icon,
  Input,
  useAction,
  useConfirm,
} from "@duna/ui/tideline";
import { useState } from "react";
import {
  deleteListAction,
  saveListAction,
} from "@/app/(next)/(hq)/recruiting/actions";
import { reportFailure, unwrap } from "../people/people-result";

type List = RecruitingLists["lists"][number];

/** Makes a list; with one open, renames or deletes it. */
export function ListManager({
  list,
  onSaved,
  onDeleted,
}: {
  readonly list?: List;
  readonly onSaved: (id: string) => void;
  readonly onDeleted: () => void;
}) {
  const [editing, setEditing] = useState<"new" | "rename">();
  const [name, setName] = useState("");
  const confirm = useConfirm();
  const report = reportFailure("hq.recruiting.list_failed");
  const save = useAction(
    async ({ idempotencyKey }: { idempotencyKey: string }) =>
      unwrap(
        await saveListAction({
          ...(editing === "rename" && list ? { id: list.id } : {}),
          name: name.trim(),
          idempotencyKey,
        }),
      ),
    {
      messages: {
        success: () => `Saved "${name.trim()}"`,
        error: "Could not save the list.",
      },
      report,
      onSuccess: ({ lists }: RecruitingLists) => {
        const saved =
          editing === "rename"
            ? list
            : lists.find((item) => item.name === name.trim());
        setEditing(undefined);
        if (saved) onSaved(saved.id);
      },
    },
  );
  const remove = async (gone: List) => {
    const outcome = await confirm.run({
      tier: "confirm",
      destructive: true,
      title: `Delete "${gone.name}"?`,
      description: "The players stay in your favorites.",
      verb: "Delete list",
      cancelLabel: "Keep it",
      agentConfirm: `Deletes the recruiting list ${gone.name}`,
      perform: async ({ idempotencyKey }) =>
        unwrap(await deleteListAction({ id: gone.id, idempotencyKey })),
      success: `Deleted "${gone.name}"`,
      report,
    });
    if (outcome.status === "done") onDeleted();
  };
  return (
    <>
      <Button
        icon={<Icon name="plus" />}
        onClick={() => {
          setName("");
          setEditing("new");
        }}
        size="sm"
        variant="ghost"
      >
        New list
      </Button>
      {list ? (
        <>
          <Button
            onClick={() => {
              setName(list.name);
              setEditing("rename");
            }}
            size="sm"
            variant="ghost"
          >
            Rename
          </Button>
          <Button onClick={() => void remove(list)} size="sm" variant="ghost">
            Delete
          </Button>
        </>
      ) : null}
      <Dialog
        onOpenChange={(open) => !open && setEditing(undefined)}
        open={Boolean(editing)}
      >
        <DialogContent
          description="Only your staff sees your lists."
          title={editing === "rename" ? "Rename the list" : "New list"}
        >
          <form
            className="recruit-form"
            onSubmit={(event) => {
              event.preventDefault();
              void save.run();
            }}
          >
            <Field hint="Like 2028 setters or Spring visits" label="Name">
              <Input
                autoComplete="off"
                maxLength={60}
                onValueChange={setName}
                required
                value={name}
              />
            </Field>
            <DialogActions>
              <Button
                onClick={() => setEditing(undefined)}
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
                Save list
              </Button>
            </DialogActions>
          </form>
        </DialogContent>
      </Dialog>
      {confirm.dialog}
    </>
  );
}
