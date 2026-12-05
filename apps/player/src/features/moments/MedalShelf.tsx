/**
 * The medal shelf on the profile (`player.moments.shelf`): a count per
 * metal and the most recent medals first. Nothing at all when the profile
 * is hidden from the viewer, when there are no medals yet, or while it
 * loads: a shelf never shows an empty state.
 */
// First, so the readable-type check reads this import by itself.
import { StyleSheet, View } from "react-native";
import { momentsDemoShelf } from "@duna/core/demo/moments";
import { PlaceMedal, Text, useTheme } from "@duna/ui/native";
import { useEffect, useState } from "react";
import { usePlayerRuntime } from "../../../runtime";
import { Card } from "../../app/ui";
import { shelfView, type MomentsShelf } from "./moments-model";

export function MedalShelf({ personId }: { readonly personId?: string }) {
  const runtime = usePlayerRuntime();
  const { tokens } = useTheme();
  const [shelf, setShelf] = useState<MomentsShelf>();
  const client = runtime.mode === "live" ? runtime.client : undefined;
  const preview = runtime.mode === "preview";
  useEffect(() => {
    let live = true;
    if (!client) {
      if (preview && !personId)
        setShelf(momentsDemoShelf(new Date()) as MomentsShelf);
      return;
    }
    void client.player.moments.shelf
      .query(personId ? { personId } : undefined)
      .then((answer) => {
        if (live) setShelf(answer);
      })
      // A shelf that cannot be read is simply not there.
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [client, personId, preview]);

  const view = shelfView(shelf);
  if (!view) return null;
  return (
    <Card style={{ gap: tokens.space["3"] }} testID="medal-shelf">
      <View style={styles.head}>
        <Text accessibilityRole="header" variant="phone-heading">
          Medals
        </Text>
        <View
          accessibilityLabel={view.accessibilityLabel}
          accessible
          style={[styles.counts, { gap: tokens.space["3"] }]}
        >
          {view.counts.map((entry) => (
            <View key={entry.metal} style={[styles.count, { gap: 6 }]}>
              <PlaceMedal
                final
                place={
                  entry.metal === "gold" ? 1 : entry.metal === "silver" ? 2 : 3
                }
                size="sm"
              />
              <Text tabular variant="phone-body" weight={600}>
                {String(entry.count)}
              </Text>
            </View>
          ))}
        </View>
      </View>
      {view.medals.map((medal) => (
        <View
          accessibilityLabel={`${medal.title}. ${medal.detail}`}
          accessible
          key={medal.key}
          style={[styles.row, { gap: tokens.space["3"] }]}
          testID="medal-shelf-row"
        >
          <PlaceMedal final place={medal.place} size="sm" />
          <View style={styles.flex}>
            <Text numberOfLines={2} variant="phone-body" weight={600}>
              {medal.title}
            </Text>
            <Text tone="text-2" variant="phone-meta">
              {medal.detail}
            </Text>
          </View>
        </View>
      ))}
    </Card>
  );
}

const styles = StyleSheet.create({
  head: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    flexWrap: "wrap",
    gap: 8,
  },
  counts: { flexDirection: "row", alignItems: "center" },
  count: { flexDirection: "row", alignItems: "center" },
  row: { flexDirection: "row", alignItems: "center", minHeight: 44 },
  flex: { flex: 1 },
});
