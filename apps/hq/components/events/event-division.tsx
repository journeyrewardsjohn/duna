"use client";

import type { OperatorDivisionDetail } from "@duna/api";
import { formatMoney } from "@duna/core";
import { Icon } from "@duna/ui/icons";
import {
  Button,
  Chip,
  ConfirmSlot,
  Dialog,
  DialogActions,
  DialogClose,
  DialogContent,
  Field,
  Input,
  MoneyInput,
  NumberInput,
  RadioGroup,
  RadioOption,
  SearchField,
  Select,
  Textarea,
  useAsyncSearch,
  useConfirm,
} from "@duna/ui/tideline";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import {
  addTeamAction,
  expandFieldAction,
  finalizeDivisionAction,
  makeDrawAction,
  recalculateSeedsAction,
  searchPlayersAction,
  swapPoolTeamsAction,
  type PlayerMatch,
} from "@/app/(next)/(hq)/events/actions";
import { unwrap } from "../money/money-action-result";
import { PageSection } from "../shell/page-header";
import { failed } from "./event-actions";
import {
  DivisionEntries,
  SelectionDialog,
  type SelectionChange,
} from "./event-entries";
import { MatchCard } from "./event-match";
import { MoveMatch, RecordResult } from "./event-schedule";
import { TeamBoard } from "./team-board";
import type { EventCapabilities } from "./events-capabilities";
import type {
  DivisionView,
  EventPermissions,
  EventView,
  MatchView,
  TeamView,
} from "./events-model";
import {
  DRAW_WORDS,
  type DrawFormat,
  drawFormatsFor,
  poolsOf,
  promotedBy,
  type PoolTeam,
} from "./division-model";
import { SEEDING_WORDS, type Seeding } from "./studio-model";

/**
 * One division's controls inside the event (Divisions and entries): where
 * it stands (entries closed, seeds, draw), the field and waitlist, seeds
 * recalculated, the field made bigger, a team added at the desk, the draw
 * made and its pools adjusted, and every match's court, time and result.
 * Each change says what it changes and asks first.
 */
