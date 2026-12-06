/**
 * An open match's court and its join requests (SPLIT), for the match
 * screen, a booking's manage sheet and Messages:
 *
 * - `MatchCourtCard`: the court as the server describes it (its own line,
 *   held until / released / locked, players needed, the auto-cancel time
 *   when the match is at risk), "How open matches work", the requests to
 *   join with their tally, and for a host without a court "Hold a court
 *   when players join".
 * - `JoinRequestCard`: Approve / Decline for those who may decide; for the
 *   person who asked, an approval is a moment (the Outcome mark, a haptic)
 *   that leads straight on to confirming their place, and a decline is said
 *   kindly with a way to other games.
 * - `RequestToJoinSheet`: instead of a dead end when a Sand Rating is
 *   outside a match's range: one optional note, then the request.
 */
import { Linking, ScrollView, StyleSheet, View } from "react-native";
import { JOIN_REQUEST_NOTE_MAX } from "@duna/core";
import { report } from "@duna/observability";
import {
  Icon,
  LoadingState,
  OutcomeMoment,
  Rise,
  Surface,
  Text,
  useHaptics,
  useTheme,
} from "@duna/ui/native";
import { AdaptiveSheet } from "@duna/ui/native/layout";
import { useState } from "react";
import { StatusChip } from "../../app/ui";
import { PersonAvatar } from "../../shared/PersonAvatar";
import { SheetHeader } from "../booking/court/sheets";
import { TextField } from "../pickup/parts";
import {
  ConfirmSheet,
  QuietLink,
  Refusal,
  RulesSheet,
  SharedAction,
} from "./parts";
import {
  courtFacts,
  noteCount,
  openMatchRule,
  orderRequests,
  requestNote,
  requestView,
  serverMessage,
  type JoinRequest,
} from "./shared-booking-model";
import {
  sharedBookingsChanged,
  useMatchStatus,
  useSharedBookingsApi,
} from "./use-shared-bookings";

const TONE = {
  ok: { tone: "positive", wash: "positive-wash" },
  warn: { tone: "warning", wash: "warning-wash" },
  neutral: { tone: "text-2", wash: "surface-sunken" },
} as const;

// An approval is celebrated once per request, not on every visit.
const celebrated = new Set<string>();

