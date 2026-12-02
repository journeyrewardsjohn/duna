/**
 * Why Duna asks for location, said before the system ever asks (Apple's
 * rule, and ours). Three screens share this sheet:
 *
 * - **intro**: what it is for (check in the moment you arrive, your coach
 *   knows you are on the way, games near you), what is shared and with
 *   whom, and that each part can be switched off. The three switches are on
 *   the screen, so the person chooses before anything is asked.
 * - **explain-always**: later, on its own, why "Always" helps and what it
 *   does not do.
 * - **settings**: the phone will not ask again; the way to system Settings.
 *
 * Night Court ground (the Duna Live look), no blue. "Not now" is always
 * there and is never argued with.
 */
import { ScrollView, StyleSheet, Switch, View } from "react-native";
import type { LocationSwitch, LocationSwitches } from "@duna/core";
import {
  AdaptiveSheet,
  Icon,
  Rally,
  Rise,
  Surface,
  Text,
  Title,
  useHaptics,
  useTheme,
  type GlyphName,
} from "@duna/ui/native";
import { useEffect, useState } from "react";
import { CloseControl } from "../../shared/BackControl";
import { Button } from "../messages/parts";
import { openSystemSettings } from "./arrival-device";

type Step = "intro" | "explain-always" | "settings";

const BENEFITS: readonly {
  readonly key: LocationSwitch;
  readonly icon: GlyphName;
  readonly title: string;
  readonly body: string;
}[] = [
  {
    key: "arrivalCheckIn",
    icon: "pin",
    title: "Check in the moment you arrive",
    body: "Duna notices you are at the club and offers one tap to check in. No queue at the desk.",
  },
  {
    key: "shareEta",
    icon: "directions",
    title: "Your coach knows you are on the way",
    body: "In the hour before a session, your coach, the front desk and your guardian see “about 10 minutes away”. Never a map, never where you are.",
  },
  {
    key: "nearbySuggestions",
    icon: "locate",
    title: "Games near you",
    body: "Open play, games and events near the town you are in, including when you travel. Duna keeps the town, not your position.",
  },
];

const COPY: Record<
  Step,
  { readonly title: string; readonly lead: string; readonly action: string }
> = {
  intro: {
    title: "Arrive and you're in",
    lead: "Duna can use this phone's location for three things. Choose the ones you want; you can change them at any time in Account, under Location.",
    action: "Continue",
  },
  "explain-always": {
    title: "Works with Duna closed",
    lead: "So far Duna can see your location only while the app is open. Choosing “Always” on the next screen lets it notice your arrival with the phone in your pocket.",
    action: "Continue",
  },
  settings: {
    title: "Location is off for Duna",
    lead: "This phone will not ask again. You can turn location on for Duna in Settings, under Location. Everything else in Duna keeps working without it.",
    action: "Open Settings",
  },
};

const ALWAYS_POINTS: readonly {
  readonly icon: GlyphName;
  readonly text: string;
}[] = [
  {
    icon: "pin",
    text: "Duna watches only for the places you are booked at today, and stops when the day is done.",
  },
  {
    icon: "watch",
    text: "It uses the phone's low-power location, not GPS tracking, so the battery is left alone.",
  },
  {
    icon: "policy",
    text: "Your position is never stored and never shown to anyone. You can go back to “While Using” in Settings at any time.",
  },
];

