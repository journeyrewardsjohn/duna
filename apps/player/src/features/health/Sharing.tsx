/**
 * "Who can see this" (M-HEALTH): its own section, on a Night court surface with glass rows. The
 * default is said first: only you. Then requests waiting for this person's
 * yes or no (a junior asked to share with a coach, a player or a club),
 * the people the player shares with, by category, each with Stop sharing,
 * and Share with someone. One sentence replaces the old "Two separate
 * controls" note.
 *
 * Sharing takes an explicit yes every time: the Share sheet's own consent
 * row, a confirmation before a guardian approves, and a confirmation before
 * anything is stopped or deleted. The server decides who may read; this
 * screen only asks it.
 */
import type { HealthCategory, HealthSharingScope } from "@duna/api";
import { useEffect, useState } from "react";
import { Alert, Pressable, StyleSheet, View } from "react-native";
import {
  ErrorState,
  Glass,
  Icon,
  Rise,
  StatusChip,
  Surface,
  Text,
  useHaptics,
  useTheme,
} from "@duna/ui/native";
import { PersonAvatar } from "../../shared/PersonAvatar";
import { Button } from "../messages/parts";
import {
  CATEGORY_COPY,
  categoriesAllowed,
  categoryWords,
  dayIn,
  grantLine,
  juniorStatus,
  listWords,
  SCOPE_COPY,
  SCOPE_ORDER,
  scopesFor,
  scopeWords,
  shareReady,
  sharingRequests,
  shortDay,
  type SharingRequest,
} from "./health-model";
import { CheckRow, HealthSheet, Panel } from "./parts";
import type { Failure, HealthState, Outcome } from "./use-health";

const KIND_WORDS = {
  coach: "Coach",
  player: "Player",
  organization: "Club staff",
} as const;

/** The one question before anything irreversible or shared. */
function confirm(
  title: string,
  message: string,
  action: string,
  destructive: boolean,
  onConfirm: () => void,
) {
  Alert.alert(title, message, [
    { text: "Cancel", style: "cancel" },
    {
      text: action,
      style: destructive ? "destructive" : "default",
      onPress: onConfirm,
    },
  ]);
}

function RequestCard({
  request,
  disclosure,
  busy,
  onDecide,
}: {
  readonly request: SharingRequest;
  readonly disclosure?: string;
  readonly busy: boolean;
  readonly onDecide: (decision: "approve" | "deny") => void;
}) {
  const { colors, tokens } = useTheme();
  const first = request.minorName.split(" ")[0] ?? request.minorName;
  return (
    <Glass
      style={{ padding: tokens.space["4"], gap: tokens.space["3"] }}
      testID="health-request"
    >
      <View style={[styles.row, { gap: tokens.space["3"] }]}>
        <PersonAvatar name={request.minorName} size={44} />
        <View style={[styles.flex, { gap: 2 }]}>
          <StatusChip size="sm" tone="warn">
            Waiting for you
          </StatusChip>
          <Text
            style={{ color: colors["on-sf"] }}
            variant="phone-body"
            weight={600}
          >
            {`${first} wants to share with ${request.audienceLabel}`}
          </Text>
          <Text style={{ color: colors["on-sf-muted"] }} variant="phone-meta">
            {`${KIND_WORDS[request.audienceKind]}. ${request.what}. Until ${request.until}.`}
          </Text>
        </View>
      </View>
      {request.canApprove ? (
        <View style={[styles.actions, { gap: tokens.space["2"] }]}>
          <View style={styles.flex}>
            <Button
              busy={busy}
              label="Approve"
              onPress={() =>
                confirm(
                  `Let ${request.audienceLabel} see ${first}'s Health?`,
                  `${request.what}, until ${request.until}. ${disclosure ?? "You can stop it at any time."}`,
                  "Approve",
                  false,
                  () => onDecide("approve"),
                )
              }
              testID="health-request-approve"
            />
          </View>
          <View style={styles.flex}>
            <Button
              busy={busy}
              kind="quiet"
              label="Decline"
              onPress={() => onDecide("deny")}
              testID="health-request-decline"
            />
          </View>
        </View>
      ) : (
        <Button
          busy={busy}
          kind="quiet"
          label="Decline"
          onPress={() => onDecide("deny")}
        />
      )}
    </Glass>
  );
}

