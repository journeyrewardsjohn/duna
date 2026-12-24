"use client";

import type { OperatorDivisionDetail } from "@duna/api";
import { Icon } from "@duna/ui/icons";
import {
  Avatar,
  Button,
  Chip,
  Dialog,
  DialogActions,
  DialogClose,
  DialogContent,
  Field,
  IconButton,
  Input,
  Select,
  useConfirm,
} from "@duna/ui/tideline";
import { useRouter } from "next/navigation";
import {
  type PointerEvent as ReactPointerEvent,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  moveTeamPlayerAction,
  renameTeamAction,
} from "@/app/(next)/(hq)/events/actions";
import { unwrap } from "../money/money-action-result";
import { PageSection } from "../shell/page-header";
import { failed } from "./event-actions";
import {
  applyMove,
  applyName,
  boardTeams,
  captainOf,
  checkMove,
  countWords,
  nameProblem,
  playersName,
  playerWords,
  type BoardMove,
  type BoardPlayer,
  type BoardTeam,
} from "./team-board-model";
import { TeamListDialog } from "./team-list-dialog";

interface Drag {
  readonly personId: string;
  readonly name: string;
  readonly fromId: string;
  readonly x: number;
  readonly y: number;
  readonly overTeam?: string;
  readonly overPlayer?: string;
}

const EDGE = 72;

/** What the page scrolls in, so a drag can reach teams off the screen. */
function scrollerOf(element: HTMLElement | null): HTMLElement {
  for (let node = element?.parentElement; node; node = node.parentElement) {
    const { overflowY } = getComputedStyle(node);
    if (
      /auto|scroll/.test(overflowY) &&
      node.scrollHeight > node.clientHeight + 1
    ) {
      return node;
    }
  }
  return (document.scrollingElement ?? document.documentElement) as HTMLElement;
}

function targetAt(x: number, y: number) {
  const under = document.elementFromPoint(x, y);
  const team = under?.closest<HTMLElement>("[data-drop-team]");
  const player = under?.closest<HTMLElement>("[data-drop-player]");
  return {
    ...(team?.dataset.dropTeam ? { overTeam: team.dataset.dropTeam } : {}),
    ...(player?.dataset.dropPlayer
      ? { overPlayer: player.dataset.dropPlayer }
      : {}),
  };
}

/**
 * Dragging a player by their handle (mouse, pen or touch). Escape cancels;
 * near the top or bottom edge the page scrolls. The keyboard path is each
 * row's Move button.
 */
function usePlayerDrag(onDrop: (move: BoardMove) => void) {
  const [drag, setDrag] = useState<Drag>();
  const start = useRef<{ x: number; y: number; moved: boolean }>(undefined);
  const latest = useRef(drag);
  latest.current = drag;
  const scroller = useRef<HTMLElement>(undefined);
  const active = Boolean(drag);

  const stop = () => {
    start.current = undefined;
    setDrag(undefined);
  };

  useEffect(() => {
    if (!active) return;
    const cancel = (event: KeyboardEvent) => {
      if (event.key === "Escape") stop();
    };
    let frame = 0;
    const edge = () => {
      const current = latest.current;
      const box = scroller.current;
      if (current && box && start.current?.moved) {
        const page = box === document.scrollingElement;
        const top = page ? 0 : box.getBoundingClientRect().top;
        const bottom = page
          ? window.innerHeight
          : box.getBoundingClientRect().bottom;
        const by =
          current.y < top + EDGE
            ? current.y - top - EDGE
            : current.y > bottom - EDGE
              ? current.y - bottom + EDGE
              : 0;
        if (by) {
          const before = box.scrollTop;
          box.scrollTop += Math.max(-16, Math.min(16, by / 4));
          if (box.scrollTop !== before) {
            const { personId, name, fromId, x, y } = current;
            setDrag({ personId, name, fromId, x, y, ...targetAt(x, y) });
          }
        }
      }
      frame = requestAnimationFrame(edge);
    };
    frame = requestAnimationFrame(edge);
    window.addEventListener("keydown", cancel);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("keydown", cancel);
    };
  }, [active]);

  const handleProps = (player: BoardPlayer, fromId: string) => ({
    onPointerDown: (event: ReactPointerEvent<HTMLElement>) => {
      if (event.button !== 0 || !player.id) return;
      event.currentTarget.setPointerCapture(event.pointerId);
      scroller.current = scrollerOf(event.currentTarget);
      start.current = { x: event.clientX, y: event.clientY, moved: false };
      setDrag({
        personId: player.id,
        name: player.name,
        fromId,
        x: event.clientX,
        y: event.clientY,
      });
    },
    onPointerMove: (event: ReactPointerEvent<HTMLElement>) => {
      const origin = start.current;
      const current = latest.current;
      if (!origin || !current) return;
      if (
        !origin.moved &&
        Math.hypot(event.clientX - origin.x, event.clientY - origin.y) < 4
      ) {
        return;
      }
      origin.moved = true;
      const { personId, name } = current;
      setDrag({
        personId,
        name,
        fromId,
        x: event.clientX,
        y: event.clientY,
        ...targetAt(event.clientX, event.clientY),
      });
    },
    onPointerUp: (event: ReactPointerEvent<HTMLElement>) => {
      const moved = start.current?.moved;
      const current = latest.current;
      stop();
      if (!moved || !current) return;
      const { overTeam, overPlayer } = targetAt(event.clientX, event.clientY);
      if (!overTeam || overTeam === current.fromId) return;
      onDrop({
        personId: current.personId,
        fromId: current.fromId,
        toId: overTeam,
        ...(overPlayer ? { swapWithId: overPlayer } : {}),
      });
    },
    onPointerCancel: stop,
  });

  return { drag: drag && start.current?.moved ? drag : undefined, handleProps };
}

