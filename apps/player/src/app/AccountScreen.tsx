/**
 * The account (identity chrome every shell keeps, contract "Identity
 * chrome"), rebuilt by M-P8 from grey-square rows. A Night Court band with
 * the signed-in person (photo or initials, ringed), how they are signed in
 * and the one primary action, their profile and settings. On the reading
 * ground: the organisations they belong to, each with its own mark, the
 * current one marked and the others one tap (with a spinner, a success
 * haptic and an error reference) from being current; "Create new
 * organisation"; appearance as three drawn previews (Light, Dark, Match
 * device); and sign out, which always asks first.
 *
 * Everything the old screen offered is here: identity, profile and
 * settings, switching, creating an organisation, appearance and sign out.
 */
import { Alert, Pressable, ScrollView, StyleSheet, View } from "react-native";
import Svg, { Path, Rect } from "react-native-svg";
import { demoPlayer } from "@duna/core/demo";
import {
  ErrorState,
  Icon,
  Rally,
  Rise,
  Spinner,
  Text,
  THEME_PREFERENCES,
  themePreferenceLabels,
  useHaptics,
  useTheme,
  type ThemePreference,
} from "@duna/ui/native";
import { report } from "@duna/observability";
import * as WebBrowser from "expo-web-browser";
import { useState } from "react";
import { dunaWebUrl } from "../../mobile-api";
import { usePlayerRuntime } from "../../runtime";
import { Button, Chip, useLargeText } from "../features/messages/parts";
import { avatarGround, initialsOf, PersonAvatar } from "../shared/PersonAvatar";
import { ScreenBand } from "./ScreenBand";
import { useShell } from "./ShellContext";
import { SectionHead, usePaneEdges } from "./ui";

const hqUrl = (
  process.env.EXPO_PUBLIC_DUNA_HQ_URL?.trim() || dunaWebUrl
).replace(/\/+$/, "");

const PRESSED = { opacity: 0.86, transform: [{ scale: 0.98 }] } as const;

/** An organisation's mark: its initials on a brand ground, a court line under. */
function OrganisationMark({ name }: { readonly name: string }) {
  const { tokens } = useTheme();
  const ground = avatarGround(name);
  const fill =
    ground === "night-court"
      ? tokens.brand["night-court"]
      : ground === "hardwood"
        ? tokens.brand.hardwood
        : tokens.brand.dune;
  const ink =
    ground === "dune" ? tokens.brand["night-court"] : tokens.brand.salt;
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[styles.orgMark, { backgroundColor: fill }]}
    >
      <Text
        maxFontSizeMultiplier={1.2}
        style={{ color: ink }}
        variant="phone-body"
        weight={600}
      >
        {initialsOf(name)}
      </Text>
      <View style={[styles.orgLine, { backgroundColor: ink }]} />
    </View>
  );
}

/** A drawn "new": the mark's outline, dashed, with a plus on the line. */
function NewOrganisationMark() {
  const { colors } = useTheme();
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={styles.orgMarkBox}
    >
      <Svg height={44} viewBox="0 0 44 44" width={44}>
        <Rect
          fill="none"
          height={42}
          rx={13}
          stroke={colors["text-3"]}
          strokeDasharray="4 4"
          strokeWidth={1.75}
          width={42}
          x={1}
          y={1}
        />
        <Path
          d="M22 14 V30 M14 22 H30"
          stroke={colors.action}
          strokeLinecap="round"
          strokeWidth={2.5}
        />
      </Svg>
    </View>
  );
}

/** A small drawn phone in the appearance it stands for. */
function AppearancePreview({ option }: { readonly option: ThemePreference }) {
  const { tokens } = useTheme();
  const night = tokens.brand["night-court"];
  const salt = tokens.brand.salt;
  const dune = tokens.brand.dune;
  const light = option === "light";
  const dark = option === "dark";
  return (
    <Svg height={64} viewBox="0 0 44 64" width={44}>
      <Rect
        fill={dark ? night : salt}
        height={62}
        rx={8}
        width={42}
        x={1}
        y={1}
      />
      {dark || light ? null : (
        // Match device: Salt above the diagonal, Night Court below it.
        <Path
          d="M43 1 V55 A8 8 0 0 1 35 63 H9 A8 8 0 0 1 1 55 Z"
          fill={night}
        />
      )}
      <Rect
        fill="none"
        height={62}
        rx={8}
        stroke={night}
        strokeOpacity={0.35}
        strokeWidth={1}
        width={42}
        x={1}
        y={1}
      />
      <Rect
        fill={dark ? salt : night}
        height={5}
        rx={2}
        width={22}
        x={7}
        y={9}
      />
      <Rect fill={dune} height={14} rx={3} width={30} x={7} y={20} />
      <Rect
        fill={dark ? salt : night}
        height={3}
        opacity={0.5}
        rx={1.5}
        width={26}
        x={7}
        y={40}
      />
      <Rect
        fill={dark ? salt : night}
        height={3}
        opacity={0.5}
        rx={1.5}
        width={18}
        x={7}
        y={47}
      />
    </Svg>
  );
}

