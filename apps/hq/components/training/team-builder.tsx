"use client";

import type { TrainingTeamsRevealPreview } from "@duna/api";
import { Icon } from "@duna/ui/icons";
import {
  Avatar,
  Button,
  Chip,
  Dialog,
  DialogActions,
  DialogClose,
  DialogContent,
  EmptyResults,
  ErrorState,
  errorToast,
  Field,
  Input,
  Menu,
  MenuContent,
  MenuGroup,
  MenuGroupLabel,
  MenuItem,
  MenuSeparator,
  MenuTrigger,
  RadioGroup,
  RadioOption,
  SearchField,
  Select,
  Skeleton,
  Textarea,
  toast,
  useAction,
  useConfirm,
} from "@duna/ui/tideline";
import {
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  draftWriteAction,
  revealPreviewAction,
  teamChangesAction,
  unschedulePublishAction,
} from "@/app/(next)/(hq)/training/teams-actions";
import { unwrap } from "../money/money-action-result";
import { reportFailure } from "../team/team-report";
import { InvitationRow } from "./team-invitation";
import { type FixTarget, PublishDialog } from "./team-publish";
import {
  answerLabels,
  applyOp,
  type Change,
  changeWords,
  colourOf,
  type ColourKey,
  declineReasonLabels,
  type Draft,
  type DraftOp,
  type DraftPlayer,
  type DraftTeam,
  headCoachOf,
  isFull,
  isQuiet,
  MAX_TEAMS,
  nextColour,
  noticeWords,
  opProblem,
  type Person,
  playerLimitWords,
  savedAtWords,
  scoreWords,
  teamColours,
  teamOfPlayer,
  whenWords,
  whoIsTold,
  zoneName,
} from "./teams-model";

const report = reportFailure("hq.training_teams.write_failed");

export interface CoachOption {
  readonly personId: string;
  readonly displayName: string;
}

type SaveState =
  | { readonly kind: "idle" }
  | { readonly kind: "saving" }
  | { readonly kind: "saved"; readonly at: Date }
  | {
      readonly kind: "failed";
      readonly message: string;
      readonly retry: () => void;
    };

/* ----------------------------------------------------- the save pipeline */

/**
 * Every change saves at once, one write at a time, each with the version
 * the screen last heard from the server. The screen shows the change
 * straight away (the pending changes over the server's draft); a stale
 * answer replaces the draft and says someone else changed the teams.
 */
function useDraftWriter(initial: Draft) {
  const server = useRef(initial);
  const pending = useRef<DraftOp[]>([]);
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const [draft, setDraft] = useState(initial);
  const [save, setSave] = useState<SaveState>({ kind: "idle" });
  const show = useCallback(() => {
    setDraft(pending.current.reduce(applyOp, server.current));
  }, []);

  const replace = useCallback(
    (next: Draft) => {
      server.current = next;
      pending.current = [];
      show();
      setSave({ kind: "idle" });
    },
    [show],
  );

  const write = useCallback(
    (op: DraftOp): Promise<"saved" | "stale" | "failed" | "refused"> => {
      const current = pending.current.reduce(applyOp, server.current);
      const problem = opProblem(current, op);
      if (problem) {
        errorToast(problem);
        return Promise.resolve("refused");
      }
      pending.current = [...pending.current, op];
      show();
      setSave({ kind: "saving" });
      const send = async () => {
        const settle = () => {
          pending.current = pending.current.filter((item) => item !== op);
        };
        let answer: Awaited<ReturnType<typeof draftWriteAction>>;
        try {
          answer = await draftWriteAction({
            programId: server.current.programId,
            version: server.current.version,
            op,
          });
        } catch {
          answer = {
            ok: false,
            code: "failed",
            message:
              "Could not reach Duna. Nothing was changed; check the connection and try again.",
          };
        }
        settle();
        if (!answer.ok) {
          show();
          const failure = answer;
          errorToast(failure.message, {
            ...(failure.reference ? { reference: failure.reference } : {}),
          });
          setSave({
            kind: "failed",
            message: failure.message,
            retry: () => void write(op),
          });
          return "failed" as const;
        }
        const { outcome, draft: fresh } = answer.data;
        if (outcome === "stale") {
          server.current = fresh;
          pending.current = [];
          show();
          toast("Someone else changed the teams", {
            description:
              "You're looking at the latest version. Your last change was not saved; make it again if you still want it.",
          });
          setSave({ kind: "saved", at: new Date() });
          return "stale" as const;
        }
        server.current = applyOp(fresh, op);
        show();
        if (pending.current.length === 0) {
          setSave({ kind: "saved", at: new Date() });
        }
        return "saved" as const;
      };
      const run = queue.current.then(send, send);
      queue.current = run;
      return run;
    },
    [show],
  );

  return { draft, save, write, replace, version: () => server.current.version };
}

/* ------------------------------------------------------- pointer dragging */

interface DragState {
  readonly personId: string;
  readonly name: string;
  readonly from: string;
  readonly x: number;
  readonly y: number;
  readonly over?: string;
}

/**
 * Drag a player by their handle to a team or back to the list. Pointer
 * events (mouse, pen, touch); Escape cancels. The keyboard path is each
 * row's "Move to…" menu.
 */