export function EventDivision({
  view,
  division,
  detail,
  permissions,
  capabilities,
}: {
  readonly view: EventView;
  readonly division: DivisionView;
  readonly detail: OperatorDivisionDetail;
  readonly permissions: EventPermissions;
  readonly capabilities: EventCapabilities;
}) {
  const router = useRouter();
  const confirm = useConfirm();
  const [selection, setSelection] = useState<{
    team: TeamView;
    division: DivisionView;
    to: SelectionChange;
  } | null>(null);
  const [dialog, setDialog] = useState<"expand" | "draw" | "team" | null>(null);
  const [swap, setSwap] = useState<{ team: PoolTeam; pool: string } | null>(
    null,
  );
  const [moving, setMoving] = useState<MatchView | null>(null);
  const [scoring, setScoring] = useState<MatchView | null>(null);
  const editable =
    permissions.change &&
    view.status !== "cancelled" &&
    view.segment !== "past";
  // A draft hasn't opened entries yet; a published event closes them.
  const entriesNotOpen = view.status === "draft";
  const entriesClosed = !entriesNotOpen && !view.registrationOpen;
  const pools = useMemo(() => poolsOf(detail), [detail]);
  const formats = useMemo(() => drawFormatsFor(detail), [detail]);
  const seeding =
    SEEDING_WORDS[detail.division.seeding as Seeding] ??
    detail.division.seeding.replaceAll("-", " ");
  const pending = division.teams.filter((team) => team.selection === "pending");
  const refresh = (outcome: { status: string }) => {
    if (outcome.status === "done") router.refresh();
  };

  const finalize = (step: "seeds" | "draw") =>
    void confirm
      .run({
        tier: "confirm",
        title:
          step === "seeds"
            ? `Finalize the seeds for ${division.name}?`
            : `Finalize the draw for ${division.name}?`,
        description:
          step === "seeds"
            ? `The ${division.confirmed} teams' seeds are locked; the draw is made from them.`
            : "The pools and bracket are locked; matches can then be scheduled and published.",
        affected: "Players see them when the event is published and set live.",
        verb: step === "seeds" ? "Finalize seeds" : "Finalize draw",
        cancelLabel: "Not yet",
        agentConfirm: `Finalizes the ${step} for ${division.name}`,
        perform: async ({ idempotencyKey }) =>
          unwrap(
            await finalizeDivisionAction({
              sessionId: view.id,
              divisionId: division.id,
              step,
              idempotencyKey,
            }),
          ),
        success: step === "seeds" ? "Seeds are final" : "Draw is final",
        report: failed("hq.events.finalize_failed"),
      })
      .then(refresh);

  const recalculate = () =>
    void confirm
      .run({
        tier: "confirm",
        title: `Recalculate ${division.name}'s seeds?`,
        description: `Fully paid teams are ranked again by ${seeding.toLowerCase()}. The field and the waitlist follow the new order; seeds you set by hand stay.`,
        affected: entriesClosed
          ? "Teams see their new seed when the draw is published."
          : "While entries are open the order stays provisional; it is final when entries close.",
        verb: "Recalculate seeds",
        cancelLabel: "Keep the order",
        agentConfirm: `Recalculates the seeds of ${division.name}`,
        perform: async ({ idempotencyKey }) =>
          unwrap(
            await recalculateSeedsAction({
              sessionId: view.id,
              divisionId: division.id,
              idempotencyKey,
            }),
          ),
        success: (result: { provisional: boolean }) =>
          result.provisional
            ? "Seeds recalculated; final when entries close"
            : "Seeds recalculated",
        report: failed("hq.events.recalculate_failed"),
      })
      .then(refresh);

  const drawn = division.hasBracket;
  return (
    <div className="ev-stack">
      <p className="ev-crumbs">
        <Link className="ev-link" href={`/events/${view.id}/entries`}>
          <Icon name="chevron-left" size="inline" />
          All divisions
        </Link>
      </p>
      <PageSection
        aside={
          <Chip kind="metric" value={division.fieldWords}>
            Field
          </Chip>
        }
        id="division-state"
        title={`${division.name} · ${division.format}`}
      >
        <p className="ev-quiet ev-pad">
          {`Seeds from ${seeding.toLowerCase()} · ${division.teamSize === 1 ? "players enter alone" : `${division.teamSize}-player teams`}`}
          {detail.division.registrationClosesAt
            ? ` · entries ${entriesClosed ? "closed" : "close"} ${new Intl.DateTimeFormat("en-US", { timeZone: view.timeZone, month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }).format(new Date(detail.division.registrationClosesAt))}`
            : ""}
        </p>
        <ol aria-label="Getting the division ready" className="ev-steps">
          {[
            {
              id: "entries",
              done: entriesClosed,
              label: entriesNotOpen
                ? "Entries not open yet"
                : entriesClosed
                  ? "Entries closed"
                  : "Entries open",
              detail: entriesNotOpen
                ? "They open when the event is published."
                : entriesClosed
                  ? "Nobody new can enter."
                  : "Close entries from the event's Overview to set final seeds.",
            },
            {
              id: "seeds",
              done: division.seedsFinal,
              label: division.seedsFinal ? "Seeds final" : "Seeds open",
              detail: division.seedsFinal
                ? "The order the draw is made from."
                : "Check the order below, then finalize.",
            },
            {
              id: "draw",
              done: division.drawFinal,
              label: division.drawFinal
                ? "Draw final"
                : drawn
                  ? "Draw to check"
                  : "No draw yet",
              detail: division.drawFinal
                ? "Matches can be scheduled and published."
                : drawn
                  ? "Swap teams between pools if you need to, then finalize."
                  : "Make the draw once the seeds are final.",
            },
          ].map((step) => (
            <li
              className="ev-step"
              data-done={step.done || undefined}
              key={step.id}
            >
              <span aria-hidden className="ev-step__mark">
                {step.done ? <Icon name="check" size="chip" /> : null}
              </span>
              <span className="ev-step__text">
                <strong>{step.label}</strong>
                <span className="ev-quiet">{step.detail}</span>
              </span>
            </li>
          ))}
        </ol>
        {editable ? (
          <div className="ev-actions ev-pad">
            {!division.seedsFinal ? (
              <>
                <Button onClick={recalculate} size="sm" variant="secondary">
                  Recalculate seeds
                </Button>
                {entriesClosed ? (
                  <Button
                    onClick={() => finalize("seeds")}
                    size="sm"
                    variant="primary"
                  >
                    Finalize seeds
                  </Button>
                ) : null}
              </>
            ) : null}
            {division.seedsFinal && !division.live ? (
              <Button
                onClick={() => setDialog("draw")}
                size="sm"
                variant={drawn ? "secondary" : "primary"}
              >
                {drawn ? "Make a new version of the draw" : "Make the draw"}
              </Button>
            ) : null}
            {drawn && !division.drawFinal && division.seedsFinal ? (
              <Button
                onClick={() => finalize("draw")}
                size="sm"
                variant="primary"
              >
                Finalize draw
              </Button>
            ) : null}
          </div>
        ) : null}
      </PageSection>

      <DivisionEntries
        controlsLink={false}
        currency={view.currency}
        division={division}
        editable={editable}
        eventId={view.id}
        money={permissions.money}
        onChange={(team, to) => setSelection({ team, division, to })}
      />
      {pending.length ? (
        <p className="ev-quiet">
          {`${pending.length} ${pending.length === 1 ? "team is" : "teams are"} still completing their roster or payment and can't take a place yet.`}
        </p>
      ) : null}
      {editable && !division.live ? (
        <div className="ev-actions">
          <Button
            icon={<Icon name="users" size="inline" />}
            onClick={() => setDialog("expand")}
            size="sm"
            variant="secondary"
          >
            Make the field bigger
          </Button>
          <Button
            icon={<Icon name="user-plus" size="inline" />}
            onClick={() => setDialog("team")}
            size="sm"
            variant="secondary"
          >
            Add a team
          </Button>
        </div>
      ) : null}

      {division.teamSize > 1 ? (
        <TeamBoard
          detail={detail}
          divisionName={division.name}
          editable={editable}
          eventId={view.id}
        />
      ) : null}

      {pools.length ? (
        <PageSection
          aside={
            detail.bracket ? (
              <span className="ev-quiet">{`Version ${detail.bracket.version}`}</span>
            ) : undefined
          }
          flush
          id="division-pools"
          title="Pools"
        >
          <div className="ev-pools ev-pad">
            {pools.map((pool) => (
              <ul
                aria-label={`Pool ${pool.key}`}
                className="ev-list"
                key={pool.key}
              >
                <li className="ev-item">
                  <span className="ev-item__title">{`Pool ${pool.key}`}</span>
                </li>
                {pool.teams.map((team) => (
                  <li className="ev-item" key={team.id}>
                    <span className="ev-item__main">
                      <span className="ev-item__title">
                        {team.seed ? (
                          <span
                            aria-label={`Seed ${team.seed}`}
                            className="ev-seed"
                          >
                            {team.seed}
                          </span>
                        ) : null}
                        {team.name}
                      </span>
                    </span>
                    {editable && !division.drawFinal && pools.length > 1 ? (
                      <Button
                        aria-label={`Swap ${team.name}`}
                        onClick={() => setSwap({ team, pool: pool.key })}
                        size="sm"
                        variant="ghost"
                      >
                        Swap
                      </Button>
                    ) : null}
                  </li>
                ))}
              </ul>
            ))}
          </div>
        </PageSection>
      ) : null}

      <PageSection
        aside={
          <Link className="ev-link" href={`/events/${view.id}/schedule`}>
            All courts
          </Link>
        }
        flush
        id="division-matches"
        title="Matches"
      >
        {division.matches.length === 0 ? (
          <p className="ev-quiet ev-pad">
            No matches yet. They appear when the draw is made: pools, bracket
            rounds or league nights from the field.
          </p>
        ) : (
          <div className="ev-matches ev-pad">
            {division.matches.map((match) => (
              <MatchCard
                footer={
                  editable &&
                  match.status !== "cancelled" &&
                  match.status !== "forfeit" ? (
                    <span className="ev-actions">
                      {!match.done ? (
                        <Button
                          onClick={() => setMoving(match)}
                          size="sm"
                          variant="ghost"
                        >
                          {match.scheduledAt ? "Court and time" : "Schedule"}
                        </Button>
                      ) : null}
                      {capabilities.recordResult &&
                      match.teamA &&
                      match.teamB ? (
                        <Button
                          onClick={() => setScoring(match)}
                          size="sm"
                          variant="ghost"
                        >
                          {match.done ? "Correct result" : "Enter result"}
                        </Button>
                      ) : null}
                    </span>
                  ) : null
                }
                key={match.id}
                match={match}
                timeZone={view.timeZone}
              />
            ))}
          </div>
        )}
        {!capabilities.recordResult && division.matches.length ? (
          <p className="ev-quiet ev-pad">
            Results come in as matches are scored courtside.
          </p>
        ) : null}
      </PageSection>

      <SelectionDialog
        change={selection}
        eventId={view.id}
        onClose={() => setSelection(null)}
      />
      <ExpandField
        division={division}
        eventId={view.id}
        onClose={() => setDialog(null)}
        open={dialog === "expand"}
      />
      <MakeDraw
        detail={detail}
        division={division}
        eventId={view.id}
        formats={formats}
        onClose={() => setDialog(null)}
        open={dialog === "draw"}
      />
      <AddTeam
        currency={view.currency}
        detail={detail}
        division={division}
        eventId={view.id}
        onClose={() => setDialog(null)}
        open={dialog === "team"}
      />
      <SwapPools
        divisionId={division.id}
        eventId={view.id}
        onClose={() => setSwap(null)}
        pools={pools}
        swap={swap}
      />
      <MoveMatch
        courts={view.courts}
        eventId={view.id}
        match={moving}
        onClose={() => setMoving(null)}
        timeZone={view.timeZone}
      />
      <RecordResult
        eventId={view.id}
        match={scoring}
        onClose={() => setScoring(null)}
        timeZone={view.timeZone}
      />
      {confirm.dialog}
    </div>
  );
}

