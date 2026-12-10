"use client";

import type {
  MarketingAudienceDetail,
  MarketingAudiencePerson,
  MarketingAudiencePreview,
} from "@duna/api";
import { report } from "@duna/observability";
import { Icon } from "@duna/ui/icons";
import {
  Button,
  Chip,
  Choice,
  Field,
  IconButton,
  Input,
  Notice,
  NumberInput,
  Segmented,
  Select,
  useAction,
  useDebouncedValue,
  useLeaveGuard,
} from "@duna/ui/tideline";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  previewAudienceAction,
  saveAudienceAction,
} from "@/app/(next)/(hq)/marketing/actions";
import {
  audienceInWords,
  factOptions,
  handPickedRule,
  membershipWords,
  newRule,
  operatorWords,
  paymentStateWords,
  peopleCount,
  pendingFactsWords,
  personTypeWords,
  type FactKey,
  type RuleOperator,
  type RuleRow,
  registrationStatusWords,
  type RuleReference,
  ruleFromRows,
  ruleRowProblem,
  rowsFromRule,
} from "./marketing-model";
import { failureMessage, unwrap } from "./marketing-result";

type Mode = "static" | "dynamic" | "hybrid";

let rowSequence = 0;
const nextRowId = () => `rule-${(rowSequence += 1)}`;

/**
 * Create an audience, or save a new revision of one (H-MARKETING): a name,
 * how membership works (people chosen by hand, live rules, or both), the
 * rules as sentences, and a live count of who is in it before anything is
 * saved. Saving never sends a message or charges anyone. Live rules need an
 * owner or manager; payment rules only appear for people who may see club
 * money (the server enforces both).
 */
