/**
 * Connect (M-P7): the tab's root, rebuilt from a list of four links into a
 * home for the player's connections (owner feedback 28 Nov: "very bland and
 * tan everywhere", "motion and tap and haptics just isn't there", "I don't
 * like using stock icons").
 *
 * - A Night Court band (the dark ground beyond Salt, as Messages' header
 *   uses it) holds who they are (their photo or mark, the one Jost title and
 *   a line saying what is waiting) and the four doors: Messages, Ask Duna,
 *   Wallet and Account, each with a drawn brand mark and its live state. The
 *   Crest stands up behind them on arrival.
 * - On the reading ground below: what is waiting for them. The newest unread
 *   thread with its sender's photo and last line; bookings that need an
 *   answer; then their club card. When nothing is waiting it says so, and a
 *   failed or offline inbox is said as such.
 *
 * Everything comes from what the shell already loads (`messaging.inbox`, the
 * dashboard, the wallet). Every tap has a pressed state and a haptic; every
 * entrance runs under the watchdog. Side by side (open Duo, iPad) the open
 * door is marked selected.
 */
import {
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  View,
  type ViewStyle,
} from "react-native";
import { demoPlayer } from "@duna/core/demo";
import {
  Icon,
  Rally,
  Rise,
  Text,
  ThemeOverride,
  Title,
  useHaptics,
  useTheme,
} from "@duna/ui/native";
import {
  MembershipCard,
  cardGeometry,
  type NativeWalletCard,
} from "@duna/ui/native/identity";
import { usePane } from "@duna/ui/native/layout";
import {
  assignWalletArt,
  clubSummaryCard,
  orderWalletCards,
} from "@duna/tideline-core";
import { useContext, useMemo, useState } from "react";
import { usePlayerRuntime } from "../../../runtime";
import { useShell } from "../../app/ShellContext";
import { ShellStatus } from "../../app/ShellStatus";
import {
  Card,
  SideBySideContext,
  StatusChip,
  usePaneEdges,
} from "../../app/ui";
import type { RouteKey } from "../../app/router";
import type { RouteEntry } from "../../app/shell-state";
import { PersonAvatar } from "../../shared/PersonAvatar";
import { useHomeModel } from "../home/HomeScreen";
import { PrincipalMark, UnreadBadge, useLargeText } from "../messages/parts";
import { demoWallet } from "../wallet/wallet-demo";
import { buildConnectModel, type ConnectModel } from "./connect-model";
import { CrestBackdrop, DoorArt, type DoorKind } from "./DoorArt";
import { CONNECT_DOORS } from "./hub-doors";
import { useConnectInbox } from "./use-connect-inbox";

const PRESSED: ViewStyle = { opacity: 0.86, transform: [{ scale: 0.97 }] };

/** One door on the band: drawn mark, name and its live state. */
function Door({
  kind,
  title,
  line,
  label,
  badge,
  selected,
  onPress,
  index,
  stacked,
}: {
  readonly kind: DoorKind;
  readonly title: string;
  readonly line: string;
  readonly label: string;
  readonly badge?: number;
  readonly selected: boolean;
  readonly onPress: () => void;
  readonly index: number;
  readonly stacked: boolean;
}) {
  const { tokens } = useTheme();
  const haptics = useHaptics();
  return (
    <Pressable
      accessibilityHint={`Opens ${title}`}
      accessibilityLabel={label}
      accessibilityRole="button"
      accessibilityState={{ selected }}
      onPress={() => {
        haptics.confirmed(0);
        onPress();
      }}
      style={({ pressed }) => [
        styles.door,
        stacked ? styles.doorStacked : styles.doorGrid,
        {
          borderRadius: tokens.radius.xl,
          padding: tokens.space["3"],
          gap: tokens.space["2"],
          backgroundColor: selected
            ? "rgba(217,195,160,0.22)"
            : "rgba(244,242,236,0.07)",
          borderColor: selected ? tokens.brand.dune : "rgba(217,195,160,0.24)",
        },
        pressed ? PRESSED : null,
      ]}
      testID={`connect-door-${kind}`}
    >
      <View>
        <DoorArt kind={kind} lead={160 + index * 90} size={44} />
        {badge && badge > 0 ? (
          <View style={styles.doorBadge}>
            <UnreadBadge count={badge} />
          </View>
        ) : null}
      </View>
      <View style={stacked ? styles.flex : null}>
        <Text
          style={{ color: tokens.brand.salt }}
          variant="phone-body"
          weight={600}
        >
          {title}
        </Text>
        <Text
          numberOfLines={stacked ? 3 : 2}
          style={{ color: tokens.brand.dune }}
          variant="phone-meta"
        >
          {line}
        </Text>
      </View>
    </Pressable>
  );
}

