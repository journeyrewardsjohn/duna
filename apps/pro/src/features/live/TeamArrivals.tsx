/**
 * Team arrivals on Courts, for the director: per division how many teams
 * are here, on the way and not yet; the teams still missing first; a "Ready
 * to start" line when every team of a pool or round is checked in; and a
 * message to the teams still missing only (`teamIds`), through the existing
 * message path (a draft a person sends from Messages; nothing is sent
 * here). Teams share a bucket of minutes at most, never a position.
 */
import { StyleSheet, View } from "react-native";
import type { EventDeskArrivals } from "@duna/api";
import { report } from "@duna/observability";
import { Icon, Rise, Text, useHaptics, useTheme } from "@duna/ui/native";
import { useCallback, useEffect, useState } from "react";
import { useProRuntime } from "../../../runtime";
import { Card, SectionHead } from "../../app/ui";
import { ConfirmSheet } from "../session/ConfirmSheet";
import { ActionButton, Notice } from "../session/parts";
import {
  divisionLine,
  missingTeamsMessage,
  teamLine,
  type MissingTeamsMessage,
} from "./team-arrivals-model";

/** The draft a person is asked about, with the division it is for. */
type Draft = MissingTeamsMessage & { readonly divisionId: string };

export function TeamArrivals({
  sessionId,
  onChanged,
}: {
  readonly sessionId: string;
  readonly onChanged: (text: string) => void;
}) {
  const { client, mode } = useProRuntime();
  const { tokens } = useTheme();
  const haptics = useHaptics();
  const [arrivals, setArrivals] = useState<EventDeskArrivals | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [message, setMessage] = useState<Draft | null>(null);
  const live = mode === "live" && Boolean(client);

  const refresh = useCallback(async () => {
    if (!live || !client) return;
    try {
      setArrivals(
        await client.operator.arrival.eventDesk.query({
          sessionId,
          at: new Date().toISOString(),
        }),
      );
      setFailure(null);
    } catch (error) {
      setFailure(report(error, { event: "pro.arrival.event_desk_failed" }));
    }
  }, [client, live, sessionId]);

  useEffect(() => {
    void refresh();
    const timer = setInterval(() => void refresh(), 30_000);
    return () => clearInterval(timer);
  }, [refresh]);

  if (!live) return null;
  if (!arrivals) {
    return failure ? (
      <Notice
        action="Try again"
        onAction={() => void refresh()}
        testID="team-arrivals-failed"
        text={`Reference ${failure}.`}
        title="Team arrivals could not be loaded"
        tone="warning"
      />
    ) : null;
  }
  const teams = arrivals.divisions.reduce(
    (count, division) => count + division.teams.length,
    0,
  );
  if (teams === 0) return null;

  return (
    <View style={{ gap: tokens.space["2"] }} testID="courts-team-arrivals">
      <SectionHead title="Team arrivals" />
      {arrivals.everyoneHere ? (
        <Notice
          text="Every team is checked in."
          title="Ready to start"
          tone="positive"
        />
      ) : null}
      {arrivals.divisions.map((division) => {
        const missing = division.teams.filter((team) => team.state !== "here");
        const draft = missingTeamsMessage(division);
        return (
          <Card key={division.id}>
            <Rise trigger={divisionLine(division)}>
              <View
                accessibilityLabel={`${division.name}. ${divisionLine(division)}`}
                accessible
                style={styles.flex}
              >
                <Text variant="phone-body" weight={600}>
                  {division.name}
                </Text>
                <Text tone="text-2" variant="phone-meta">
                  {divisionLine(division)}
                </Text>
              </View>
            </Rise>
            {division.readyToStart.length > 0 && !arrivals.everyoneHere ? (
              <View style={[styles.row, { gap: tokens.space["2"] }]}>
                <Icon name="success" size="inline" tone="positive" />
                <Text style={styles.flex} tone="positive" variant="phone-meta">
                  {`Ready to start: ${division.readyToStart.join(", ")}`}
                </Text>
              </View>
            ) : null}
            {missing.slice(0, 8).map((team) => (
              <View
                accessibilityLabel={`${team.name}. ${teamLine(team)}`}
                accessible
                key={team.id}
                style={[styles.row, { gap: tokens.space["2"] }]}
              >
                <Text style={styles.flex} variant="phone-body">
                  {team.name}
                </Text>
                <Text
                  tabular
                  tone={team.state === "on-the-way" ? "text" : "text-3"}
                  variant="phone-meta"
                  weight={600}
                >
                  {teamLine(team)}
                </Text>
              </View>
            ))}
            {missing.length > 8 ? (
              <Text tone="text-3" variant="phone-meta">
                {`and ${missing.length - 8} more`}
              </Text>
            ) : null}
            {draft ? (
              <ActionButton
                hint="Drafts a message to the teams not checked in. Nothing is sent until you send it in Messages."
                icon="send"
                label={draft.label}
                onPress={() => {
                  haptics.selection();
                  setMessage({ ...draft, divisionId: division.id });
                }}
                testID={`team-arrivals-message-${division.id}`}
              />
            ) : null}
          </Card>
        );
      })}
      <ConfirmSheet
        description={message?.text ?? ""}
        event="pro.arrival.message_failed"
        onClose={() => setMessage(null)}
        onDone={() =>
          onChanged(
            "The draft is in Messages. Nothing is sent until you send it there.",
          )
        }
        perform={async () => {
          if (!client || !message) return;
          await client.operator.live.messageEntrants.mutate({
            sessionId,
            divisionId: message.divisionId,
            // Only the teams not checked in; the review reaches them alone.
            ...(message.teamIds ? { teamIds: [...message.teamIds] } : {}),
            text: message.text,
            kind: "operational",
          });
        }}
        rows={[
          { label: "To", value: message?.to ?? "" },
          {
            label: "Sends",
            value: "Nothing yet: you review and send it in Messages",
          },
        ]}
        testID="team-arrivals-message-sheet"
        tier={1}
        title={message?.title ?? "Draft a check-in message?"}
        verb="Create the draft"
        visible={message !== null}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center" },
  flex: { flex: 1 },
});