function usePointerDrag(onDrop: (personId: string, target: string) => void) {
  const [drag, setDrag] = useState<DragState | undefined>();
  const start = useRef<{ x: number; y: number; moved: boolean } | undefined>(
    undefined,
  );
  const latest = useRef(drag);
  latest.current = drag;

  useEffect(() => {
    if (!drag) return;
    const cancel = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        start.current = undefined;
        setDrag(undefined);
      }
    };
    window.addEventListener("keydown", cancel);
    return () => window.removeEventListener("keydown", cancel);
  }, [drag]);

  const targetAt = (x: number, y: number) =>
    (
      document
        .elementFromPoint(x, y)
        ?.closest("[data-drop]") as HTMLElement | null
    )?.dataset.drop;

  const handleProps = (player: DraftPlayer, from: string) => ({
    onPointerDown: (event: ReactPointerEvent<HTMLElement>) => {
      if (event.button !== 0) return;
      event.currentTarget.setPointerCapture(event.pointerId);
      start.current = { x: event.clientX, y: event.clientY, moved: false };
      setDrag({
        personId: player.person.personId,
        name: player.person.displayName,
        from,
        x: event.clientX,
        y: event.clientY,
      });
    },
    onPointerMove: (event: ReactPointerEvent<HTMLElement>) => {
      const origin = start.current;
      if (!origin || !latest.current) return;
      if (
        !origin.moved &&
        Math.hypot(event.clientX - origin.x, event.clientY - origin.y) < 4
      ) {
        return;
      }
      origin.moved = true;
      const over = targetAt(event.clientX, event.clientY);
      setDrag({
        ...latest.current,
        x: event.clientX,
        y: event.clientY,
        ...(over ? { over } : {}),
      });
    },
    onPointerUp: (event: ReactPointerEvent<HTMLElement>) => {
      const origin = start.current;
      const current = latest.current;
      start.current = undefined;
      setDrag(undefined);
      if (!origin?.moved || !current) return;
      const target = targetAt(event.clientX, event.clientY);
      if (target && target !== current.from) onDrop(current.personId, target);
    },
    onPointerCancel: () => {
      start.current = undefined;
      setDrag(undefined);
    },
  });

  return {
    drag: drag && start.current?.moved ? drag : undefined,
    handleProps,
  };
}

/* ------------------------------------------------------------ the builder */

/**
 * The team builder (TEAMS-HQ): the people not on a team on the left, a
 * column per team (name, colour, limit, head coach, assistants, players).
 * Drag a player, or use each row's "Move to…". Every change saves at once
 * with the draft's version. Scheduled: frozen until unscheduled. Published:
 * the same screen, and each add, move, removal or coach change is
 * confirmed one at a time, saying who is told.
 */
