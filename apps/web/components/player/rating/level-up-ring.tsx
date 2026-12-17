"use client";

/**
 * The signed-in person's RatingRing with their level-up (docs/product/
 * duna-rating.md, "Level-ups"). The server says which whole level they have
 * not seen (`pendingLevelUp`, from the once-only `moment_views` ledger); the
 * ring celebrates it once, when it is on screen and no full-screen moment is
 * over the page, and records it as seen the moment it starts, on this
 * browser and on the server. When it finishes, sharing is offered where the
 * server allows it (never for a junior).
 */
import { Button, RatingRing, type RatingRingProps } from "@duna/ui/tideline";
import { useEffect, useState } from "react";
import { markMomentsSeenAction } from "../moments/actions";
import { MomentShare } from "../moments/moments-layer";
import type { RingLevelUp } from "../moments/moments-model";
import { readShown, rememberShown } from "../moments/shown";
import { useMomentOpen } from "../moments/stage";

export function LevelUpRing({
  levelUp,
  ...ring
}: Omit<RatingRingProps, "levelUp" | "onLevelUpShown" | "onLevelUpDone"> & {
  readonly levelUp: RingLevelUp | null;
}) {
  // Shown here already (the server has not caught up yet): just the ring.
  const [suppressed, setSuppressed] = useState(false);
  const [done, setDone] = useState(false);
  const [sharing, setSharing] = useState(false);
  const paused = useMomentOpen();

  useEffect(() => {
    if (levelUp && readShown().has(levelUp.moment.key)) setSuppressed(true);
  }, [levelUp]);

  const active = levelUp && !suppressed ? levelUp : null;
  const shareable = active !== null && active.moment.share !== "none";
  return (
    <span
      style={{
        display: "inline-grid",
        gap: "var(--td-space-2)",
        justifyItems: "center",
      }}
    >
      <RatingRing
        {...ring}
        // A new celebration is a new ring: the beats start from the top.
        key={active ? `level-${active.level}` : "ring"}
        levelUp={active?.level ?? null}
        onLevelUpDone={() => setDone(true)}
        onLevelUpShown={() => {
          if (!active) return;
          rememberShown(...active.keys);
          void markMomentsSeenAction(active.keys);
        }}
        paused={paused}
      />
      {shareable && done ? (
        <Button onClick={() => setSharing(true)} size="sm" variant="secondary">
          Share
        </Button>
      ) : null}
      {shareable ? (
        <MomentShare
          moment={active.moment}
          onOpenChange={setSharing}
          open={sharing}
        />
      ) : null}
    </span>
  );
}
