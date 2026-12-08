/**
 * The "Verify it's you" step of a professional profile claim, native: a
 * screen before the check (why, what happens, what Duna receives), Stripe's
 * hosted check in the in-app browser, and a screen after it (Verified,
 * In progress, Needs another try, or sent without verifying). Drop-in for
 * the onboarding claim step: `<ProIdentityCheck claimId client onSent />`.
 */
import { View } from "react-native";
import {
  Icon,
  Text,
  useHaptics,
  useTheme,
  type GlyphName,
} from "@duna/ui/native";
import { useEffect, useRef } from "react";
import type { DunaApiClient } from "../../../mobile-api";
import { ActionButton, GlassPanel, Note } from "../onboarding/parts";
import {
  PRO_IDENTITY_WHY,
  useProIdentityCheck,
  type ProIdentityStatus,
} from "./use-pro-identity-check";

const STATUS: Readonly<
  Record<
    ProIdentityStatus,
    { readonly label: string; readonly icon: GlyphName }
  >
> = {
  "not-started": { label: "Not started", icon: "info" },
  "in-progress": { label: "In progress", icon: "schedule" },
  verified: { label: "Verified", icon: "verified" },
  "needs-another-try": { label: "Needs another try", icon: "alert" },
};

const STEPS = [
  "Photograph the front of your ID",
  "Take a short selfie",
  "Duna gets your verified name and date of birth, nothing else",
] as const;

export function ProIdentityCheck({
  claimId,
  client,
  onSent,
}: {
  readonly claimId: string;
  readonly client: DunaApiClient;
  /** Called once the claim is with Duna for review (verified or not). */
  readonly onSent?: () => void;
}) {
  const { colors, tokens } = useTheme();
  const haptics = useHaptics();
  const check = useProIdentityCheck({ claimId, client });
  const { view, status } = check;
  const previous = useRef<ProIdentityStatus | undefined>(undefined);

  // One haptic when the result lands: success for verified, a refusal for
  // a check that needs another try.
  useEffect(() => {
    if (!view) return;
    const before = previous.current;
    previous.current = status;
    if (before === undefined || before === status) return;
    if (status === "verified") haptics.confirmed(2);
    if (status === "needs-another-try") haptics.refused();
  }, [view, status, haptics]);

  const verified = status === "verified";
  const waiting = view?.claimStatus === "identity-required";
  const inReview = view?.claimStatus === "review-required";
  const decided = view?.claimStatus === "decided";
  const configured = view?.configured !== false;
  const before = status === "not-started" && !inReview && !decided;

  return (
    <View style={{ gap: tokens.space["4"] }}>
      <View
        accessibilityRole="header"
        style={{ alignItems: "center", gap: tokens.space["2"] }}
      >
        <Icon
          color={verified ? colors["on-sf"] : colors["on-sf-muted"]}
          label={verified ? "ID verified" : "ID check"}
          name="verified"
          size="nav"
        />
        <Text style={{ color: colors["on-sf"] }} variant="phone-heading">
          {verified ? "ID verified" : "Verify it’s you"}
        </Text>
        <Note icon={STATUS[status].icon} live tone="strong">
          {STATUS[status].label}
        </Note>
      </View>

      <Text style={{ color: colors["on-sf-muted"] }} variant="phone-body">
        {PRO_IDENTITY_WHY}
      </Text>

      {before && configured ? (
        <GlassPanel>
          <View style={{ gap: tokens.space["3"] }}>
            {STEPS.map((step, index) => (
              <View
                key={step}
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  gap: tokens.space["3"],
                }}
              >
                <Text
                  style={{ color: colors["on-sf"], minWidth: 20 }}
                  variant="phone-body"
                  weight={600}
                >
                  {String(index + 1)}
                </Text>
                <Text
                  style={{ color: colors["on-sf"], flexShrink: 1 }}
                  variant="phone-body"
                >
                  {step}
                </Text>
              </View>
            ))}
          </View>
        </GlassPanel>
      ) : null}

      {!configured && !verified ? (
        <Note icon="info">
          ID checks aren’t set up yet. You can send your claim without one, and
          Duna reviews it by hand.
        </Note>
      ) : null}
      {status === "in-progress" ? (
        <Note icon="schedule" live>
          Stripe is checking your ID. This usually takes a minute; this screen
          updates by itself.
        </Note>
      ) : null}
      {status === "needs-another-try" ? (
        <Note icon="alert" live tone="strong">
          That check didn’t go through. Try again in good light with your whole
          ID in view.
        </Note>
      ) : null}
      {verified ? (
        <Note icon="check" live tone="strong">
          Your claim is with Duna for review. You’ll hear when it’s decided.
        </Note>
      ) : null}
      {!verified && inReview ? (
        <Note icon="info">
          {view?.requested
            ? "Duna asked for an ID check on this claim. It’s in review meanwhile."
            : "Your claim is with Duna for review without an ID check. Verifying now speeds it up."}
        </Note>
      ) : null}
      {decided ? <Note>This claim has already been decided.</Note> : null}
      {check.error ? (
        <Note icon="alert" live tone="strong">
          {check.error}
        </Note>
      ) : null}

      <View style={{ gap: tokens.space["2"] }}>
        {configured && !verified && !decided ? (
          <ActionButton
            busy={check.busy}
            icon="verified"
            label={
              status === "needs-another-try"
                ? "Try again"
                : status === "in-progress"
                  ? "Continue the check"
                  : "Verify my ID"
            }
            onPress={() => void check.start()}
          />
        ) : null}
        {verified && onSent ? (
          <ActionButton label="Continue" onPress={onSent} />
        ) : null}
        {waiting ? (
          <ActionButton
            disabled={check.busy}
            kind="text"
            label="Send without verifying"
            onPress={() =>
              void check.sendWithoutVerifying().then((sent) => {
                if (sent) {
                  haptics.confirmed(1);
                  onSent?.();
                }
              })
            }
          />
        ) : null}
      </View>
    </View>
  );
}