export function JoinRequestCard({
  request,
  onContinue,
  onFindGames,
}: {
  readonly request: JoinRequest;
  /** The requester, once approved: on to confirming (and paying for) a place. */
  readonly onContinue?: (request: JoinRequest) => void;
  /** The requester, when declined: other games near their level. */
  readonly onFindGames?: () => void;
}) {
  const { colors, tokens } = useTheme();
  const haptics = useHaptics();
  const api = useSharedBookingsApi();
  const [busy, setBusy] = useState<"approve" | "decline">();
  const [refusal, setRefusal] = useState<{
    readonly message: string;
    readonly reference?: string;
  }>();
  const [voted, setVoted] = useState(request.myVote);
  const view = requestView(request);
  const look = TONE[view.status.tone];
  // Never a dead end: without a caller's own way, Find opens.
  const findGames = onFindGames ?? (() => void Linking.openURL("duna://find"));
  const first = !celebrated.has(request.id);

  const vote = async (choice: "approve" | "decline") => {
    if (!api) return;
    setRefusal(undefined);
    setBusy(choice);
    try {
      await api.vote(request.id, choice);
      haptics.confirmed(1);
      setVoted(choice);
      sharedBookingsChanged();
    } catch (reason) {
      haptics.refused();
      setRefusal({
        message: serverMessage(reason, "Your answer didn't go through."),
        reference: report(reason, { event: "player.shared.vote_failed" }),
      });
    } finally {
      setBusy(undefined);
    }
  };

  if (request.viewerIsRequester && view.outcome === "approved") {
    return (
      <OutcomeMoment
        kind="won"
        powder
        powderAmount="puff"
        onMarkBuilt={() => {
          if (!first) return;
          celebrated.add(request.id);
          haptics.confirmed(2);
        }}
        play={first}
        radius="card"
        size="band"
        style={{ padding: tokens.space["4"] }}
        testID="join-request-approved"
      >
        <View style={{ gap: tokens.space["3"], alignItems: "center" }}>
          <Text
            accessibilityRole="header"
            style={styles.centre}
            variant="phone-heading"
          >
            {`You're in: ${request.matchTitle}`}
          </Text>
          <Text
            style={[styles.centre, { color: colors["on-sf-muted"] }]}
            variant="phone-body"
          >
            Your request was approved. Confirm your place to lock it in.
          </Text>
          {onContinue ? (
            <View style={styles.stretch}>
              <SharedAction
                label="Confirm your place"
                onPress={() => onContinue(request)}
                testID="join-request-continue"
              />
            </View>
          ) : null}
        </View>
      </OutcomeMoment>
    );
  }

  return (
    <View
      style={{
        backgroundColor: colors.surface,
        borderColor: colors.line,
        borderWidth: StyleSheet.hairlineWidth,
        borderRadius: tokens.radius.card,
        padding: tokens.space["4"],
        gap: tokens.space["3"],
      }}
      testID={`join-request-${request.id}`}
    >
      <View
        accessibilityLabel={`${view.title}. ${view.meta}. ${view.status.word}.${request.note ? ` Note: ${request.note}` : ""}`}
        accessible
        style={[styles.row, { gap: tokens.space["3"] }]}
      >
        <PersonAvatar
          name={request.requester.displayName}
          photoUrl={request.requester.avatarUrl}
          size={44}
        />
        <View style={[styles.fill, { gap: tokens.space["1"] }]}>
          <Text numberOfLines={3} variant="phone-body" weight={600}>
            {view.title}
          </Text>
          <Text tabular tone="text-2" variant="phone-meta">
            {view.meta}
          </Text>
          <StatusChip
            icon={
              view.outcome === "approved"
                ? "success"
                : view.outcome === "waiting"
                  ? "users"
                  : "info"
            }
            label={view.status.word}
            tone={look.tone}
            wash={look.wash}
          />
        </View>
      </View>
      {request.note ? (
        <Text tone="text-2" variant="phone-body">
          {`“${request.note}”`}
        </Text>
      ) : null}
      {request.viewerIsRequester && view.outcome === "declined" ? (
        <Rise>
          <View style={{ gap: tokens.space["2"] }}>
            <Text variant="phone-body">
              This one wasn't the right fit this time. It says nothing about
              you: hosts keep a match close in level so every rally is a good
              one. There are games near your level right now.
            </Text>
            <SharedAction
              icon="search"
              label="See games near your level"
              onPress={findGames}
              testID="join-request-find"
            />
          </View>
        </Rise>
      ) : null}
      {request.viewerIsRequester && view.outcome === "waiting" ? (
        <Text tone="text-2" variant="phone-meta">
          The host and players have been asked. You'll hear as soon as they
          answer.
        </Text>
      ) : null}
      {refusal ? (
        <Refusal message={refusal.message} reference={refusal.reference} />
      ) : null}
      {request.mayDecide && !voted ? (
        <View style={[styles.actions, { gap: tokens.space["2"] }]}>
          <View style={styles.grow}>
            <SharedAction
              accessibilityLabel={`Approve ${request.requester.displayName}`}
              busy={busy === "approve"}
              disabled={!api || busy !== undefined}
              icon="success"
              label="Approve"
              onPress={() => void vote("approve")}
              testID="join-request-approve"
            />
          </View>
          <View style={styles.grow}>
            <SharedAction
              accessibilityLabel={`Decline ${request.requester.displayName}`}
              busy={busy === "decline"}
              disabled={!api || busy !== undefined}
              kind="secondary"
              label="Decline"
              onPress={() => void vote("decline")}
              testID="join-request-decline"
            />
          </View>
        </View>
      ) : voted && !request.viewerIsRequester ? (
        <Rise>
          <View style={[styles.row, { gap: tokens.space["2"] }]}>
            <Icon name="success" size="inline" tone="text-2" />
            <Text tone="text-2" variant="phone-meta" weight={600}>
              {voted === "approve" ? "You approved" : "You declined"}
            </Text>
          </View>
        </Rise>
      ) : null}
    </View>
  );
}

