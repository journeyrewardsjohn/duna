/**
 * The top band of a rebuilt detail screen (M-P8, M-LOOK): the Night court
 * surface carrying the screen's one Jost title, a line under it, and
 * whatever the screen puts first (the person, the next plan, the program),
 * which may sit on glass (`BandGlass`). The shell draws Back on the same
 * ground above it (`RouteHeader` with `ground`), so on a phone the band runs
 * from the top of the pane and the status bar turns light; side by side the
 * band starts under the pane's Salt header.
 *
 * The content is in the dark palette (the surface sets it), so `tone="text"`
 * reads Salt on the band.
 */
import type { ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import { Rise, Text, Title, useTheme } from "@duna/ui/native";
import { BrandBand } from "./BrandBand";
import { usePaneEdges } from "./ui";

export function ScreenBand({
  title,
  line,
  trailing,
  testID,
  children,
}: {
  readonly title: string;
  /** One line under the title. */
  readonly line?: string;
  /** Beside the title: the screen's top-right action, an avatar. */
  readonly trailing?: ReactNode;
  readonly testID?: string;
  readonly children?: ReactNode;
}) {
  const edges = usePaneEdges();
  const { colors, tokens } = useTheme();
  return (
    <BrandBand
      flush
      style={[
        {
          paddingTop: tokens.space["2"],
          paddingLeft: edges.left + tokens.space["4"],
          paddingRight: edges.right + tokens.space["4"],
          paddingBottom: tokens.space["5"],
          gap: tokens.space["4"],
        },
      ]}
      testID={testID}
    >
      <Rise>
        <View style={[styles.head, { gap: tokens.space["3"] }]}>
          <View style={[styles.flex, { gap: tokens.space["1"] }]}>
            <Title style={{ color: colors["on-sf"] }}>{title}</Title>
            {line ? (
              <Text
                style={{ color: colors["on-sf-muted"] }}
                variant="phone-meta"
              >
                {line}
              </Text>
            ) : null}
          </View>
          {trailing}
        </View>
      </Rise>
      {children}
    </BrandBand>
  );
}

const styles = StyleSheet.create({
  head: { flexDirection: "row", alignItems: "center" },
  flex: { flex: 1 },
});
