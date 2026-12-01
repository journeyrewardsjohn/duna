/**
 * Duna Premium (PREMIUM-IAP): what the person has, what Premium and Premium+
 * include, and, on iPhone, buying it through Apple's in-app purchase.
 *
 * - Every price on this screen is the string StoreKit returns for the
 *   person's storefront. No price is written in the app.
 * - What a plan includes comes from the server, which lists only what it
 *   enforces.
 * - Someone who has Premium from the web or as complimentary access sees
 *   their plan and is offered nothing to buy.
 * - On Android and the web there is no purchase: a line says where Premium
 *   can be bought.
 * - The route's `subject` says what the person was doing (adding a stream,
 *   opening the journal); the confirmation leads back there.
 */
import { MEMBERSHIP_PLANS, premiumIapProductFor } from "@duna/core";
import * as WebBrowser from "expo-web-browser";
import { useContext, useEffect, useState } from "react";
import {
  ActivityIndicator,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from "react-native";
import {
  EmptyState,
  ErrorState,
  Glass,
  Icon,
  LoadingState,
  Rise,
  StatusChip,
  Surface,
  Text,
  Title,
  useHaptics,
  useTheme,
} from "@duna/ui/native";
import { dunaWebUrl } from "../../../mobile-api";
import {
  RouteChromeContext,
  RouteEntryContext,
  useShell,
} from "../../app/ShellContext";
import { Card, usePaneEdges } from "../../app/ui";
import { Choice } from "../clubs/page/parts";
import { SurfaceTopRow } from "../event-day/parts";
import { Button } from "../messages/parts";
import { useReadableInset } from "../score/parts";
import {
  disclosure,
  nextStep,
  premiumReason,
  priceLine,
  purchaseBlock,
  resultCopy,
  type Interval,
  type PlanId,
} from "./purchase-flow";
import {
  usePremium,
  type PremiumData,
  type PremiumStatus,
} from "./use-premium";

function dayText(iso: string | null | undefined): string | undefined {
  if (!iso) return undefined;
  return new Date(iso).toLocaleDateString(undefined, {
    day: "numeric",
    month: "long",
    year: "numeric",
  });
}

const planName = (plan: PlanId) => MEMBERSHIP_PLANS[plan].name;

/** What the person has now, on the band. */
function standingLines(status: PremiumStatus): {
  readonly chip: string;
  readonly lines: readonly string[];
} {
  const { entitlement, appStore } = status;
  if (!entitlement.active) {
    return { chip: "Free plan", lines: [] };
  }
  const chip = `${entitlement.label} is on`;
  if (entitlement.source === "complimentary") {
    return {
      chip,
      lines: ["Complimentary access. There is no charge and nothing to buy."],
    };
  }
  if (entitlement.source === "web") {
    const until = dayText(entitlement.endsAt);
    return {
      chip,
      lines: [
        "Billed through duna.coach, not the App Store.",
        until ? `Paid up to ${until}.` : null,
        "Change or cancel it in Profile, Memberships and billing.",
      ].filter((line): line is string => line !== null),
    };
  }
  const until = dayText(appStore?.endsAt ?? entitlement.endsAt);
  const lines: string[] = [
    appStore?.testPurchase
      ? "Test purchase, made in Apple's test environment. Nothing was charged, and it ends by itself."
      : "Billed by Apple through the App Store.",
  ];
  if (appStore?.inGracePeriod) {
    lines.push(
      `Apple could not take the last payment and is trying again. Premium stays on${until ? ` until ${until}` : ""}: update your payment method in your Apple Account to keep it.`,
    );
  } else if (appStore && !appStore.renews) {
    lines.push(
      until
        ? `It will not renew. Premium stays on until ${until}.`
        : "It will not renew.",
    );
  } else if (until) {
    lines.push(`Renews on ${until}.`);
  }
  if (appStore?.changesTo) {
    lines.push(
      `Changes to ${planName(appStore.changesTo.plan)} (${appStore.changesTo.interval === "month" ? "monthly" : "yearly"}) at that renewal.`,
    );
  }
  if (appStore?.priceIncreasePending) {
    lines.push(
      "Apple is asking you to agree to a new price. Without your answer the subscription ends instead of renewing.",
    );
  }
  return {
    chip: appStore?.testPurchase ? `${chip} · Test purchase` : chip,
    lines,
  };
}

function Includes({
  status,
  plan,
}: {
  readonly status: PremiumStatus;
  readonly plan: PlanId;
}) {
  const { tokens } = useTheme();
  const entry = status.plans.find((candidate) => candidate.plan === plan);
  if (!entry) return null;
  return (
    <Card testID={`premium-includes-${plan}`}>
      <Text accessibilityRole="header" variant="phone-heading">
        {`What ${entry.name} includes`}
      </Text>
      <View style={{ gap: tokens.space["2"] }}>
        {entry.includes.map((line) => (
          <View key={line} style={[styles.row, { gap: tokens.space["2"] }]}>
            <Icon name="check" size="inline" tone="positive" />
            <Text style={styles.flex} variant="phone-body">
              {line}
            </Text>
          </View>
        ))}
      </View>
    </Card>
  );
}

function FlowCard({
  premium,
  onNext,
  next,
}: {
  readonly premium: PremiumData;
  readonly onNext: () => void;
  readonly next: { readonly label: string; readonly line: string };
}) {
  const { colors, tokens } = useTheme();
  const { phase } = premium;
  if (phase.phase === "idle") return null;
  if (phase.phase === "purchasing" || phase.phase === "confirming") {
    return (
      <Card testID="premium-confirming">
        <View
          accessibilityLiveRegion="polite"
          style={[styles.row, { gap: tokens.space["3"] }]}
        >
          <ActivityIndicator color={colors.action} />
          <Text style={styles.flex} variant="phone-heading">
            {phase.phase === "purchasing"
              ? "Waiting for Apple's sheet"
              : "Confirming with Apple"}
          </Text>
        </View>
        <Text tone="text-2" variant="phone-body">
          {phase.phase === "purchasing"
            ? "Confirm in Apple's sheet. Closing it charges nothing."
            : "Duna is checking the purchase with Apple. This usually takes a few seconds. Please keep this open."}
        </Text>
      </Card>
    );
  }
  const copy = resultCopy(phase, planName);
  if (!copy) return null;
  if (phase.phase === "done") {
    const until = dayText(phase.expiresAt);
    return (
      <Rise>
        <Surface
          radius="card"
          style={{ padding: tokens.space["5"], gap: tokens.space["3"] }}
          testID="premium-done"
          variant="night-court"
        >
          <View style={[styles.row, { gap: tokens.space["2"] }]}>
            <Icon color={colors["on-sf"]} name="check" size="control" />
            <Text
              accessibilityLiveRegion="polite"
              accessibilityRole="header"
              style={[styles.flex, { color: colors["on-sf"] }]}
              variant="phone-heading"
            >
              {copy.heading}
            </Text>
          </View>
          <Text style={{ color: colors["on-sf-muted"] }} variant="phone-body">
            {[copy.body, until ? `Paid up to ${until}.` : null, next.line]
              .filter(Boolean)
              .join(" ")}
          </Text>
          <Glass variant="compact">
            <Pressable
              accessibilityLabel={next.label}
              accessibilityRole="button"
              onPress={onNext}
              style={[styles.row, styles.nextRow]}
              testID="premium-next"
            >
              <Text
                style={[styles.flex, { color: colors["on-sf"] }]}
                variant="phone-body"
                weight={600}
              >
                {next.label}
              </Text>
              <Icon
                color={colors["on-sf"]}
                name="chevron-right"
                size="inline"
              />
            </Pressable>
          </Glass>
        </Surface>
      </Rise>
    );
  }
  return (
    <Rise>
      <Card testID={`premium-result-${phase.phase}`}>
        <Text
          accessibilityLiveRegion="polite"
          accessibilityRole="header"
          variant="phone-heading"
        >
          {copy.heading}
        </Text>
        <Text tone="text-2" variant="phone-body">
          {copy.body}
        </Text>
        <Button kind="quiet" label="OK" onPress={premium.dismiss} />
      </Card>
    </Rise>
  );
}

function Offer({
  premium,
  status,
  plan,
  onPlan,
}: {
  readonly premium: PremiumData;
  readonly status: PremiumStatus;
  readonly plan: PlanId;
  readonly onPlan: (plan: PlanId) => void;
}) {
  const { tokens } = useTheme();
  const [interval, setInterval] = useState<Interval>("month");
  const product = premiumIapProductFor(plan, interval);
  const price = premium.price(product.productId);
  const blocked = premium.standing
    ? purchaseBlock(premium.standing, product.productId)
    : undefined;
  const changing = status.entitlement.source === "app_store";

  if (premium.prices === "loading" || premium.prices === "idle") {
    return (
      <LoadingState
        count={3}
        label="Loading plans from the App Store"
        loading
        skeleton="row"
      />
    );
  }
  if (premium.prices === "failed") {
    return (
      <ErrorState
        onRetry={premium.refresh}
        text="The App Store did not return the Premium plans, so there is no price to show and nothing to buy yet."
        title="Plans are not available"
      />
    );
  }
  return (
    <View style={{ gap: tokens.space["3"] }} testID="premium-offer">
      <View accessibilityRole="radiogroup" style={{ gap: tokens.space["2"] }}>
        {status.plans.map((entry) => (
          <Choice
            checked={entry.plan === plan}
            chip={
              status.appStore?.plan === entry.plan ? "Your plan" : undefined
            }
            key={entry.plan}
            note={MEMBERSHIP_PLANS[entry.plan].tagline}
            onPress={() => onPlan(entry.plan)}
            testID={`premium-plan-${entry.plan}`}
            title={entry.name}
          />
        ))}
      </View>
      <View accessibilityRole="radiogroup" style={{ gap: tokens.space["2"] }}>
        {(["month", "year"] as const).map((option) => {
          const optionPrice = premium.price(
            premiumIapProductFor(plan, option).productId,
          );
          return (
            <Choice
              amount={optionPrice ? priceLine(optionPrice, option) : undefined}
              checked={option === interval}
              disabled={!optionPrice}
              key={option}
              note={
                optionPrice
                  ? undefined
                  : "Not available from the App Store right now"
              }
              onPress={() => setInterval(option)}
              testID={`premium-interval-${option}`}
              title={option === "month" ? "Monthly" : "Yearly"}
            />
          );
        })}
      </View>
      {blocked ? (
        <Text testID="premium-blocked" tone="text-2" variant="phone-body">
          {blocked.message}
        </Text>
      ) : (
        <Button
          busy={premium.busy}
          disabled={!price || premium.offline}
          label={
            price
              ? `${changing ? "Change to" : "Subscribe to"} ${planName(plan)}: ${priceLine(price, interval)}`
              : "Not available right now"
          }
          onPress={() => premium.buy(product.productId)}
          testID="premium-subscribe"
        />
      )}
      {price ? (
        <Text testID="premium-disclosure" tone="text-2" variant="phone-meta">
          {disclosure({
            planName: planName(plan),
            interval,
            displayPrice: price,
          })}
          {changing
            ? " Changing plan is handled by Apple: a higher plan starts now and Apple refunds the unused part of the old one; a lower plan starts at the next renewal."
            : ""}
        </Text>
      ) : null}
    </View>
  );
}

function Link({
  label,
  onPress,
  testID,
}: {
  readonly label: string;
  readonly onPress: () => void;
  readonly testID?: string;
}) {
  const haptics = useHaptics();
  return (
    <Pressable
      accessibilityLabel={label}
      accessibilityRole="link"
      hitSlop={8}
      onPress={() => {
        haptics.selection();
        onPress();
      }}
      style={styles.link}
      testID={testID}
    >
      <Text tone="text-2" variant="phone-meta" weight={600}>
        {label}
      </Text>
    </Pressable>
  );
}

export function PremiumScreen() {
  const entry = useContext(RouteEntryContext);
  const chrome = useContext(RouteChromeContext);
  const shell = useShell();
  const edges = usePaneEdges();
  const inset = useReadableInset();
  const { colors, tokens } = useTheme();
  const premium = usePremium();
  const reason = premiumReason(entry?.subject);
  const { status } = premium;
  const [plan, setPlan] = useState<PlanId>("premium");
  // Open on the plan above the one held, or on Premium+ when live was the reason.
  useEffect(() => {
    if (status?.appStore?.plan === "premium" || reason === "live") {
      setPlan("premium-plus");
    }
  }, [reason, status?.appStore?.plan]);

  const side = {
    paddingLeft: edges.left + inset,
    paddingRight: edges.right + inset,
  };
  const standing = status ? standingLines(status) : undefined;
  const next = nextStep(reason, chrome.backLabel);
  const goNext = () => {
    if (next.go === "back" && chrome.onBack) chrome.onBack();
    else if (next.go === "predictions") shell.open("predictions");
    else shell.open("video");
  };
  const open = (path: string) =>
    void WebBrowser.openBrowserAsync(`${dunaWebUrl}${path}`);

  let body;
  if (premium.load === "loading") {
    body = (
      <LoadingState count={4} label="Loading Premium" loading skeleton="row" />
    );
  } else if (premium.load === "signed-out") {
    body = (
      <EmptyState
        text="Sign in to see your plan. Nothing can be bought in a preview."
        title="Premium needs an account"
      />
    );
  } else if (premium.load === "failed" || !status) {
    body = (
      <ErrorState
        onRetry={premium.refresh}
        reference={premium.reference}
        text={
          premium.offline
            ? "No connection. Your plan shows as soon as it returns."
            : "Your plan could not load. Nothing was charged."
        }
        title={premium.offline ? "You're offline" : "Something went wrong"}
      />
    );
  } else {
    const where =
      Platform.OS === "ios"
        ? null
        : "Premium is bought at duna.coach or in Duna for iPhone. There is nothing to buy in this app, and a plan bought there is on here as soon as you sign in.";
    body = (
      <>
        {premium.offline ? (
          <Text
            accessibilityLiveRegion="polite"
            tone="text-2"
            variant="phone-meta"
          >
            Offline. Showing your plan as it was last read; buying needs a
            connection.
          </Text>
        ) : null}
        <FlowCard next={next} onNext={goNext} premium={premium} />
        {premium.offers ? (
          <Offer
            onPlan={setPlan}
            plan={plan}
            premium={premium}
            status={status}
          />
        ) : !status.entitlement.active ||
          status.entitlement.source === "app_store" ? (
          <Card testID="premium-no-purchase">
            <Text variant="phone-heading">
              {where ? "Where to get Premium" : "Not available yet"}
            </Text>
            <Text tone="text-2" variant="phone-body">
              {where ??
                status.purchase.message ??
                "Buying Premium in the app is not available yet. Nothing can be charged here."}
            </Text>
          </Card>
        ) : null}
        {!premium.offers ? (
          <View
            accessibilityRole="tablist"
            style={[styles.row, { gap: tokens.space["2"] }]}
          >
            {status.plans.map((option) => (
              <Pressable
                accessibilityRole="tab"
                accessibilityState={{ selected: option.plan === plan }}
                key={option.plan}
                onPress={() => setPlan(option.plan)}
                style={[
                  styles.tab,
                  {
                    borderRadius: tokens.radius.lg,
                    backgroundColor:
                      option.plan === plan
                        ? colors.action
                        : colors["surface-sunken"],
                  },
                ]}
                testID={`premium-tab-${option.plan}`}
              >
                <Text
                  style={{
                    color:
                      option.plan === plan ? colors["on-action"] : colors.text,
                  }}
                  variant="phone-body"
                  weight={600}
                >
                  {option.name}
                </Text>
              </Pressable>
            ))}
          </View>
        ) : null}
        <Includes plan={plan} status={status} />
        {premium.hasStore ? (
          <View style={{ gap: tokens.space["2"] }}>
            <Button
              disabled={premium.busy || premium.offline}
              kind="quiet"
              label="Restore purchases"
              onPress={premium.restore}
              testID="premium-restore"
            />
            <Button
              disabled={premium.busy}
              kind="quiet"
              label="Manage subscription"
              onPress={premium.manage}
              testID="premium-manage"
            />
            <Text tone="text-3" variant="phone-meta">
              Restore purchases finds a Duna Premium subscription on this Apple
              Account and turns it on for the Duna account it was bought with.
              Manage subscription opens Apple's own sheet.
            </Text>
          </View>
        ) : null}
        <View style={[styles.row, styles.links, { gap: tokens.space["4"] }]}>
          <Link
            label="Terms of Use"
            onPress={() => open("/terms")}
            testID="premium-terms"
          />
          <Link
            label="Privacy Policy"
            onPress={() => open("/privacy")}
            testID="premium-privacy"
          />
        </View>
      </>
    );
  }

  return (
    <ScrollView
      contentContainerStyle={{
        paddingBottom: edges.bottom + tokens.space["8"],
      }}
      style={{ backgroundColor: colors.ground }}
      testID="premium-screen"
    >
      <Surface
        radius="none"
        style={{
          paddingTop: edges.top + tokens.space["2"],
          paddingBottom: tokens.space["5"],
          gap: tokens.space["3"],
          ...side,
        }}
        variant="night-court"
      >
        <SurfaceTopRow />
        <Title size={28} style={{ color: colors["on-sf"] }}>
          Duna Premium
        </Title>
        <Text style={{ color: colors["on-sf-muted"] }} variant="phone-body">
          More recording and live time, your own stream on any match, a private
          match journal and more.
        </Text>
        {standing ? (
          <Rise>
            <View style={{ gap: tokens.space["3"] }}>
              <StatusChip tone={status?.entitlement.active ? "ok" : "neutral"}>
                {standing.chip}
              </StatusChip>
              {standing.lines.length > 0 ? (
                <Glass
                  style={{ padding: tokens.space["4"], gap: tokens.space["1"] }}
                  testID="premium-standing"
                >
                  {standing.lines.map((line) => (
                    <Text
                      key={line}
                      style={{ color: colors["on-sf"] }}
                      variant="phone-body"
                    >
                      {line}
                    </Text>
                  ))}
                </Glass>
              ) : null}
            </View>
          </Rise>
        ) : null}
      </Surface>
      <View
        style={{
          paddingTop: tokens.space["4"],
          gap: tokens.space["4"],
          ...side,
        }}
      >
        {body}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  row: { flexDirection: "row", alignItems: "center" },
  nextRow: { minHeight: 44, gap: 8 },
  tab: {
    flex: 1,
    minHeight: 44,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 12,
  },
  links: { justifyContent: "center", flexWrap: "wrap" },
  link: { minHeight: 44, justifyContent: "center" },
});
