/**
 * King / Queen of the Beach on the event day: the player's rank and points
 * in the current rotation, their next heat and court, and the table.
 */
import { useEffect, useState } from "react";
import { View } from "react-native";
import { NumberRoll, Text, useTheme } from "@duna/ui/native";
import { usePlayerRuntime } from "../../../runtime";
import {
  kobLine,
  kobViews,
  type KobView,
  type PlayerCompetition,
} from "./kob-model";
import { Section } from "./parts";

/** Re-read when the event's version moves. Nothing without an account. */
export function useKobStandings(input: {
  readonly sessionId: string | undefined;
  readonly version: string | undefined;
  readonly personId: string | undefined;
  readonly timezone: string;
  readonly enabled: boolean;
}): readonly KobView[] {
  const { client, dashboard } = usePlayerRuntime();
  const [competition, setCompetition] = useState<PlayerCompetition>();
  const { sessionId, version, enabled } = input;
  useEffect(() => {
    if (!client || !sessionId || !enabled) return;
    let active = true;
    void client.player.tournamentCompetition
      .query({ sessionId })
      .then((answer) => active && setCompetition(answer))
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [client, enabled, sessionId, version]);
  return kobViews(
    enabled ? competition : undefined,
    input.personId ?? dashboard?.player.id,
    input.timezone,
  );
}

export function KobStanding({ view }: { readonly view: KobView }) {
  const { colors, tokens } = useTheme();
  return (
    <Section
      note={`${view.rotation}${view.complete ? ", final" : ""}. Points stay with the player across partner rotations.`}
      testID="event-kob"
      title={`${view.division}: individual points`}
    >
      {view.mine ? (
        <View
          accessibilityLabel={kobLine(view.mine)}
          accessible
          style={{
            flexDirection: "row",
            alignItems: "center",
            gap: tokens.space["4"],
            padding: tokens.space["4"],
            borderRadius: tokens.radius["2xl"],
            backgroundColor: colors["surface-subtle"],
          }}
        >
          <NumberRoll
            family="mono"
            label="Points"
            value={view.mine.points}
            variant="heading-32"
          />
          <View style={{ flex: 1 }}>
            <Text variant="phone-body" weight={600}>
              {kobLine(view.mine)}
            </Text>
            {view.nextHeat ? (
              <Text tone="text-2" variant="phone-meta">
                {`Next: ${view.nextHeat}`}
              </Text>
            ) : null}
          </View>
        </View>
      ) : null}
      <View>
        {view.rows.map((row) => (
          <View
            key={row.personId}
            style={{
              flexDirection: "row",
              alignItems: "center",
              gap: tokens.space["3"],
              paddingVertical: tokens.space["2"],
              borderBottomWidth: 1,
              borderBottomColor: colors.line,
            }}
          >
            <Text
              style={{ width: 28 }}
              tabular
              tone="text-2"
              variant="phone-meta"
            >
              {String(row.rank)}
            </Text>
            <Text
              style={{ flex: 1 }}
              variant="phone-body"
              weight={row.me ? 600 : 400}
            >
              {row.name}
            </Text>
            <Text tone="text-2" variant="phone-meta">
              {`${row.wins} wins`}
            </Text>
            <Text family="mono" tabular variant="phone-body" weight={600}>
              {String(row.points)}
            </Text>
          </View>
        ))}
      </View>
    </Section>
  );
}
