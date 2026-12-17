"use client";

import { Button, Card, RatingRing } from "@duna/ui/tideline";
import { useState } from "react";
import styles from "./kit.module.css";

/** Replay and the reduced-motion end state, as the outcome demos do. */
function useReplay() {
  const [plays, setPlays] = useState(0);
  const [still, setStill] = useState(false);
  const controls = (
    <div className={styles.row}>
      <Button
        onClick={() => setPlays((count) => count + 1)}
        variant="secondary"
      >
        Replay
      </Button>
      <Button
        aria-pressed={still}
        onClick={() => {
          setStill((value) => !value);
          setPlays((count) => count + 1);
        }}
        variant="ghost"
      >
        {still ? "Show the motion" : "Show the reduced-motion end state"}
      </Button>
    </div>
  );
  return { plays, still, controls };
}

const stage = {
  display: "grid",
  gap: "var(--td-space-3)",
  justifyItems: "center",
  padding: "var(--td-space-5)",
} as const;

/** First view (Rise from the start of the level) and a match (from the old value). */
export function RatingRingMotionDemo() {
  const { plays, still, controls } = useReplay();
  return (
    <div className={styles.stack} data-demo="rating-ring-motion">
      <div className={styles.row}>
        <Card className="td-ring-stage" style={stage}>
          <RatingRing
            animate={!still}
            confirmedResults={34}
            delta={0.08}
            key={`first-${plays}`}
            reliability={3}
            size="hero"
            value={4.62}
          />
          <strong>First view</strong>
        </Card>
        <Card className="td-ring-stage" style={stage}>
          <RatingRing
            animate={!still}
            confirmedResults={13}
            delta={0.09}
            key={`match-${plays}`}
            reliability={2}
            rise="change"
            size="hero"
            value={4.71}
          />
          <strong>A match: 4.62 to 4.71</strong>
        </Card>
      </div>
      {controls}
    </div>
  );
}

/**
 * A level reached: 4.94 to 5.03, and the Pro moment, 5.97 to 6.04. The arc
 * completes the old level, the ring Rallies with Golden hour powder, the
 * number counts up, the chip reads "Level 5 reached" ("You're a Pro"), then
 * the ring Crosses into the new level with the arc from 0.
 */
export function RatingRingLevelUpDemo() {
  const { plays, still, controls } = useReplay();
  return (
    <div className={styles.stack} data-demo="rating-ring-level-up">
      <div className={styles.row}>
        <Card className="td-ring-stage" data-demo-ring="level-5" style={stage}>
          <RatingRing
            animate={!still}
            confirmedResults={27}
            delta={0.09}
            key={`five-${plays}`}
            levelUp={5}
            reliability={3}
            rise="change"
            size="hero"
            value={5.03}
          />
          <strong>Level 5 reached</strong>
        </Card>
        <Card className="td-ring-stage" data-demo-ring="pro" style={stage}>
          <RatingRing
            animate={!still}
            confirmedResults={58}
            delta={0.07}
            key={`pro-${plays}`}
            levelUp={6}
            reliability={3}
            rise="change"
            size="hero"
            value={6.04}
          />
          <strong>You&apos;re a Pro</strong>
        </Card>
      </div>
      {controls}
    </div>
  );
}