/** The band: the person, the title, what is waiting, and the four doors. */
function ConnectBand({
  model,
  selected,
}: {
  readonly model: ConnectModel;
  readonly selected: RouteKey | null;
}) {
  const shell = useShell();
  const edges = usePaneEdges();
  const runtime = usePlayerRuntime();
  const { colors, tokens, scheme } = useTheme();
  const large = useLargeText();
  const player = runtime.dashboard?.player ?? demoPlayer;
  const band =
    scheme === "dark" ? colors["surface-raised"] : tokens.brand["night-court"];
  const doors = CONNECT_DOORS.map((route) => ({
    kind: route satisfies DoorKind,
    route,
    badge: route === "messages" ? model.unread : undefined,
  }));
  return (
    <ThemeOverride theme="dark">
      <View
        style={[
          styles.band,
          {
            backgroundColor: band,
            paddingTop: edges.top + tokens.space["4"],
            paddingLeft: edges.left + tokens.space["4"],
            paddingRight: edges.right + tokens.space["4"],
            paddingBottom: tokens.space["5"],
            gap: tokens.space["4"],
          },
        ]}
        testID="connect-band"
      >
        <View style={[styles.backdrop, { top: edges.top + 28 }]}>
          <CrestBackdrop color={tokens.brand.dune} height={230} />
        </View>
        <Rise>
          <View style={[styles.who, { gap: tokens.space["3"] }]}>
            <Pressable
              accessibilityHint="Opens your profile"
              accessibilityLabel={`Your profile, ${player.displayName}`}
              accessibilityRole="button"
              hitSlop={6}
              onPress={() => shell.open("you")}
              style={({ pressed }) => (pressed ? PRESSED : null)}
            >
              <PersonAvatar
                name={player.displayName}
                photoUrl={player.avatarUrl}
                ring
                size={56}
              />
            </Pressable>
            <View style={styles.flex}>
              <Title style={{ color: tokens.brand.salt }}>Connect</Title>
              <Text
                numberOfLines={large ? 3 : 2}
                style={{ color: tokens.brand.dune }}
                testID="connect-headline"
                variant="phone-meta"
                weight={600}
              >
                {model.headline}
              </Text>
            </View>
          </View>
        </Rise>
        <ShellStatus />
        <View
          style={[
            large ? styles.doorsStacked : styles.doors,
            { gap: tokens.space["2"] },
          ]}
        >
          {doors.map((door, index) => {
            const words = model.doors[door.route];
            return (
              <Door
                badge={door.badge}
                index={index}
                key={door.kind}
                kind={door.kind}
                label={words.label}
                line={words.line}
                onPress={() => shell.open(door.route)}
                selected={selected === door.route}
                stacked={large}
                title={words.title}
              />
            );
          })}
        </View>
      </View>
    </ThemeOverride>
  );
}

/** The newest unread thread: who wrote, their last line, when. */
function LatestMessage({ model }: { readonly model: ConnectModel }) {
  const shell = useShell();
  const { tokens } = useTheme();
  const latest = model.latest!;
  const more = model.moreUnread;
  return (
    <Card
      accessibilityHint="Opens the conversation"
      accessibilityLabel={`New message. ${latest.title}. ${latest.preview}. ${latest.time}. ${latest.unreadCount} unread`}
      onPress={() =>
        shell.open("messages", { conversationId: latest.conversationId })
      }
      testID="connect-latest-message"
    >
      <View style={[styles.rowLine, { gap: tokens.space["3"] }]}>
        <PrincipalMark principal={latest.counterpart} size={48} />
        <View style={styles.flex}>
          <View style={[styles.rowLine, { gap: tokens.space["2"] }]}>
            <Text
              numberOfLines={1}
              style={styles.flex}
              variant="phone-body"
              weight={700}
            >
              {latest.title}
            </Text>
            <Text tabular tone="action" variant="phone-meta" weight={600}>
              {latest.time}
            </Text>
          </View>
          <View style={[styles.rowLine, { gap: tokens.space["2"] }]}>
            <Text numberOfLines={2} style={styles.flex} variant="phone-meta">
              {latest.preview}
            </Text>
            <UnreadBadge count={latest.unreadCount} />
          </View>
        </View>
      </View>
      {more > 0 ? (
        <Text tone="text-2" variant="phone-meta">
          {`and ${more} more unread ${more === 1 ? "conversation" : "conversations"}`}
        </Text>
      ) : null}
    </Card>
  );
}