export function AudienceEditor({
  people,
  references = [],
  canUseRules,
  canSeePaymentRules,
  audience,
}: {
  readonly people: readonly MarketingAudiencePerson[];
  /** Events and offerings a "registered for" rule can name. */
  readonly references?: readonly RuleReference[];
  readonly canUseRules: boolean;
  readonly canSeePaymentRules: boolean;
  /** Present: save a new revision of this audience. */
  readonly audience?: MarketingAudienceDetail;
}) {
  const router = useRouter();
  const initialRules = useMemo(
    () =>
      audience?.ruleAst
        ? rowsFromRule(audience.ruleAst, () => nextRowId())
        : ({
            kind: "rows",
            match: "all",
            rows: [newRule(nextRowId())],
          } as const),
    [audience],
  );
  const advanced = initialRules.kind === "advanced";
  const [name, setName] = useState(audience?.name ?? "");
  const [mode, setMode] = useState<Mode>(
    audience?.mode ?? (canUseRules ? "dynamic" : "static"),
  );
  const [match, setMatch] = useState<"all" | "any">(
    initialRules.kind === "rows" ? initialRules.match : "all",
  );
  const [rows, setRows] = useState<readonly RuleRow[]>(
    initialRules.kind === "rows" && initialRules.rows.length
      ? initialRules.rows
      : [newRule(nextRowId())],
  );
  const [included, setIncluded] = useState<readonly string[]>(
    audience?.includePersonIds ?? [],
  );
  const [excluded, setExcluded] = useState<readonly string[]>(
    audience?.excludePersonIds ?? [],
  );
  const [query, setQuery] = useState("");
  const [nameProblem, setNameProblem] = useState<string>();
  const [saved, setSaved] = useState(false);
  const start = useRef(
    JSON.stringify({ name, mode, match, rows, included, excluded }),
  );
  const dirty =
    !saved &&
    JSON.stringify({ name, mode, match, rows, included, excluded }) !==
      start.current;
  useLeaveGuard(dirty);

  const usesRules = mode !== "static";
  const usesPeople = mode !== "dynamic";
  const ruleAst = !usesRules
    ? handPickedRule
    : advanced
      ? audience?.ruleAst
      : ruleFromRows(match, rows);
  const rowProblems = usesRules && !advanced ? rows.map(ruleRowProblem) : [];
  const definitionReady =
    rowProblems.every((problem) => !problem) &&
    (mode !== "static" || included.length > 0);

  const definition = useMemo(
    () => ({
      mode,
      ruleAst,
      includePersonIds: usesPeople ? included : [],
      excludePersonIds: mode === "hybrid" ? excluded : [],
    }),
    [mode, ruleAst, usesPeople, included, excluded],
  );
  const debounced = useDebouncedValue(JSON.stringify(definition));
  const [preview, setPreview] = useState<MarketingAudiencePreview>();
  const [previewError, setPreviewError] = useState<string>();
  const [previewing, setPreviewing] = useState(false);
  const sequence = useRef(0);
  useEffect(() => {
    if (!definitionReady) {
      setPreview(undefined);
      return;
    }
    const current = ++sequence.current;
    setPreviewing(true);
    void previewAudienceAction(JSON.parse(debounced)).then((result) => {
      if (current !== sequence.current) return;
      setPreviewing(false);
      if (result.ok) {
        setPreview(result.data);
        setPreviewError(undefined);
      } else {
        setPreview(undefined);
        setPreviewError(result.message);
      }
    });
  }, [debounced, definitionReady]);

  const byId = useMemo(
    () => new Map(people.map((person) => [person.id, person])),
    [people],
  );
  const shownPeople = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return needle
      ? people.filter((person) =>
          `${person.displayName} ${person.homeMarket ?? ""} ${person.roles.join(" ")}`
            .toLowerCase()
            .includes(needle),
        )
      : people;
  }, [people, query]);

  const save = useAction(
    async ({ idempotencyKey }) =>
      unwrap(
        await saveAudienceAction({
          ...(audience ? { audienceId: audience.id } : {}),
          name,
          ...definition,
          idempotencyKey,
        }),
      ),
    {
      report,
      messages: {
        success: (result) =>
          audience
            ? `Revision ${result.revision} of ${result.name} saved`
            : `${result.name} saved`,
      },
      onSuccess: (result) => {
        setSaved(true);
        router.push(`/marketing/audiences/${result.id}`);
      },
    },
  );

  const submit = () => {
    const problem =
      name.trim().length < 2
        ? "Give the audience a name of at least two letters."
        : undefined;
    setNameProblem(problem);
    if (problem || !definitionReady) return;
    void save.run();
  };

  const offered = factOptions.filter(
    (option) => !option.payment || canSeePaymentRules,
  );
  const toggle = (
    list: readonly string[],
    setList: (next: readonly string[]) => void,
    id: string,
    on: boolean,
  ) => setList(on ? [...new Set([...list, id])] : list.filter((x) => x !== id));

  const words = audienceInWords({
    mode,
    ruleAst,
    references,
    includeCount: usesPeople ? included.length : 0,
    excludeCount: mode === "hybrid" ? excluded.length : 0,
  });

  return (
    <form
      aria-label={
        audience ? `New revision of ${audience.name}` : "New audience"
      }
      className="mk-form mk-editor"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
    >
      <div className="mk-editor__main">
        <fieldset className="mk-fieldset">
          <legend>The audience</legend>
          <Field
            error={nameProblem}
            hint={
              audience
                ? "The name stays; a new revision changes who is in it."
                : "A name your staff will recognise when they choose it."
            }
            label="Name"
          >
            <Input
              disabled={Boolean(audience)}
              maxLength={140}
              onValueChange={(value) => setName(String(value ?? ""))}
              placeholder="Juniors' parents"
              value={name}
            />
          </Field>
          {canUseRules && !audience ? (
            <Field label="Who is in it">
              <Segmented
                block
                onValueChange={(value) => setMode(value as Mode)}
                options={[
                  { value: "dynamic", label: "Live rules" },
                  { value: "hybrid", label: "Rules and people" },
                  { value: "static", label: "Chosen people" },
                ]}
                value={mode}
              />
            </Field>
          ) : !canUseRules && !audience ? (
            <p className="mk-quiet">
              You can choose people by hand. Audiences that follow live rules
              need an owner or manager.
            </p>
          ) : null}
        </fieldset>

        {usesRules ? (
          <fieldset className="mk-fieldset">
            <legend>Rules</legend>
            {advanced ? (
              <Notice tone="info" title="This audience has nested rules">
                They are kept exactly as they are when you save. To change them,
                create a new audience.
              </Notice>
            ) : (
              <>
                <Field label="People who match">
                  <Segmented
                    onValueChange={(value) => setMatch(value as "all" | "any")}
                    options={[
                      { value: "all", label: "Every rule" },
                      { value: "any", label: "Any rule" },
                    ]}
                    value={match}
                  />
                </Field>
                <ol aria-label="Rules" className="mk-rules">
                  {rows.map((row, index) => (
                    <RuleEditor
                      index={index}
                      key={row.id}
                      offered={offered}
                      onChange={(next) =>
                        setRows(rows.map((r) => (r.id === row.id ? next : r)))
                      }
                      onRemove={
                        rows.length > 1
                          ? () => setRows(rows.filter((r) => r.id !== row.id))
                          : undefined
                      }
                      problem={rowProblems[index]}
                      references={references}
                      row={row}
                    />
                  ))}
                </ol>
                {rows.length < 8 ? (
                  <div>
                    <Button
                      onClick={() => setRows([...rows, newRule(nextRowId())])}
                      size="sm"
                      variant="secondary"
                    >
                      Add a rule
                    </Button>
                  </div>
                ) : null}
              </>
            )}
          </fieldset>
        ) : null}

        {usesPeople ? (
          <fieldset className="mk-fieldset">
            <legend>
              {mode === "static" ? "People" : "Add or leave out people"}
            </legend>
            <p className="mk-quiet">
              {mode === "static"
                ? "Choose who belongs in it."
                : "Someone you leave out is never in it, even if the rules match them."}
            </p>
            <Field label="Find a person">
              <Input
                onValueChange={(value) => setQuery(String(value ?? ""))}
                placeholder="Name, place or role"
                type="search"
                value={query}
              />
            </Field>
            <p className="mk-quiet" role="status">
              {`${peopleCount(included.length)} chosen`}
              {mode === "hybrid" ? ` · ${excluded.length} left out` : ""}
              {query ? ` · ${shownPeople.length} match “${query}”` : ""}
            </p>
            {people.length === 0 ? (
              <p className="mk-quiet">
                Nobody is connected to the club yet, so there&apos;s nobody to
                choose.
              </p>
            ) : (
              <ul aria-label="People" className="mk-people">
                {shownPeople.map((person) => (
                  <li className="mk-person" key={person.id}>
                    <Choice
                      variant="row"
                      checked={included.includes(person.id)}
                      description={[
                        person.roles.join(", "),
                        person.isMinor ? "junior" : "",
                        person.homeMarket ?? "",
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                      label={person.displayName}
                      onCheckedChange={(checked) => {
                        toggle(
                          included,
                          setIncluded,
                          person.id,
                          checked === true,
                        );
                        if (checked === true)
                          setExcluded(excluded.filter((x) => x !== person.id));
                      }}
                    />
                    {mode === "hybrid" ? (
                      <Choice
                        checked={excluded.includes(person.id)}
                        label="Leave out"
                        onCheckedChange={(checked) => {
                          toggle(
                            excluded,
                            setExcluded,
                            person.id,
                            checked === true,
                          );
                          if (checked === true)
                            setIncluded(
                              included.filter((x) => x !== person.id),
                            );
                        }}
                      />
                    ) : null}
                  </li>
                ))}
                {shownPeople.length === 0 ? (
                  <li className="mk-quiet">Nobody matches “{query}”.</li>
                ) : null}
              </ul>
            )}
          </fieldset>
        ) : null}
      </div>

      <aside
        aria-label="Who is in it"
        aria-live="polite"
        className="mk-editor__aside"
      >
        <p className="mk-eyebrow">Who is in it</p>
        <p className="mk-words">{words}</p>
        <p className="mk-count">
          <span className="td-num">
            {preview ? preview.estimatedSize.toLocaleString("en-US") : "–"}
          </span>{" "}
          {preview
            ? `of ${preview.candidateCount.toLocaleString("en-US")} people at the club`
            : previewing
              ? "Counting…"
              : definitionReady
                ? ""
                : "Finish the rules to count"}
        </p>
        {preview && preview.memberIds.length ? (
          <ul aria-label="Some of the people in it" className="mk-names">
            {preview.memberIds.map((id) => (
              <li key={id}>{byId.get(id)?.displayName ?? "Club member"}</li>
            ))}
            {preview.estimatedSize > preview.memberIds.length ? (
              <li className="mk-quiet">
                and {preview.estimatedSize - preview.memberIds.length} more
              </li>
            ) : null}
          </ul>
        ) : null}
        {preview?.unavailableFactKeys.length ? (
          <Notice tone="warning" title="Some rules can't be checked yet">
            Duna can&apos;t check{" "}
            {pendingFactsWords(preview.unavailableFactKeys)} yet, so nobody
            matches those rules for now.
          </Notice>
        ) : null}
        {previewError ? (
          <Notice role="alert" tone="danger">
            {previewError}
          </Notice>
        ) : null}
        {save.status === "error" ? (
          <Notice role="alert" tone="danger" title="Not saved">
            {failureMessage(
              save.error,
              "Something went wrong. Nothing was saved.",
            )}
            {save.reference ? ` Reference: ${save.reference}.` : ""}
          </Notice>
        ) : null}
        <Button
          disabled={!definitionReady}
          loading={save.showPending}
          type="submit"
          variant="primary"
        >
          {audience ? "Save new revision" : "Save audience"}
        </Button>
        <p className="mk-quiet">
          Saving never sends a message. Earlier revisions are kept.
        </p>
      </aside>
    </form>
  );
}

function RuleEditor({
  row,
  index,
  offered,
  references,
  problem,
  onChange,
  onRemove,
}: {
  readonly row: RuleRow;
  readonly index: number;
  readonly offered: typeof factOptions;
  readonly references: readonly RuleReference[];
  readonly problem?: string;
  readonly onChange: (row: RuleRow) => void;
  readonly onRemove?: () => void;
}) {
  const option = factOptions.find((entry) => entry.key === row.fact)!;
  const label = `Rule ${index + 1}`;
  return (
    <li className="mk-rule">
      <div className="mk-rule__fields">
        <Field label={`${label}: what`}>
          <Select
            onValueChange={(value) => {
              const fresh = newRule(
                row.id,
                (value ?? "person-type") as FactKey,
              );
              onChange(fresh);
            }}
            options={[
              ...offered.map((entry) => ({
                value: entry.key,
                label: entry.label,
              })),
              // A saved rule on a fact this person can't offer stays readable.
              ...(offered.some((entry) => entry.key === row.fact)
                ? []
                : [{ value: row.fact, label: option.label, disabled: true }]),
            ]}
            value={row.fact}
          />
        </Field>
        <Field label={`${label}: how`}>
          <Select
            onValueChange={(value) =>
              onChange({
                ...row,
                operator: (value ?? option.operators[0]) as RuleOperator,
              })
            }
            options={option.operators.map((operator) => ({
              value: operator,
              label: operatorWords[operator],
            }))}
            value={row.operator}
          />
        </Field>
        <RuleValue
          label={label}
          onChange={(value) => onChange({ ...row, value })}
          references={references}
          row={row}
          problem={problem}
        />
        {onRemove ? (
          <IconButton
            className="mk-rule__remove"
            label={`Remove rule ${index + 1}`}
            onClick={onRemove}
            variant="ghost"
          >
            <Icon name="close" size="control" />
          </IconButton>
        ) : null}
      </div>
      {option.pending ? (
        <p className="mk-quiet">
          Duna can&apos;t check this yet, so it matches nobody for now.
        </p>
      ) : null}
      {option.payment ? <Chip kind="taxonomy">Payment information</Chip> : null}
    </li>
  );
}

function RuleValue({
  row,
  label,
  references,
  problem,
  onChange,
}: {
  readonly row: RuleRow;
  readonly label: string;
  readonly references: readonly RuleReference[];
  readonly problem?: string;
  readonly onChange: (value: unknown) => void;
}) {
  const words = (map: Readonly<Record<string, string>>) =>
    Object.entries(map).map(([value, text]) => ({ value, label: text }));
  if (row.fact === "person-type")
    return (
      <Field error={problem} label={`${label}: who`}>
        <Select
          onValueChange={(value) => onChange(value ?? "player")}
          options={words(personTypeWords)}
          value={String(row.value)}
        />
      </Field>
    );
  if (row.fact === "membership-status")
    return (
      <Field error={problem} label={`${label}: membership`}>
        <Select
          onValueChange={(value) => onChange(value ?? "active")}
          options={words(membershipWords)}
          value={String(row.value)}
        />
      </Field>
    );
  if (row.fact === "payment-state")
    return (
      <Field error={problem} label={`${label}: payment`}>
        <Select
          onValueChange={(value) => onChange(value ?? "failed")}
          options={words(paymentStateWords)}
          value={String(row.value)}
        />
      </Field>
    );
  if (row.fact === "registration") {
    const value = (row.value ?? {}) as {
      kind?: "event" | "product";
      referenceId?: string;
      status?: string;
    };
    const kind = value.kind ?? "event";
    const choices = references.filter(
      (reference) => (reference.kind ?? "event") === kind,
    );
    return (
      <div className="mk-rule__registration">
        <Field label={`${label}: kind`}>
          <Select
            onValueChange={(next) =>
              onChange({ ...value, kind: next ?? "event", referenceId: "" })
            }
            options={[
              { value: "event", label: "An event" },
              { value: "product", label: "An offering" },
            ]}
            value={kind}
          />
        </Field>
        <Field error={problem} label={`${label}: which`}>
          <Select
            onValueChange={(next) =>
              onChange({ ...value, kind, referenceId: next ?? "" })
            }
            options={[
              {
                value: "",
                label: choices.length
                  ? "Choose one"
                  : kind === "event"
                    ? "No events yet"
                    : "No offerings yet",
                disabled: true,
              },
              ...choices.map((reference) => ({
                value: reference.id,
                label: reference.detail
                  ? `${reference.title} · ${reference.detail}`
                  : reference.title,
              })),
            ]}
            value={value.referenceId ?? ""}
          />
        </Field>
        <Field label={`${label}: state`}>
          <Select
            onValueChange={(next) =>
              onChange({ ...value, kind, status: next ?? "registered" })
            }
            options={Object.entries(registrationStatusWords).map(
              ([option, text]) => ({ value: option, label: text }),
            )}
            value={value.status ?? "registered"}
          />
        </Field>
      </div>
    );
  }
  if (row.fact === "last-activity-at")
    return (
      <Field error={problem} label={`${label}: date`}>
        <Input
          onValueChange={(value) =>
            onChange(value ? `${String(value)}T00:00:00.000Z` : "")
          }
          type="date"
          value={typeof row.value === "string" ? row.value.slice(0, 10) : ""}
        />
      </Field>
    );
  if (row.fact === "lifetime-value-minor")
    return (
      <Field error={problem} label={`${label}: amount in dollars`}>
        <NumberInput
          min={0}
          onValueChange={(value) => onChange(Math.round((value ?? 0) * 100))}
          value={Number(row.value) / 100}
        />
      </Field>
    );
  return (
    <Field error={problem} label={`${label}: how many`}>
      <NumberInput
        min={0}
        onValueChange={(value) => onChange(value ?? 0)}
        value={Number(row.value)}
      />
    </Field>
  );
}
