/**
 * Choose the match to score (Courtside). An event's match opens the shared
 * score sheet, which says who holds it; any other match is claimed by one
 * device and stays with it while it is live.
 */
import { ScrollView, StyleSheet, View } from "react-native";
import {
  EmptyState,
  LiveZone,
  LoadingState,
  PermissionDeniedState,
  StatusChip,
  Text,
  useTheme,
} from "@duna/ui/native";
import { usePane } from "@duna/ui/native/layout";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { type OperatorMatches } from "../../../runtime";
import { WindowBand } from "../../app/Band";
import { Card } from "../../app/ui";
import { ActionButton, Notice } from "../session/parts";
import { type OperatorMatch } from "./scoring-types";
import { SCORER_COPY, isEventMatch, pickerAction } from "./scorer-model";

/** Two cards side by side from this pane width (iPad, the open Duo). */
const TWO_UP = 760;

function when(match: OperatorMatch): string {
  return match.scheduledAt
    ? new Date(match.scheduledAt).toLocaleString("en-US", {
        month: "short",
        day: "numeric",
        hour: "numeric",
        minute: "2-digit",
      })
    : "Time not assigned";
}

export function MatchPicker({
  matches,
  loading = false,
  denied = false,
  deviceId,
  busy,
  error,
  onExit,
  onOpen,
  onRetry,
}: {
  readonly matches: OperatorMatches;
  /** The club's matches have not arrived yet. */
  readonly loading?: boolean;
  /** This person's role may not read matches. */
  readonly denied?: boolean;
  readonly deviceId?: string;
  readonly busy: boolean;
  readonly error?: string;
  readonly onExit: () => void;
  readonly onOpen: (match: OperatorMatch) => void;
  readonly onRetry?: () => void;
}) {
  const { colors, tokens } = useTheme();
  const insets = useSafeAreaInsets();
  const twoUp = usePane().width >= TWO_UP;
  return (
    <View
      style={[styles.fill, { backgroundColor: colors.ground }]}
      testID="courtside-picker"
    >
      <WindowBand
        closeLabel="Exit scoring"
        closeTestID="courtside-exit"
        line="An event's match opens the score sheet. Any other match is scored by one device."
        onClose={onExit}
        title="Score a match"
      />
      <ScrollView
        contentContainerStyle={{
          paddingTop: tokens.space["4"],
          paddingBottom: insets.bottom + tokens.space["8"],
          paddingLeft: insets.left + tokens.space["4"],
          paddingRight: insets.right + tokens.space["4"],
          gap: tokens.space["3"],
        }}
      >
        {error ? (
          <Notice
            action={onRetry ? "Try again" : undefined}
            onAction={onRetry}
            testID="courtside-error"
            title={error}
            tone="warning"
          />
        ) : null}
        {denied ? (
          <PermissionDeniedState
            action={{ label: "Exit scoring", onPress: onExit }}
            what="this club's matches"
            who="a director or a manager at your club"
          />
        ) : (
          <LoadingState
            count={3}
            label="Loading the matches"
            loading={loading}
            skeleton="card"
          >
            {matches.length === 0 ? (
              <EmptyState
                action={{ label: "Exit scoring", onPress: onExit }}
                text="Create the event and its teams from Schedule, then come back here to score."
                title="No matches to score"
              />
            ) : null}
            <View style={[styles.list, { gap: tokens.space["3"] }]}>
              {matches.map((match) => {
                const action = pickerAction(match, deviceId, busy);
                const live = match.status === "live";
                return (
                  <Card
                    key={match.id}
                    style={twoUp ? styles.half : styles.full}
                    testID={`courtside-match-${match.id}`}
                  >
                    <View style={styles.top}>
                      {live ? (
                        <LiveZone>
                          <StatusChip tone="live">Live</StatusChip>
                        </LiveZone>
                      ) : (
                        <StatusChip>Scheduled</StatusChip>
                      )}
                      <Text tabular tone="text-2" variant="phone-meta">
                        {when(match)}
                      </Text>
                    </View>
                    <Text variant="phone-heading">
                      {`${match.teamA.name} v ${match.teamB.name}`}
                    </Text>
                    <Text tone="text-2" variant="phone-meta">
                      {[
                        match.venueName,
                        match.courtName,
                        isEventMatch(match)
                          ? [match.sessionTitle, match.divisionName]
                              .filter(Boolean)
                              .join(", ")
                          : undefined,
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </Text>
                    {action.note ? (
                      <Text tone="text-2" variant="phone-meta">
                        {action.note}
                      </Text>
                    ) : null}
                    <ActionButton
                      disabled={action.disabled}
                      hint={
                        action.kind === "elsewhere"
                          ? SCORER_COPY.elsewhere
                          : `${match.teamA.name} versus ${match.teamB.name}`
                      }
                      icon="score"
                      kind={
                        action.kind === "elsewhere" ? "secondary" : "primary"
                      }
                      label={action.label}
                      onPress={() => onOpen(match)}
                      testID={`courtside-open-${match.id}`}
                    />
                  </Card>
                );
              })}
            </View>
          </LoadingState>
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  list: { flexDirection: "row", flexWrap: "wrap" },
  full: { width: "100%" },
  half: { flexGrow: 1, flexBasis: "45%" },
  top: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    flexWrap: "wrap",
    gap: 8,
  },
});