export function LocationIntroSheet({
  step,
  initialKeys,
  switches,
  juniorName,
  onContinue,
  onClose,
}: {
  readonly step: Step | null;
  readonly initialKeys: readonly LocationSwitch[];
  readonly switches: LocationSwitches;
  readonly juniorName?: string;
  readonly onContinue: (keys: readonly LocationSwitch[]) => Promise<void>;
  readonly onClose: (answer: "not-now" | "done") => void;
}) {
  const { colors, tokens } = useTheme();
  const haptics = useHaptics();
  const [chosen, setChosen] = useState<readonly LocationSwitch[]>(initialKeys);
  const [busy, setBusy] = useState(false);
  const opening = step ? initialKeys.join(",") : null;
  useEffect(() => {
    if (opening !== null) {
      setChosen(opening ? (opening.split(",") as LocationSwitch[]) : []);
    }
  }, [opening]);
  if (!step) return null;
  const copy = COPY[step];
  const ink = colors["on-sf"] ?? tokens.brand.salt;
  const muted = colors["on-sf-muted"] ?? tokens.brand.dune;
  const toggle = (key: LocationSwitch) => {
    haptics.selection();
    setChosen((current) =>
      current.includes(key)
        ? current.filter((entry) => entry !== key)
        : [...current, key],
    );
  };
  const proceed = async () => {
    if (step === "settings") {
      haptics.confirmed(0);
      void openSystemSettings();
      onClose("done");
      return;
    }
    haptics.confirmed(1);
    setBusy(true);
    try {
      await onContinue(chosen);
    } finally {
      setBusy(false);
    }
  };
  return (
    <AdaptiveSheet
      accessibilityLabel={copy.title}
      contentStyle={{ backgroundColor: tokens.brand["night-court"] }}
      kind="dialog"
      onClose={() => onClose("not-now")}
      visible
    >
      <ScrollView
        contentContainerStyle={{ flexGrow: 1 }}
        testID={`location-intro-${step}`}
      >
        <Surface
          style={{
            padding: tokens.space["5"],
            paddingBottom: tokens.space["6"],
            gap: tokens.space["4"],
            flexGrow: 1,
          }}
          variant="night-court"
        >
          <View style={styles.top}>
            <View
              accessibilityElementsHidden
              importantForAccessibility="no-hide-descendants"
              style={[styles.mark, { borderColor: tokens.brand.dune }]}
            >
              <Icon
                color={tokens.brand.dune}
                name={step === "settings" ? "info" : "pin"}
                size="nav"
              />
            </View>
            <CloseControl
              label="Not now"
              onPress={() => onClose("not-now")}
              tone="surface"
            />
          </View>
          <Rise>
            <View style={{ gap: tokens.space["2"] }}>
              <Title style={{ color: ink }}>{copy.title}</Title>
              <Text style={{ color: ink }} variant="phone-body">
                {juniorName && step === "intro"
                  ? `These are ${juniorName}'s switches. They take effect on ${juniorName}'s own phone; nothing is asked of yours.`
                  : copy.lead}
              </Text>
            </View>
          </Rise>
          {step === "intro" ? (
            <Rally>
              {BENEFITS.map((benefit) => {
                const on = chosen.includes(benefit.key);
                return (
                  <View
                    key={benefit.key}
                    style={[
                      styles.row,
                      {
                        gap: tokens.space["3"],
                        padding: tokens.space["3"],
                        marginBottom: tokens.space["2"],
                        borderRadius: tokens.radius.xl,
                        borderColor: on ? tokens.brand.dune : "#FFFFFF24",
                        backgroundColor: "#FFFFFF10",
                      },
                    ]}
                  >
                    <Icon
                      color={tokens.brand.dune}
                      name={benefit.icon}
                      size="control"
                    />
                    <View style={styles.fill}>
                      <Text
                        style={{ color: ink }}
                        variant="phone-body"
                        weight={600}
                      >
                        {benefit.title}
                      </Text>
                      <Text style={{ color: muted }} variant="phone-meta">
                        {benefit.body}
                      </Text>
                    </View>
                    <Switch
                      accessibilityHint={benefit.body}
                      accessibilityLabel={benefit.title}
                      onValueChange={() => toggle(benefit.key)}
                      testID={`location-intro-switch-${benefit.key}`}
                      trackColor={{
                        false: "#FFFFFF33",
                        true: tokens.brand.hardwood,
                      }}
                      value={on}
                    />
                  </View>
                );
              })}
            </Rally>
          ) : null}
          {step === "explain-always" ? (
            <Rally>
              {ALWAYS_POINTS.map((point) => (
                <View
                  key={point.text}
                  style={[
                    styles.row,
                    { gap: tokens.space["3"], marginBottom: tokens.space["3"] },
                  ]}
                >
                  <Icon
                    color={tokens.brand.dune}
                    name={point.icon}
                    size="control"
                  />
                  <Text
                    style={[styles.fill, { color: ink }]}
                    variant="phone-body"
                  >
                    {point.text}
                  </Text>
                </View>
              ))}
            </Rally>
          ) : null}
          {step === "intro" ? (
            <Text style={{ color: muted }} variant="phone-meta">
              {switches.arrivalCheckIn ||
              switches.shareEta ||
              switches.nearbySuggestions
                ? "Next, your phone asks to allow location while you use Duna, if it has not already."
                : "Next, your phone asks to allow location while you use Duna. Duna never keeps where you have been: only that you checked in, and when."}
            </Text>
          ) : null}
          <View style={{ gap: tokens.space["2"], marginTop: "auto" }}>
            <Button
              busy={busy}
              disabled={step === "intro" && chosen.length === 0}
              label={
                step === "intro" && chosen.length === 0
                  ? "Choose at least one"
                  : copy.action
              }
              onPress={() => void proceed()}
              testID="location-intro-continue"
            />
            <Button
              kind="quiet"
              label="Not now"
              onPress={() => {
                haptics.selection();
                onClose("not-now");
              }}
              testID="location-intro-not-now"
            />
          </View>
        </Surface>
      </ScrollView>
    </AdaptiveSheet>
  );
}

const styles = StyleSheet.create({
  top: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  mark: {
    width: 48,
    height: 48,
    borderRadius: 16,
    borderWidth: 1.75,
    alignItems: "center",
    justifyContent: "center",
  },
  row: { flexDirection: "row", alignItems: "flex-start", borderWidth: 0 },
  fill: { flex: 1, gap: 2 },
});
