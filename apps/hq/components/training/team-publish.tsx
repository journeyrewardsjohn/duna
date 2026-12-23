"use client";

import type { TrainingTeamsPublishCheck } from "@duna/api";
import { Icon } from "@duna/ui/icons";
import {
  Button,
  ConfirmSlot,
  DatePicker,
  Dialog,
  DialogActions,
  DialogClose,
  DialogContent,
  ErrorState,
  Field,
  Input,
  RadioGroup,
  RadioOption,
  Select,
  Skeleton,
  Textarea,
  useConfirm,
} from "@duna/ui/tideline";
import { minuteOfDayFromTime, wallTimeToInstant } from "@duna/scheduling";
import { useEffect, useState } from "react";
import {
  publishAction,
  publishCheckAction,
} from "@/app/(next)/(hq)/training/teams-actions";
import { unwrap } from "../money/money-action-result";
import { reportFailure } from "../team/team-report";
import {
  type Draft,
  invitationWords,
  publishAudience,
  publishTimeProblem,
  whenWords,
  zoneName,
} from "./teams-model";

type Check = TrainingTeamsPublishCheck;
type Problem = Check["problems"][number];
type Step = "check" | "when" | "not-placed";

/** Where a problem is fixed: a team's column, or a new team. */
export type FixTarget = { readonly teamId: string } | "new-team";

const report = reportFailure("hq.training_teams.publish_failed");

/**
 * "Publish…" (TEAMS-HQ): the publish check with every problem and where to
 * fix it; then Now or a date and time in the program's time zone; then the
 * not-placed choice (the club's note, an optional next program, or do not
 * notify). It notifies many people, so it ends in the strong confirmation,
 * inline in this dialog, saying how many players and guardians are told.
 */
export function PublishDialog({
  open,
  draft,
  nextPrograms,
  onClose,
  onFix,
  onPublished,
  onStale,
}: {
  readonly open: boolean;
  readonly draft: Draft;
  /** The club's other programs, for "next step" in the not-placed note. */
  readonly nextPrograms: readonly { id: string; title: string }[];
  readonly onClose: () => void;
  readonly onFix: (target: FixTarget) => void;
  readonly onPublished: (draft: Draft) => void;
  readonly onStale: (draft: Draft) => void;
}) {
  const inline = useConfirm({ presentation: "inline" });
  return (
    <Dialog
      {...inline.hostProps}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      open={open}
    >
      {open ? (
        <DialogContent
          className="tt-publish"
          description={`Publishing makes the teams final and tells everyone at once. Times are in ${zoneName(draft.timezone)}.`}
          title={`Publish ${draft.programTitle} teams`}
        >
          <ConfirmSlot confirm={inline}>
            <PublishSteps
              confirm={inline}
              draft={draft}
              nextPrograms={nextPrograms}
              onClose={onClose}
              onFix={onFix}
              onPublished={onPublished}
              onStale={onStale}
            />
          </ConfirmSlot>
        </DialogContent>
      ) : null}
    </Dialog>
  );
}

function fixLabel(problem: Problem, draft: Draft): string | undefined {
  const team = draft.teams.find((item) => item.id === problem.teamId);
  switch (problem.code) {
    case "no-teams":
      return "Add a team";
    case "team-without-head-coach":
      return team ? `Set ${team.name}'s head coach` : undefined;
    case "team-without-players":
      return team ? `Place players on ${team.name}` : undefined;
    case "team-over-limit":
      return team ? `Open ${team.name}` : undefined;
    default:
      return undefined;
  }
}