function ExpandField({
  division,
  eventId,
  open,
  onClose,
}: {
  readonly division: DivisionView;
  readonly eventId: string;
  readonly open: boolean;
  readonly onClose: () => void;
}) {
  const router = useRouter();
  const inline = useConfirm({ presentation: "inline" });
  const current = division.maximumTeams ?? division.confirmed;
  const [size, setSize] = useState<number | null>(current + 2);
  const [reason, setReason] = useState("");
  const moving = size ? promotedBy(division, size) : [];
  return (
    <Dialog
      {...inline.hostProps}
      onOpenChange={(next) => (next ? undefined : onClose())}
      open={open}
    >
      {open ? (
        <DialogContent
          description={`${division.name} has room for ${current}. ${division.waitlisted} waiting.`}
          title="Make the field bigger"
        >
          <ConfirmSlot confirm={inline}>
            <div className="ev-form">
              <Field label="Room for">
                <NumberInput
                  max={512}
                  min={current + 1}
                  onValueChange={(value) => setSize(value ?? null)}
                  value={size}
                />
              </Field>
              <p className="ev-quiet" role="status">
                {moving.length
                  ? `${moving.map((team) => team.name).join(", ")} ${moving.length === 1 ? "moves" : "move"} in from the waitlist.`
                  : "Nobody fully paid is waiting; the new places open to new entries."}
              </p>
              <Field hint="Kept with the event's history." label="Why">
                <Textarea
                  maxLength={500}
                  onChange={(event) => setReason(event.currentTarget.value)}
                  rows={2}
                  value={reason}
                />
              </Field>
            </div>
            <DialogActions>
              <DialogClose>Cancel</DialogClose>
              <Button
                disabled={!size || size <= current || reason.trim().length < 3}
                onClick={() =>
                  void inline
                    .run({
                      tier: "confirm",
                      title: `Room for ${size} in ${division.name}?`,
                      description: moving.length
                        ? `${moving.map((team) => team.name).join(", ")} ${moving.length === 1 ? "moves" : "move"} into the field and ${moving.length === 1 ? "is" : "are"} seeded after it.`
                        : "The new places open to new entries.",
                      affected: moving.length
                        ? "The teams that move in are told in Duna."
                        : "Nobody is moved.",
                      verb: "Make it bigger",
                      cancelLabel: "Keep the size",
                      agentConfirm: `Raises ${division.name} to ${size} and moves in ${moving.length} waitlisted teams`,
                      perform: async ({ idempotencyKey }) =>
                        unwrap(
                          await expandFieldAction({
                            sessionId: eventId,
                            divisionId: division.id,
                            maximumTeams: size!,
                            reason,
                            idempotencyKey,
                          }),
                        ),
                      success: `${division.name} has room for ${size}`,
                      report: failed("hq.events.expand_failed"),
                    })
                    .then((outcome) => {
                      if (outcome.status === "done") {
                        onClose();
                        setReason("");
                        router.refresh();
                      }
                    })
                }
                variant="primary"
              >
                Review
              </Button>
            </DialogActions>
          </ConfirmSlot>
        </DialogContent>
      ) : null}
    </Dialog>
  );
}

