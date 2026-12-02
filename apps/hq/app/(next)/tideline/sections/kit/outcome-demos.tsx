"use client";

import {
  Button,
  type OutcomeKind,
  OutcomeMoment,
  Surface,
} from "@duna/ui/tideline";
import { useState } from "react";
import styles from "./kit.module.css";

const kinds: Array<{ kind: OutcomeKind; name: string; use: string }> = [
  {
    kind: "rally",
    name: "Rally",
    use: "Won or made: a match, a medal, a team",
  },
  { kind: "cross", name: "Cross", use: "Done: a booking, a check-in" },
  {
    kind: "step-back",
    name: "Step back",
    use: "Lost: the outer crests step back",
  },
  { kind: "fall-back", name: "Fall back", use: "Failed: a crest falls back" },
];

/** The four kinds on Night court, each replayable. */
export function OutcomeKindsDemo() {
  const [plays, setPlays] = useState(0);
  return (
    <div className={styles.stack} data-demo="outcome">
      <Surface
        style={{
          display: "grid",
          gap: "var(--td-space-6)",
          gridTemplateColumns: "repeat(auto-fit, minmax(9rem, 1fr))",
          overflow: "hidden",
          padding: "var(--td-space-8) var(--td-space-5)",
          textAlign: "center",
        }}
        variant="night-court"
      >
        {kinds.map(({ kind, name, use }) => (
          <div
            key={kind}
            style={{
              display: "grid",
              gap: "var(--td-space-3)",
              justifyItems: "center",
            }}
          >
            <OutcomeMoment kind={kind} replayKey={plays} size="md" />
            <strong>{name}</strong>
            <span style={{ color: "var(--td-on-sf-muted)" }}>{use}</span>
          </div>
        ))}
      </Surface>
      <div className={styles.row}>
        <Button
          onClick={() => setPlays((count) => count + 1)}
          variant="secondary"
        >
          Replay
        </Button>
      </div>
    </div>
  );
}

/** The three sizes. */
export function OutcomeSizesDemo() {
  const [plays, setPlays] = useState(0);
  return (
    <div className={styles.stack}>
      <Surface
        style={{
          alignItems: "end",
          display: "flex",
          gap: "var(--td-space-8)",
          justifyContent: "center",
          overflow: "hidden",
          padding: "var(--td-space-8) var(--td-space-5)",
        }}
        variant="tide"
      >
        {(["sm", "md", "lg"] as const).map((size) => (
          <OutcomeMoment
            key={size}
            kind="rally"
            replayKey={plays}
            size={size}
          />
        ))}
      </Surface>
      <div className={styles.row}>
        <Button
          onClick={() => setPlays((count) => count + 1)}
          variant="secondary"
        >
          Replay
        </Button>
      </div>
    </div>
  );
}