function AppearanceChoice({
  option,
  selected,
  onSelect,
}: {
  readonly option: ThemePreference;
  readonly selected: boolean;
  readonly onSelect: () => void;
}) {
  const { colors, tokens } = useTheme();
  return (
    <Pressable
      accessibilityLabel={themePreferenceLabels[option]}
      accessibilityRole="radio"
      accessibilityState={{ checked: selected }}
      onPress={onSelect}
      style={({ pressed }) => [
        styles.appearance,
        {
          borderRadius: tokens.radius.xl,
          padding: tokens.space["3"],
          gap: tokens.space["2"],
          backgroundColor: selected ? colors["action-soft"] : colors.surface,
          borderColor: selected ? colors.action : colors.line,
          borderWidth: selected ? 2 : StyleSheet.hairlineWidth,
        },
        pressed ? PRESSED : null,
      ]}
      testID={`appearance-${option}`}
    >
      <AppearancePreview option={option} />
      <Text
        style={styles.centre}
        tone={selected ? "on-action-soft" : "text"}
        variant="phone-meta"
        weight={selected ? 600 : 500}
      >
        {themePreferenceLabels[option]}
      </Text>
    </Pressable>
  );
}

export function AccountScreen() {
  const runtime = usePlayerRuntime();
  const shell = useShell();
  const haptics = useHaptics();
  const edges = usePaneEdges();
  const large = useLargeText();
  const { colors, tokens, preference, setPreference } = useTheme();
  const [switching, setSwitching] = useState<string | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const player = runtime.dashboard?.player ?? demoPlayer;
  const organizations = runtime.authOrganizations ?? [];
  const preview = runtime.mode === "preview";
  const current = organizations.find(
    (organization) => organization.id === runtime.activeAuthOrganizationId,
  );

  const switchTo = async (organizationId: string) => {
    if (
      !runtime.switchOrganization ||
      organizationId === runtime.activeAuthOrganizationId
    )
      return;
    setSwitching(organizationId);
    setFailure(null);
    try {
      await runtime.switchOrganization(organizationId);
      haptics.confirmed(2);
    } catch (error) {
      haptics.refused();
      setFailure(
        report(error, { event: "player.account.switch_organization_failed" }),
      );
    } finally {
      setSwitching(null);
    }
  };

  const confirmSignOut = () => {
    if (!runtime.signOut) return;
    Alert.alert(
      "Sign out of Duna?",
      "Your saved data on this device is removed. You can sign back in at any time.",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Sign out",
          style: "destructive",
          onPress: () => {
            haptics.confirmed(1);
            void runtime.signOut?.().catch((error: unknown) => {
              haptics.refused();
              setFailure(
                report(error, { event: "player.account.sign_out_failed" }),
              );
            });
          },
        },
      ],
    );
  };

  return (
    <ScrollView
      contentContainerStyle={{
        paddingBottom: edges.bottom + tokens.space["8"],
      }}
      style={{ backgroundColor: colors.ground }}
      testID="account-screen"
    >
      <ScreenBand
        line={
          preview
            ? "Preview build: sign-in is off"
            : current
              ? `Signed in · ${current.name}`
              : "Signed in"
        }
        testID="account-band"
        title="Account"
      >
        <View
          style={[
            large ? styles.whoStacked : styles.who,
            { gap: tokens.space["3"] },
          ]}
        >
          <PersonAvatar
            name={player.displayName}
            photoUrl={player.avatarUrl}
            ring
            size={72}
          />
          <View style={styles.flex}>
            <Text tone="text" variant="phone-heading">
              {player.displayName}
            </Text>
            <Text style={{ color: tokens.brand.dune }} variant="phone-meta">
              {`@${player.handle}`}
            </Text>
          </View>
        </View>
        <Button
          icon="player"
          label="Profile and settings"
          onPress={() => shell.open("you")}
          testID="account-profile"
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
        {failure ? (
          <ErrorState compact reference={failure} title="That didn't work" />
        ) : null}

        <View style={{ gap: tokens.space["2"] }}>
          <SectionHead title="Organisations" />
          <Rally>
            {organizations.map((organization) => {
              const active =
                organization.id === runtime.activeAuthOrganizationId;
              const busy = switching === organization.id;
              return (
                <Pressable
                  accessibilityHint={
                    active ? undefined : "Makes this your current organisation"
                  }
                  accessibilityLabel={`${organization.name}. ${active ? "Current organisation" : "Switch to this organisation"}`}
                  accessibilityRole="button"
                  accessibilityState={{ selected: active, busy }}
                  disabled={active || switching !== null}
                  key={organization.id}
                  onPress={() => {
                    haptics.selection();
                    void switchTo(organization.id);
                  }}
                  style={({ pressed }) => [
                    styles.org,
                    {
                      borderRadius: tokens.radius.xl,
                      padding: tokens.space["3"],
                      gap: tokens.space["3"],
                      marginBottom: tokens.space["2"],
                      backgroundColor: active
                        ? colors["action-soft"]
                        : colors.surface,
                      borderColor: active ? colors.action : colors.line,
                    },
                    pressed ? PRESSED : null,
                  ]}
                  testID={`account-org-${organization.id}`}
                >
                  <OrganisationMark name={organization.name} />
                  <View style={[styles.flex, { gap: tokens.space["1"] }]}>
                    <Text
                      tone={active ? "on-action-soft" : "text"}
                      variant="phone-body"
                      weight={600}
                    >
                      {organization.name}
                    </Text>
                    {active ? (
                      <Chip
                        icon="check"
                        label="Current"
                        tone="positive"
                        wash="positive-wash"
                      />
                    ) : (
                      <Text tone="text-2" variant="phone-meta">
                        Tap to make it current
                      </Text>
                    )}
                  </View>
                  {busy ? (
                    <Spinner label={`Switching to ${organization.name}`} />
                  ) : active ? null : (
                    <Icon name="chevron-right" size="inline" tone="text-3" />
                  )}
                </Pressable>
              );
            })}
          </Rally>
          {organizations.length === 0 ? (
            <Text tone="text-2" variant="phone-meta">
              You are not a member of an organisation yet. Clubs and coaches add
              you when you join or book with them.
            </Text>
          ) : null}
          <Pressable
            accessibilityHint="Opens Duna HQ in the browser"
            accessibilityLabel="Create new organisation. Set up a club or coaching business in Duna HQ"
            accessibilityRole="button"
            onPress={() => {
              haptics.confirmed(0);
              void WebBrowser.openBrowserAsync(
                `${hqUrl}/onboarding?mode=create`,
              );
            }}
            style={({ pressed }) => [
              styles.org,
              {
                borderRadius: tokens.radius.xl,
                padding: tokens.space["3"],
                gap: tokens.space["3"],
                backgroundColor: "transparent",
                borderColor: colors.line,
              },
              pressed ? PRESSED : null,
            ]}
            testID="account-create-org"
          >
            <NewOrganisationMark />
            <View style={styles.flex}>
              <Text variant="phone-body" weight={600}>
                Create new organisation
              </Text>
              <Text tone="text-2" variant="phone-meta">
                Set up a club or coaching business in Duna HQ
              </Text>
            </View>
            <Icon name="chevron-right" size="inline" tone="text-3" />
          </Pressable>
        </View>

        <View style={{ gap: tokens.space["2"] }}>
          <SectionHead title="Privacy" />
          <Pressable
            accessibilityHint="Arrival check-in, sharing your ETA and games near you"
            accessibilityLabel="Location"
            accessibilityRole="button"
            onPress={() => {
              haptics.selection();
              shell.open("account", { subject: "location" });
            }}
            style={({ pressed }) => [
              styles.org,
              {
                borderRadius: tokens.radius.xl,
                padding: tokens.space["3"],
                gap: tokens.space["3"],
                backgroundColor: colors.surface,
                borderColor: colors.line,
              },
              pressed ? PRESSED : null,
            ]}
            testID="account-location"
          >
            <Icon name="locate" size="control" tone="text-2" />
            <View style={styles.flex}>
              <Text variant="phone-body" weight={600}>
                Location
              </Text>
              <Text tone="text-2" variant="phone-meta">
                Arrival check-in, your ETA and games near you
              </Text>
            </View>
            <Icon name="chevron-right" size="inline" tone="text-3" />
          </Pressable>
        </View>
        <View style={{ gap: tokens.space["2"] }}>
          <SectionHead title="Appearance" />
          <Rise delay={120}>
            <View
              accessibilityLabel="Appearance"
              accessibilityRole="radiogroup"
              style={[
                large ? styles.appearanceStacked : styles.appearances,
                { gap: tokens.space["2"] },
              ]}
            >
              {THEME_PREFERENCES.map((option) => (
                <AppearanceChoice
                  key={option}
                  onSelect={() => {
                    if (preference !== option) haptics.selection();
                    setPreference(option);
                  }}
                  option={option}
                  selected={preference === option}
                />
              ))}
            </View>
          </Rise>
        </View>

        {runtime.signOut ? (
          <Button
            icon="key"
            kind="quiet"
            label="Sign out"
            onPress={confirmSignOut}
            testID="account-sign-out"
          />
        ) : null}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  centre: { textAlign: "center" },
  who: { flexDirection: "row", alignItems: "center" },
  whoStacked: { flexDirection: "column", alignItems: "flex-start" },
  org: {
    flexDirection: "row",
    alignItems: "center",
    borderWidth: StyleSheet.hairlineWidth,
    minHeight: 68,
  },
  orgMark: {
    width: 44,
    height: 44,
    borderRadius: 13,
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
  },
  orgMarkBox: { width: 44, height: 44 },
  orgLine: {
    position: "absolute",
    left: 8,
    right: 8,
    bottom: 7,
    height: 2,
    borderRadius: 1,
    opacity: 0.6,
  },
  appearances: { flexDirection: "row" },
  appearanceStacked: { flexDirection: "column" },
  appearance: { flex: 1, alignItems: "center" },
});