function PublishSteps({
  confirm,
  draft,
  nextPrograms,
  onClose,
  onFix,
  onPublished,
  onStale,
}: {
  readonly confirm: ReturnType<typeof useConfirm>;
  readonly draft: Draft;
  readonly nextPrograms: readonly { id: string; title: string }[];
  readonly onClose: () => void;
  readonly onFix: (target: FixTarget) => void;
  readonly onPublished: (draft: Draft) => void;
  readonly onStale: (draft: Draft) => void;
}) {
  const [check, setCheck] = useState<
    | { readonly state: "loading" }
    | { readonly state: "ok"; readonly data: Check }
    | {
        readonly state: "failed";
        readonly message: string;
        readonly reference?: string;
      }
  >({ state: "loading" });
  const [attempt, setAttempt] = useState(0);
  const [step, setStep] = useState<Step>("check");
  const [when, setWhen] = useState<"now" | "later">("now");
  const [date, setDate] = useState<string | null>(null);
  const [time, setTime] = useState("09:00");
  const [mode, setMode] = useState<"note" | "do-not-notify">(
    draft.notPlaced?.mode ?? "note",
  );
  const [note, setNote] = useState(
    draft.notPlaced?.mode === "note" ? draft.notPlaced.note : "",
  );
  const [nextProgram, setNextProgram] = useState<string>(
    draft.notPlaced?.mode === "note"
      ? (draft.notPlaced.nextProgramId ?? "none")
      : "none",
  );
  const [problem, setProblem] = useState<string | undefined>();

  useEffect(() => {
    let live = true;
    setCheck({ state: "loading" });
    void publishCheckAction(draft.programId)
      .then((result) => {
        if (!live) return;
        setCheck(
          result.ok
            ? { state: "ok", data: result.data }
            : {
                state: "failed",
                message: result.message,
                ...(result.reference ? { reference: result.reference } : {}),
              },
        );
      })
      .catch(() => {
        if (live) {
          setCheck({
            state: "failed",
            message:
              "Could not reach Duna. Check the connection and try again.",
          });
        }
      });
    return () => {
      live = false;
    };
  }, [draft.programId, draft.version, attempt]);

  if (check.state === "loading") {
    return (
      <div aria-busy="true" className="tt-publish__body" role="status">
        <Skeleton kind="lines" label="Checking the teams" lines={3} />
      </div>
    );
  }
  if (check.state === "failed") {
    return (
      <ErrorState
        compact
        message={check.message}
        onRetry={() => setAttempt((n) => n + 1)}
        reference={check.reference}
        title="Could not check the teams"
      />
    );
  }

  const { data } = check;
  const notPlacedCount = data.counts.attendedNotPlaced;
  const blocking = data.problems.filter(
    (item) => item.code !== "not-placed-choice-required",
  );
  const steps: Step[] = [
    "check",
    "when",
    ...(notPlacedCount > 0 ? (["not-placed"] as const) : []),
  ];
  const at = steps.indexOf(step);
  const last = at === steps.length - 1;
  const notify = mode === "note";
  const toldNotPlaced = notPlacedCount > 0 && notify;
  const guardians = data.guardians
    ? toldNotPlaced
      ? data.guardians.withNotPlaced
      : data.guardians.placed
    : undefined;
  const audience = publishAudience(
    draft,
    { count: notPlacedCount, notify: toldNotPlaced },
    guardians,
  );
  const guardianClause =
    audience.guardians === undefined
      ? "their guardians"
      : `${audience.guardians} verified ${audience.guardians === 1 ? "guardian" : "guardians"}`;
  const instant =
    when === "later" && date
      ? (() => {
          try {
            return wallTimeToInstant(
              date,
              minuteOfDayFromTime(time),
              draft.timezone,
            );
          } catch {
            return undefined;
          }
        })()
      : undefined;
  const publishAt =
    when === "later" && instant !== undefined
      ? new Date(instant).toISOString()
      : undefined;

  const next = () => {
    if (step === "when" && when === "later") {
      const reason = publishTimeProblem(instant, Date.now());
      if (reason) return setProblem(reason);
    }
    if (step === "not-placed" && mode === "note" && !note.trim()) {
      return setProblem(
        "Write the note the people who were not placed will read, or choose not to notify them.",
      );
    }
    setProblem(undefined);
    if (!last) return setStep(steps[at + 1]!);
    void review();
  };

  const review = async () => {
    const notPlaced =
      notPlacedCount === 0
        ? undefined
        : mode === "do-not-notify"
          ? { mode: "do-not-notify" as const }
          : {
              mode: "note" as const,
              note: note.trim(),
              ...(nextProgram !== "none" ? { nextProgramId: nextProgram } : {}),
            };
    const whenText = publishAt
      ? whenWords(publishAt, draft.timezone)
      : undefined;
    const outcome = await confirm.run({
      tier: "strong",
      title: publishAt
        ? `Publish the teams on ${whenText}?`
        : "Publish the teams now?",
      description: publishAt
        ? "The teams are frozen until then. Unschedule to make changes."
        : draft.asksToAccept
          ? "The teams become final. A player joins the program when the family accepts; the team coaches become program coaches now."
          : "The teams become final: placed players join the program and the team coaches become program coaches.",
      scope: `${data.counts.teams} ${data.counts.teams === 1 ? "team" : "teams"}, ${data.counts.placed} placed ${data.counts.placed === 1 ? "player" : "players"}`,
      recipients: `${audience.players} ${audience.players === 1 ? "player" : "players"}: ${audience.sentence}`,
      consequence: `Each person gets one notification, "Tryout results are in", ${publishAt ? `at ${whenText}` : "now"}. ${draft.asksToAccept ? `${invitationWords(draft)} ` : ""}Notifications cannot be taken back; after publishing, changes are confirmed one at a time.`,
      verb: publishAt
        ? `Schedule for ${whenText}`
        : `Publish and notify ${audience.players} ${audience.players === 1 ? "player" : "players"}`,
      cancelLabel: "Not yet",
      agentConfirm: publishAt
        ? `Schedules ${draft.programTitle}'s teams to publish at ${publishAt}, notifying ${audience.players} players and ${guardianClause}`
        : `Publishes ${draft.programTitle}'s teams now and notifies ${audience.players} players and ${guardianClause}`,
      perform: async () => {
        const write = unwrap(
          await publishAction({
            programId: draft.programId,
            version: draft.version,
            ...(publishAt ? { publishAt } : {}),
            ...(notPlaced ? { notPlaced } : {}),
          }),
        );
        if (write.outcome === "stale") {
          onStale(write.draft);
          throw new Error(
            "Someone else changed the teams while you were publishing. Nothing was published or sent; check the teams and publish again.",
          );
        }
        return write.draft;
      },
      success: publishAt
        ? `Teams scheduled for ${whenText}`
        : "Teams published. Everyone is being told.",
      report,
    });
    if (outcome.status === "done") {
      onPublished(outcome.result as Draft);
      onClose();
    }
  };

  return (
    <div className="tt-publish__body">
      <ol aria-label="Steps" className="tt-steps">
        {steps.map((item, index) => (
          <li
            aria-current={item === step ? "step" : undefined}
            data-done={index < at || undefined}
            key={item}
          >
            {item === "check"
              ? "Check"
              : item === "when"
                ? "When"
                : "Not placed"}
          </li>
        ))}
      </ol>

      {step === "check" ? (
        <>
          {blocking.length === 0 ? (
            <div className="tt-publish__ready" role="status">
              <Icon name="check" />
              <p>
                <span className="tr-num">{data.counts.teams}</span>{" "}
                {data.counts.teams === 1 ? "team" : "teams"} with a head coach
                and players ·{" "}
                <span className="tr-num">{data.counts.placed}</span> placed
                {data.guardians ? (
                  <>
                    {" · "}
                    <span className="tr-num">{data.guardians.placed}</span>{" "}
                    {data.guardians.placed === 1
                      ? "verified guardian"
                      : "verified guardians"}{" "}
                    told
                  </>
                ) : null}
              </p>
            </div>
          ) : (
            <p className="tt-problem" role="alert">
              {`Fix ${blocking.length === 1 ? "this" : `these ${blocking.length} things`} before publishing.`}
            </p>
          )}
          {data.problems.length > 0 ? (
            <ul aria-label="Problems" className="tt-problems">
              {data.problems.map((item, index) => {
                const label = fixLabel(item, draft);
                const choice = item.code === "not-placed-choice-required";
                return (
                  <li
                    data-blocking={choice ? undefined : "true"}
                    key={`${item.code}-${item.teamId ?? index}`}
                  >
                    <Icon name={choice ? "info" : "alert"} />
                    <span>{item.message}</span>
                    {choice ? (
                      <span className="tr-quiet">
                        You choose in the last step.
                      </span>
                    ) : label ? (
                      <Button
                        onClick={() =>
                          onFix(
                            item.teamId ? { teamId: item.teamId } : "new-team",
                          )
                        }
                        size="sm"
                        variant="ghost"
                      >
                        {label}
                      </Button>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          ) : null}
        </>
      ) : null}

      {step === "when" ? (
        <div className="tt-form">
          <RadioGroup
            aria-label="When to publish"
            onValueChange={(value) => {
              setWhen(value as "now" | "later");
              setProblem(undefined);
            }}
            value={when}
          >
            <RadioOption
              description="Everyone is told as soon as you confirm."
              label="Now"
              value="now"
            />
            <RadioOption
              description="Everyone finds out together at the time you set. Until then the teams are frozen."
              label="At a set time"
              value="later"
            />
          </RadioGroup>
          {when === "later" ? (
            <div className="tt-form__when">
              <Field label="Date">
                <DatePicker onValueChange={setDate} value={date} />
              </Field>
              <Field hint={zoneName(draft.timezone)} label="Time">
                <Input
                  onChange={(event) => setTime(event.currentTarget.value)}
                  type="time"
                  value={time}
                />
              </Field>
            </div>
          ) : null}
        </div>
      ) : null}

      {step === "not-placed" ? (
        <div className="tt-form">
          <p className="tt-affected">
            {`${notPlacedCount} ${notPlacedCount === 1 ? "person came and is" : "people came and are"} not on a team: ${data.attendedNotPlaced
              .slice(0, 6)
              .map((person) => person.displayName)
              .join(
                ", ",
              )}${notPlacedCount > 6 ? ` and ${notPlacedCount - 6} more` : ""}.`}
          </p>
          <RadioGroup
            aria-label="What people who were not placed hear"
            onValueChange={(value) => {
              setMode(value as "note" | "do-not-notify");
              setProblem(undefined);
            }}
            value={mode}
          >
            <RadioOption
              description="They get the same neutral notification and, when they open it, your note. No team, nothing public."
              label="Send the club's note"
              value="note"
            />
            <RadioOption
              description="They get no notification and no result. Talk to them yourself."
              label="Do not notify them"
              value="do-not-notify"
            />
          </RadioGroup>
          {mode === "note" ? (
            <>
              <Field label="The club's note">
                <Textarea
                  maxLength={1000}
                  onChange={(event) => setNote(event.currentTarget.value)}
                  placeholder="Thank you for trying out…"
                  rows={4}
                  value={note}
                />
              </Field>
              <Field label="Next step" optional>
                <Select
                  onValueChange={(value) => setNextProgram(value ?? "none")}
                  options={[
                    { value: "none", label: "No next program" },
                    ...nextPrograms.map((program) => ({
                      value: program.id,
                      label: program.title,
                    })),
                  ]}
                  value={nextProgram}
                />
              </Field>
            </>
          ) : null}
        </div>
      ) : null}

      {problem ? (
        <p className="tt-problem" role="alert">
          {problem}
        </p>
      ) : null}

      <DialogActions>
        {at > 0 ? (
          <Button
            onClick={() => {
              setProblem(undefined);
              setStep(steps[at - 1]!);
            }}
            variant="ghost"
          >
            Back
          </Button>
        ) : (
          <DialogClose>Cancel</DialogClose>
        )}
        <Button
          disabled={blocking.length > 0 || !draft.canPublish}
          onClick={next}
          variant="primary"
        >
          {last ? "Review and publish…" : "Continue"}
        </Button>
      </DialogActions>
    </div>
  );
}