export function MatchCourtCard({
  pickupSessionId,
  isHost = false,
  onContinue,
  onFindGames,
}: {
  readonly pickupSessionId: string;
  /** The host of the match: may hold a court for it. */
  readonly isHost?: boolean;
  readonly onContinue?: (request: JoinRequest) => void;
  readonly onFindGames?: () => void;
}) {
  const { colors, tokens } = useTheme();
  const haptics = useHaptics();
  const api = useSharedBookingsApi();
  const status = useMatchStatus(pickupSessionId);
  const [rulesOpen, setRulesOpen] = useState(false);
  const [holdOpen, setHoldOpen] = useState(false);
  const [holding, setHolding] = useState(false);
  const [note, setNote] = useState<string>();
  const [refusal, setRefusal] = useState<{
    readonly message: string;
    readonly reference?: string;
  }>();
  const court = status.data?.court;
  const facts = court ? courtFacts(court) : undefined;
  const requests = orderRequests(status.data?.joinRequests ?? []);
  const canHold = isHost && (!court || court.state === "not-held");

  const hold = async () => {
    if (!api) return;
    setRefusal(undefined);
    setHolding(true);
    try {
      await api.attachCourt(pickupSessionId);
      haptics.confirmed(1);
      setHoldOpen(false);
      setNote("Done. Duna holds a court as players join.");
      sharedBookingsChanged();
    } catch (reason) {
      haptics.refused();
      setRefusal({
        message: serverMessage(reason, "Duna couldn't set up the court hold."),
        reference: report(reason, { event: "player.shared.attach_failed" }),
      });
    } finally {
      setHolding(false);
    }
  };

  if (!status.data && status.loading)
    return <LoadingState label="Loading the court" loading skeleton="card" />;
  if (!status.data && status.error)
    return (
      <Refusal
        action={{ label: "Try again", onPress: status.reload }}
        message={status.error}
        reference={status.reference}
      />
    );
  if (!facts && requests.length === 0 && !canHold) return null;

  return (
    <View style={{ gap: tokens.space["3"] }} testID="match-court">
      {facts && court ? (
        <Surface
          radius="card"
          style={{ padding: tokens.space["4"], gap: tokens.space["3"] }}
          variant="night-court"
        >
          <View
            accessibilityLabel={facts.label}
            accessible
            style={{ gap: tokens.space["2"] }}
          >
            <Rise trigger={court.state}>
              <StatusChip
                icon={facts.chip.icon}
                label={
                  court.courtName
                    ? `${facts.chip.word} · ${court.courtName}`
                    : facts.chip.word
                }
                tone={TONE[facts.chip.tone].tone}
                wash="glass-fill"
              />
            </Rise>
            <Text variant="phone-body" weight={600}>
              {facts.line}
            </Text>
            <Text
              style={{ color: colors["on-sf-muted"] }}
              tabular
              variant="phone-meta"
            >
              {facts.players}
            </Text>
            {facts.heldUntil ? (
              <View style={[styles.row, { gap: tokens.space["2"] }]}>
                <Icon name="schedule" size="inline" tone="on-sf" />
                <Text style={styles.fill} tabular variant="phone-meta">
                  {facts.heldUntil}
                </Text>
              </View>
            ) : null}
            {facts.cancels ? (
              <View style={[styles.row, { gap: tokens.space["2"] }]}>
                <Icon name="alert" size="inline" tone="on-sf" />
                <Text style={styles.fill} tabular variant="phone-meta">
                  {facts.cancels}
                </Text>
              </View>
            ) : null}
          </View>
          <QuietLink
            label="How open matches work"
            onPress={() => setRulesOpen(true)}
            testID="match-rules-open"
          />
        </Surface>
      ) : null}
      {canHold ? (
        <View style={{ gap: tokens.space["2"] }}>
          <SharedAction
            accessibilityHint="Asks you to confirm first"
            disabled={!api}
            icon="court"
            kind={facts ? "secondary" : "primary"}
            label="Hold a court when players join"
            onPress={() => {
              setRefusal(undefined);
              setHoldOpen(true);
            }}
            testID="match-hold-court"
          />
          {!facts ? (
            <QuietLink
              label="How open matches work"
              onPress={() => setRulesOpen(true)}
            />
          ) : null}
        </View>
      ) : null}
      {note ? (
        <Text
          accessibilityLiveRegion="polite"
          tone="positive"
          variant="phone-meta"
          weight={600}
        >
          {note}
        </Text>
      ) : null}
      {refusal && !holdOpen ? (
        <Refusal message={refusal.message} reference={refusal.reference} />
      ) : null}
      <ConfirmSheet
        body="Duna will hold a court at the club for this match as players join."
        busy={holding}
        confirmLabel="Hold a court"
        icon="court"
        onClose={() => setHoldOpen(false)}
        onConfirm={() => void hold()}
        rule={openMatchRule("held")}
        testID="match-hold-sheet"
        title="Hold a court when players join"
        visible={holdOpen}
      >
        {refusal ? (
          <Refusal
            action={{
              label: "How open matches work",
              onPress: () => {
                setHoldOpen(false);
                setRulesOpen(true);
              },
            }}
            message={refusal.message}
            reference={refusal.reference}
          />
        ) : null}
      </ConfirmSheet>
      {requests.length > 0 ? (
        <View style={{ gap: tokens.space["2"] }}>
          <Text accessibilityRole="header" variant="phone-heading">
            Requests to join
          </Text>
          {requests.map((request) => (
            <JoinRequestCard
              key={request.id}
              onContinue={onContinue}
              onFindGames={onFindGames}
              request={request}
            />
          ))}
        </View>
      ) : null}
      <RulesSheet
        onClose={() => setRulesOpen(false)}
        sections={["open-matches", "join-requests"]}
        visible={rulesOpen}
      />
    </View>
  );
}

