/**
 * The top band of a rebuilt detail screen (M-P8): the route's brand ground
 * (Night Court or Tidewater) carrying the screen's one Jost title, a line
 * under it, the Crest quietly behind, and whatever the screen puts first (the
 * person, the next plan, the program). The shell draws Back on the same
 * ground above it (`RouteHeader` with `ground`), so on a phone the band runs
 * from the top of the pane and the status bar turns light; side by side the
 * band starts under the pane's Salt header.
 *
 * The content is in the dark palette (`BrandBand` sets `ThemeOverride`), so
 * `tone="text"` reads Salt on the band.
 */
import type { ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import { Rise, Text, Title, useTheme } from "@duna/ui/native";
import { CrestBackdrop } from "../features/connect/DoorArt";
import { BrandBand, useBandGround } from "./BrandBand";
import type { RouteBand } from "./router";
import { usePaneEdges } from "./ui";

export function ScreenBand({
  band,
  title,
  line,
  trailing,
  testID,
  children,
}: {
  readonly band: RouteBand;
  readonly title: string;
  /** One line under the title (Dune on the band). */
  readonly line?: string;
  /** Beside the title: the screen's top-right action, an avatar. */
  readonly trailing?: ReactNode;
  readonly testID?: string;
  readonly children?: ReactNode;
}) {
  const edges = usePaneEdges();
  const { tokens } = useTheme();
  const ground = useBandGround(band);
  return (
    <BrandBand
      ground={ground}
      style={[
        styles.band,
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
      <View style={styles.backdrop}>
        <CrestBackdrop
          color={band === "tidewater" ? tokens.brand.salt : tokens.brand.dune}
          height={210}
          opacity={band === "tidewater" ? 0.12 : 0.16}
        />
      </View>
      <Rise>
        <View style={[styles.head, { gap: tokens.space["3"] }]}>
          <View style={[styles.flex, { gap: tokens.space["1"] }]}>
            <Title style={{ color: tokens.brand.salt }}>{title}</Title>
            {line ? (
              <Text
                style={{ color: tokens.brand.dune }}
                variant="phone-meta"
                weight={600}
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
  band: { overflow: "hidden" },
  backdrop: { position: "absolute", right: -36, top: 0 },
  head: { flexDirection: "row", alignItems: "center" },
  flex: { flex: 1 },
});