export function TeamBuilder({
  initial,
  changes: initialChanges,
  changesFailed = false,
  coaches,
  nextPrograms,
}: {
  readonly initial: Draft;
  readonly changes?: readonly Change[];
  /** The history could not be read (the builder still works). */
  readonly changesFailed?: boolean;
  readonly coaches: readonly CoachOption[];
  readonly nextPrograms: readonly { id: string; title: string }[];
}) {
  const { draft, save, write, replace, version } = useDraftWriter(initial);
  const confirm = useConfirm();
  const [changes, setChanges] = useState<readonly Change[] | undefined>(
    initialChanges,
  );
  const [query, setQuery] = useState("");
  const [teamDialog, setTeamDialog] = useState<
    { mode: "create" } | { mode: "edit"; team: DraftTeam } | undefined
  >();
  const [removing, setRemoving] = useState<DraftPlayer | undefined>();
  const [publishing, setPublishing] = useState(false);
  const [previewing, setPreviewing] = useState(false);
  const published = draft.status === "published";
  const scheduled = draft.status === "scheduled";
  const frozen = scheduled;

  const refreshChanges = useCallback(async () => {
    const result = await teamChangesAction(draft.programId);
    if (result.ok) setChanges(result.data.items);
  }, [draft.programId]);

  /** A change: at once in a draft; confirmed (saying who is told) once published. */
  const change = useCallback(
    async (op: DraftOp, confirmTitle?: string, verb?: string) => {
      if (!published || isQuiet(op)) {
        const result = await write(op);
        if (published && result === "saved") void refreshChanges();
        return result;
      }
      const outcome = await confirm.run({
        tier: "confirm",
        title: confirmTitle ?? "Make this change?",
        description: "The teams are published, so this change is final.",
        affected: whoIsTold(draft, op),
        verb: verb ?? "Make the change",
        cancelLabel: "Not now",
        agentConfirm: `${confirmTitle ?? "Changes a published team"} (${whoIsTold(draft, op)})`,
        perform: async () => {
          const result = await write(op);
          if (result === "failed") {
            throw new Error("Could not save the change. Nothing was sent.");
          }
          return result;
        },
        report,
      });
      if (outcome.status === "done") void refreshChanges();
      return outcome.status === "done" ? "saved" : "refused";
    },
    [confirm, draft, published, refreshChanges, write],
  );

  const placeOrMove = useCallback(
    (personId: string, target: string) => {
      const name =
        [
          ...draft.unplaced,
          ...draft.teams.flatMap((team) => team.players),
        ].find((player) => player.person.personId === personId)?.person
          .displayName ?? "this player";
      const current = teamOfPlayer(draft, personId);
      if (target === "unplaced") {
        if (!current) return;
        if (published) {
          const player = current.players.find(
            (item) => item.person.personId === personId,
          );
          if (player) setRemoving(player);
          return;
        }
        void change({ kind: "unplace", personId });
        return;
      }
      const team = draft.teams.find((item) => item.id === target);
      if (!team || team.id === current?.id) return;
      void change(
        current
          ? { kind: "move", personId, teamId: team.id }
          : { kind: "place", personId, teamId: team.id },
        current
          ? `Move ${name} to ${team.name}?`
          : `Add ${name} to ${team.name}?`,
        current ? `Move to ${team.name}` : `Add to ${team.name}`,
      );
    },
    [change, draft, published],
  );

  const { drag, handleProps } = usePointerDrag(placeOrMove);

  const unschedule = useAction(
    async () =>
      unwrap(
        await unschedulePublishAction({
          programId: draft.programId,
          version: version(),
        }),
      ),
    {
      messages: { error: "Could not unschedule the teams." },
      onSuccess: (result) => {
        replace(result.draft);
        if (result.outcome === "stale") {
          toast("Someone else changed the teams", {
            description: "You're looking at the latest version.",
          });
        } else {
          toast("Unscheduled. The teams are a draft again; nobody was told.");
        }
      },
      report,
    },
  );

  const fix = (target: FixTarget) => {
    setPublishing(false);
    window.setTimeout(() => {
      if (target === "new-team") {
        document.getElementById("tt-new-team")?.focus();
        return;
      }
      const column = document.getElementById(`team-${target.teamId}`);
      column?.scrollIntoView({ block: "nearest", inline: "nearest" });
      column?.focus();
    }, 50);
  };

  const unplaced = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return needle
      ? draft.unplaced.filter((player) =>
          player.person.displayName.toLowerCase().includes(needle),
        )
      : draft.unplaced;
  }, [draft.unplaced, query]);
  const everyone =
    draft.unplaced.length +
    draft.teams.reduce((sum, team) => sum + team.players.length, 0);
  const came =
    draft.unplaced.filter((player) => player.attended).length +
    draft.teams.reduce(
      (sum, team) =>
        sum + team.players.filter((player) => player.attended).length,
      0,
    );
  const placedCount = everyone - draft.unplaced.length;
  const firstUse = draft.teams.length === 0 && !published;

  const moveTargets = (player: DraftPlayer, from: string) => (
    <MoveMenu
      disabled={frozen}
      from={from}
      onMove={(target) => placeOrMove(player.person.personId, target)}
      player={player}
      published={published}
      teams={draft.teams}
    />
  );

  return (
    <div className="tt-builder" data-dragging={drag ? "true" : undefined}>
      <div className="tt-toolbar">
        <SaveStatus draft={draft} save={save} />
        <div className="tt-toolbar__actions">
          <Button
            disabled={placedCount === 0}
            onClick={() => setPreviewing(true)}
            size="sm"
            variant="secondary"
          >
            <Icon name="eye" />
            Preview the reveal
          </Button>
          {scheduled ? (
            <Button {...unschedule.buttonProps} size="sm" variant="primary">
              Unschedule
            </Button>
          ) : !published && draft.canPublish ? (
            <Button
              disabled={draft.teams.length === 0}
              onClick={() => setPublishing(true)}
              size="sm"
              variant="primary"
            >
              Publish…
            </Button>
          ) : null}
        </div>
      </div>

      {scheduled && draft.publishAt ? (
        <p className="tt-banner" role="status">
          <Icon name="clock" />
          {`Scheduled to publish ${whenWords(draft.publishAt, draft.timezone)} ${zoneName(draft.timezone, new Date(draft.publishAt))}. The teams are frozen; unschedule to make changes.`}
        </p>
      ) : null}
      {published ? (
        <p className="tt-banner" role="status">
          <Icon name="check" />
          {`Published${draft.publishedAt ? ` ${whenWords(draft.publishedAt, draft.timezone)}` : ""}${draft.publishedBy ? ` by ${draft.publishedBy.displayName}` : ""}. Adding, moving or removing a player and changing a coach are confirmed one at a time.`}
        </p>
      ) : null}
      {!draft.canPublish && !published ? (
        <p className="tr-quiet">
          Only an owner, a manager or the program&apos;s lead coach can publish.
        </p>
      ) : null}

      {firstUse ? <HowItWorks /> : null}

      {draft.teams.length > 0 ? (
        <InvitationRow draft={draft} frozen={frozen} write={write} />
      ) : null}

      <div className="tt-board">
        <section
          aria-labelledby="unplaced-title"
          className="tt-column tt-column--unplaced"
          data-drop="unplaced"
          data-over={drag?.over === "unplaced" || undefined}
        >
          <header className="tt-column__head">
            <h2 className="tt-column__title" id="unplaced-title">
              Not on a team
              <span className="tt-count">{draft.unplaced.length}</span>
            </h2>
            <p className="tr-quiet tt-num-line">
              <span className="tr-num">{everyone}</span> on the tryout lists ·{" "}
              <span className="tr-num">{came}</span> came
            </p>
          </header>
          {draft.unplaced.length > 0 ? (
            <SearchField
              label="Find a player"
              onValueChange={setQuery}
              placeholder="A name"
              value={query}
            />
          ) : null}
          {draft.unplaced.length === 0 ? (
            <p className="tr-quiet tt-column__empty">
              {everyone === 0
                ? "Nobody is on a tryout list yet. People who sign up for the program's tryouts appear here."
                : "Everyone on the tryout lists is on a team."}
            </p>
          ) : unplaced.length === 0 ? (
            <EmptyResults onClear={() => setQuery("")} query={query} />
          ) : (
            <ul aria-label="Not on a team" className="tt-players">
              {unplaced.map((player) => (
                <PlayerRow
                  drag={frozen ? undefined : handleProps(player, "unplaced")}
                  dragging={drag?.personId === player.person.personId}
                  key={player.person.personId}
                  menu={moveTargets(player, "unplaced")}
                  player={player}
                />
              ))}
            </ul>
          )}
          <p className="tr-quiet tt-column__foot">
            Coach score out of 5, the average across the program&apos;s tryouts.
            Staff only.
          </p>
        </section>

        {draft.teams.map((team) => (
          <TeamColumn
            change={change}
            coaches={coaches}
            dragOver={drag?.over === team.id}
            dragging={drag?.personId}
            frozen={frozen}
            handleProps={handleProps}
            key={team.id}
            moveTargets={moveTargets}
            onDelete={() =>
              void confirm.run({
                tier: "confirm",
                destructive: true,
                title: `Delete ${team.name}?`,
                description:
                  team.players.length > 0
                    ? `Its ${team.players.length} ${team.players.length === 1 ? "player goes" : "players go"} back to the list of people not on a team.`
                    : "It has no players.",
                affected: "Nobody is notified: the teams are a draft.",
                verb: `Delete ${team.name}`,
                cancelLabel: "Keep team",
                agentConfirm: `Deletes the draft team ${team.name}`,
                perform: async () => {
                  const result = await write({
                    kind: "delete-team",
                    teamId: team.id,
                  });
                  if (result === "failed") {
                    throw new Error("Could not delete the team.");
                  }
                  return result;
                },
                report,
              })
            }
            onEdit={() => setTeamDialog({ mode: "edit", team })}
            programId={draft.programId}
            published={published}
            team={team}
          />
        ))}

        {!published && draft.teams.length < MAX_TEAMS ? (
          <div className="tt-column tt-column--new">
            <Button
              disabled={frozen}
              id="tt-new-team"
              onClick={() => setTeamDialog({ mode: "create" })}
              variant="secondary"
            >
              <Icon name="plus" />
              New team
            </Button>
            <p className="tr-quiet">
              Name, colour and an optional player limit. Up to {MAX_TEAMS}{" "}
              teams.
            </p>
          </div>
        ) : null}
      </div>

      {draft.declined.length > 0 ? (
        <section aria-labelledby="declined-title" className="hqs-section">
          <header className="tt-section-head">
            <h2 className="tr-h2" id="declined-title">
              Declined
            </h2>
            <span className="tr-quiet">Staff only</span>
          </header>
          <ul aria-label="Declined" className="tr-rows">
            {draft.declined.map((item) => {
              const team = draft.teams.find((t) => t.id === item.teamId);
              return (
                <li
                  className="tr-row"
                  key={`${item.person.personId}-${item.teamId}`}
                >
                  <div className="tr-row__main">
                    <span className="tr-row__name">
                      {item.person.displayName}
                    </span>
                    <span className="tr-quiet tt-num-line">
                      {[
                        team ? `Said no to ${team.name}` : "Said no",
                        declineReasonLabels[item.reason],
                        whenWords(item.answeredAt, draft.timezone),
                      ].join(" · ")}
                    </span>
                    {item.note ? (
                      <span className="tt-note-line">{item.note}</span>
                    ) : null}
                  </div>
                  {item.steppedTo ? (
                    <Chip tone="positive">{`Took ${item.steppedTo.name}`}</Chip>
                  ) : null}
                </li>
              );
            })}
          </ul>
        </section>
      ) : null}

      {published ? (
        <section aria-labelledby="changes-title" className="hqs-section">
          <header className="tt-section-head">
            <h2 className="tr-h2" id="changes-title">
              Changes
            </h2>
            <span className="tr-quiet">Since publishing, newest first</span>
          </header>
          {changes === undefined ? (
            <p className="tr-quiet">
              {changesFailed
                ? "The history could not be loaded. Reload to try again; the builder still works."
                : "Loading the history…"}
            </p>
          ) : changes.length === 0 ? (
            <p className="tr-quiet">No changes since publishing.</p>
          ) : (
            <ul aria-label="Changes" className="tr-rows">
              {changes.map((item) => (
                <li className="tr-row" key={item.id}>
                  <div className="tr-row__main">
                    <span className="tr-row__name">
                      {changeWords(item, draft.teams)}
                    </span>
                    <span className="tr-quiet tt-num-line">
                      {[
                        whenWords(item.createdAt, draft.timezone),
                        item.actor ? `by ${item.actor.displayName}` : undefined,
                        noticeWords(item.noticeCount),
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </span>
                    {item.note ? (
                      <span className="tt-note-line">{`Private note: ${item.note}`}</span>
                    ) : null}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      ) : null}

      {drag ? (
        <div
          aria-hidden="true"
          className="tt-ghost"
          style={
            { translate: `${drag.x + 12}px ${drag.y + 12}px` } as CSSProperties
          }
        >
          {drag.name}
        </div>
      ) : null}

      <TeamDialog
        draft={draft}
        onClose={() => setTeamDialog(undefined)}
        state={teamDialog}
        write={change}
      />
      <RemoveDialog
        draft={draft}
        onClose={() => setRemoving(undefined)}
        player={removing}
        write={async (op) => {
          const result = await write(op);
          if (result === "saved") void refreshChanges();
          return result;
        }}
      />
      <PublishDialog
        draft={draft}
        nextPrograms={nextPrograms}
        onClose={() => setPublishing(false)}
        onFix={fix}
        onPublished={(next) => {
          replace(next);
          if (next.status === "published") void refreshChanges();
        }}
        onStale={replace}
        open={publishing}
      />
      <RevealPreview
        draft={draft}
        onClose={() => setPreviewing(false)}
        open={previewing}
      />
      {confirm.dialog}
    </div>
  );
}

/* ------------------------------------------------------------- the parts */

function SaveStatus({ draft, save }: { draft: Draft; save: SaveState }) {
  const label =
    draft.status === "published"
      ? "Published"
      : draft.status === "scheduled"
        ? "Scheduled"
        : "Draft";
  return (
    <p aria-live="polite" className="tt-save" role="status">
      <span className="tt-save__state">{label}</span>
      {save.kind === "saving" ? (
        <span>· Saving…</span>
      ) : save.kind === "saved" ? (
        <span className="tt-num-line">{`· saved ${savedAtWords(save.at)}`}</span>
      ) : save.kind === "failed" ? (
        <>
          <span className="tt-save__failed">· Could not save</span>
          <Button onClick={save.retry} size="sm" variant="ghost">
            Try again
          </Button>
        </>
      ) : draft.status === "draft" ? (
        <span className="tr-quiet">· every change saves as you go</span>
      ) : null}
    </p>
  );
}

function HowItWorks() {
  const steps: readonly [string, string][] = [
    ["Tryout", "Players sign up; coaches mark who came, score and add notes."],
    [
      "Draft teams",
      "Name teams, pick a colour, set a head coach and assistants, place players. Saved as you go. Staff only.",
    ],
    [
      "Publish",
      "Now, or at a set time so everyone finds out together. Publishing makes the teams final.",
    ],
    [
      "Reveal",
      "One notification each; a junior's guardians get it too. Coaches see their roster in Duna Pro.",
    ],
    [
      "After publishing",
      "Add or move a player at any time. They get a quiet notice, not a second reveal.",
    ],
  ];
  return (
    <ol aria-label="How teams work" className="tt-how">
      {steps.map(([title, words]) => (
        <li key={title}>
          <span className="tt-how__title">{title}</span>
          <span className="tr-quiet">{words}</span>
        </li>
      ))}
    </ol>
  );
}

function PlayerRow({
  player,
  menu,
  drag,
  dragging,
  note,
}: {
  readonly player: DraftPlayer;
  readonly menu: ReactNode;
  readonly drag?: ReturnType<ReturnType<typeof usePointerDrag>["handleProps"]>;
  readonly dragging?: boolean;
  readonly note?: string;
}) {
  const score = scoreWords(player.averageScore);
  return (
    <li className="tt-player" data-dragging={dragging || undefined}>
      {drag ? (
        <span
          aria-hidden="true"
          className="tt-grip"
          title="Drag to a team"
          {...drag}
        >
          <Icon name="sort" />
        </span>
      ) : null}
      <Avatar
        decorative
        name={player.person.displayName}
        size="xs"
        {...(player.person.avatarUrl ? { src: player.person.avatarUrl } : {})}
      />
      <span className="tt-player__name">
        {player.person.displayName}
        {!player.attended ? (
          <span className="tr-quiet">Did not attend</span>
        ) : null}
        {player.interest ? (
          <span className="tr-quiet">{`Hopes for ${player.interest.title}`}</span>
        ) : null}
        {player.answer ? (
          <span className="tt-answer" data-answer={player.answer}>
            <Icon name={player.answer === "accepted" ? "check" : "clock"} />
            {answerLabels[player.answer]}
          </span>
        ) : null}
        {note ? <span className="tr-quiet">{note}</span> : null}
      </span>
      {player.attended && score ? (
        <span
          aria-label={`Coach score ${score} out of 5`}
          className="tt-score-figure"
        >
          {score}
        </span>
      ) : null}
      {menu}
    </li>
  );
}

function MoveMenu({
  player,
  from,
  teams,
  published,
  disabled,
  onMove,
}: {
  readonly player: DraftPlayer;
  readonly from: string;
  readonly teams: readonly DraftTeam[];
  readonly published: boolean;
  readonly disabled: boolean;
  readonly onMove: (target: string) => void;
}) {
  const others = teams.filter((team) => team.id !== from);
  return (
    <Menu onAction={(value) => onMove(String(value))}>
      <MenuTrigger
        aria-label={`Move ${player.person.displayName} to…`}
        disabled={disabled}
        iconOnly
        size="sm"
        variant="ghost"
      >
        <Icon name="more" />
      </MenuTrigger>
      <MenuContent>
        <MenuGroup>
          <MenuGroupLabel>
            {from === "unplaced" ? "Place on" : "Move to"}
          </MenuGroupLabel>
          {others.length === 0 ? (
            <MenuItem disabled value="none">
              No other team yet
            </MenuItem>
          ) : (
            others.map((team) => (
              <MenuItem disabled={isFull(team)} key={team.id} value={team.id}>
                {isFull(team) ? `${team.name} (full)` : team.name}
              </MenuItem>
            ))
          )}
        </MenuGroup>
        {from !== "unplaced" ? (
          <>
            <MenuSeparator />
            <MenuItem value="unplaced">
              {published ? "Remove from the team…" : "Back to not on a team"}
            </MenuItem>
          </>
        ) : null}
      </MenuContent>
    </Menu>
  );
}

function TeamColumn({
  programId,
  team,
  coaches,
  published,
  frozen,
  dragOver,
  dragging,
  handleProps,
  moveTargets,
  change,
  onEdit,
  onDelete,
}: {
  readonly programId: string;
  readonly team: DraftTeam;
  readonly coaches: readonly CoachOption[];
  readonly published: boolean;
  readonly frozen: boolean;
  readonly dragOver: boolean;
  readonly dragging?: string;
  readonly handleProps: ReturnType<typeof usePointerDrag>["handleProps"];
  readonly moveTargets: (player: DraftPlayer, from: string) => ReactNode;
  readonly change: (
    op: DraftOp,
    confirmTitle?: string,
    verb?: string,
  ) => Promise<unknown>;
  readonly onEdit: () => void;
  readonly onDelete: () => void;
}) {
  const colour = colourOf(team.colourKey);
  const head = headCoachOf(team);
  const assistants = team.coaches.filter((coach) => coach.role === "assistant");
  const onTeam = new Set(team.coaches.map((coach) => coach.person.personId));
  const choices = coaches.filter((coach) => !onTeam.has(coach.personId));
  const asPerson = (coach: CoachOption): Person => ({
    personId: coach.personId,
    displayName: coach.displayName,
  });
  const titleId = `team-${team.id}-title`;
  return (
    <section
      aria-labelledby={titleId}
      className="tt-column tt-team"
      data-drop={frozen ? undefined : team.id}
      data-over={dragOver || undefined}
      id={`team-${team.id}`}
      style={{ "--tt-team": colour.token } as CSSProperties}
      tabIndex={-1}
    >
      <header className="tt-column__head">
        <h2 className="tt-column__title" id={titleId}>
          <span aria-hidden="true" className="tt-swatch" />
          {team.name}
          <span className="tt-count tt-num-line">{playerLimitWords(team)}</span>
        </h2>
        <Menu
          onAction={(value) => {
            if (value === "edit") onEdit();
            if (value === "delete") onDelete();
          }}
        >
          <MenuTrigger
            aria-label={`More for ${team.name}`}
            disabled={frozen}
            iconOnly
            size="sm"
            variant="ghost"
          >
            <Icon name="more" />
          </MenuTrigger>
          <MenuContent>
            <MenuItem value="edit">Edit team…</MenuItem>
            {!published ? (
              <MenuItem value="delete">Delete team…</MenuItem>
            ) : null}
          </MenuContent>
        </Menu>
      </header>

      {team.stepDownTeam ? (
        <p className="tr-quiet tt-step-down">
          {`If cost or travel is the problem, Duna offers ${team.stepDownTeam.name}${team.stepDownTeam.programId === programId ? "" : ` (${team.stepDownTeam.programTitle})`} when it has room.`}
        </p>
      ) : null}

      <div className="tt-team__group">
        <h3 className="tt-group-label">Coaches</h3>
        <ul aria-label={`${team.name} coaches`} className="tt-coaches">
          {[...(head ? [head] : []), ...assistants].map((coach) => (
            <li className="tt-coach" key={coach.person.personId}>
              <Avatar decorative name={coach.person.displayName} size="xs" />
              <span className="tt-player__name">
                {coach.person.displayName}
                <span className="tr-quiet">
                  {coach.role === "head" ? "Head coach" : "Assistant"}
                </span>
              </span>
              <Menu
                onAction={(value) => {
                  const name = coach.person.displayName;
                  if (value === "head") {
                    void change(
                      {
                        kind: "set-coach",
                        teamId: team.id,
                        person: coach.person,
                        role: "head",
                      },
                      `Make ${name} ${team.name}'s head coach?`,
                      "Make head coach",
                    );
                  }
                  if (value === "assistant") {
                    void change(
                      {
                        kind: "set-coach",
                        teamId: team.id,
                        person: coach.person,
                        role: "assistant",
                      },
                      `Make ${name} an assistant on ${team.name}?`,
                      "Make assistant",
                    );
                  }
                  if (value === "remove") {
                    void change(
                      {
                        kind: "remove-coach",
                        teamId: team.id,
                        personId: coach.person.personId,
                      },
                      `Remove ${name} from ${team.name}?`,
                      "Remove coach",
                    );
                  }
                }}
              >
                <MenuTrigger
                  aria-label={`More for ${coach.person.displayName}`}
                  disabled={frozen}
                  iconOnly
                  size="sm"
                  variant="ghost"
                >
                  <Icon name="more" />
                </MenuTrigger>
                <MenuContent>
                  {coach.role === "assistant" ? (
                    <MenuItem value="head">Make head coach</MenuItem>
                  ) : published ? null : (
                    <MenuItem value="assistant">Make assistant</MenuItem>
                  )}
                  {coach.role === "head" && published ? (
                    <MenuItem disabled value="none">
                      A published team keeps a head coach: set a new one
                    </MenuItem>
                  ) : (
                    <MenuItem value="remove">Remove from the team</MenuItem>
                  )}
                </MenuContent>
              </Menu>
            </li>
          ))}
        </ul>
        <CoachPicker
          choices={choices}
          disabled={frozen}
          label={head ? "Add an assistant" : "Set a head coach"}
          onPick={(coach) =>
            void change(
              {
                kind: "set-coach",
                teamId: team.id,
                person: asPerson(coach),
                role: head ? "assistant" : "head",
              },
              head
                ? `Add ${coach.displayName} as an assistant on ${team.name}?`
                : `Make ${coach.displayName} ${team.name}'s head coach?`,
              head ? "Add assistant" : "Set head coach",
            )
          }
        />
        {head && choices.length > 0 ? (
          <CoachPicker
            choices={choices}
            disabled={frozen}
            label="Change the head coach"
            onPick={(coach) =>
              void change(
                {
                  kind: "set-coach",
                  teamId: team.id,
                  person: asPerson(coach),
                  role: "head",
                },
                `Make ${coach.displayName} ${team.name}'s head coach?`,
                "Set head coach",
              )
            }
            quiet
          />
        ) : null}
      </div>

      <div className="tt-team__group">
        <h3 className="tt-group-label">Players</h3>
        {team.players.length === 0 ? (
          <p className="tr-quiet">No players yet.</p>
        ) : (
          <ul aria-label={`${team.name} players`} className="tt-players">
            {team.players.map((player) => (
              <PlayerRow
                drag={frozen ? undefined : handleProps(player, team.id)}
                dragging={dragging === player.person.personId}
                key={player.person.personId}
                menu={moveTargets(player, team.id)}
                player={player}
              />
            ))}
          </ul>
        )}
        {!frozen ? (
          <p aria-hidden="true" className="tt-drop">
            {isFull(team) ? "Full" : "Drop a player here"}
          </p>
        ) : null}
      </div>
    </section>
  );
}

function CoachPicker({
  choices,
  label,
  disabled,
  quiet = false,
  onPick,
}: {
  readonly choices: readonly CoachOption[];
  readonly label: string;
  readonly disabled: boolean;
  readonly quiet?: boolean;
  readonly onPick: (coach: CoachOption) => void;
}) {
  return (
    <Menu
      onAction={(value) => {
        const coach = choices.find((item) => item.personId === value);
        if (coach) onPick(coach);
      }}
    >
      <MenuTrigger disabled={disabled} size="sm" variant="ghost">
        {quiet ? null : <Icon name="plus" />}
        {label}
      </MenuTrigger>
      <MenuContent>
        {choices.length === 0 ? (
          <MenuItem disabled value="none">
            No other staff to choose. Add coaches in Team.
          </MenuItem>
        ) : (
          choices.map((coach) => (
            <MenuItem key={coach.personId} value={coach.personId}>
              {coach.displayName}
            </MenuItem>
          ))
        )}
      </MenuContent>
    </Menu>
  );
}

/* --------------------------------------------------------------- dialogs */

function TeamDialog({
  state,
  draft,
  write,
  onClose,
}: {
  readonly state:
    { mode: "create" } | { mode: "edit"; team: DraftTeam } | undefined;
  readonly draft: Draft;
  readonly write: (op: DraftOp) => Promise<unknown>;
  readonly onClose: () => void;
}) {
  const team = state?.mode === "edit" ? state.team : undefined;
  return (
    <Dialog
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      open={state !== undefined}
    >
      {state ? (
        <DialogContent
          description={
            team
              ? draft.status === "published"
                ? "Renaming or recolouring a published team is recorded in Changes. Nobody is notified."
                : "The teams are a draft: nobody sees this yet."
              : "Staff only until you publish."
          }
          title={team ? `Edit ${team.name}` : "New team"}
        >
          <TeamFields
            draft={draft}
            key={team?.id ?? "new"}
            onClose={onClose}
            team={team}
            write={write}
          />
        </DialogContent>
      ) : null}
    </Dialog>
  );
}

function TeamFields({
  team,
  draft,
  write,
  onClose,
}: {
  readonly team?: DraftTeam;
  readonly draft: Draft;
  readonly write: (op: DraftOp) => Promise<unknown>;
  readonly onClose: () => void;
}) {
  const [name, setName] = useState(team?.name ?? "");
  const [colour, setColour] = useState<ColourKey>(
    team?.colourKey ?? nextColour(draft.teams),
  );
  const [limit, setLimit] = useState(
    team?.playerLimit ? String(team.playerLimit) : "",
  );
  const [stepDown, setStepDown] = useState(
    team?.stepDownTeam?.teamId ?? "none",
  );
  const lowerTeams = draft.teamChoices.filter(
    (choice) => choice.teamId !== team?.id,
  );
  const [problem, setProblem] = useState<string | undefined>();
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    const trimmed = name.trim();
    if (!trimmed) return setProblem("Give the team a name.");
    if (trimmed.length > 60)
      return setProblem("Keep the name to 60 characters.");
    const parsed = limit.trim() ? Number(limit) : undefined;
    if (
      parsed !== undefined &&
      (!Number.isInteger(parsed) || parsed < 1 || parsed > 60)
    ) {
      return setProblem("A player limit is a whole number from 1 to 60.");
    }
    if (team && parsed !== undefined && parsed < team.players.length) {
      return setProblem(
        `${team.name} has ${team.players.length} players: move some off before setting a lower limit.`,
      );
    }
    setProblem(undefined);
    setBusy(true);
    try {
      if (!team) {
        await write({
          kind: "create-team",
          name: trimmed,
          colourKey: colour,
          ...(parsed ? { playerLimit: parsed } : {}),
        });
      } else {
        if (trimmed !== team.name) {
          await write({ kind: "rename", teamId: team.id, name: trimmed });
        }
        if (colour !== team.colourKey) {
          await write({ kind: "recolour", teamId: team.id, colourKey: colour });
        }
        if ((parsed ?? null) !== (team.playerLimit ?? null)) {
          await write({
            kind: "limit",
            teamId: team.id,
            playerLimit: parsed ?? null,
          });
        }
        const lower = stepDown === "none" ? null : stepDown;
        if (lower !== (team.stepDownTeam?.teamId ?? null)) {
          await write({
            kind: "step-down",
            teamId: team.id,
            stepDownTeamId: lower,
          });
        }
      }
      onClose();
    } finally {
      setBusy(false);
    }
  };
  return (
    <form
      className="tt-form"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      <Field error={problem} label="Name">
        <Input
          maxLength={60}
          onChange={(event) => setName(event.currentTarget.value)}
          placeholder="Tide"
          value={name}
        />
      </Field>
      <Field label="Colour">
        <RadioGroup
          className="tt-colours"
          inline
          onValueChange={(value) => setColour(value as ColourKey)}
          value={colour}
        >
          {teamColours.map((item) => (
            <RadioOption
              key={item.key}
              label={
                <span className="tt-colour">
                  <span
                    aria-hidden="true"
                    className="tt-swatch"
                    style={{ "--tt-team": item.token } as CSSProperties}
                  />
                  {item.label}
                </span>
              }
              value={item.key}
            />
          ))}
        </RadioGroup>
      </Field>
      <Field hint="Leave empty for no limit." label="Player limit" optional>
        <Input
          inputMode="numeric"
          max={60}
          min={1}
          onChange={(event) => setLimit(event.currentTarget.value)}
          type="number"
          value={limit}
        />
      </Field>
      {team && lowerTeams.length > 0 ? (
        <Field
          hint="Offered when a family declines over cost or travel, and only while that team has room."
          info="Used when families accept or decline their place. They see the other team, what it costs and how many places are left, and can take it in one step."
          label="Team to offer instead"
          optional
        >
          <Select
            onValueChange={(value) => setStepDown(value ?? "none")}
            options={[
              { value: "none", label: "Offer nothing" },
              ...lowerTeams.map((choice) => ({
                value: choice.teamId,
                label:
                  choice.programId === draft.programId
                    ? choice.name
                    : `${choice.name} (${choice.programTitle})`,
              })),
            ]}
            value={stepDown}
          />
        </Field>
      ) : null}
      <DialogActions>
        <DialogClose>Cancel</DialogClose>
        <Button loading={busy} type="submit" variant="primary">
          {team ? "Save team" : "Add team"}
        </Button>
      </DialogActions>
    </form>
  );
}

function RemoveDialog({
  player,
  draft,
  write,
  onClose,
}: {
  readonly player: DraftPlayer | undefined;
  readonly draft: Draft;
  readonly write: (op: DraftOp) => Promise<string>;
  readonly onClose: () => void;
}) {
  const [note, setNote] = useState("");
  const [problem, setProblem] = useState<string | undefined>();
  const team = player ? teamOfPlayer(draft, player.person.personId) : undefined;
  const remove = useAction(
    async () => {
      if (!player) throw new Error("No player chosen.");
      const result = await write({
        kind: "unplace",
        personId: player.person.personId,
        note: note.trim(),
      });
      if (result !== "saved") {
        throw new Error("The removal was not saved.");
      }
      return result;
    },
    {
      onSuccess: () => {
        setNote("");
        onClose();
      },
    },
  );
  return (
    <Dialog
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      open={player !== undefined}
    >
      {player ? (
        <DialogContent
          description="The teams are published, so this is final."
          title={`Remove ${player.person.displayName} from ${team?.name ?? "the team"}?`}
        >
          <form
            className="tt-form"
            noValidate
            onSubmit={(event) => {
              event.preventDefault();
              if (!note.trim()) {
                return setProblem("Write a private note saying why.");
              }
              setProblem(undefined);
              void remove.run();
            }}
          >
            <p className="tt-affected">
              {whoIsTold(draft, {
                kind: "unplace",
                personId: player.person.personId,
              })}
            </p>
            <Field
              error={problem}
              hint="Staff only. Kept in Changes."
              label="Private note"
            >
              <Textarea
                maxLength={1000}
                onChange={(event) => setNote(event.currentTarget.value)}
                rows={3}
                value={note}
              />
            </Field>
            <DialogActions>
              <DialogClose>Keep on the team</DialogClose>
              <Button
                data-agent-confirm={`Removes ${player.person.displayName} from the published team ${team?.name ?? ""}; their result is withdrawn and nobody is notified`}
                loading={remove.pending}
                type="submit"
                variant="danger"
              >
                Remove from the team
              </Button>
            </DialogActions>
          </form>
        </DialogContent>
      ) : null}
    </Dialog>
  );
}

type PreviewState =
  | { readonly state: "loading" }
  | { readonly state: "ok"; readonly data: TrainingTeamsRevealPreview }
  | {
      readonly state: "failed";
      readonly message: string;
      readonly reference?: string;
    };

/**
 * "Preview the reveal": what the chosen placed player would see, read from
 * the saved draft (`previewReveal`), so it is the player's own view:
 * juniors as "Ada L.", the program's next practice.
 */
function RevealPreview({
  open,
  draft,
  onClose,
}: {
  readonly open: boolean;
  readonly draft: Draft;
  readonly onClose: () => void;
}) {
  const placed = draft.teams.flatMap((team) =>
    team.players.map((player) => ({ player, team })),
  );
  const [chosen, setChosen] = useState<string | undefined>();
  const [attempt, setAttempt] = useState(0);
  const [preview, setPreview] = useState<PreviewState>({ state: "loading" });
  const pick =
    placed.find((item) => item.player.person.personId === chosen) ?? placed[0];
  const personId = pick?.player.person.personId;

  useEffect(() => {
    if (!open || !personId) return;
    let live = true;
    setPreview({ state: "loading" });
    void revealPreviewAction({ programId: draft.programId, personId })
      .then((result) => {
        if (!live) return;
        setPreview(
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
          setPreview({
            state: "failed",
            message:
              "Could not reach Duna. Check the connection and try again.",
          });
        }
      });
    return () => {
      live = false;
    };
  }, [attempt, draft.programId, draft.version, open, personId]);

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
          description="Read-only. Before opening it, everyone's notification says only “Tryout results are in”."
          title="Preview the reveal"
        >
          {pick ? (
            <div className="tt-preview">
              <Field label="Player">
                <Select
                  onValueChange={(value) => setChosen(value ?? undefined)}
                  options={placed.map((item) => ({
                    value: item.player.person.personId,
                    label: `${item.player.person.displayName} (${item.team.name})`,
                  }))}
                  value={pick.player.person.personId}
                />
              </Field>
              {preview.state === "loading" ? (
                <div aria-busy="true" role="status">
                  <Skeleton kind="lines" label="Reading the reveal" lines={4} />
                </div>
              ) : preview.state === "failed" ? (
                <ErrorState
                  compact
                  message={preview.message}
                  onRetry={() => setAttempt((n) => n + 1)}
                  reference={preview.reference}
                  title="Could not show the preview"
                />
              ) : (
                <RevealCard preview={preview.data} />
              )}
              {draft.status !== "published" ? (
                <p className="tr-quiet">Nothing is sent until you publish.</p>
              ) : null}
            </div>
          ) : (
            <p className="tr-quiet">Place a player on a team to preview.</p>
          )}
          <DialogActions>
            <DialogClose>Close preview</DialogClose>
          </DialogActions>
        </DialogContent>
      ) : null}
    </Dialog>
  );
}

function RevealCard({
  preview,
}: {
  readonly preview: TrainingTeamsRevealPreview;
}) {
  const { team, person, firstPractice } = preview;
  const teammates = team.players
    .filter((item) => item.personId !== person.personId)
    .map((item) => item.displayName);
  const colour = colourOf(team.colourKey);
  return (
    <article
      aria-label={`What ${person.displayName} sees`}
      className="tt-reveal"
      style={{ "--tt-team": colour.token } as CSSProperties}
    >
      <p className="tt-reveal__eyebrow">{`${person.displayName}, you made`}</p>
      <p className="tt-reveal__team">
        <span aria-hidden="true" className="tt-swatch" />
        {team.name}
      </p>
      <dl className="tt-reveal__facts">
        <div>
          <dt>Head coach</dt>
          <dd>{team.headCoach?.displayName ?? "Not set yet"}</dd>
        </div>
        {team.assistants.length > 0 ? (
          <div>
            <dt>{team.assistants.length === 1 ? "Assistant" : "Assistants"}</dt>
            <dd>
              {team.assistants.map((coach) => coach.displayName).join(", ")}
            </dd>
          </div>
        ) : null}
        <div>
          <dt>{`Teammates (${teammates.length})`}</dt>
          <dd>{teammates.length > 0 ? teammates.join(", ") : "None yet"}</dd>
        </div>
        <div>
          <dt>First practice</dt>
          <dd className="tt-num-line">
            {firstPractice
              ? [
                  `${whenWords(firstPractice.startsAt, firstPractice.timezone)} ${zoneName(firstPractice.timezone, new Date(firstPractice.startsAt))}`,
                  firstPractice.venueName,
                ]
                  .filter(Boolean)
                  .join(" · ")
              : "Nothing on the program's calendar yet"}
          </dd>
        </div>
      </dl>
      <p className="tr-quiet">Then the team page.</p>
    </article>
  );
}
