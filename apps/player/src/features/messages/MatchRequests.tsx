/**
 * "Match requests" in Messages (SPLIT): one row at the top of the thread
 * list while there are requests to join a match (in the unread style while
 * any still needs this person's answer), opening a thread of request cards
 * with the tally and Approve / Decline. The cards are the same ones the
 * match screen shows.
 */
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import {
  EmptyState,
  Icon,
  LoadingState,
  Rally,
  Text,
  Title,
  useHaptics,
  useTheme,
} from "@duna/ui/native";
import { usePane } from "@duna/ui/native/layout";
import { BackControl } from "../../shared/BackControl";
import { JoinRequestCard } from "../shared-bookings/MatchCourt";
import { Refusal, SharedAction } from "../shared-bookings/parts";
import {
  orderRequests,
  requestsThread,
  type JoinRequest,
} from "../shared-bookings/shared-booking-model";
import type { Loaded } from "../shared-bookings/use-shared-bookings";
import { listTimeLabel } from "./messages-model";
import { Chip, UnreadBadge, useLargeText } from "./parts";

export function MatchRequestsRow({
  requests,
  selected,
  onPress,
}: {
  readonly requests: readonly JoinRequest[];
  readonly selected: boolean;
  readonly onPress: () => void;
}) {
  const { colors, tokens } = useTheme();
  const haptics = useHaptics();
  const large = useLargeText();
  const thread = requestsThread(requests);
  if (!thread) return null;
  const time = listTimeLabel(thread.at, new Date());
  return (
    <Pressable
      accessibilityHint="Opens requests to join your matches"
      accessibilityLabel={`Match requests. ${thread.unread ? `${thread.count} to answer. ` : ""}${thread.preview}. ${time}`}
      accessibilityRole="button"
      accessibilityState={{ selected }}
      onPress={() => {
        haptics.selection();
        onPress();
      }}
      style={({ pressed }) => [
        styles.row,
        {
          gap: tokens.space["3"],
          paddingHorizontal: tokens.space["3"],
          paddingVertical: tokens.space["3"],
          borderRadius: tokens.radius.xl,
          backgroundColor: selected
            ? colors["action-soft"]
            : pressed
              ? colors["surface-sunken"]
              : "transparent",
        },
      ]}
      testID="thread-row-match-requests"
    >
      <View
        style={[
          styles.mark,
          { backgroundColor: colors.action, borderRadius: tokens.radius.pill },
        ]}
      >
        <Icon color={colors["on-action"]} name="users" size="nav" />
      </View>
      <View style={styles.body}>
        <View style={large ? styles.stack : styles.top}>
          <Text
            numberOfLines={large ? 3 : 1}
            style={styles.shrink}
            tone={selected ? "on-action-soft" : "text"}
            variant="phone-body"
            weight={thread.unread ? 700 : 600}
          >
            Match requests
          </Text>
          <Text
            tabular
            tone={thread.unread ? "action" : "text-3"}
            variant="phone-meta"
            weight={thread.unread ? 600 : 400}
          >
            {time}
          </Text>
        </View>
        <View style={styles.top}>
          <Text
            numberOfLines={2}
            style={styles.shrink}
            tone={thread.unread ? "text" : "text-2"}
            variant="phone-meta"
          >
            {thread.preview}
          </Text>
          {thread.unread ? <UnreadBadge count={thread.count} /> : null}
        </View>
        <View style={styles.chips}>
          <Chip icon="ball" label="Match" />
        </View>
      </View>
    </Pressable>
  );
}

export function MatchRequestsThread({
  requests,
  onBack,
  onContinue,
  onFindGames,
  sideBySide,
}: {
  readonly requests: Loaded<readonly JoinRequest[]>;
  readonly onBack: () => void;
  readonly onContinue: (request: JoinRequest) => void;
  readonly onFindGames: () => void;
  readonly sideBySide: boolean;
}) {
  const { colors, tokens } = useTheme();
  const pane = usePane();
  const list = orderRequests(requests.data ?? []);
  return (
    <View
      style={[styles.fill, { backgroundColor: colors.ground }]}
      testID="match-requests-thread"
    >
      <View
        style={{
          paddingTop: pane.insets.top + tokens.space["2"],
          paddingHorizontal: tokens.space["4"],
          paddingBottom: tokens.space["3"],
          gap: tokens.space["2"],
          borderBottomColor: colors.line,
          borderBottomWidth: StyleSheet.hairlineWidth,
        }}
      >
        {sideBySide ? null : (
          <BackControl
            onPress={onBack}
            testID="match-requests-back"
            to="Messages"
          />
        )}
        <Title>Match requests</Title>
        <Text tone="text-2" variant="phone-meta">
          Players asking to join a match outside its Sand Rating range, and your
          own requests.
        </Text>
      </View>
      <ScrollView
        contentContainerStyle={{
          padding: tokens.space["4"],
          paddingBottom: pane.insets.bottom + tokens.space["8"],
          gap: tokens.space["3"],
        }}
      >
        {requests.error ? (
          <Refusal
            action={{ label: "Try again", onPress: requests.reload }}
            message={requests.error}
            reference={requests.reference}
          />
        ) : null}
        {!requests.data && requests.loading ? (
          <LoadingState label="Loading requests" loading skeleton="card" />
        ) : list.length === 0 && !requests.error ? (
          <>
            <EmptyState
              compact
              text="Every request has been answered."
              title="Nothing to answer"
            />
            <SharedAction
              icon="search"
              kind="secondary"
              label="Find a game"
              onPress={onFindGames}
            />
          </>
        ) : (
          <Rally>
            {list.map((request) => (
              <View
                key={request.id}
                style={{ marginBottom: tokens.space["3"] }}
              >
                <JoinRequestCard
                  onContinue={onContinue}
                  onFindGames={onFindGames}
                  request={request}
                />
              </View>
            ))}
          </Rally>
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  row: { flexDirection: "row", alignItems: "flex-start" },
  mark: {
    width: 52,
    height: 52,
    alignItems: "center",
    justifyContent: "center",
  },
  body: { flex: 1, gap: 4, minWidth: 0 },
  stack: { gap: 2 },
  top: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  shrink: { flexShrink: 1 },
  chips: { flexDirection: "row", flexWrap: "wrap", marginTop: 2 },
});