function MakeDraw({
  division,
  detail,
  formats,
  eventId,
  open,
  onClose,
}: {
  readonly division: DivisionView;
  readonly detail: OperatorDivisionDetail;
  readonly formats: readonly DrawFormat[];
  readonly eventId: string;
  readonly open: boolean;
  readonly onClose: () => void;
}) {
  const router = useRouter();
  const inline = useConfirm({ presentation: "inline" });
  const [format, setFormat] = useState<DrawFormat>(formats[0]!);
  const [poolCount, setPoolCount] = useState<number | null>(
    Math.max(
      2,
      Math.round(
        division.confirmed / (detail.division.poolPlay?.teamsPerPool ?? 4),
      ),
    ),
  );
  const [reason, setReason] = useState("");
  const again = Boolean(detail.bracket);
  return (
    <Dialog
      {...inline.hostProps}
      onOpenChange={(next) => (next ? undefined : onClose())}
      open={open}
    >
      {open ? (
        <DialogContent
          description={`${division.confirmed} teams in seed order.${again ? ` Version ${detail.bracket!.version} and its match history are kept.` : ""}`}
          title={again ? "Make a new version of the draw" : "Make the draw"}
        >
          <ConfirmSlot confirm={inline}>
            <div className="ev-form">
              <Field label="Format">
                <Select
                  onValueChange={(value) =>
                    value && setFormat(value as DrawFormat)
                  }
                  options={formats.map((value) => ({
                    value,
                    label: DRAW_WORDS[value],
                  }))}
                  value={format}
                />
              </Field>
              {format === "pool-play" ? (
                <Field label="How many pools">
                  <NumberInput
                    max={32}
                    min={2}
                    onValueChange={(value) => setPoolCount(value ?? null)}
                    value={poolCount}
                  />
                </Field>
              ) : null}
              <Field hint="Kept with the event's history." label="Why">
                <Textarea
                  maxLength={500}
                  onChange={(event) => setReason(event.currentTarget.value)}
                  rows={2}
                  placeholder={again ? "The field changed" : "First draw"}
                  value={reason}
                />
              </Field>
            </div>
            <DialogActions>
              <DialogClose>Cancel</DialogClose>
              <Button
                disabled={
                  reason.trim().length < 3 ||
                  (format === "pool-play" && !poolCount)
                }
                onClick={() =>
                  void inline
                    .run({
                      tier: "confirm",
                      title: again
                        ? `Make a new draw for ${division.name}?`
                        : `Make the draw for ${division.name}?`,
                      description: `${DRAW_WORDS[format]}${format === "pool-play" ? ` in ${poolCount} pools` : ""}, from the ${division.confirmed} seeded teams. Its matches are created without courts or times.`,
                      affected: again
                        ? "The earlier version and its matches are kept in the history; the new one replaces it here. Players see it once it is final and published."
                        : "Players see it once it is final and published.",
                      verb: again ? "Make a new version" : "Make the draw",
                      cancelLabel: "Not yet",
                      agentConfirm: `Makes a ${DRAW_WORDS[format]} draw for ${division.name}`,
                      perform: async ({ idempotencyKey }) =>
                        unwrap(
                          await makeDrawAction({
                            sessionId: eventId,
                            divisionId: division.id,
                            format,
                            ...(poolCount ? { poolCount } : {}),
                            reason,
                            idempotencyKey,
                          }),
                        ),
                      success: "Draw made",
                      report: failed("hq.events.draw_failed"),
                    })
                    .then((outcome) => {
                      if (outcome.status === "done") {
                        onClose();
                        setReason("");
                        router.refresh();
                      }
                    })
                }
                variant="primary"
              >
                Review
              </Button>
            </DialogActions>
          </ConfirmSlot>
        </DialogContent>
      ) : null}
    </Dialog>
  );
}

