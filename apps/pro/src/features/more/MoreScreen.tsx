/**
 * Club tools (opened from the account): the organisation, the two things a
 * coach reaches for (Get paid, Create), then every operations, business and
 * organisation tool as a row with its Tideline icon. A tool opens a sheet
 * with what the app already holds for it and one action; Calendar and
 * Messages open at once. Sign out asks first.
 *
 * What the menu lists and shows is `club-tools-model.ts`.
 */
import { useState } from "react";
import { Alert, ScrollView, StyleSheet, View } from "react-native";
import { demoOrganization } from "@duna/core/demo";
import {
  AdaptiveSheet,
  CloseControl,
  EmptyState,
  Rally,
  Text,
  useTheme,
} from "@duna/ui/native";
import { useProRuntime } from "../../../runtime";
import { initialsOf } from "../../app/TopBar";
import { Card, Row, SectionHead, StatusChip } from "../../app/ui";
import { PaneScroll } from "../availability/parts";
import { ActionButton } from "../session/parts";
import {
  CLUB_TOOL_SECTIONS,
  clubTool,
  clubToolRows,
  type ClubToolKey,
  type ClubToolTarget,
} from "./club-tools-model";

export function MoreScreen({
  onCalendar,
  onCreate,
  onGetPaid,
  onMoney,
  onMessages,
  onPeople,
  onTournament,
  onVideo,
}: {
  readonly onCalendar: () => void;
  readonly onCreate: () => void;
  readonly onGetPaid: () => void;
  readonly onMoney: () => void;
  readonly onMessages: () => void;
  readonly onPeople: () => void;
  readonly onTournament: () => void;
  readonly onVideo: () => void;
}) {
  const { dashboard, signOut, workspace } = useProRuntime();
  const { colors, tokens } = useTheme();
  const [selected, setSelected] = useState<ClubToolKey | null>(null);
  const organization = dashboard?.organization ?? demoOrganization;
  const go: Readonly<Record<ClubToolTarget, () => void>> = {
    calendar: onCalendar,
    create: onCreate,
    courts: onTournament,
    film: onVideo,
    messages: onMessages,
    money: onMoney,
    getPaid: onGetPaid,
    people: onPeople,
  };
  const tool = selected ? clubTool(selected) : null;
  const rows = selected ? clubToolRows(selected, workspace) : [];

  const confirmSignOut = () => {
    if (!signOut) return;
    Alert.alert(
      "Sign out of Duna Pro?",
      "Saved data for your organisations is removed from this device. You can sign back in at any time.",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Sign out",
          style: "destructive",
          onPress: () => void signOut(),
        },
      ],
    );
  };

  return (
    <View style={styles.fill}>
      <PaneScroll gap={24} testID="club-tools">
        <Card>
          <View style={styles.identity}>
            <View style={[styles.mark, { backgroundColor: tokens.brand.dune }]}>
              <Text
                maxFontSizeMultiplier={1.2}
                style={{ color: tokens.brand["night-court"] }}
                variant="phone-body"
                weight={600}
              >
                {initialsOf(organization.name)}
              </Text>
            </View>
            <View style={styles.flex}>
              <Text variant="phone-heading">{organization.name}</Text>
              <Text tone="text-2" variant="phone-meta">
                {`${organization.plan} plan · ${organization.memberCount} people · ${workspace?.venues.length ?? organization.venueCount} venues`}
              </Text>
            </View>
          </View>
          <View style={styles.actions}>
            <ActionButton
              icon="tap-to-pay"
              kind="primary"
              label="Get paid"
              onPress={onGetPaid}
              style={styles.grow}
              testID="club-tools-get-paid"
            />
            <ActionButton
              icon="plus"
              label="Create"
              onPress={onCreate}
              style={styles.grow}
              testID="club-tools-create"
            />
          </View>
        </Card>
        {CLUB_TOOL_SECTIONS.map((section) => (
          <View key={section.title} style={styles.block}>
            <SectionHead title={section.title} />
            <Card style={styles.list}>
              <Rally>
                {section.tools.map((item) => (
                  <Row
                    icon={item.icon}
                    key={item.key}
                    onPress={() =>
                      item.direct ? go[item.direct]() : setSelected(item.key)
                    }
                    testID={`club-tool-${item.key}`}
                    title={item.title}
                  />
                ))}
              </Rally>
            </Card>
          </View>
        ))}
        <View style={styles.block}>
          <Text tone="text-2" variant="phone-meta">
            Duna Pro keeps core workflows available in the field. Drafts and
            score events persist on-device, then sync when a connection returns.
          </Text>
          <StatusChip
            icon="check"
            label="Offline ready"
            tone="positive"
            wash="positive-wash"
          />
        </View>
        {signOut ? (
          <ActionButton
            hint="Asks before signing out"
            icon="key"
            kind="danger"
            label="Sign out of Duna Pro"
            onPress={confirmSignOut}
            testID="club-tools-sign-out"
          />
        ) : null}
      </PaneScroll>
      <AdaptiveSheet
        accessibilityLabel={tool?.title ?? "Club tool"}
        kind="dialog"
        onClose={() => setSelected(null)}
        testID="club-tool-sheet"
        visible={Boolean(tool)}
      >
        <View style={[styles.head, { paddingHorizontal: tokens.space["4"] }]}>
          <Text
            accessibilityRole="header"
            style={styles.flex}
            variant="phone-heading"
          >
            {tool?.title ?? ""}
          </Text>
          <CloseControl
            onPress={() => setSelected(null)}
            testID="club-tool-close"
          />
        </View>
        <ScrollView
          contentContainerStyle={{
            paddingHorizontal: tokens.space["4"],
            paddingBottom: tokens.space["6"],
            gap: tokens.space["4"],
          }}
        >
          <Text tone="text-2" variant="phone-meta">
            Built for quick decisions in the field. Deeper records stay
            structured and reviewable inside the same Duna data model.
          </Text>
          {rows.length ? (
            <View
              style={[
                styles.rows,
                {
                  borderColor: colors.line,
                  borderRadius: tokens.radius.lg,
                },
              ]}
            >
              {rows.map((row, index) => (
                <View
                  key={`${row.title}:${index}`}
                  style={[
                    styles.detailRow,
                    index
                      ? {
                          borderTopColor: colors.line,
                          borderTopWidth: StyleSheet.hairlineWidth,
                        }
                      : null,
                  ]}
                >
                  <Text variant="phone-body" weight={600}>
                    {row.title}
                  </Text>
                  <Text tone="text-2" variant="phone-meta">
                    {row.meta}
                  </Text>
                </View>
              ))}
            </View>
          ) : (
            <EmptyState
              compact
              text={
                tool?.action
                  ? "Use the action below to create the first record."
                  : "Records show here once your club has some."
              }
              title="Nothing here yet"
            />
          )}
          {tool?.action ? (
            <ActionButton
              kind="primary"
              label={tool.action.label}
              onPress={() => {
                const target = tool.action!.target;
                setSelected(null);
                go[target]();
              }}
              testID="club-tool-action"
            />
          ) : null}
        </ScrollView>
      </AdaptiveSheet>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  flex: { flex: 1, gap: 2 },
  grow: { flexGrow: 1, flexBasis: "40%" },
  block: { gap: 8 },
  list: { gap: 0, paddingHorizontal: 0, paddingVertical: 4 },
  identity: { flexDirection: "row", alignItems: "center", gap: 12 },
  mark: {
    width: 48,
    height: 48,
    borderRadius: 24,
    alignItems: "center",
    justifyContent: "center",
  },
  actions: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  head: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingVertical: 8,
  },
  rows: { borderWidth: StyleSheet.hairlineWidth },
  detailRow: { padding: 12, gap: 2 },
});
