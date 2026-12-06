"use client";

import {
  Avatar,
  Button,
  MembershipMoment,
  type OutcomeKind,
  OutcomeMoment,
  PlaceMedal,
  type Placing,
  Podium,
  PowderBurst,
  type PowderTone,
  SHARE_CARD_SIZE,
  ShareCardArt,
  type ShareCardInput,
  ShareSheet,
  Surface,
  toShareCard,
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

/** A replay counter and a "Still" switch shared by the celebration demos. */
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
        {still ? "Show the motion" : "Show the reduced-motion still"}
      </Button>
    </div>
  );
  return { plays, still, controls };
}

const tones: Array<{
  tone: PowderTone;
  name: string;
  ground: "night-court" | "tide" | "first-light";
}> = [
  { tone: "golden", name: "Golden hour", ground: "night-court" },
  { tone: "tide", name: "Tide", ground: "tide" },
  { tone: "salt", name: "Salt", ground: "first-light" },
];

/** PowderBurst in its three tones, each on the ground it suits. */
export function PowderBurstDemo() {
  const { plays, still, controls } = useReplay();
  return (
    <div className={styles.stack} data-demo="powder">
      <div
        style={{
          display: "grid",
          gap: "var(--td-space-3)",
          gridTemplateColumns: "repeat(auto-fit, minmax(14rem, 1fr))",
        }}
      >
        {tones.map(({ tone, name, ground }) => (
          <Surface
            key={tone}
            style={{
              display: "grid",
              minHeight: "16rem",
              overflow: "hidden",
              placeItems: "end center",
              padding: "var(--td-space-4)",
              position: "relative",
            }}
            variant={ground}
          >
            <PowderBurst
              replayKey={plays}
              size={300}
              still={still}
              tone={tone}
            />
            <strong style={{ position: "relative" }}>{name}</strong>
          </Surface>
        ))}
      </div>
      {controls}
    </div>
  );
}