/** Choose who, what and which view, then say yes: the consent each time. */
function ShareSheet({
  health,
  visible,
  onClose,
}: {
  readonly health: HealthState;
  readonly visible: boolean;
  readonly onClose: () => void;
}) {
  const { colors, tokens } = useTheme();
  const haptics = useHaptics();
  const candidates = health.dashboard?.candidates ?? [];
  const allowed = categoriesAllowed(health.eligibility?.allowedCategories);
  const [candidateId, setCandidateId] = useState<string>();
  const [categories, setCategories] = useState<readonly HealthCategory[]>([]);
  const [scopes, setScopes] = useState<readonly HealthSharingScope[]>([
    "summary",
  ]);
  const [consent, setConsent] = useState(false);
  const [sending, setSending] = useState(false);
  const [failure, setFailure] = useState<Failure>();
  // Every opening starts from nothing chosen and no consent given.
  useEffect(() => {
    if (!visible) return;
    setCandidateId(undefined);
    setCategories([]);
    setScopes(["summary"]);
    setConsent(false);
    setFailure(undefined);
  }, [visible]);

  const candidate = candidates.find((item) => item.id === candidateId);
  const chosenScopes = scopesFor(categories, scopes);
  const ready = shareReady({ candidateId, categories, scopes, consent });
  const refusal = health.eligibility?.actions["create-grant"];
  const blocked = refusal && !refusal.allowed;

  const send = async () => {
    if (!ready || !candidateId || sending) return;
    setSending(true);
    setFailure(undefined);
    const outcome = await health.share({
      candidateId,
      categories,
      scopes: chosenScopes,
    });
    setSending(false);
    if (outcome.ok) {
      haptics.confirmed(2);
      onClose();
    } else {
      haptics.refused();
      setFailure(outcome.failure);
    }
  };

  return (
    <HealthSheet
      eyebrow="Sharing"
      footer={
        blocked ? undefined : (
          <Button
            busy={sending}
            disabled={!ready}
            label={
              sending
                ? "Sharing…"
                : candidate
                  ? `Share with ${candidate.label} for ${health.shareDays} days`
                  : `Share for ${health.shareDays} days`
            }
            onPress={() => void send()}
            testID="health-share-send"
          />
        )
      }
      onClose={onClose}
      testID="health-share-sheet"
      title="Share a part, not everything"
      visible={visible}
    >
      {blocked ? (
        <Text variant="phone-body">
          {refusal.message ?? "Sharing is not available for your account."}
        </Text>
      ) : candidates.length === 0 ? (
        <Text tone="text-2" variant="phone-body">
          There is no one to share with yet. A coach you train with, a player
          you are connected to, or a club you belong to will appear here.
        </Text>
      ) : (
        <>
          <Text tone="text-2" variant="phone-body">
            {`It ends by itself after ${health.shareDays} days, and you can stop it at any time. Duna rechecks that they are still your coach, club or connection every time they look.`}
          </Text>

          <View style={{ gap: tokens.space["2"] }}>
            <Text accessibilityRole="header" variant="phone-heading">
              Who
            </Text>
            <View
              accessibilityRole="radiogroup"
              style={{ gap: tokens.space["2"] }}
            >
              {candidates.map((item) => (
                <CheckRow
                  checked={candidateId === item.id}
                  detail={item.detail}
                  key={item.id}
                  leading={<PersonAvatar name={item.label} size={40} />}
                  onPress={() => setCandidateId(item.id)}
                  role="radio"
                  testID={`health-share-who-${item.kind}`}
                  title={item.label}
                />
              ))}
            </View>
          </View>

          <View style={{ gap: tokens.space["2"] }}>
            <Text accessibilityRole="header" variant="phone-heading">
              What
            </Text>
            {allowed.map((category) => (
              <CheckRow
                checked={categories.includes(category)}
                detail={CATEGORY_COPY[category].reads}
                key={category}
                onPress={() => {
                  setConsent(false);
                  setCategories((current) =>
                    current.includes(category)
                      ? current.filter((item) => item !== category)
                      : [...current, category],
                  );
                }}
                testID={`health-share-what-${category}`}
                title={CATEGORY_COPY[category].label}
              />
            ))}
          </View>

          <View style={{ gap: tokens.space["2"] }}>
            <Text accessibilityRole="header" variant="phone-heading">
              How much
            </Text>
            {SCOPE_ORDER.map((scope) => {
              const needsHeart =
                scope === "video-overlay" && !categories.includes("heart");
              return (
                <CheckRow
                  checked={chosenScopes.includes(scope)}
                  detail={
                    needsHeart
                      ? "Choose Heart above to share this."
                      : SCOPE_COPY[scope].detail
                  }
                  disabled={needsHeart}
                  key={scope}
                  onPress={() => {
                    setConsent(false);
                    setScopes((current) =>
                      current.includes(scope)
                        ? current.filter((item) => item !== scope)
                        : [...current, scope],
                    );
                  }}
                  testID={`health-share-scope-${scope}`}
                  title={SCOPE_COPY[scope].label}
                />
              );
            })}
          </View>

          <View
            style={{
              gap: tokens.space["2"],
              padding: tokens.space["3"],
              borderRadius: tokens.radius.field,
              backgroundColor: colors["surface-sunken"],
            }}
          >
            <Text accessibilityRole="header" variant="phone-heading">
              Your consent
            </Text>
            <CheckRow
              checked={consent}
              detail="Your check-in answers and notes are never included."
              disabled={
                !candidate ||
                categories.length === 0 ||
                chosenScopes.length === 0
              }
              onPress={() => {
                // The yes that shares: the consent haptic.
                if (!consent) haptics.confirmed(1);
                setConsent((value) => !value);
              }}
              testID="health-share-consent"
              title={
                candidate && categories.length > 0 && chosenScopes.length > 0
                  ? `Yes, show ${candidate.label} my ${categoryWords(categories)} (${scopeWords(chosenScopes).toLowerCase()}) until ${shortDay(dayIn(health.now + health.shareDays * 86_400_000, health.timeZone))}.`
                  : "Choose who, what and how much first."
              }
            />
          </View>

          {failure ? (
            <ErrorState
              compact
              onRetry={() => void send()}
              reference={failure.reference || undefined}
              text={failure.text}
              title={failure.title}
            />
          ) : null}
        </>
      )}
    </HealthSheet>
  );
}