/** A booking that needs the player: the Hardwood edge, then the facts. */
function NeedsYouCard({
  item,
}: {
  readonly item: ConnectModel["needsYou"][number];
}) {
  const shell = useShell();
  const { tokens } = useTheme();
  return (
    <Card
      accessibilityHint="Opens the booking"
      accessibilityLabel={`Needs your answer. ${item.title}. ${item.when}. ${item.meta}`}
      onPress={
        item.bookingId ? () => shell.openBooking(item.bookingId!) : undefined
      }
      style={[styles.needs, { borderLeftColor: tokens.brand.hardwood }]}
      testID={`connect-needs-${item.id}`}
    >
      <StatusChip
        icon="alert"
        label="Needs your answer"
        tone="warning"
        wash="warning-wash"
      />
      <View style={{ gap: 2 }}>
        <Text variant="phone-body" weight={600}>
          {item.title}
        </Text>
        <Text tone="text-2" variant="phone-meta">
          {[item.when, item.meta].filter(Boolean).join(" · ")}
        </Text>
      </View>
    </Card>
  );
}

/** Nothing is waiting: said plainly, with the net and one crest at rest. */
function AllClear() {
  const { tokens } = useTheme();
  return (
    <Card testID="connect-all-clear">
      <View style={[styles.rowLine, { gap: tokens.space["3"] }]}>
        <DoorArt kind="account" lead={300} size={40} />
        <View style={styles.flex}>
          <Text variant="phone-body" weight={600}>
            Nothing waiting for you
          </Text>
          <Text tone="text-2" variant="phone-meta">
            New messages and bookings that need an answer show up here.
          </Text>
        </View>
      </View>
    </Card>
  );
}

/** The first club card as a strip; tapping shows it in the wallet. */
function CardsBlock({
  cards,
}: {
  readonly cards: readonly NativeWalletCard[];
}) {
  const shell = useShell();
  const pane = usePane();
  const { tokens } = useTheme();
  const first = cards[0];
  if (!first) return null;
  const width = cardGeometry(
    Math.max(300, (pane.width || 360) - tokens.space["4"] * 2),
  ).width;
  return (
    <View style={{ gap: tokens.space["2"] }} testID="connect-cards">
      <Text accessibilityRole="header" variant="phone-heading">
        Your cards
      </Text>
      <View style={styles.centreItems}>
        <MembershipCard
          accessibilityHint="Shows this card in your wallet"
          accessibilityLabel={`${first.club.name} card. ${cards.length} card${cards.length === 1 ? "" : "s"} in your wallet`}
          card={first}
          onPress={() => shell.open("wallet", { targetId: first.id })}
          shadow={false}
          size="strip"
          width={width}
        />
      </View>
      {cards.length > 1 ? (
        <Text tone="text-2" variant="phone-meta">
          {`${cards.length} club cards · tap to show your pass`}
        </Text>
      ) : null}
    </View>
  );
}

