"use client";

import {
  CLUB_FIELD_AUDIENCES,
  CLUB_FIELD_FILLERS,
  CLUB_FIELD_KINDS,
} from "@duna/core";
import type { ClubProfileField, ClubProfileFields } from "@duna/api";
import {
  Button,
  Chip,
  Dialog,
  DialogActions,
  DialogClose,
  DialogContent,
  EmptyState,
  Field,
  Icon,
  IconButton,
  Input,
  ListRow,
  Notice,
  RowList,
  Select,
  TokenInput,
  useAction,
  useConfirm,
} from "@duna/ui/tideline";
import { useRouter } from "next/navigation";
import { useState } from "react";
import {
  orderProfileFieldsAction,
  retireProfileFieldAction,
  saveProfileFieldAction,
} from "@/app/(next)/(hq)/people/actions";
import { PageSection } from "../shell/page-header";
import { reportFailure, unwrap } from "./people-result";

const labelOf = <T extends string>(
  list: readonly { readonly value: T; readonly label: string }[],
  value: T,
) => list.find((item) => item.value === value)?.label ?? value;

function messageOf(error: unknown, fallback: string): string {
  return (error as { userMessage?: string } | null)?.userMessage ?? fallback;
}

function answersWords(count: number): string {
  if (count === 0) return "No answers yet";
  return count === 1 ? "1 player answered" : `${count} players answered`;
}

