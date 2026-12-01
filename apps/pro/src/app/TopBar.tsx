/**
 * The top bar of every Pro tab root (board P00-NavMap: "Top bar on every
 * tab: organization switcher · Duna AI · Create · account") and the quiet
 * preview notice under a tab's title. Both sit on the tab's Night court
 * band (`RootBand`), so they are drawn as glass.
 */
import { Pressable, StyleSheet, View } from "react-native";
import { demoOrganization } from "@duna/core/demo";
import { DunaMark, Icon, Text, useHaptics, useTheme } from "@duna/ui/native";
import { useProRuntime } from "../../runtime";
import { GlassIconButton } from "./Band";
import { useShell } from "./ShellContext";

/** "Sunset Beach Club" → "SB". */
export function initialsOf(name: string): string {
  return (
    name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase() ?? "")
      .join("") || "D"
  );
}

/** The organisation you are working in, for the top bar and the account. */
export function useOrganizationName(): string {
  const { authOrganizations, activeAuthOrganizationId, dashboard } =
    useProRuntime();
  return (
    dashboard?.organization.name ??
    authOrganizations?.find(
      (organization) => organization.id === activeAuthOrganizationId,
    )?.name ??
    demoOrganization.name
  );
}

export function TopBar() {
  const shell = useShell();
  const haptics = useHaptics();
  const { colors, tokens } = useTheme();
  const name = useOrganizationName();
  return (
    <View style={styles.bar} testID="pro-top-bar">
      <Pressable
        accessibilityHint="Opens your account and the organisation switcher"
        accessibilityLabel={`Organisation: ${name}. Switch organisation`}
        accessibilityRole="button"
        hitSlop={4}
        onPress={() => {
          haptics.selection();
          shell.open("account");
        }}
        style={({ pressed }) => [
          styles.org,
          {
            borderRadius: tokens.radius.pill,
            backgroundColor: colors["glass-fill"],
            borderColor: colors["glass-edge"],
            opacity: pressed ? 0.7 : 1,
          },
        ]}
        testID="top-bar-organization"
      >
        <View style={[styles.clubMark, { backgroundColor: tokens.brand.dune }]}>
          <Text
            maxFontSizeMultiplier={1.2}
            style={{ color: tokens.brand["night-court"] }}
            variant="micro"
            weight={600}
          >
            {initialsOf(name)}
          </Text>
        </View>
        <Text
          maxFontSizeMultiplier={1.5}
          numberOfLines={1}
          style={[styles.orgName, { color: colors["on-sf"] }]}
          variant="phone-body"
          weight={600}
        >
          {name}
        </Text>
        <Icon color={colors["on-sf-muted"]} name="chevron-down" size="inline" />
      </Pressable>
      <View style={styles.actions}>
        <GlassIconButton
          label="Ask Duna"
          onPress={() => shell.open("ai")}
          testID="top-bar-ask-duna"
        >
          <DunaMark color={colors["on-sf"]} decorative size={20} />
        </GlassIconButton>
        <GlassIconButton
          icon="plus"
          label="Create"
          onPress={shell.openCreate}
          testID="top-bar-create"
        />
        <GlassIconButton
          icon="you"
          label="Account"
          onPress={() => shell.open("account")}
          testID="top-bar-account"
        />
      </View>
    </View>
  );
}

/**
 * The preview build's notice: one quiet line in sentence case under a tab's
 * title. A long press opens the development Layout lab. Live builds show
 * nothing.
 */
export function PreviewNotice() {
  const { mode } = useProRuntime();
  const shell = useShell();
  const { colors } = useTheme();
  if (mode !== "preview") return null;
  return (
    <Pressable
      accessibilityHint="Long press opens the development Layout lab"
      accessibilityLabel="Preview data. Live operations and money actions are off."
      delayLongPress={600}
      onLongPress={shell.openLayoutLab}
      style={styles.notice}
      testID="preview-notice"
    >
      <Icon color={colors["on-sf-muted"]} name="info" size="chip" />
      <Text
        style={[styles.noticeText, { color: colors["on-sf-muted"] }]}
        variant="phone-meta"
      >
        Preview data · live operations and money actions are off
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  bar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
    minHeight: 48,
  },
  org: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    minHeight: 44,
    flexShrink: 1,
    paddingLeft: 6,
    paddingRight: 12,
    borderWidth: StyleSheet.hairlineWidth,
  },
  clubMark: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center",
  },
  orgName: { flexShrink: 1 },
  actions: { flexDirection: "row", gap: 8 },
  notice: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    minHeight: 24,
  },
  noticeText: { flexShrink: 1 },
});