export function ConnectScreen({
  selected,
}: {
  readonly selected: RouteEntry | null;
}) {
  const shell = useShell();
  const runtime = usePlayerRuntime();
  const sideBySide = useContext(SideBySideContext);
  const edges = usePaneEdges();
  const { colors, tokens } = useTheme();
  const { model: home } = useHomeModel();
  const { me, inbox, reload } = useConnectInbox(shell.unreadMessages);
  const [refreshing, setRefreshing] = useState(false);
  const preview = runtime.mode === "preview";
  const player = runtime.dashboard?.player ?? demoPlayer;

  const cards = useMemo((): NativeWalletCard[] => {
    const summaries = preview
      ? demoWallet(5, new Date()).clubs
      : (runtime.organizationWallets ?? []);
    const art = assignWalletArt(
      summaries.map((summary) => ({ id: summary.organizationId })),
    );
    return orderWalletCards(
      summaries.map((summary, index) => ({
        ...clubSummaryCard(summary),
        club: { name: summary.organizationName },
        art: art[index]!,
        member: player.displayName,
      })),
    );
  }, [player.displayName, preview, runtime.organizationWallets]);

  const organizationName = runtime.authOrganizations?.find(
    (organization) => organization.id === runtime.activeAuthOrganizationId,
  )?.name;
  const model = useMemo(
    () =>
      buildConnectModel({
        personName: player.displayName,
        me,
        inbox,
        needsYou: (home?.needsYou ?? []).slice(0, 3).map((item) => ({
          id: item.id,
          ...(item.bookingId ? { bookingId: item.bookingId } : {}),
          title: item.title,
          when: item.when,
          meta: item.meta,
        })),
        ...(runtime.wallet
          ? { availableMinor: runtime.wallet.availableMinor }
          : {}),
        cardCount: cards.length,
        ...(organizationName ? { organizationName } : {}),
        preview,
        now: new Date(),
      }),
    [
      cards.length,
      home?.needsYou,
      inbox,
      me,
      organizationName,
      player.displayName,
      preview,
      runtime.wallet,
    ],
  );

  const refresh = async () => {
    setRefreshing(true);
    try {
      await Promise.all([runtime.refresh(), reload()]);
    } finally {
      setRefreshing(false);
    }
  };

  const shown = sideBySide ? (selected?.key ?? null) : null;

  return (
    <ScrollView
      contentContainerStyle={{
        paddingBottom: edges.bottom + tokens.space["8"],
      }}
      refreshControl={
        <RefreshControl
          onRefresh={() => void refresh()}
          refreshing={refreshing}
          tintColor={tokens.brand.dune}
        />
      }
      style={{ backgroundColor: colors.ground }}
      testID="hub-connect"
    >
      <ConnectBand model={model} selected={shown} />
      <View
        style={{
          paddingTop: tokens.space["5"],
          paddingLeft: edges.left + tokens.space["4"],
          paddingRight: edges.right + tokens.space["4"],
          gap: tokens.space["6"],
        }}
      >
        <View style={{ gap: tokens.space["3"] }} testID="connect-waiting">
          <Text accessibilityRole="header" variant="phone-heading">
            Waiting for you
          </Text>
          <Rally>
            {model.latest ? <LatestMessage model={model} /> : null}
            {model.needsYou.map((item) => (
              <NeedsYouCard item={item} key={item.id} />
            ))}
            {inbox.state === "error" ? (
              <Card testID="connect-inbox-error">
                <View style={[styles.rowLine, { gap: tokens.space["3"] }]}>
                  <Icon name="alert" size="control" tone="danger" />
                  <View style={styles.flex}>
                    <Text variant="phone-body" weight={600}>
                      Could not check your messages
                    </Text>
                    <Text tone="text-2" variant="phone-meta">
                      {`Reference ${inbox.reference}`}
                    </Text>
                  </View>
                  <Pressable
                    accessibilityRole="button"
                    hitSlop={8}
                    onPress={() => void reload()}
                    style={styles.retry}
                  >
                    <Text tone="link" variant="phone-meta" weight={600}>
                      Try again
                    </Text>
                  </Pressable>
                </View>
              </Card>
            ) : null}
            {inbox.state === "offline" ? (
              <StatusChip
                icon="signal-line"
                label="Offline · new messages show when you reconnect"
                tone="warning"
                wash="warning-wash"
              />
            ) : null}
            {model.allClear ? <AllClear /> : null}
          </Rally>
        </View>
        <CardsBlock cards={cards} />
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  band: { overflow: "hidden" },
  backdrop: { position: "absolute", right: -36, top: 8 },
  who: { flexDirection: "row", alignItems: "center" },
  doors: { flexDirection: "row", flexWrap: "wrap" },
  doorsStacked: { flexDirection: "column" },
  door: { borderWidth: StyleSheet.hairlineWidth },
  doorGrid: { flexBasis: "48%", flexGrow: 1, minHeight: 124 },
  doorStacked: { flexDirection: "row", alignItems: "center" },
  doorBadge: { position: "absolute", left: 32, top: -6 },
  rowLine: { flexDirection: "row", alignItems: "center" },
  needs: { borderLeftWidth: 4 },
  centreItems: { alignItems: "center" },
  retry: { minHeight: 44, justifyContent: "center" },
});
