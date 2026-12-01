/**
 * The member's club card (M-TOUR, the Duna Live look): the club they are
 * working with, their role and club credits on a white card, and a sheet to
 * switch organisation, add a working role, open Duna Pro or manage the club
 * in Duna HQ. The rules are the old card's: which organisation is named,
 * who may switch, who may add a role; only the look and the words changed.
 */
import * as WebBrowser from "expo-web-browser";
import { useState } from "react";
import { Linking, ScrollView, StyleSheet, View } from "react-native";
import {
  AdaptiveSheet,
  Icon,
  StatusChip,
  Text,
  useHaptics,
  useTheme,
} from "@duna/ui/native";
import { usePlayerRuntime } from "../../../runtime";
import { Card, Row } from "../../app/ui";
import { SheetTopRow } from "../../shared/BackControl";
import { PersonAvatar } from "../../shared/PersonAvatar";
import { Button } from "../messages/parts";
import { Notice } from "../score/parts";

const HQ_URL = "https://hq.duna.coach";

function organizationRoleLabel(role: string): string {
  if (role === "owner" || role === "admin") return "Admin";
  if (role === "front-desk") return "Front desk";
  return `${role[0]?.toUpperCase() ?? ""}${role.slice(1)}`;
}

export function MemberOrganizationCard({
  compact = false,
}: {
  readonly compact?: boolean;
}) {
  const {
    activeAuthOrganizationId,
    authOrganizations = [],
    isSwitchingOrganization,
    organizationAccess,
    organizationWallets,
    selfEnrollOrganizationStaff,
    switchOrganization,
  } = usePlayerRuntime();
  const { tokens } = useTheme();
  const haptics = useHaptics();
  const [open, setOpen] = useState(false);
  const [pendingRole, setPendingRole] = useState<"coach" | "director">();
  const [enrolledRole, setEnrolledRole] = useState<"coach" | "director">();
  const [error, setError] = useState<string>();
  const fallback =
    organizationWallets?.find(
      (organization) =>
        organization.membershipStatus === "active" &&
        organization.status === "active",
    ) ?? organizationWallets?.[0];
  const active = organizationAccess?.organizations.find(
    (organization) => organization.isActive,
  );
  const activeAuthOrganization = authOrganizations.find(
    (organization) => organization.id === activeAuthOrganizationId,
  );
  const organizationName =
    active?.name ??
    activeAuthOrganization?.name ??
    fallback?.organizationName ??
    organizationAccess?.organizations[0]?.name ??
    authOrganizations[0]?.name;
  if (!organizationName) return null;

  const identity = active?.staff?.active
    ? `Player · ${organizationRoleLabel(active.staff.role)}`
    : active?.roles.includes("owner") || active?.roles.includes("manager")
      ? "Player · Admin"
      : "Player";
  const organizationCount = Math.max(
    authOrganizations.length,
    organizationAccess?.organizations.length ?? 0,
  );
  const runSwitch = async (organizationId: string) => {
    if (!switchOrganization || organizationId === activeAuthOrganizationId)
      return;
    setError(undefined);
    try {
      await switchOrganization(organizationId);
      setOpen(false);
    } catch (reason) {
      haptics.refused();
      setError(
        reason instanceof Error
          ? reason.message
          : "Duna could not switch organizations.",
      );
    }
  };
  const selfEnroll = async (staffRole: "coach" | "director") => {
    if (!selfEnrollOrganizationStaff) return;
    setError(undefined);
    setPendingRole(staffRole);
    try {
      await selfEnrollOrganizationStaff(staffRole);
      setEnrolledRole(staffRole);
    } catch (reason) {
      haptics.refused();
      setError(
        reason instanceof Error
          ? reason.message
          : "Duna could not add your working role.",
      );
    } finally {
      setPendingRole(undefined);
    }
  };

  const line = compact
    ? "Home club"
    : [
        identity,
        fallback
          ? `${fallback.credits.toLocaleString()} ${fallback.credits === 1 ? "credit" : "credits"}`
          : null,
        organizationCount > 1 ? `${organizationCount} organizations` : null,
      ]
        .filter(Boolean)
        .join(" · ");

  return (
    <>
      <Card
        accessibilityHint="Review your role or switch organizations"
        accessibilityLabel={`${organizationName}, ${identity}`}
        onPress={() => setOpen(true)}
        style={styles.card}
        testID="member-organization-card"
      >
        <PersonAvatar name={organizationName} size={compact ? 36 : 48} />
        <View style={styles.flex}>
          <Text numberOfLines={1} weight={600}>
            {organizationName}
          </Text>
          <Text tone="text-2" variant="phone-meta">
            {line}
          </Text>
        </View>
        <Icon name="chevron-right" size="inline" tone="text-3" />
      </Card>

      <AdaptiveSheet
        accessibilityLabel="Your organizations"
        kind="dialog"
        onClose={() => setOpen(false)}
        visible={open}
      >
        <View style={{ paddingHorizontal: tokens.space["4"] }}>
          <SheetTopRow
            closeLabel="Close organization switcher"
            onClose={() => setOpen(false)}
            title="Your organizations"
          />
        </View>
        <ScrollView
          contentContainerStyle={{
            padding: tokens.space["4"],
            gap: tokens.space["4"],
          }}
          testID="organization-sheet"
        >
          <Text tone="text-2">
            Keep your player identity while choosing the club or coaching
            business you are working with right now.
          </Text>

          {error ? <Notice tone="danger" title={error} /> : null}

          {authOrganizations.length > 0 ? (
            <View style={{ gap: tokens.space["1"] }}>
              {authOrganizations.map((organization) => {
                const current = organization.id === activeAuthOrganizationId;
                const dunaOrganization = organizationAccess?.organizations.find(
                  (candidate) =>
                    candidate.name.toLowerCase() ===
                    organization.name.toLowerCase(),
                );
                const role = dunaOrganization?.staff?.active
                  ? `Player · ${organizationRoleLabel(dunaOrganization.staff.role)}`
                  : `Player · ${organizationRoleLabel(organization.role ?? "member")}`;
                const canSwitch =
                  Boolean(switchOrganization) &&
                  !current &&
                  !isSwitchingOrganization;
                return (
                  <Row
                    accessibilityHint={
                      canSwitch ? "Switches to this organization" : undefined
                    }
                    key={organization.id}
                    leading={
                      <PersonAvatar name={organization.name} size={40} />
                    }
                    onPress={
                      canSwitch
                        ? () => void runSwitch(organization.id)
                        : undefined
                    }
                    selected={current}
                    summary={role}
                    title={organization.name}
                    trailing={
                      current ? (
                        <StatusChip tone="ok">Current</StatusChip>
                      ) : (
                        <Text tone="action" variant="phone-meta" weight={600}>
                          {isSwitchingOrganization ? "Switching…" : "Switch"}
                        </Text>
                      )
                    }
                  />
                );
              })}
            </View>
          ) : null}

          {active?.canSelfEnroll && !enrolledRole ? (
            <Card>
              <Text accessibilityRole="header" variant="phone-heading">
                Add your working role
              </Text>
              <Text tone="text-2">
                You will keep your admin access and also become assignable to
                schedules, sessions, and coaching work.
              </Text>
              <Button
                busy={pendingRole === "coach"}
                disabled={Boolean(pendingRole)}
                label={pendingRole === "coach" ? "Adding…" : "Add as coach"}
                onPress={() => void selfEnroll("coach")}
                testID="organization-add-coach"
              />
              <Button
                busy={pendingRole === "director"}
                disabled={Boolean(pendingRole)}
                kind="quiet"
                label={
                  pendingRole === "director" ? "Adding…" : "Add as director"
                }
                onPress={() => void selfEnroll("director")}
                testID="organization-add-director"
              />
            </Card>
          ) : null}

          {enrolledRole && active ? (
            <Card>
              <Text accessibilityRole="header" variant="phone-heading">
                {`You are on ${active.name}'s team`}
              </Text>
              <Text tone="text-2">
                {`Your ${enrolledRole} profile is now visible in Duna HQ. Open Duna Pro to see schedules, sessions, and coaching work for this organization.`}
              </Text>
              <Button
                label="Open Duna Pro"
                onPress={() => {
                  const url = `duna-pro://organization/${encodeURIComponent(active.slug)}`;
                  void Linking.openURL(url).catch(() =>
                    WebBrowser.openBrowserAsync(HQ_URL),
                  );
                }}
                testID="organization-open-pro"
              />
            </Card>
          ) : null}

          {active?.canManage ? (
            <Row
              accessibilityHint="Opens organization management in Duna HQ"
              icon="venue"
              onPress={() => void WebBrowser.openBrowserAsync(HQ_URL)}
              summary="Opens Duna HQ"
              title={`Manage ${active.name}`}
            />
          ) : null}
        </ScrollView>
      </AdaptiveSheet>
    </>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, gap: 2 },
  card: { flexDirection: "row", alignItems: "center" },
});