/** A win: the rally with powder behind the mark, the words around it. */
export function RallyPowderDemo() {
  const [plays, setPlays] = useState(0);
  return (
    <div className={styles.stack} data-demo="rally-powder">
      <Surface
        style={{
          display: "grid",
          gap: "var(--td-space-3)",
          justifyItems: "center",
          overflow: "hidden",
          padding: "var(--td-space-10) var(--td-space-5) var(--td-space-8)",
          textAlign: "center",
        }}
        variant="night-court"
      >
        <OutcomeMoment kind="rally" powder replayKey={plays} size="lg" />
        <strong style={{ fontSize: "1.5rem", position: "relative" }}>
          Won the final
        </strong>
        <span style={{ color: "var(--td-on-sf-muted)", position: "relative" }}>
          Ortega / Lim beat Park / Stone 21-17, 21-19
        </span>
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

const placings: Placing[] = [
  { place: 1, name: "Ortega / Lim", detail: "Hermosa Beach VC" },
  { place: 2, name: "Park / Stone", detail: "South Bay" },
  { place: 3, name: "Haas / Brandt", detail: "Manhattan Beach" },
  { place: 4, name: "Rivera / Cruz" },
  { place: 5, name: "Gomez / Cole" },
  { place: 5, name: "Brooks / Moreno", yours: true },
];

/** The podium on a final result, and the same event before it is final. */
export function PodiumDemo() {
  const { plays, still, controls } = useReplay();
  const [final, setFinal] = useState(true);
  return (
    <div className={styles.stack} data-demo="podium">
      <Podium
        final={final}
        label="Coed AA final placings"
        placings={placings}
        play={!still}
        replayKey={plays}
      />
      {controls}
      <div className={styles.row}>
        <Button
          aria-pressed={!final}
          onClick={() => setFinal((value) => !value)}
          variant="ghost"
        >
          {final ? "Show it before it is final" : "Show the final result"}
        </Button>
      </div>
    </div>
  );
}

/** Every place treatment: three medals, the quiet ordinal, and not final yet. */
export function PlaceMedalDemo() {
  return (
    <div className={styles.row} data-demo="place-medal">
      <PlaceMedal final place={1} size="lg" />
      <PlaceMedal final place={2} size="lg" />
      <PlaceMedal final place={3} size="lg" />
      <PlaceMedal final place={1} size="md" />
      <PlaceMedal final place={2} size="sm" />
      <PlaceMedal final place={4} />
      <PlaceMedal final place={5} tied />
      <PlaceMedal final={false} place={1} />
    </div>
  );
}

/** Becoming a member: the club's ground, the card rising, the number counting. */
export function MembershipMomentDemo() {
  const { plays, still, controls } = useReplay();
  return (
    <div className={styles.stack} data-demo="membership">
      <MembershipMoment
        clubColour="var(--td-tide-800)"
        clubMark={<Avatar name="Hermosa Beach VC" size="sm" />}
        clubName="Hermosa Beach VC"
        detail="Member since Dec 2026"
        memberName="Ana Ortega"
        memberNumber={142}
        play={!still}
        replayKey={plays}
      >
        <Button variant="light">Share</Button>
      </MembershipMoment>
      {controls}
    </div>
  );
}

const shareInputs: Array<{ name: string; input: ShareCardInput }> = [
  {
    name: "Match won",
    input: {
      moment: "match-won",
      title: "Won the final",
      club: "Hermosa Beach VC",
      detail: "Coed AA · Hermosa Open",
      score: "21-17, 21-19",
      sides: [
        { people: [{ name: "Ana Ortega" }, { name: "Jo Lim" }] },
        { people: [{ name: "Sam Park" }, { name: "Lee Stone" }] },
      ],
    },
  },
  {
    name: "Placed",
    input: {
      moment: "placed",
      title: "Gold at the Hermosa Open",
      club: "Hermosa Beach VC",
      detail: "Coed AA",
      place: 1,
    },
  },
  {
    name: "6v6, a junior",
    input: {
      moment: "team-made",
      title: "Made 16 Black",
      club: "South Bay Juniors",
      sides: [
        {
          name: "16 Black",
          people: [
            "Maya Ortega",
            "Lia Chen",
            "Rae Brooks",
            "Nia Cole",
            "Ivy Park",
            "Tess Stone",
          ].map((name) => ({ name, junior: true, rating: 4.2 })),
        },
      ],
      showRating: true,
    },
  },
  {
    name: "Membership",
    input: {
      moment: "membership",
      title: "Member of Hermosa Beach VC",
      club: "Hermosa Beach VC",
      memberNumber: 142,
    },
  },
];

/** The share card for four moments (as the image route draws them) and the sheet. */
export function ShareSheetDemo() {
  const [open, setOpen] = useState(false);
  const preview = 0.2;
  return (
    <div className={styles.stack} data-demo="share">
      <div className={styles.row} style={{ alignItems: "start" }}>
        {shareInputs.map(({ name, input }) => (
          <figure
            key={name}
            style={{ display: "grid", gap: "var(--td-space-2)", margin: 0 }}
          >
            <div
              style={{
                borderRadius: "var(--td-radius-md)",
                height: SHARE_CARD_SIZE.story.height * preview,
                overflow: "hidden",
                width: SHARE_CARD_SIZE.story.width * preview,
              }}
            >
              <ShareCardArt card={toShareCard(input)} scale={preview} />
            </div>
            <figcaption>{name}</figcaption>
          </figure>
        ))}
      </div>
      <div className={styles.row}>
        <Button onClick={() => setOpen(true)} variant="secondary">
          Open the share sheet
        </Button>
      </div>
      <ShareSheet
        input={shareInputs[0]!.input}
        onOpenChange={setOpen}
        open={open}
        url="https://duna.coach/app/matches/demo"
      />
    </div>
  );
}
