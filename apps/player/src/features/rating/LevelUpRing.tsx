/**
 * The signed-in player's RatingRing with their level-up (docs/product/
 * duna-rating.md, "Level-ups"). The moments host knows which whole level
 * they have not seen (the server's once-only `moment_views` ledger, read
 * with the rating's pending moments); the ring celebrates it once, when no
 * full-screen moment is over the app, and it is recorded as seen the moment
 * it starts, on the device and then on the server. When it finishes,
 * sharing is offered where the server allows it (never for a junior).
 */
import { RatingRing, type RatingRingProps } from "@duna/ui/native/score";
import { useState } from "react";
import { StyleSheet, View } from "react-native";
import { ActionButton } from "../find/parts";
import { useMoments } from "../moments/MomentsHost";
import type { RingLevelUp } from "../moments/moments-model";

export function LevelUpRing({
  onlyLevel,
  ...ring
}: Omit<RatingRingProps, "levelUp" | "onLevelUpShown" | "onLevelUpDone"> & {
  /** Celebrate only this level here (the one a result crossed). */
  readonly onlyLevel?: number | null;
}) {
  const moments = useMoments();
  // Held from the first frame: once started, the host forgets it (so no
  // other ring replays it) but this ring finishes it.
  const [held, setHeld] = useState<RingLevelUp | null>(null);
  const offered =
    moments.levelUp &&
    (onlyLevel === undefined || onlyLevel === moments.levelUp.level)
      ? moments.levelUp
      : null;
  const active = held ?? offered;
  const [done, setDone] = useState(false);
  const shareable = active !== null && active.moment.share !== "none";

  return (
    <View style={styles.stack}>
      <RatingRing
        {...ring}
        key={active ? `level-${active.level}` : "ring"}
        levelUp={active?.level ?? null}
        onLevelUpDone={() => setDone(true)}
        onLevelUpShown={() => {
          if (!active) return;
          setHeld(active);
          moments.levelUpShown(active.keys);
        }}
        paused={moments.momentShowing}
      />
      {shareable && done ? (
        <ActionButton
          icon="send"
          kind="secondary"
          label="Share"
          onPress={() =>
            moments.share({
              keys: [active.moment.key],
              kind: active.moment.kind,
              title: active.moment.title,
              share: active.moment.share,
              animation: true,
            })
          }
          testID="share-level-up"
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  stack: { alignItems: "center", gap: 8 },
});