/** The club's own fields: add, change, reorder, retire and bring back. */
export function ProfileFields({
  initial,
}: {
  readonly initial: ClubProfileFields;
}) {
  const router = useRouter();
  const confirm = useConfirm();
  const [data, setData] = useState(initial);
  const [open, setOpen] = useState<ClubProfileField | "new">();
  const active = data.fields.filter((field) => !field.retired);
  const retired = data.fields.filter((field) => field.retired);
  const take = (next: ClubProfileFields) => {
    setData(next);
    router.refresh();
  };

  const order = useAction<[string[]], ClubProfileFields>(
    async ({ idempotencyKey }, ids: string[]) =>
      unwrap(await orderProfileFieldsAction({ ids, idempotencyKey })),
    {
      messages: { success: "Order saved", error: "The order wasn't saved." },
      report: reportFailure("hq.people.field_order_failed"),
      onSuccess: take,
    },
  );
  const move = (index: number, by: -1 | 1) => {
    const ids = active.map((field) => field.id);
    const [id] = ids.splice(index, 1);
    ids.splice(index + by, 0, id!);
    void order.run(ids);
  };
  const restore = useAction<[string], ClubProfileFields>(
    async ({ idempotencyKey }, id: string) =>
      unwrap(
        await retireProfileFieldAction({ id, retired: false, idempotencyKey }),
      ),
    {
      messages: {
        success: "The field is back, with its answers",
        error: "The field wasn't brought back.",
      },
      report: reportFailure("hq.people.field_restore_failed"),
      onSuccess: take,
    },
  );
  const retire = (field: ClubProfileField) =>
    void confirm.run({
      tier: "confirm",
      title: `Retire "${field.label}"?`,
      description:
        "It leaves every player's page and your website now. The answers are kept, and you can bring the field back.",
      affected: answersWords(field.answers),
      verb: "Retire the field",
      cancelLabel: "Keep it",
      agentConfirm: `Retires the profile field ${field.label}`,
      perform: async ({ idempotencyKey }) =>
        take(
          unwrap(
            await retireProfileFieldAction({
              id: field.id,
              retired: true,
              idempotencyKey,
            }),
          ),
        ),
      success: "Field retired",
      errorMessage: "The field wasn't retired.",
      report: reportFailure("hq.people.field_retire_failed"),
    });

  return (
    <>
      <PageSection
        aside={
          data.canEdit && active.length > 0 ? (
            <Button onClick={() => setOpen("new")} size="sm" variant="primary">
              Add a field
            </Button>
          ) : undefined
        }
        id="fields"
        title="Your fields"
      >
        {active.length === 0 ? (
          <EmptyState
            actions={
              data.canEdit ? (
                <Button onClick={() => setOpen("new")} variant="primary">
                  Add a field
                </Button>
              ) : undefined
            }
            description="Block touch, walk-out song, graduation year: whatever your club wants to know or show."
            title="No fields of your own yet"
          />
        ) : (
          <RowList label="Your fields">
            {active.map((field, index) => (
              <ListRow
                actions={
                  data.canEdit ? (
                    <span className="people-inline people-inline--tight">
                      <IconButton
                        disabled={index === 0 || order.pending}
                        label={`Move ${field.label} up`}
                        onClick={() => move(index, -1)}
                        size="sm"
                      >
                        <Icon className="people-flip" name="chevron-down" />
                      </IconButton>
                      <IconButton
                        disabled={index === active.length - 1 || order.pending}
                        label={`Move ${field.label} down`}
                        onClick={() => move(index, 1)}
                        size="sm"
                      >
                        <Icon name="chevron-down" />
                      </IconButton>
                      <Button
                        aria-label={`Change ${field.label}`}
                        onClick={() => setOpen(field)}
                        size="sm"
                        variant="secondary"
                      >
                        Change
                      </Button>
                      <Button
                        aria-label={`Retire ${field.label}`}
                        onClick={() => retire(field)}
                        size="sm"
                        variant="ghost"
                      >
                        Retire
                      </Button>
                    </span>
                  ) : undefined
                }
                key={field.id}
                meta={[
                  labelOf(CLUB_FIELD_KINDS, field.kind),
                  `filled in by ${labelOf(CLUB_FIELD_FILLERS, field.filledBy).toLowerCase()}`,
                  answersWords(field.answers),
                ].join(" · ")}
                title={field.label}
                trailing={
                  <Chip>{labelOf(CLUB_FIELD_AUDIENCES, field.audience)}</Chip>
                }
              />
            ))}
          </RowList>
        )}
      </PageSection>
      {retired.length > 0 ? (
        <PageSection id="retired" title="Retired">
          <RowList label="Retired fields">
            {retired.map((field) => (
              <ListRow
                actions={
                  data.canEdit ? (
                    <Button
                      aria-label={`Bring back ${field.label}`}
                      disabled={restore.pending}
                      onClick={() => void restore.run(field.id)}
                      size="sm"
                      variant="secondary"
                    >
                      Bring back
                    </Button>
                  ) : undefined
                }
                key={field.id}
                meta={answersWords(field.answers)}
                title={field.label}
              />
            ))}
          </RowList>
        </PageSection>
      ) : null}
      {confirm.dialog}
      <Dialog
        onOpenChange={(next) => (next ? undefined : setOpen(undefined))}
        open={Boolean(open)}
      >
        {open ? (
          <DialogContent
            description={
              open === "new"
                ? "It appears on every player's page right away."
                : "What players already answered is kept."
            }
            title={open === "new" ? "Add a field" : `Change "${open.label}"`}
          >
            <FieldForm
              field={open === "new" ? undefined : open}
              onSaved={(next) => {
                take(next);
                setOpen(undefined);
              }}
            />
          </DialogContent>
        ) : null}
      </Dialog>
    </>
  );
}

