/**
 * Connect (M-P7): the tab's root, rebuilt from a list of four links into a
 * home for the player's connections (owner feedback 28 Nov: "very bland and
 * tan everywhere", "motion and tap and haptics just isn't there", "I don't
 * like using stock icons").
 *
 * - A Night court surface (the Duna Live look, M-LOOK) holds who they are
 *   (their photo or mark, the one Jost title and a line saying what is
 *   waiting) and the four doors as glass: Messages, Ask Duna, Wallet and
 *   Account, each with its Tideline icon (the Crest for Ask Duna) and its
 *   live state.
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
  DunaMark,
  Icon,
  Rally,
  Rise,
  Text,
  Title,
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
import { BrandBand, GlassDoor } from "../../app/BrandBand";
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
import { CONNECT_DOOR_ICONS, CONNECT_DOORS } from "./hub-doors";
import { useConnectInbox } from "./use-connect-inbox";

const PRESSED: ViewStyle = { opacity: 0.86, transform: [{ scale: 0.97 }] };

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
  const { colors, tokens } = useTheme();
  const large = useLargeText();
  const player = runtime.dashboard?.player ?? demoPlayer;
  const doors = CONNECT_DOORS.map((route) => ({
    route,
    icon: CONNECT_DOOR_ICONS[route],
    badge: route === "messages" ? model.unread : undefined,
  }));
  return (
    <BrandBand
      style={[
        {
          paddingTop: edges.top + tokens.space["4"],
          paddingLeft: edges.left + tokens.space["4"],
          paddingRight: edges.right + tokens.space["4"],
          paddingBottom: tokens.space["5"],
          gap: tokens.space["4"],
        },
      ]}
      testID="connect-band"
    >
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
            <Title style={{ color: colors["on-sf"] }}>Connect</Title>
            <Text
              numberOfLines={large ? 3 : 2}
              style={{ color: colors["on-sf-muted"] }}
              testID="connect-headline"
              variant="phone-meta"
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
          { gap: tokens.space["3"] },
        ]}
      >
        {doors.map((door, index) => {
          const words = model.doors[door.route];
          return (
            <View key={door.route} style={large ? null : styles.doorCell}>
              <GlassDoor
                accessibilityLabel={words.label}
                badge={door.badge}
                delay={120 + index * 80}
                icon={door.icon === "crest" ? undefined : door.icon}
                leading={
                  door.icon === "crest" ? (
                    <View
                      style={[
                        styles.crest,
                        {
                          backgroundColor: colors["glass-fill"],
                          borderColor: colors["glass-edge"],
                        },
                      ]}
                    >
                      <DunaMark color={colors["on-sf"]} decorative size={20} />
                    </View>
                  ) : undefined
                }
                line={words.line}
                onPress={() => shell.open(door.route)}
                selected={selected === door.route}
                stacked={large}
                testID={`connect-door-${door.route}`}
                title={words.title}
              />
            </View>
          );
        })}
      </View>
    </BrandBand>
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
  const { colors, tokens } = useTheme();
  return (
    <Card testID="connect-all-clear">
      <View style={[styles.rowLine, { gap: tokens.space["3"] }]}>
        <View
          style={[
            styles.clearIcon,
            { backgroundColor: colors["surface-sunken"] },
          ]}
        >
          <Icon name="check" size="control" tone="text-2" />
        </View>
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
          tintColor={colors["text-3"]}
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
                    <Text tone="action" variant="phone-meta" weight={600}>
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
  who: { flexDirection: "row", alignItems: "center" },
  doors: { flexDirection: "row", flexWrap: "wrap" },
  doorsStacked: { flexDirection: "column" },
  doorCell: { flexBasis: "47%", flexGrow: 1 },
  crest: {
    width: 40,
    height: 40,
    borderRadius: 20,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: "center",
    justifyContent: "center",
  },
  clearIcon: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: "center",
    justifyContent: "center",
  },
  rowLine: { flexDirection: "row", alignItems: "center" },
  needs: { borderLeftWidth: 4 },
  centreItems: { alignItems: "center" },
  retry: { minHeight: 44, justifyContent: "center" },
});