/** "Request to join": one optional note, then the request. */
export function RequestToJoinSheet({
  pickupSessionId,
  matchTitle,
  reason,
  visible,
  onClose,
  onFindGames,
}: {
  readonly pickupSessionId: string | undefined;
  readonly matchTitle: string;
  /** The server's words for why joining directly was refused. */
  readonly reason?: string;
  readonly visible: boolean;
  readonly onClose: () => void;
  readonly onFindGames?: () => void;
}) {
  const { tokens } = useTheme();
  const haptics = useHaptics();
  const api = useSharedBookingsApi();
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [rulesOpen, setRulesOpen] = useState(false);
  const [refusal, setRefusal] = useState<{
    readonly message: string;
    readonly reference?: string;
  }>();

  const send = async () => {
    if (!api || !pickupSessionId) return;
    setRefusal(undefined);
    setBusy(true);
    try {
      await api.requestToJoin(pickupSessionId, requestNote(text));
      haptics.confirmed(1);
      setSent(true);
      sharedBookingsChanged();
    } catch (failure) {
      haptics.refused();
      setRefusal({
        message: serverMessage(failure, "Your request didn't send."),
        reference: report(failure, { event: "player.shared.request_failed" }),
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <AdaptiveSheet
      accessibilityLabel="Request to join"
      kind="dialog"
      onClose={onClose}
      testID="request-to-join-sheet"
      visible={visible && Boolean(pickupSessionId)}
    >
      <SheetHeader onClose={onClose} title="Request to join" />
      <ScrollView
        contentContainerStyle={{
          padding: tokens.space["4"],
          paddingBottom: tokens.space["8"],
          gap: tokens.space["4"],
        }}
        keyboardShouldPersistTaps="handled"
      >
        {sent ? (
          <Rise>
            <View style={{ gap: tokens.space["3"] }}>
              <View style={[styles.row, { gap: tokens.space["2"] }]}>
                <Icon name="success" size="control" tone="positive" />
                <Text style={styles.fill} variant="phone-heading">
                  Request sent
                </Text>
              </View>
              <Text tone="text-2" variant="phone-body">
                {`The host of ${matchTitle} and its players have been asked. You'll get a notification as soon as they answer, and your request shows on the match and in Updates.`}
              </Text>
              <SharedAction
                label="Done"
                onPress={onClose}
                testID="request-to-join-done"
              />
            </View>
          </Rise>
        ) : (
          <>
            <View style={{ gap: tokens.space["1"] }}>
              <Text variant="phone-body" weight={600}>
                {matchTitle}
              </Text>
              {reason ? (
                <Text tone="text-2" variant="phone-body">
                  {reason}
                </Text>
              ) : null}
              <Text tone="text-2" variant="phone-body">
                You can still ask. The host and players decide.
              </Text>
            </View>
            <TextField
              hint={`Optional · ${noteCount(text)}`}
              label="A note for the host"
              maxLength={JOIN_REQUEST_NOTE_MAX}
              multiline
              onChangeText={setText}
              placeholder="Anything the host should know"
              value={text}
            />
            {refusal ? (
              <Refusal
                action={
                  onFindGames
                    ? { label: "See other games", onPress: onFindGames }
                    : undefined
                }
                message={refusal.message}
                reference={refusal.reference}
              />
            ) : null}
            <SharedAction
              busy={busy}
              disabled={!api}
              icon="send"
              label="Send request"
              onPress={() => void send()}
              testID="request-to-join-send"
            />
            <QuietLink
              label="How join requests work"
              onPress={() => setRulesOpen(true)}
            />
          </>
        )}
      </ScrollView>
      <RulesSheet
        onClose={() => setRulesOpen(false)}
        sections={["join-requests"]}
        visible={rulesOpen}
      />
    </AdaptiveSheet>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, minWidth: 0 },
  grow: { flexGrow: 1, flexBasis: 140 },
  stretch: { alignSelf: "stretch" },
  centre: { textAlign: "center" },
  row: { flexDirection: "row", alignItems: "flex-start" },
  actions: { flexDirection: "row", flexWrap: "wrap" },
});