function FieldForm({
  field,
  onSaved,
}: {
  readonly field?: ClubProfileField;
  readonly onSaved: (fields: ClubProfileFields) => void;
}) {
  const [draft, setDraft] = useState({
    label: field?.label ?? "",
    help: field?.help ?? "",
    kind: field?.kind ?? ("short-text" as const),
    options: [...(field?.options ?? [])],
    unit: field?.unit ?? "",
    filledBy: field?.filledBy ?? ("player" as const),
    audience: field?.audience ?? ("family" as const),
  });
  const [problem, setProblem] = useState<string>();
  const change = (next: Partial<typeof draft>) => {
    setDraft((current) => ({ ...current, ...next }));
    setProblem(undefined);
  };
  const save = useAction(
    async ({ idempotencyKey }) =>
      unwrap(
        await saveProfileFieldAction({
          ...draft,
          ...(field ? { id: field.id } : {}),
          options: draft.kind === "choice" ? draft.options : [],
          idempotencyKey,
        }),
      ),
    {
      messages: {
        success: field ? "Field changed" : "Field added to every player's page",
      },
      report: reportFailure("hq.people.field_save_failed"),
      onSuccess: onSaved,
      onError: (error) =>
        setProblem(messageOf(error, "The field wasn't saved. Try again.")),
    },
  );
  const audience = CLUB_FIELD_AUDIENCES.find(
    (item) => item.value === draft.audience,
  );
  return (
    <form
      className="people-form"
      onSubmit={(event) => {
        event.preventDefault();
        if (draft.kind === "choice" && draft.options.length < 2) {
          setProblem("Add at least two choices.");
          return;
        }
        void save.run();
      }}
    >
      <Field label="Name">
        <Input
          autoComplete="off"
          maxLength={60}
          onChange={(event) => change({ label: event.currentTarget.value })}
          placeholder="Block touch"
          required
          value={draft.label}
        />
      </Field>
      <Field
        hint={field ? "A field keeps its type once it exists." : undefined}
        label="Type of answer"
      >
        <Select
          disabled={Boolean(field)}
          onValueChange={(kind) =>
            change({ kind: (kind ?? "short-text") as typeof draft.kind })
          }
          options={CLUB_FIELD_KINDS}
          value={draft.kind}
        />
      </Field>
      {draft.kind === "choice" ? (
        <Field hint="Type one, then press Enter." label="Choices">
          <TokenInput
            aria-label="Choices"
            max={20}
            maxLength={60}
            onValueChange={(options) => change({ options })}
            placeholder="Left"
            value={draft.options}
          />
        </Field>
      ) : null}
      {draft.kind === "number" ? (
        <Field label="Unit" optional>
          <Input
            autoComplete="off"
            maxLength={12}
            onChange={(event) => change({ unit: event.currentTarget.value })}
            placeholder="in"
            value={draft.unit}
          />
        </Field>
      ) : null}
      <Field label="Who fills it in">
        <Select
          onValueChange={(value) => {
            const filledBy = (value ?? "player") as typeof draft.filledBy;
            change({
              filledBy,
              // Players always see what they fill in themselves.
              ...(filledBy === "player" && draft.audience === "staff"
                ? { audience: "family" as const }
                : {}),
            });
          }}
          options={CLUB_FIELD_FILLERS}
          value={draft.filledBy}
        />
      </Field>
      <Field hint={audience?.detail} label="Who sees it">
        <Select
          onValueChange={(value) =>
            change({
              audience: (value ?? "family") as typeof draft.audience,
            })
          }
          options={CLUB_FIELD_AUDIENCES.map(({ value, label }) => ({
            value,
            label,
            disabled: value === "staff" && draft.filledBy === "player",
          }))}
          value={draft.audience}
        />
      </Field>
      <Field label="Help for whoever fills it in" optional>
        <Input
          autoComplete="off"
          maxLength={160}
          onChange={(event) => change({ help: event.currentTarget.value })}
          value={draft.help}
        />
      </Field>
      {field?.audience === "public" && draft.audience !== "public" ? (
        <Notice tone="attention">
          Saving takes this field off your website for every player.
        </Notice>
      ) : null}
      {problem ? <Notice tone="danger">{problem}</Notice> : null}
      <DialogActions>
        <DialogClose>Cancel</DialogClose>
        <Button loading={save.showPending} type="submit" variant="primary">
          {field ? "Save the field" : "Add the field"}
        </Button>
      </DialogActions>
    </form>
  );
}
