import { Glass, NetScore, type NetScoreSet, Surface } from "@duna/ui/tideline";
import type { ReactNode } from "react";

/**
 * A match's scoreboard on a Night court surface: a line of context, the score card (the design system's NetScore, with the
 * net, per-set scores and the winner's check) on glass, and a few lines
 * under it. The live tone, and so Solar, appears only for play in progress.
 */
export function ScoreBoard({
  status,
  teams,
  sets,
  serving,
  winner,
  context,
  lines,
  footer,
  bestOf,
}: {
  readonly status: string;
  readonly teams: readonly [string, string];
  readonly sets: readonly NetScoreSet[];
  readonly serving?: "home" | "away" | null;
  readonly winner?: "home" | "away";
  /** One line beside the chip: the venue, the set in play. */
  readonly context?: ReactNode;
  readonly lines?: readonly ReactNode[];
  readonly footer?: ReactNode;
  readonly bestOf?: number;
}) {
  const shown = (lines ?? []).filter(Boolean);
  return (
    <Surface
      aria-label="Score"
      as="section"
      className="pub-board"
      variant="night-court"
    >
      {context ? <p className="pub-board__top">{context}</p> : null}
      <Glass className="pub-board__glass">
        <div className="td pub-board__score" data-theme="dark">
          <NetScore
            announce={status === "live"}
            bestOf={bestOf}
            layout="net"
            liveZone={false}
            serving={serving ?? null}
            sets={sets}
            size="lg"
            status={status}
            teams={teams}
            {...(winner ? { winner } : {})}
          />
        </div>
      </Glass>
      {shown.length ? (
        <ul className="pub-board__lines">
          {shown.map((line, index) => (
            <li key={index}>{line}</li>
          ))}
        </ul>
      ) : null}
      {footer}
    </Surface>
  );
}
