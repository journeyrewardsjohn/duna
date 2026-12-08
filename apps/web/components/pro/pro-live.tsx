"use client";

import type { PublicProMatchDetail } from "@duna/api";
import { SectionHeadline } from "@duna/ui/tideline";
import {
  createContext,
  type ReactNode,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { ScoreBoard } from "@/components/public/score-board";
import {
  parseVolleyballWorldGamedayEvent,
  volleyballWorldAnonymousToken,
  volleyballWorldBeachTopic,
  volleyballWorldLiveFeedHealth,
  volleyballWorldLiveFeedTiming,
  volleyballWorldReconnectDelay,
} from "@/lib/volleyball-world-gameday";
import { CountryChip } from "./pro-parts";

type Match = PublicProMatchDetail["match"];
type MatchTeam = Match["teamA"];
type LiveScore = NonNullable<Match["liveScore"]>;
type Connection = "idle" | "connecting" | "websocket" | "polling" | "final";
type SetScore = {
  readonly number: number;
  readonly a: number;
  readonly b: number;
};

const AUTH_URL =
  "https://auth-api.volleyballworld.com/api/gameday/anonymous-token";
const SOCKET_URL = "wss://ws.gameday-prod.wvbl.mangodev.co.uk";

function setsWon(sets: readonly SetScore[], side: "A" | "B") {
  return sets.filter((set) => (side === "A" ? set.a > set.b : set.b > set.a))
    .length;
}

function matchPoints(
  live: LiveScore | undefined,
  sets: readonly SetScore[],
  side: "A" | "B",
) {
  if (live) return side === "A" ? live.matchPoints.a : live.matchPoints.b;
  return sets.length > 0 ? setsWon(sets, side) : undefined;
}

function words(value: string): ReadonlySet<string> {
  return new Set(
    value
      .normalize("NFKD")
      .replaceAll(/[̀-ͯ]/g, "")
      .toLowerCase()
      .replaceAll(/[^a-z0-9]+/g, " ")
      .split(/\s+/)
      .filter((word) => word.length > 1),
  );
}

function matchingPlayer(name: string, team: MatchTeam) {
  const wanted = words(name);
  const best = [...team.players]
    .map((player) => ({
      player,
      score: [...words(player.name)].filter((word) => wanted.has(word)).length,
    }))
    .sort((left, right) => right.score - left.score)[0];
  return best?.score ? best.player : undefined;
}

function mergedSets(live: LiveScore | undefined, fallback: Match["sets"]) {
  const scores = new Map<number, { readonly a: number; readonly b: number }>();
  if (live) {
    live.sets.forEach((set) => scores.set(set.number, { a: set.a, b: set.b }));
  } else {
    fallback.forEach((set, index) =>
      scores.set(index + 1, { a: set.a, b: set.b }),
    );
  }
  if (live?.status === "live" && live.currentSetNo && live.currentSetPoints) {
    scores.set(live.currentSetNo, live.currentSetPoints);
  }
  return [...scores.entries()]
    .sort(([left], [right]) => left - right)
    .map(([number, score]) => ({ number, ...score }));
}

function fromGameday(previous: LiveScore, message: unknown): LiveScore {
  const update = parseVolleyballWorldGamedayEvent(message, previous.matchNo);
  if (!update) return previous;
  const scores = new Map(
    previous.sets.map((set) => [set.number, set] as const),
  );
  for (const set of update.sets) scores.set(set.number, set);
  return {
    ...previous,
    transport: "websocket",
    ...(update.status
      ? {
          status: update.status,
          statusLabel:
            update.status === "completed"
              ? "Final"
              : update.status === "live"
                ? "Live"
                : "Upcoming",
        }
      : {}),
    ...(update.matchPoints ? { matchPoints: update.matchPoints } : {}),
    sets: [...scores.values()].sort(
      (left, right) => left.number - right.number,
    ),
    ...(update.currentSetNo ? { currentSetNo: update.currentSetNo } : {}),
    ...(update.currentSetPoints
      ? { currentSetPoints: update.currentSetPoints }
      : {}),
    ...(update.statistics ? { statistics: update.statistics } : {}),
    syncedAt: new Date().toISOString(),
  };
}

interface LiveValue {
  readonly match: Match;
  readonly live?: LiveScore;
  readonly connection: Connection;
  readonly sets: readonly SetScore[];
  readonly status: Match["status"];
  readonly restPollingMs: number;
}

const LiveContext = createContext<LiveValue | null>(null);

function useProLive(): LiveValue {
  const value = useContext(LiveContext);
  if (!value) throw new Error("ProLiveBoard needs ProLiveProvider");
  return value;
}

/**
 * Keeps a professional match's score current. While the match is in play
 * it reads the official feed's socket and, as a fallback (and to reconcile
 * the final), the match's own live endpoint on its posted interval. Before
 * and after play it does nothing: the server's score stands. The board and
 * the box score read the same state.
 */
export function ProLiveProvider({
  match,
  children,
}: {
  readonly match: Match;
  readonly children: ReactNode;
}) {
  const initial = match.liveScore;
  const [live, setLive] = useState<LiveScore | undefined>(initial);
  const [connection, setConnection] = useState<Connection>(
    initial?.status === "completed" ? "final" : initial ? "polling" : "idle",
  );
  const reconciled = useRef(false);
  const sets = useMemo(() => mergedSets(live, match.sets), [live, match.sets]);
  const restPollingMs =
    live?.pollingMs ??
    initial?.pollingMs ??
    volleyballWorldLiveFeedTiming.fallbackPollingMs;

  useEffect(() => {
    if (!initial?.matchNo || live?.status === "completed") return;
    let active = true;
    const refresh = async () => {
      try {
        const response = await fetch(`/api/pro-matches/${match.id}/live`, {
          cache: "no-store",
        });
        if (!response.ok) return;
        const next = (await response.json()) as LiveScore;
        if (!active) return;
        setLive(next);
        setConnection((current) =>
          next.status === "completed"
            ? "final"
            : current === "websocket"
              ? current
              : "polling",
        );
      } catch {
        if (active) {
          setConnection((value) => (value === "websocket" ? value : "polling"));
        }
      }
    };
    void refresh();
    const interval = window.setInterval(
      refresh,
      connection === "websocket"
        ? (initial.pollingMs ?? volleyballWorldLiveFeedTiming.healthyPollingMs)
        : restPollingMs,
    );
    return () => {
      active = false;
      window.clearInterval(interval);
    };
  }, [
    connection,
    initial?.matchNo,
    initial?.pollingMs,
    live?.status,
    restPollingMs,
    match.id,
  ]);

  useEffect(() => {
    if (
      live?.status !== "completed" ||
      live.transport !== "websocket" ||
      reconciled.current
    ) {
      return;
    }
    reconciled.current = true;
    let active = true;
    void fetch(`/api/pro-matches/${match.id}/live`, { cache: "no-store" })
      .then(async (response) =>
        response.ok ? ((await response.json()) as LiveScore) : undefined,
      )
      .then((official) => {
        if (active && official) setLive(official);
      })
      .finally(() => {
        if (active) setConnection("final");
      });
    return () => {
      active = false;
    };
  }, [live?.status, live?.transport, match.id]);

  useEffect(() => {
    const matchNo = initial?.matchNo;
    if (!matchNo || live?.status !== "live") return;
    const officialMatchNo = matchNo;
    let active = true;
    let socket: WebSocket | undefined;
    let heartbeat: number | undefined;
    let watchdog: number | undefined;
    let connectTimeout: number | undefined;
    let reconnect: number | undefined;
    let attempts = 0;
    let lastMessageAt = Date.now();
    let lastMatchUpdateAt = 0;

    const clearTimers = () => {
      if (heartbeat !== undefined) window.clearInterval(heartbeat);
      if (watchdog !== undefined) window.clearInterval(watchdog);
      if (connectTimeout !== undefined) window.clearTimeout(connectTimeout);
      heartbeat = undefined;
      watchdog = undefined;
      connectTimeout = undefined;
    };

    const scheduleReconnect = () => {
      if (
        !active ||
        reconnect !== undefined ||
        attempts >= volleyballWorldLiveFeedTiming.maxReconnectAttempts
      ) {
        return;
      }
      attempts += 1;
      reconnect = window.setTimeout(() => {
        reconnect = undefined;
        void connect();
      }, volleyballWorldReconnectDelay(attempts));
    };

    async function connect() {
      if (!active) return;
      setConnection("connecting");
      try {
        const response = await fetch(AUTH_URL, {
          method: "POST",
          cache: "no-store",
        });
        if (!response.ok) throw new Error("Feed token unavailable");
        const token = volleyballWorldAnonymousToken(await response.json());
        if (!token) throw new Error("Feed token missing");
        socket = new WebSocket(
          `${SOCKET_URL}?token=${encodeURIComponent(token)}`,
        );
        connectTimeout = window.setTimeout(
          () => socket?.close(),
          volleyballWorldLiveFeedTiming.connectionTimeoutMs,
        );
        socket.addEventListener("open", () => {
          if (!active || !socket) return;
          if (connectTimeout !== undefined) window.clearTimeout(connectTimeout);
          connectTimeout = undefined;
          lastMessageAt = Date.now();
          socket.send(
            JSON.stringify({
              action: "subscribe",
              topics: [volleyballWorldBeachTopic],
            }),
          );
          heartbeat = window.setInterval(() => {
            if (socket?.readyState === WebSocket.OPEN) {
              socket.send(JSON.stringify({ action: "list" }));
            }
          }, volleyballWorldLiveFeedTiming.heartbeatMs);
          watchdog = window.setInterval(() => {
            const health = volleyballWorldLiveFeedHealth({
              now: Date.now(),
              lastMessageAt,
              lastMatchUpdateAt,
            });
            if (health.responseStale) {
              socket?.close();
              return;
            }
            if (health.matchStale) {
              setConnection((current) =>
                current === "final" ? current : "polling",
              );
            }
          }, 2_000);
        });
        socket.addEventListener("message", (event) => {
          lastMessageAt = Date.now();
          try {
            const message = JSON.parse(String(event.data)) as unknown;
            const update = parseVolleyballWorldGamedayEvent(
              message,
              officialMatchNo,
            );
            if (!update) return;
            lastMatchUpdateAt = Date.now();
            attempts = 0;
            setLive((previous) =>
              previous ? fromGameday(previous, message) : previous,
            );
            setConnection(
              update.status === "completed" ? "final" : "websocket",
            );
          } catch {
            // Subscription acknowledgements and heartbeats are not JSON scores.
          }
        });
        socket.addEventListener("close", () => {
          clearTimers();
          if (!active) return;
          setConnection((current) =>
            current === "final" ? current : "polling",
          );
          scheduleReconnect();
        });
        socket.addEventListener("error", () => socket?.close());
      } catch {
        if (active) {
          setConnection("polling");
          scheduleReconnect();
        }
      }
    }

    void connect();
    return () => {
      active = false;
      clearTimers();
      if (reconnect !== undefined) window.clearTimeout(reconnect);
      socket?.close();
    };
  }, [initial?.matchNo, live?.status]);

  const value = useMemo<LiveValue>(
    () => ({
      match,
      live,
      connection,
      sets,
      status: live?.status ?? match.status,
      restPollingMs,
    }),
    [match, live, connection, sets, restPollingMs],
  );
  return <LiveContext.Provider value={value}>{children}</LiveContext.Provider>;
}

/** The scoreboard: Night court, the score card on glass, the feed's state. */
export function ProLiveBoard({
  eventName,
  genderCategory,
}: {
  readonly eventName: string;
  readonly genderCategory: string;
}) {
  const { match, live, connection, sets, status, restPollingMs } = useProLive();
  const pointsA = matchPoints(live, sets, "A");
  const pointsB = matchPoints(live, sets, "B");
  const winner =
    match.winnerSide ??
    (status === "completed" && pointsA !== undefined && pointsB !== undefined
      ? pointsA > pointsB
        ? "A"
        : pointsB > pointsA
          ? "B"
          : undefined
      : undefined);
  const feed =
    connection === "websocket"
      ? "Live feed connected."
      : connection === "connecting"
        ? "Connecting to the live feed."
        : connection === "final"
          ? "Official final."
          : live
            ? `Official feed, refreshed every ${Math.round(restPollingMs / 1_000)} seconds.`
            : status === "completed"
              ? "Official result."
              : "The official feed starts with the first point.";
  const synced = live?.syncedAt
    ? `Updated ${new Intl.DateTimeFormat("en-US", {
        hour: "numeric",
        minute: "2-digit",
        second: "2-digit",
        timeZone: match.timezone ?? "UTC",
        timeZoneName: "short",
      }).format(new Date(live.syncedAt))}.`
    : undefined;
  return (
    <ScoreBoard
      bestOf={3}
      context={
        <>
          <span>
            {genderCategory} · {match.roundLabel}
            {match.court ? ` · ${match.court}` : ""}
          </span>
          <span>{eventName}</span>
        </>
      }
      lines={[feed, synced]}
      sets={sets.map((set) => [set.a, set.b] as const)}
      status={status === "completed" ? "complete" : status}
      teams={[match.teamA.label, match.teamB.label]}
      {...(winner ? { winner: winner === "A" ? "home" : "away" } : {})}
    />
  );
}

/** The official box score once the feed carries one: teams, then players. */
export function ProLiveStats() {
  const { match, live } = useProLive();
  const stats = live?.statistics;
  if (!stats || (stats.team.length === 0 && stats.players.length === 0)) {
    return null;
  }
  const teamStats = stats.team.filter((stat) => stat.key !== "total");
  return (
    <section
      aria-labelledby="box-title"
      className="site-wrap pub-sec pro-sec"
      id="box-score"
    >
      <div className="pub-head">
        <SectionHeadline id="box-title">Inside the match</SectionHeadline>
        <p className="site-lead">
          Official match data, as the feed reports it.
        </p>
      </div>
      {teamStats.length > 0 ? (
        <div className="pro-table-wrap">
          <table className="pro-table pro-table--compare">
            <caption className="td-sr">Team statistics</caption>
            <thead>
              <tr>
                <th scope="col">
                  <span className="pro-cell-team">
                    <CountryChip code={match.teamA.countryCode} />
                    {match.teamA.label}
                  </span>
                </th>
                <th scope="col">Statistic</th>
                <th scope="col">
                  <span className="pro-cell-team">
                    <CountryChip code={match.teamB.countryCode} />
                    {match.teamB.label}
                  </span>
                </th>
              </tr>
            </thead>
            <tbody>
              {teamStats.map((stat) => (
                <tr key={stat.key}>
                  <td
                    className="td-num"
                    data-lead={stat.a > stat.b ? "" : undefined}
                  >
                    {stat.a}
                  </td>
                  <th scope="row">{stat.label}</th>
                  <td
                    className="td-num"
                    data-lead={stat.b > stat.a ? "" : undefined}
                  >
                    {stat.b}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
      {stats.players.length > 0 ? (
        <div className="pro-table-wrap">
          <table className="pro-table">
            <caption className="td-sr">
              Player statistics, most points first
            </caption>
            <thead>
              <tr>
                <th scope="col">Player</th>
                <th scope="col">Points</th>
                <th scope="col">Kills</th>
                <th scope="col">Hitting</th>
                <th scope="col">Aces</th>
                <th scope="col">Blocks</th>
                <th scope="col">Digs</th>
              </tr>
            </thead>
            <tbody>
              {[...stats.players]
                .sort((left, right) => right.total - left.total)
                .map((stat) => {
                  const team = stat.side === "A" ? match.teamA : match.teamB;
                  const player = matchingPlayer(stat.name, team);
                  const efficiency =
                    stat.hittingEfficiency ?? (stat.efficiency || undefined);
                  return (
                    <tr key={`${stat.side}-${stat.externalPlayerId}`}>
                      <th scope="row">
                        {player?.name ?? stat.name}
                        <span className="site-meta">
                          {player?.rating !== undefined
                            ? `Duna Rating ${player.rating.toFixed(2)}`
                            : team.label}
                        </span>
                      </th>
                      <td className="td-num">{stat.total}</td>
                      <td className="td-num">
                        {stat.attackPoints ?? stat.attack}
                      </td>
                      <td className="td-num">
                        {efficiency !== undefined
                          ? `${efficiency.toFixed(1)}%`
                          : "—"}
                      </td>
                      <td className="td-num">
                        {stat.servePoints ?? stat.serve}
                      </td>
                      <td className="td-num">
                        {stat.blockPoints ?? stat.block}
                      </td>
                      <td className="td-num">{stat.digs ?? "—"}</td>
                    </tr>
                  );
                })}
            </tbody>
          </table>
        </div>
      ) : null}
    </section>
  );
}