/**
 * The players of a division, team by team: drag a player onto another team
 * to move them, onto a player to have the two change places, or use the
 * player's Move button. Each change saves at once with Undo. Rules:
 * docs/product/team-board.md.
 */
export function TeamBoard({
  detail,
  divisionName,
  eventId,
  editable,
}: {
  readonly detail: OperatorDivisionDetail;
  readonly divisionName: string;
  readonly eventId: string;
  readonly editable: boolean;
}) {
  const router = useRouter();
  const confirm = useConfirm();
  const saved = useMemo(() => boardTeams(detail), [detail]);
  const [teams, setTeams] = useState<readonly BoardTeam[]>(saved);
  const [landed, setLanded] = useState<readonly string[]>([]);
  const [moving, setMoving] = useState<{
    readonly player: BoardPlayer;
    readonly fromId: string;
    readonly toId?: string;
  }>();
  const [namingId, setNamingId] = useState<string>();
  const [listing, setListing] = useState(false);
  const divisionId = detail.division.id;
  useEffect(() => setTeams(saved), [saved]);

  const nameOf = (list: readonly BoardTeam[], id: string) =>
    list.find((team) => team.id === id)?.name ?? "the team";

  const move = (change: BoardMove) => {
    const from = teams.find((team) => team.id === change.fromId);
    const to = teams.find((team) => team.id === change.toId);
    const player = from?.players.find((entry) => entry.id === change.personId);
    if (!from || !to || !player) return;
    const other = to.players.find((entry) => entry.id === change.swapWithId);
    // Undo gives each team back the captain it has now.
    const captains = { from: captainOf(from), to: captainOf(to) };
    const back: BoardMove = {
      personId: change.personId,
      fromId: change.toId,
      toId: change.fromId,
      ...(change.swapWithId ? { swapWithId: change.swapWithId } : {}),
    };
    const send = async (
      request: BoardMove,
      idempotencyKey: string,
      captain: { readonly from?: string; readonly to?: string } = {},
    ) =>
      unwrap(
        await moveTeamPlayerAction({
          sessionId: eventId,
          divisionId,
          personId: request.personId,
          fromTeamEntryId: request.fromId,
          toTeamEntryId: request.toId,
          ...(request.swapWithId
            ? { swapWithPersonId: request.swapWithId }
            : {}),
          ...(captain.from ? { fromCaptainId: captain.from } : {}),
          ...(captain.to ? { toCaptainId: captain.to } : {}),
          idempotencyKey,
        }),
      );
    void confirm
      .run({
        tier: "undo",
        title: other
          ? `${player.name} and ${other.name} changed places`
          : `${player.name} moved to ${to.name}`,
        optimistic: () => {
          setTeams((current) => applyMove(current, change));
          setLanded([
            change.personId,
            ...(change.swapWithId ? [change.swapWithId] : []),
          ]);
          return () => {
            setLanded([]);
            setTeams((current) =>
              applyMove(current, back, {
                from: captains.to,
                to: captains.from,
              }),
            );
          };
        },
        perform: ({ idempotencyKey }) => send(change, idempotencyKey),
        reverse: (_, { idempotencyKey }) =>
          send(back, idempotencyKey, { from: captains.to, to: captains.from }),
        undoneMessage: other
          ? `${player.name} and ${other.name} are back`
          : `${player.name} is back on ${from.name}`,
        onUndone: () => router.refresh(),
        report: failed("hq.events.move_player_failed"),
      })
      // After a refusal too: the teams may have changed under this screen.
      .then(() => router.refresh());
  };

  const rename = (team: BoardTeam, ownName: string | undefined) => {
    const before = team.ownName;
    const send = async (
      name: string | undefined,
      previousName: string | undefined,
      idempotencyKey: string,
    ) =>
      unwrap(
        await renameTeamAction({
          sessionId: eventId,
          divisionId,
          teamEntryId: team.id,
          name: name ?? null,
          previousName: previousName ?? null,
          idempotencyKey,
        }),
      );
    void confirm
      .run({
        tier: "undo",
        title: ownName
          ? `${team.name} is now ${ownName}`
          : `${team.name} goes by its players again`,
        optimistic: () => {
          setTeams((current) => applyName(current, team.id, ownName));
          return () =>
            setTeams((current) => applyName(current, team.id, before));
        },
        perform: ({ idempotencyKey }) => send(ownName, before, idempotencyKey),
        reverse: (_, { idempotencyKey }) =>
          send(before, ownName, idempotencyKey),
        undoneMessage: `Back to ${team.name}`,
        onUndone: () => router.refresh(),
        report: failed("hq.events.rename_team_failed"),
      })
      .then(() => router.refresh());
  };

  const { drag, handleProps } = usePlayerDrag((change) => {
    const player = teams
      .find((team) => team.id === change.fromId)
      ?.players.find((entry) => entry.id === change.personId);
    if (!player) return;
    const check = checkMove(teams, change);
    if (!check.refusal && !check.needsSwap) move(change);
    // Asked for instead: who changes places, or why it can't be done.
    else setMoving({ player, fromId: change.fromId, toId: change.toId });
  });

  const movable = editable && teams.some((team) => !team.closed);
  return (
    <PageSection
      aside={
        editable ? (
          <Button
            icon={<Icon name="upload" size="inline" />}
            onClick={() => setListing(true)}
            size="sm"
            variant="secondary"
          >
            Paste a team list
          </Button>
        ) : undefined
      }
      id="division-team-board"
      title="Players by team"
    >
      {teams.length === 0 ? (
        <p className="ev-quiet">
          No teams yet. Paste a list from your spreadsheet to add them all with
          their players.
        </p>
      ) : (
        <>
          {movable ? (
            <p className="ev-quiet">
              Drag a player to another team, or onto a player to have them
              change places. The arrows next to a name do the same. Nobody is
              messaged.
            </p>
          ) : null}
          <ul
            aria-label={`${divisionName}: players by team`}
            className="ev-board"
            data-dragging={drag ? "" : undefined}
          >
            {teams.map((team) => (
              <li
                className="ev-team"
                data-drop-team={editable && !team.closed ? team.id : undefined}
                data-over={
                  drag?.overTeam === team.id && drag.fromId !== team.id
                    ? ""
                    : undefined
                }
                key={team.id}
              >
                <div className="ev-team__head">
                  <h3 className="ev-team__name">
                    {team.seed ? (
                      <span
                        aria-label={`Seed ${team.seed}`}
                        className="ev-seed"
                      >
                        {team.seed}
                      </span>
                    ) : null}
                    {team.name}
                  </h3>
                  {team.waitlisted ? <Chip>Waitlist</Chip> : null}
                  <span
                    className="ev-team__count"
                    data-short={
                      team.players.length < team.expected ? "" : undefined
                    }
                  >
                    {countWords(team)}
                  </span>
                  {editable ? (
                    <Button
                      aria-label={`${team.ownName ? "Rename" : "Name"} ${team.name}`}
                      onClick={() => setNamingId(team.id)}
                      size="sm"
                      variant="ghost"
                    >
                      {team.ownName ? "Rename" : "Name team"}
                    </Button>
                  ) : null}
                </div>
                <ul
                  aria-label={`${team.name}'s players`}
                  className="ev-team__players"
                >
                  {team.players.map((player, index) => {
                    const canMove =
                      editable && !team.closed && !player.invited && player.id;
                    const words = playerWords(player);
                    return (
                      <li
                        className="ev-player"
                        data-drop-player={
                          canMove && drag?.fromId !== team.id
                            ? player.id
                            : undefined
                        }
                        data-dragging={
                          drag && drag.personId === player.id ? "" : undefined
                        }
                        data-landed={
                          player.id && landed.includes(player.id)
                            ? ""
                            : undefined
                        }
                        data-over={
                          drag &&
                          drag.fromId !== team.id &&
                          drag.overPlayer === player.id
                            ? ""
                            : undefined
                        }
                        key={player.id ?? `${player.name}-${index}`}
                      >
                        {canMove ? (
                          <span
                            aria-hidden="true"
                            className="ev-player__grip"
                            {...handleProps(player, team.id)}
                          >
                            <span className="ev-player__dots" />
                          </span>
                        ) : null}
                        <Avatar
                          decorative
                          name={player.name}
                          size="sm"
                          src={player.avatarUrl}
                        />
                        <span className="ev-player__text">
                          <span className="ev-player__name">{player.name}</span>
                          {words ? (
                            <span className="ev-quiet">{words}</span>
                          ) : null}
                        </span>
                        {canMove ? (
                          <IconButton
                            label={`Move ${player.name}`}
                            onClick={() =>
                              setMoving({ player, fromId: team.id })
                            }
                          >
                            <Icon name="sort" size="control" />
                          </IconButton>
                        ) : null}
                      </li>
                    );
                  })}
                </ul>
                {team.closed ? (
                  <p className="ev-quiet">{team.closed}.</p>
                ) : null}
              </li>
            ))}
          </ul>
        </>
      )}
      {drag ? (
        <div
          aria-hidden="true"
          className="ev-ghost"
          style={{
            transform: `translate(${drag.x + 12}px, ${drag.y + 12}px)`,
          }}
        >
          <Avatar decorative name={drag.name} size="xs" />
          {drag.overPlayer && drag.fromId !== drag.overTeam
            ? `${drag.name} swaps places`
            : drag.overTeam && drag.fromId !== drag.overTeam
              ? `${drag.name} to ${nameOf(teams, drag.overTeam)}`
              : drag.name}
        </div>
      ) : null}
      <MoveDialog
        key={
          moving
            ? `${moving.player.id}-${moving.fromId}-${moving.toId ?? ""}`
            : "closed"
        }
        moving={moving}
        onClose={() => setMoving(undefined)}
        onMove={move}
        teams={teams}
      />
      <NameDialog
        key={`name-${namingId ?? "closed"}`}
        onClose={() => setNamingId(undefined)}
        onRename={rename}
        team={teams.find((team) => team.id === namingId)}
        teams={teams}
      />
      <TeamListDialog
        divisionId={divisionId}
        divisionName={divisionName}
        eventId={eventId}
        onClose={() => setListing(false)}
        open={listing}
        teamSize={detail.division.teamSize}
      />
      {confirm.dialog}
    </PageSection>
  );
}