function SwapPools({
  swap,
  pools,
  divisionId,
  eventId,
  onClose,
}: {
  readonly swap: { team: PoolTeam; pool: string } | null;
  readonly pools: readonly { key: string; teams: readonly PoolTeam[] }[];
  readonly divisionId: string;
  readonly eventId: string;
  readonly onClose: () => void;
}) {
  const router = useRouter();
  const inline = useConfirm({ presentation: "inline" });
  const [other, setOther] = useState<string | null>(null);
  const [reason, setReason] = useState("");
  const choices = swap
    ? pools.flatMap((pool) =>
        pool.key === swap.pool
          ? []
          : pool.teams.map((team) => ({
              value: team.id,
              label: `${team.name} · Pool ${pool.key}`,
              team,
              pool: pool.key,
            })),
      )
    : [];
  const chosen = choices.find((choice) => choice.value === other);
  const close = () => {
    setOther(null);
    setReason("");
    onClose();
  };
  return (
    <Dialog
      {...inline.hostProps}
      onOpenChange={(next) => (next ? undefined : close())}
      open={swap !== null}
    >
      {swap ? (
        <DialogContent
          description={`${swap.team.name} is in Pool ${swap.pool}.`}
          title={`Swap ${swap.team.name}`}
        >
          <ConfirmSlot confirm={inline}>
            <div className="ev-form">
              <Field label="Swap with">
                <Select
                  onValueChange={setOther}
                  options={choices.map(({ value, label }) => ({
                    value,
                    label,
                  }))}
                  value={other}
                />
              </Field>
              <Field hint="Kept with the event's history." label="Why">
                <Textarea
                  maxLength={500}
                  onChange={(event) => setReason(event.currentTarget.value)}
                  rows={2}
                  value={reason}
                />
              </Field>
            </div>
            <DialogActions>
              <DialogClose>Cancel</DialogClose>
              <Button
                disabled={!chosen || reason.trim().length < 3}
                onClick={() =>
                  chosen &&
                  void inline
                    .run({
                      tier: "confirm",
                      title: `Swap ${swap.team.name} and ${chosen.team.name}?`,
                      description: `${swap.team.name} moves to Pool ${chosen.pool}; ${chosen.team.name} moves to Pool ${swap.pool}. Their pool matches change with them.`,
                      affected:
                        "Both teams see their new pool once the draw is final.",
                      verb: "Swap teams",
                      cancelLabel: "Keep the pools",
                      agentConfirm: `Swaps ${swap.team.name} (Pool ${swap.pool}) with ${chosen.team.name} (Pool ${chosen.pool})`,
                      perform: async ({ idempotencyKey }) =>
                        unwrap(
                          await swapPoolTeamsAction({
                            sessionId: eventId,
                            divisionId,
                            teamAId: swap.team.id,
                            teamBId: chosen.team.id,
                            reason,
                            idempotencyKey,
                          }),
                        ),
                      success: "Teams swapped",
                      report: failed("hq.events.swap_failed"),
                    })
                    .then((outcome) => {
                      if (outcome.status === "done") {
                        close();
                        router.refresh();
                      }
                    })
                }
                variant="primary"
              >
                Review
              </Button>
            </DialogActions>
          </ConfirmSlot>
        </DialogContent>
      ) : null}
    </Dialog>
  );
}