export function WhoCanSee({
  health,
  onOpenSources,
  startSharing = false,
}: {
  readonly health: HealthState;
  /** The Sources sheet: where Apple Health access is reviewed. */
  readonly onOpenSources: () => void;
  /** Preview links only: open on the Share sheet. */
  readonly startSharing?: boolean;
}) {
  const { colors, tokens } = useTheme();
  const haptics = useHaptics();
  const [shareOpen, setShareOpen] = useState(startSharing);
  const [failure, setFailure] = useState<Failure>();
  const [working, setWorking] = useState<string>();
  const grants = health.dashboard?.grants ?? [];
  const requests = sharingRequests(health.guardianOverview);
  const names = grants
    .filter((grant) => grant.approvalStatus !== "pending")
    .map((grant) => grant.audience.label);
  const headline =
    names.length === 0
      ? "Only you."
      : `You, and ${listWords(names.length > 2 ? [...names.slice(0, 2), `${names.length - 2} more`] : names)}.`;

  const run = async (key: string, action: () => Promise<Outcome>) => {
    setWorking(key);
    setFailure(undefined);
    const outcome = await action();
    setWorking(undefined);
    if (outcome.ok) haptics.confirmed(2);
    else {
      haptics.refused();
      setFailure(outcome.failure);
    }
  };

  return (
    <>
      <Surface
        radius="panel"
        style={{ padding: tokens.space["4"], gap: tokens.space["4"] }}
        testID="health-who"
        variant="night-court"
      >
        <View style={{ gap: tokens.space["1"] }}>
          <View style={[styles.row, { gap: tokens.space["2"] }]}>
            <Icon color={colors["on-sf-muted"]} name="key" size="inline" />
            <Text
              accessibilityRole="header"
              style={{ color: colors["on-sf-muted"] }}
              variant="phone-meta"
              weight={600}
            >
              Who can see this
            </Text>
          </View>
          <Text
            style={{ color: colors["on-sf"] }}
            testID="health-who-headline"
            variant="heading-24"
            weight={600}
          >
            {headline}
          </Text>
          <Text style={{ color: colors["on-sf-muted"] }} variant="phone-meta">
            Your Health is private unless you share a part of it here. Your
            profile never shows it.
          </Text>
        </View>

        {requests.length > 0 ? (
          <Rise>
            <View style={{ gap: tokens.space["3"] }}>
              {requests.map((request) => (
                <RequestCard
                  busy={working === request.grantId}
                  disclosure={health.guardianOverview?.grantDisclosure.text}
                  key={request.grantId}
                  onDecide={(decision) =>
                    void run(request.grantId, () =>
                      health.guardianDecide(
                        request.minorId,
                        request.grantId,
                        decision,
                      ),
                    )
                  }
                  request={request}
                />
              ))}
            </View>
          </Rise>
        ) : null}

        {grants.length > 0 ? (
          <View style={{ gap: tokens.space["2"] }}>
            {grants.map((grant) => (
              <Glass
                key={grant.id}
                style={{ padding: tokens.space["3"], gap: tokens.space["3"] }}
                testID="health-grant"
              >
                <View style={[styles.row, { gap: tokens.space["3"] }]}>
                  <PersonAvatar name={grant.audience.label} size={40} />
                  <View style={[styles.flex, { gap: 2 }]}>
                    <Text
                      style={{ color: colors["on-sf"] }}
                      variant="phone-body"
                      weight={600}
                    >
                      {grant.audience.label}
                    </Text>
                    <Text
                      style={{ color: colors["on-sf-muted"] }}
                      variant="phone-meta"
                    >
                      {grantLine(grant)}
                    </Text>
                  </View>
                </View>
                <Button
                  busy={working === grant.id}
                  kind="quiet"
                  label={
                    grant.approvalStatus === "pending"
                      ? "Withdraw request"
                      : "Stop sharing"
                  }
                  onPress={() =>
                    confirm(
                      "Stop sharing your Health?",
                      `${grant.audience.label} loses access at once.`,
                      "Stop sharing",
                      true,
                      () => void run(grant.id, () => health.revoke(grant.id)),
                    )
                  }
                  testID="health-grant-stop"
                />
              </Glass>
            ))}
          </View>
        ) : null}

        {failure ? (
          <View
            style={{
              borderRadius: tokens.radius.field,
              backgroundColor: colors.surface,
            }}
          >
            <ErrorState
              compact
              reference={failure.reference || undefined}
              text={failure.text}
              title={failure.title}
            />
          </View>
        ) : null}

        <Button
          icon="user-plus"
          label="Share with someone"
          onPress={() => setShareOpen(true)}
          testID="health-share-open"
        />

        <Text style={{ color: colors["on-sf-muted"] }} variant="phone-meta">
          Your iPhone's Health settings decide what Duna may read. This list
          decides who in Duna may see it. Changing one never changes the other.
        </Text>
        <Pressable
          accessibilityRole="button"
          hitSlop={8}
          onPress={() => {
            haptics.selection();
            onOpenSources();
          }}
          style={({ pressed }) => [
            styles.link,
            { gap: tokens.space["1"], opacity: pressed ? 0.72 : 1 },
          ]}
          testID="health-who-sources"
        >
          <Text
            style={{ color: colors["on-sf"] }}
            variant="phone-meta"
            weight={600}
          >
            Review what Duna reads
          </Text>
          <Icon color={colors["on-sf"]} name="chevron-right" size="chip" />
        </Pressable>
      </Surface>
      <ShareSheet
        health={health}
        onClose={() => setShareOpen(false)}
        visible={shareOpen}
      />
    </>
  );
}

