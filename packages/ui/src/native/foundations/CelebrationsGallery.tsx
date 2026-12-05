/**
 * The celebrations in the foundations screen (docs/design/celebrations.md):
 * the powder in its three tones, a win with powder, the podium (final and
 * not final), the medals, the membership moment and the share sheet. Each
 * replays; `?motion=reduced` (or the screen's motion switch) shows the
 * stills.
 */
import { useState } from "react";
import { View } from "react-native";
import { teamColour } from "../identity/team-colour";
import {
  MembershipMoment,
  OutcomeMoment,
  PlaceMedal,
  Podium,
  PowderBurst,
  ShareSheet,
  type Placing,
  type PowderTone,
  type ShareCardInput,
} from "../outcome";
import { Surface, type SurfaceVariant } from "../site";
import { StateAction } from "../states/StateAction";
import { useTheme } from "../theme/ThemeProvider";
import { Text } from "../type/Text";

const tones: readonly {
  tone: PowderTone;
  name: string;
  ground: SurfaceVariant;
}[] = [
  { tone: "golden", name: "Golden hour", ground: "night-court" },
  { tone: "tide", name: "Tide", ground: "tide" },
  { tone: "salt", name: "Salt", ground: "first-light" },
];

const placings: Placing[] = [
  { place: 1, name: "Ortega / Lim", detail: "Hermosa Beach VC" },
  { place: 2, name: "Park / Stone", detail: "South Bay" },
  { place: 3, name: "Haas / Brandt", detail: "Manhattan" },
  { place: 4, name: "Rivera / Cruz" },
  { place: 5, name: "Gomez / Cole" },
  { place: 5, name: "Brooks / Moreno", yours: true },
];

const shareInput: ShareCardInput = {
  moment: "placed",
  title: "Gold at the Hermosa Open",
  club: "Hermosa Beach VC",
  detail: "Coed AA",
  place: 1,
};

export function CelebrationsGallery() {
  const { tokens } = useTheme();
  const [replay, setReplay] = useState(0);
  const [final, setFinal] = useState(true);
  const [sharing, setSharing] = useState(false);
  return (
    <View style={{ gap: tokens.space["4"] }} testID="gallery-celebrations">
      <View style={{ flexDirection: "row", gap: tokens.space["2"] }}>
        {tones.map(({ tone, name, ground }) => (
          <Surface
            key={tone}
            radius="card"
            style={{
              flex: 1,
              height: 150,
              alignItems: "center",
              justifyContent: "flex-end",
              padding: tokens.space["3"],
              overflow: "hidden",
            }}
            variant={ground}
          >
            <PowderBurst size={200} tone={tone} trigger={replay} />
            <Text
              tone={ground === "first-light" ? "text" : "on-sf"}
              variant="label"
            >
              {name}
            </Text>
          </Surface>
        ))}
      </View>
      <OutcomeMoment
        kind="won"
        powder
        radius="panel"
        style={{ padding: tokens.space["5"], gap: tokens.space["3"] }}
        testID="gallery-celebration-won"
        trigger={replay}
      >
        <Text
          style={{ textAlign: "center" }}
          tone="on-sf"
          variant="phone-heading"
        >
          Won the final
        </Text>
        <Text
          style={{ textAlign: "center" }}
          tone="on-sf-muted"
          variant="phone-meta"
        >
          Ortega / Lim beat Park / Stone 21-17, 21-19
        </Text>
      </OutcomeMoment>
      <OutcomeMoment
        crossTo={teamColour("tide", tokens).ground}
        kind="won"
        powder="tide"
        radius="panel"
        rings={false}
        sand={false}
        size="band"
        style={{ padding: tokens.space["5"], gap: tokens.space["2"] }}
        trigger={replay}
      >
        <Text
          style={{ textAlign: "center" }}
          tone="on-sf"
          variant="phone-heading"
        >
          You made 16 Black
        </Text>
      </OutcomeMoment>
      <Podium
        final={final}
        label="Coed AA final placings"
        placings={placings}
        trigger={replay}
      />
      <View
        style={{
          flexDirection: "row",
          flexWrap: "wrap",
          gap: tokens.space["2"],
          alignItems: "center",
        }}
      >
        <PlaceMedal final place={1} size="lg" />
        <PlaceMedal final place={2} />
        <PlaceMedal final place={3} size="sm" />
        <PlaceMedal final place={4} />
        <PlaceMedal final place={5} tied />
        <PlaceMedal final={false} place={1} />
      </View>
      <MembershipMoment
        clubColour={tokens.ramp["tide-800"]}
        clubName="Hermosa Beach VC"
        detail="Member since Dec 2026"
        memberName="Ana Ortega"
        memberNumber={142}
        trigger={replay}
      />
      <StateAction
        kind="quiet"
        label="Replay the celebrations"
        onPress={() => setReplay((value) => value + 1)}
      />
      <StateAction
        kind="quiet"
        label={
          final ? "Show the podium before it is final" : "Show the final podium"
        }
        onPress={() => setFinal((value) => !value)}
      />
      <StateAction
        kind="quiet"
        label="Open the share sheet"
        onPress={() => setSharing(true)}
      />
      <ShareSheet
        imageOrigin="https://duna.coach"
        input={shareInput}
        onClose={() => setSharing(false)}
        url="https://duna.coach/events/demo"
        visible={sharing}
      />
    </View>
  );
}