function AddTeam({
  division,
  detail,
  eventId,
  currency,
  open,
  onClose,
}: {
  readonly division: DivisionView;
  readonly detail: OperatorDivisionDetail;
  readonly eventId: string;
  readonly currency: string;
  readonly open: boolean;
  readonly onClose: () => void;
}) {
  const router = useRouter();
  const inline = useConfirm({ presentation: "inline" });
  const size = Math.max(1, detail.division.teamSize);
  const [players, setPlayers] = useState<readonly PlayerMatch[]>([]);
  const [payment, setPayment] = useState<"complimentary" | "cash">(
    "complimentary",
  );
  const [cash, setCash] = useState<number | null>(
    detail.division.entryFeeMinor || null,
  );
  const [receipt, setReceipt] = useState("");
  const [reason, setReason] = useState("");
  const search = useAsyncSearch<PlayerMatch>({
    minLength: 2,
    search: async (query) =>
      unwrap(
        await searchPlayersAction({ sessionId: eventId, query }),
      ) as PlayerMatch[],
  });
  const close = () => {
    setPlayers([]);
    setReason("");
    setReceipt("");
    setPayment("complimentary");
    search.setQuery("");
    onClose();
  };
  const ready =
    players.length === size &&
    reason.trim().length >= 3 &&
    (payment === "complimentary" || Boolean(cash && cash > 0));
  const names = players.map((player) => player.name).join(" and ");
  return (
    <Dialog
      {...inline.hostProps}
      onOpenChange={(next) => (next ? undefined : close())}
      open={open}
    >
      {open ? (
        <DialogContent
          description={`A whole ${size === 1 ? "entry" : `team of ${size}`} goes straight into ${division.name}'s field.`}
          title="Add a team"
        >
          <ConfirmSlot confirm={inline}>
            <div className="ev-form">
              <SearchField
                label={`Find the players (${players.length} of ${size})`}
                onSubmit={search.submit}
                onValueChange={search.setQuery}
                placeholder="Name or handle"
                resultCount={search.results.length}
                stale={search.stale}
                status={search.status}
                value={search.query}
              >
                <ul aria-label="Players" className="ev-results">
                  {search.results.map((player) => {
                    const picked = players.some(
                      (entry) => entry.id === player.id,
                    );
                    return (
                      <li key={player.id}>
                        <button
                          aria-pressed={picked}
                          disabled={!picked && players.length >= size}
                          onClick={() =>
                            setPlayers(
                              picked
                                ? players.filter(
                                    (entry) => entry.id !== player.id,
                                  )
                                : [...players, player],
                            )
                          }
                          type="button"
                        >
                          {player.name}{" "}
                          <span className="ev-quiet">{player.handle}</span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </SearchField>
              {players.length ? (
                <p className="ev-quiet">{`Team: ${names}`}</p>
              ) : null}
              <RadioGroup
                aria-label="Entry fee"
                onValueChange={(value) =>
                  setPayment(value as "complimentary" | "cash")
                }
                value={payment}
              >
                <RadioOption
                  description="The fee is waived."
                  label="Free entry"
                  value="complimentary"
                />
                <RadioOption
                  description="Record the cash you took at the desk."
                  label="Paid in cash"
                  value="cash"
                />
              </RadioGroup>
              {payment === "cash" ? (
                <div className="ev-form__row">
                  <Field label="Cash received">
                    <MoneyInput
                      currency={currency}
                      onValueChange={setCash}
                      value={cash}
                    />
                  </Field>
                  <Field label="Receipt number" optional>
                    <Input
                      maxLength={160}
                      onChange={(event) =>
                        setReceipt(event.currentTarget.value)
                      }
                      value={receipt}
                    />
                  </Field>
                </div>
              ) : null}
              <Field hint="Kept with the event's history." label="Why">
                <Textarea
                  maxLength={500}
                  onChange={(event) => setReason(event.currentTarget.value)}
                  rows={2}
                  value={reason}
                />
              </Field>
            </div>
            <DialogActions>
              <DialogClose>Cancel</DialogClose>
              <Button
                disabled={!ready}
                onClick={() =>
                  void inline
                    .run({
                      tier: "confirm",
                      title: `Add ${names} to ${division.name}?`,
                      description:
                        payment === "cash"
                          ? `They go into the field, paid ${formatMoney(cash ?? 0, currency)} in cash at the desk.`
                          : "They go into the field with the fee waived.",
                      affected: "They are told in Duna that they're in.",
                      verb: "Add the team",
                      cancelLabel: "Not yet",
                      agentConfirm: `Adds ${names} to ${division.name} (${payment})`,
                      perform: async ({ idempotencyKey }) =>
                        unwrap(
                          await addTeamAction({
                            sessionId: eventId,
                            divisionId: division.id,
                            playerIds: players.map((player) => player.id),
                            payment,
                            ...(payment === "cash" && cash
                              ? { cashMinor: cash, cashReference: receipt }
                              : {}),
                            reason,
                            idempotencyKey,
                          }),
                        ),
                      success: `${names} added`,
                      report: failed("hq.events.add_team_failed"),
                    })
                    .then((outcome) => {
                      if (outcome.status === "done") {
                        close();
                        router.refresh();
                      }
                    })
                }
                variant="primary"
              >
                Review
              </Button>
            </DialogActions>
          </ConfirmSlot>
        </DialogContent>
      ) : null}
    </Dialog>
  );
}
