/**
 * Account, Location: the three switches (arrival check-in, share my ETA,
 * nearby suggestions), each on its own; what the phone itself allows, with
 * the way to system Settings; and the same switches for each junior the
 * person is a guardian of. Turning a switch on goes through Duna's "why"
 * screen before the phone asks anything; turning one off is immediate and
 * deletes what it shared.
 */
import { ScrollView, StyleSheet, Switch, View } from "react-native";
import type { LocationPreference } from "@duna/api";
import type { LocationSwitch } from "@duna/core";
import {
  ErrorState,
  Icon,
  LoadingState,
  Rally,
  Rise,
  Spinner,
  Text,
  useHaptics,
  useTheme,
} from "@duna/ui/native";
import { useContext, useEffect } from "react";
import { ScreenBand } from "../../app/ScreenBand";
import { RouteEntryContext } from "../../app/ShellContext";
import { SectionHead, usePaneEdges } from "../../app/ui";
import { Button, Chip } from "../messages/parts";
import { openSystemSettings } from "./arrival-device";
import { switchReach, type LocationPermission } from "./arrival-model";
import { previewCommitment, useArrival } from "./ArrivalContext";

const SWITCHES: readonly {
  readonly key: LocationSwitch;
  readonly title: string;
  readonly body: string;
  readonly junior: string;
}[] = [
  {
    key: "arrivalCheckIn",
    title: "Arrival check-in",
    body: "Offer to check me in when I arrive at a club I am booked at.",
    junior: "Offer a check-in when they arrive, on their phone or yours.",
  },
  {
    key: "shareEta",
    title: "Share my ETA",
    body: "In the hour before, my coach, the front desk and my guardian see about how many minutes away I am. Never a map.",
    junior:
      "In the hour before, their coach, the front desk and you see about how many minutes away they are. Never a map.",
  },
  {
    key: "nearbySuggestions",
    title: "Nearby suggestions",
    body: "Games, open play and events near the town I am in, and one notification when I am somewhere new.",
    junior: "Games, open play and events near the town they are in.",
  },
];

function permissionWords(permission: LocationPermission): {
  readonly label: string;
  readonly body: string;
  readonly tone: "positive" | "warning" | "text-2";
} {
  if (permission.whenInUse === "denied") {
    return {
      label: "Off",
      body: "Duna cannot see this phone's location. The switches below wait until you allow it in Settings.",
      tone: "warning",
    };
  }
  if (permission.whenInUse === "undetermined") {
    return {
      label: "Not asked yet",
      body: "Turn a switch on and Duna explains what it does before your phone asks.",
      tone: "text-2",
    };
  }
  return permission.always === "granted"
    ? {
        label: "Always",
        body: "Duna can notice an arrival with the app closed. It watches only the places you are booked at today.",
        tone: "positive",
      }
    : {
        label: "While using Duna",
        body: "Arrival and ETA work while Duna is open. Choose “Always” in Settings to have them work with the phone in your pocket.",
        tone: "positive",
      };
}

const REACH_NOTE = {
  off: undefined,
  full: undefined,
  "open-only": "Works while Duna is open.",
  blocked: "Waiting for location to be allowed in Settings.",
} as const;

function SwitchRows({
  person,
  junior,
}: {
  readonly person: LocationPreference;
  readonly junior: boolean;
}) {
  const arrival = useArrival();
  const { colors, tokens } = useTheme();
  const haptics = useHaptics();
  const reach = switchReach({
    permission: arrival.permission,
    switches: person.switches,
  });
  return (
    <Rally>
      {SWITCHES.map((entry) => {
        const on = person.switches[entry.key];
        const locked = !on && !person.mayTurnOn[entry.key];
        const busy =
          arrival.busyKey === `${junior ? person.personId : "me"}:${entry.key}`;
        const note =
          person.notes.find((item) => item.key === entry.key)?.text ??
          (junior ? undefined : REACH_NOTE[reach[entry.key]]);
        return (
          <View
            key={entry.key}
            style={[
              styles.row,
              {
                gap: tokens.space["3"],
                padding: tokens.space["3"],
                marginBottom: tokens.space["2"],
                borderRadius: tokens.radius.xl,
                backgroundColor: colors.surface,
                borderColor: colors.line,
              },
            ]}
          >
            <View style={[styles.fill, { gap: 2 }]}>
              <Text variant="phone-body" weight={600}>
                {entry.title}
              </Text>
              <Text tone="text-2" variant="phone-meta">
                {junior ? entry.junior : entry.body}
              </Text>
              {note ? (
                <Text tone={locked ? "text-3" : "warning"} variant="phone-meta">
                  {note}
                </Text>
              ) : null}
            </View>
            {busy ? (
              <Spinner label={`Saving ${entry.title}`} />
            ) : (
              <Switch
                accessibilityHint={junior ? entry.junior : entry.body}
                accessibilityLabel={
                  junior
                    ? `${entry.title} for ${person.displayName}`
                    : entry.title
                }
                disabled={locked || arrival.busyKey !== null}
                onValueChange={(next) => {
                  haptics.selection();
                  void arrival.setSwitch(
                    entry.key,
                    next,
                    junior ? person.personId : undefined,
                  );
                }}
                testID={`location-switch-${junior ? "junior-" : ""}${entry.key}`}
                trackColor={{
                  false: colors["line-strong"],
                  true: colors.action,
                }}
                value={on}
              />
            )}
          </View>
        );
      })}
    </Rally>
  );
}