const NOBODY = "nobody";

/** The same moves without dragging: pick the team, and who changes places. */
function MoveDialog({
  moving,
  teams,
  onMove,
  onClose,
}: {
  readonly moving:
    | {
        readonly player: BoardPlayer;
        readonly fromId: string;
        readonly toId?: string;
      }
    | undefined;
  readonly teams: readonly BoardTeam[];
  readonly onMove: (move: BoardMove) => void;
  readonly onClose: () => void;
}) {
  const [toId, setToId] = useState<string | null>(moving?.toId ?? null);
  const [swap, setSwap] = useState<string | null>(null);
  const player = moving?.player;
  const from = teams.find((team) => team.id === moving?.fromId);
  const to = teams.find((team) => team.id === toId);
  const base =
    player?.id && from && to
      ? { personId: player.id, fromId: from.id, toId: to.id }
      : undefined;
  const check = base ? checkMove(teams, base) : undefined;
  const other = to?.players.find((entry) => entry.id === swap);
  const swapOptions = to
    ? [
        ...(check?.needsSwap
          ? []
          : [{ value: NOBODY, label: "Nobody, just move" }]),
        ...to.players.flatMap((entry) =>
          entry.id && !entry.invited
            ? [{ value: entry.id, label: entry.name }]
            : [],
        ),
      ]
    : [];
  const ready =
    base && !check?.refusal && (Boolean(other) || !check?.needsSwap);
  return (
    <Dialog
      onOpenChange={(next) => (next ? undefined : onClose())}
      open={Boolean(moving)}
    >
      {player && from ? (
        <DialogContent
          description={`On ${from.name} now.`}
          title={`Move ${player.name}`}
        >
          <div className="ev-form">
            <Field label="To">
              <Select
                onValueChange={(value) => {
                  setToId(value);
                  setSwap(null);
                }}
                options={teams
                  .filter((team) => team.id !== from.id)
                  .map((team) => ({
                    value: team.id,
                    label: `${team.name} (${team.closed ? "can't change" : team.players.length >= team.limit ? "full" : countWords(team)})`,
                    disabled: Boolean(team.closed),
                  }))}
                value={toId}
              />
            </Field>
            {to && !check?.refusal ? (
              <Field
                hint={
                  check?.needsSwap
                    ? to.players.length >= to.limit
                      ? `${to.name} is full, so someone has to come back to ${from.name}.`
                      : `${player.name} is the only player on ${from.name}, so someone has to take their place.`
                    : undefined
                }
                label="Changes places with"
              >
                <Select
                  onValueChange={setSwap}
                  options={swapOptions}
                  value={swap ?? (check?.needsSwap ? null : NOBODY)}
                />
              </Field>
            ) : null}
            {check?.refusal ? (
              <p className="ev-quiet" role="status">
                {check.refusal}
              </p>
            ) : null}
          </div>
          <DialogActions>
            <DialogClose>Cancel</DialogClose>
            <Button
              disabled={!ready}
              onClick={() => {
                if (!base) return;
                onClose();
                onMove({
                  ...base,
                  ...(other?.id ? { swapWithId: other.id } : {}),
                });
              }}
              variant="primary"
            >
              {other ? "Change places" : "Move player"}
            </Button>
          </DialogActions>
        </DialogContent>
      ) : null}
    </Dialog>
  );
}