/**
 * A parent or guardian's view of their juniors: whether Duna Health is on,
 * who it is shared with, and the off switch. Never a Health value.
 */
export function Juniors({ health }: { readonly health: HealthState }) {
  const { tokens } = useTheme();
  const haptics = useHaptics();
  const [failure, setFailure] = useState<Failure>();
  const [working, setWorking] = useState<string>();
  const overview = health.guardianOverview;
  if (!overview || overview.minors.length === 0) return null;

  const run = async (key: string, action: () => Promise<Outcome>) => {
    setWorking(key);
    setFailure(undefined);
    const outcome = await action();
    setWorking(undefined);
    if (outcome.ok) haptics.confirmed(2);
    else {
      haptics.refused();
      setFailure(outcome.failure);
    }
  };

  return (
    <View style={{ gap: tokens.space["3"] }} testID="health-juniors">
      <View style={{ gap: tokens.space["1"] }}>
        <Text accessibilityRole="header" variant="heading-20" weight={600}>
          Your juniors
        </Text>
        <Text tone="text-2" variant="phone-meta">
          You see whether Duna Health is on and who it is shared with, never
          their Health values.
        </Text>
      </View>
      {overview.minors.map((minor) => {
        const first = minor.displayName.split(" ")[0] ?? minor.displayName;
        const shared = minor.grants.filter(
          (grant) => grant.approvalStatus !== "pending",
        );
        const canTurnOff =
          minor.consent.teenOptedIn ||
          minor.consent.guardianApproved ||
          Boolean(minor.connection);
        return (
          <Panel key={minor.personId}>
            <View style={[styles.row, { gap: tokens.space["3"] }]}>
              <PersonAvatar name={minor.displayName} size={44} />
              <View style={[styles.flex, { gap: 2 }]}>
                <Text variant="phone-body" weight={600}>
                  {minor.displayName}
                </Text>
                <Text tone="text-2" variant="phone-meta">
                  {juniorStatus(minor)}
                </Text>
              </View>
            </View>
            {minor.eligible.allowed &&
            minor.consent.teenOptedIn &&
            !minor.consent.guardianApproved ? (
              <Button
                busy={working === `approve:${minor.personId}`}
                label={`Approve Duna Health for ${first}`}
                onPress={() =>
                  confirm(
                    `Turn on Duna Health for ${first}?`,
                    overview.approvalDisclosure.text,
                    "Approve",
                    false,
                    () =>
                      void run(`approve:${minor.personId}`, () =>
                        health.guardianApprove(minor.personId),
                      ),
                  )
                }
                testID="health-junior-approve"
              />
            ) : null}
            {shared.map((grant) => (
              <View
                key={grant.id}
                style={[styles.row, { gap: tokens.space["3"] }]}
              >
                <View style={[styles.flex, { gap: 2 }]}>
                  <Text variant="phone-body" weight={600}>
                    {grant.audienceLabel}
                  </Text>
                  <Text tone="text-2" variant="phone-meta">
                    {grantLine(grant)}
                  </Text>
                </View>
                <View>
                  <Button
                    busy={working === grant.id}
                    kind="quiet"
                    label="Stop"
                    onPress={() =>
                      confirm(
                        `Stop sharing ${first}'s Health?`,
                        `${grant.audienceLabel} loses access at once.`,
                        "Stop sharing",
                        true,
                        () =>
                          void run(grant.id, () =>
                            health.guardianDecide(
                              minor.personId,
                              grant.id,
                              "revoke",
                            ),
                          ),
                      )
                    }
                  />
                </View>
              </View>
            ))}
            {canTurnOff ? (
              <Button
                busy={working === `off:${minor.personId}`}
                kind="quiet"
                label={`Turn off and delete ${first}'s Health data`}
                onPress={() =>
                  confirm(
                    `Turn off Duna Health for ${minor.displayName}?`,
                    "Syncing stops now, all sharing ends, and Duna deletes their imported Health data within a day.",
                    "Turn off and delete",
                    true,
                    () =>
                      void run(`off:${minor.personId}`, () =>
                        health.guardianWithdraw(minor.personId),
                      ),
                  )
                }
                testID="health-junior-off"
              />
            ) : null}
          </Panel>
        );
      })}
      {failure ? (
        <ErrorState
          compact
          reference={failure.reference || undefined}
          text={failure.text}
          title={failure.title}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  row: { flexDirection: "row", alignItems: "center" },
  actions: { flexDirection: "row" },
  link: { flexDirection: "row", alignItems: "center", minHeight: 44 },
});