export function LocationSettingsScreen() {
  const arrival = useArrival();
  const edges = usePaneEdges();
  const { colors, tokens } = useTheme();
  const words = permissionWords(arrival.permission);
  // The preview build's screenshots: `step=intro` or `step=arrived` on the
  // dev shell link opens that sheet without a touch. Never in a live build.
  const step = useContext(RouteEntryContext)?.prompt;
  const { live, openIntro, openCheckIn } = arrival;
  useEffect(() => {
    if (live) return;
    if (step === "intro") openIntro({ keys: ["arrivalCheckIn", "shareEta"] });
    if (step === "arrived") openCheckIn(previewCommitment(), true);
  }, [live, openCheckIn, openIntro, step]);
  const preferences = arrival.preferences;
  return (
    <ScrollView
      contentContainerStyle={{
        paddingBottom: edges.bottom + tokens.space["8"],
      }}
      style={{ backgroundColor: colors.ground }}
      testID="location-settings"
    >
      <ScreenBand
        line="Arrival check-in, your ETA and games near you"
        testID="location-band"
        title="Location"
      >
        <Button
          icon="info"
          label="What Duna uses location for"
          onPress={() => arrival.openIntro()}
          testID="location-why"
        />
      </ScreenBand>
      <View
        style={{
          paddingTop: tokens.space["5"],
          paddingLeft: edges.left + tokens.space["4"],
          paddingRight: edges.right + tokens.space["4"],
          gap: tokens.space["6"],
        }}
      >
        {arrival.failure ? (
          <ErrorState
            compact
            onRetry={() => void arrival.refresh()}
            reference={arrival.failure}
            title="That didn't work"
          />
        ) : null}
        {!arrival.live ? (
          <View style={{ gap: tokens.space["2"] }}>
            <Text tone="text-2" variant="phone-body">
              Location is not used in the preview build: the switches move here
              and nothing is asked or sent.
            </Text>
            <Button
              kind="quiet"
              label="Preview the arrival sheet"
              onPress={() => arrival.openCheckIn(previewCommitment(), true)}
              testID="location-preview-sheet"
            />
          </View>
        ) : null}
        <View style={{ gap: tokens.space["2"] }}>
          <SectionHead title="This phone" />
          <Rise>
            <View
              style={[
                styles.row,
                {
                  gap: tokens.space["3"],
                  padding: tokens.space["3"],
                  borderRadius: tokens.radius.xl,
                  backgroundColor: colors.surface,
                  borderColor: colors.line,
                },
              ]}
              testID="location-permission"
            >
              <Icon name="locate" size="control" tone="text-2" />
              <View style={[styles.fill, { gap: tokens.space["1"] }]}>
                <View style={[styles.inline, { gap: tokens.space["2"] }]}>
                  <Text variant="phone-body" weight={600}>
                    Location for Duna
                  </Text>
                  <Chip label={words.label} tone={words.tone} />
                </View>
                <Text tone="text-2" variant="phone-meta">
                  {words.body}
                </Text>
              </View>
            </View>
          </Rise>
          <Button
            kind="quiet"
            label="Open Settings"
            onPress={() => void openSystemSettings()}
            testID="location-open-settings"
          />
        </View>
        {preferences ? (
          <View style={{ gap: tokens.space["2"] }}>
            <SectionHead title="What Duna may do" />
            <SwitchRows junior={false} person={preferences.me} />
            <Text tone="text-3" variant="phone-meta">
              Duna never keeps where you have been. It keeps that you checked in
              and when, your latest “minutes away” until the session ends, and
              the town you were last in if nearby suggestions are on.
            </Text>
          </View>
        ) : arrival.ready ? null : (
          <LoadingState label="Loading your location settings" loading />
        )}
        {(preferences?.juniors ?? []).map((junior) => (
          <View key={junior.personId} style={{ gap: tokens.space["2"] }}>
            <SectionHead title={junior.displayName} />
            <Text tone="text-2" variant="phone-meta">
              {junior.under13
                ? "Under 13: everything stays off until you turn it on here. You can change it at any time."
                : "They can change arrival check-in and their ETA themselves; you can change everything here."}
            </Text>
            <SwitchRows junior person={junior} />
          </View>
        ))}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: "row",
    alignItems: "center",
    borderWidth: StyleSheet.hairlineWidth,
  },
  inline: { flexDirection: "row", alignItems: "center", flexWrap: "wrap" },
  fill: { flex: 1 },
});