/** A team's own name; left empty, it goes by its players. */
function NameDialog({
  team,
  teams,
  onRename,
  onClose,
}: {
  readonly team: BoardTeam | undefined;
  readonly teams: readonly BoardTeam[];
  readonly onRename: (team: BoardTeam, ownName: string | undefined) => void;
  readonly onClose: () => void;
}) {
  const [text, setText] = useState(team?.ownName ?? "");
  const [asked, setAsked] = useState(false);
  const name = text.trim();
  const problem = team ? nameProblem(teams, team.id, name) : undefined;
  return (
    <Dialog
      onOpenChange={(next) => (next ? undefined : onClose())}
      open={Boolean(team)}
    >
      {team ? (
        <DialogContent
          description="Players and the draw show this name. Nobody is messaged."
          title={team.ownName ? `Rename ${team.name}` : "Name this team"}
        >
          <form
            className="ev-form"
            onSubmit={(event) => {
              event.preventDefault();
              setAsked(true);
              if (problem) return;
              onClose();
              if (name !== (team.ownName ?? "")) {
                onRename(team, name || undefined);
              }
            }}
          >
            <Field
              error={asked ? problem : undefined}
              hint={`Leave it empty to show the players: ${playersName(team)}.`}
              label="Team name"
              optional
            >
              <Input
                autoComplete="off"
                maxLength={80}
                onChange={(event) => setText(event.target.value)}
                value={text}
              />
            </Field>
            <DialogActions>
              <DialogClose>Cancel</DialogClose>
              <Button type="submit" variant="primary">
                Save name
              </Button>
            </DialogActions>
          </form>
        </DialogContent>
      ) : null}
    </Dialog>
  );
}
