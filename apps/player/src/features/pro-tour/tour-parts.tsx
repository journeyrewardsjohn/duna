/**
 * Parts the Pro Tour screens share (M-TOUR), in the Duna Live language: the
 * Night court top a screen draws for itself, a match with its score by set,
 * the tab strip, the line that says whose results these are and how old,
 * and a tour's own mark.
 */
import {
  Children,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { SvgUri } from "react-native-svg";
import {
  Glass,
  Icon,
  NumberRoll,
  Numerals,
  StatusChip,
  Surface,
  Text,
  Title,
  useHaptics,
  useTheme,
  type GlassProps,
} from "@duna/ui/native";
import { usePane } from "@duna/ui/native/layout";
import { dunaWebUrl } from "../../../mobile-api";
import { RouteChromeContext } from "../../app/ShellContext";
import { Card, usePaneEdges } from "../../app/ui";
import { SurfaceTopRow } from "../event-day/parts";
import type { TourFreshness, TourMatchView, TourSide } from "./tour-model";

const PRESSED = { opacity: 0.72 } as const;

/** From this pane width, lists of cards run in two columns (iPad, open Duo). */
const TWO_COLUMNS = 700;
/** The widest two columns of cards grow. */
const WIDE_COLUMN = 1040;

/**
 * Side padding for a Pro Tour screen: a readable column in a narrow pane,
 * and room for two columns of cards in a wide one.
 */
export function useTourInset(): number {
  const pane = usePane();
  const column = pane.width >= TWO_COLUMNS ? WIDE_COLUMN : 680;
  return Math.max(16, Math.round((pane.width - column) / 2));
}

/** Cards in one column, or two when the pane is wide enough. */
export function Columns({ children }: { readonly children: ReactNode }) {
  const pane = usePane();
  const { tokens } = useTheme();
  const wide = pane.width >= TWO_COLUMNS;
  if (!wide) return <View style={{ gap: tokens.space["3"] }}>{children}</View>;
  return (
    <View style={[styles.columns, { gap: tokens.space["3"] }]}>
      {Children.map(children, (child) =>
        child ? <View style={styles.column}>{child}</View> : null,
      )}
    </View>
  );
}

/** A glass pane on the Night court top (`TourTop`); never used off it. */
export function TourGlass(props: GlassProps) {
  return <Glass {...props} />;
}

/** Jost never sets a numeral: a name with one is set in Geist. */
export function ScreenTitle({
  children,
  onSurface = false,
}: {
  readonly children: string;
  readonly onSurface?: boolean;
}) {
  const { colors } = useTheme();
  const ink = onSurface ? { color: colors["on-sf"] } : null;
  return /\d/.test(children) ? (
    <Text accessibilityRole="header" style={ink} variant="phone-heading">
      {children}
    </Text>
  ) : (
    <Title style={ink}>{children}</Title>
  );
}

/**
 * The top of a Pro Tour screen: Back on the Night court surface, the one
 * title, a line, and whatever comes first (a chip, the match in play on
 * glass). Side by side it is a rounded panel in the pane.
 */
export function TourTop({
  title,
  line,
  action,
  children,
  testID,
}: {
  readonly title: string;
  readonly line?: string;
  readonly action?: Parameters<typeof SurfaceTopRow>[0]["action"];
  readonly children?: ReactNode;
  readonly testID?: string;
}) {
  const chrome = useContext(RouteChromeContext);
  const edges = usePaneEdges();
  const { colors, tokens } = useTheme();
  const pushed = Boolean(chrome.onBack);
  const pad = tokens.space["4"];
  return (
    <>
      {pushed ? null : (
        <View style={{ height: edges.top + tokens.space["2"] }} />
      )}
      <Surface
        radius={pushed ? "none" : "panel"}
        style={{
          paddingTop: (pushed ? edges.top : 0) + tokens.space["2"],
          paddingLeft: (pushed ? edges.left : 0) + pad,
          paddingRight: (pushed ? edges.right : 0) + pad,
          paddingBottom: tokens.space["5"],
          gap: tokens.space["3"],
          ...(pushed
            ? {}
            : { marginLeft: pad, marginRight: edges.right + pad }),
        }}
        testID={testID}
        variant="night-court"
      >
        <SurfaceTopRow action={action} />
        <View style={{ gap: tokens.space["1"] }}>
          <ScreenTitle onSurface>{title}</ScreenTitle>
          {line ? (
            <Text style={{ color: colors["on-sf-muted"] }} variant="phone-meta">
              {line}
            </Text>
          ) : null}
        </View>
        {children}
      </Surface>
    </>
  );
}

/** One team's line of a score: its name, a check when it won, each set. */
export function ScoreRow({
  side,
  live,
  onSurface = false,
}: {
  readonly side: TourSide;
  readonly live: boolean;
  /** On the Night court surface (the match in play, on glass). */
  readonly onSurface?: boolean;
}) {
  const { colors, tokens } = useTheme();
  const ink = onSurface ? { color: colors["on-sf"] } : null;
  return (
    <View style={[styles.scoreRow, { gap: tokens.space["3"] }]}>
      <View style={[styles.name, { gap: tokens.space["2"] }]}>
        <Text
          numberOfLines={2}
          style={[styles.flex, ink]}
          variant="phone-body"
          weight={side.won ? 600 : 500}
        >
          {side.name}
        </Text>
        {side.won ? (
          <Icon
            color={onSurface ? colors["on-sf"] : undefined}
            name="check"
            size="inline"
            tone="positive"
          />
        ) : null}
      </View>
      <View style={[styles.sets, { gap: tokens.space["3"] }]}>
        {side.sets.map((points, index) =>
          live && index === side.sets.length - 1 ? (
            <NumberRoll
              announce
              key={index}
              label={`${side.name}, set ${index + 1}`}
              style={ink}
              value={points}
              variant="code"
            />
          ) : (
            <Numerals
              key={index}
              style={onSurface ? { color: colors["on-sf-muted"] } : undefined}
              tone={side.won || live ? "text" : "text-2"}
              variant="code"
            >
              {String(points)}
            </Numerals>
          ),
        )}
      </View>
    </View>
  );
}

/**
 * A match in a list: its round and court, its state in words, and the score
 * by set under a hairline net. The whole card opens the match.
 */
export function MatchCard({
  view,
  onOpen,
  footer,
  testID,
}: {
  readonly view: TourMatchView;
  readonly onOpen?: () => void;
  readonly footer?: ReactNode;
  readonly testID?: string;
}) {
  const { colors, tokens } = useTheme();
  const haptics = useHaptics();
  const live = view.status.tone === "live";
  const body = (
    <>
      <View style={[styles.head, { gap: tokens.space["2"] }]}>
        <Text
          numberOfLines={2}
          style={styles.flex}
          tone="text-2"
          variant="phone-meta"
        >
          {view.line}
        </Text>
        <StatusChip size="sm" tone={view.status.tone}>
          {view.status.text}
        </StatusChip>
      </View>
      <View>
        <ScoreRow live={live} side={view.sides[0]} />
        <View style={[styles.net, { backgroundColor: colors.line }]} />
        <ScoreRow live={live} side={view.sides[1]} />
      </View>
    </>
  );
  return (
    <Card
      style={[
        { gap: tokens.space["2"] },
        live
          ? { borderColor: colors["match-live-ring"], borderWidth: 1.5 }
          : null,
      ]}
      testID={testID}
    >
      {onOpen ? (
        <Pressable
          accessibilityHint="Opens the match"
          accessibilityLabel={view.sentence}
          accessibilityRole="button"
          onPress={() => {
            haptics.selection();
            onOpen();
          }}
          style={({ pressed }) => [
            { gap: tokens.space["2"] },
            pressed ? PRESSED : null,
          ]}
        >
          {body}
        </Pressable>
      ) : (
        <View
          accessibilityLabel={view.sentence}
          style={{ gap: tokens.space["2"] }}
        >
          {body}
        </View>
      )}
      {footer}
    </Card>
  );
}

/** The tabs of an event: a strip that scrolls, one chosen. */
export function TabStrip<T extends string>({
  tabs,
  labels,
  value,
  onChange,
  counts,
}: {
  readonly tabs: readonly T[];
  readonly labels: Readonly<Record<T, string>>;
  readonly value: T;
  readonly onChange: (next: T) => void;
  /** A count beside a tab's name ("My picks 3"). */
  readonly counts?: Partial<Readonly<Record<T, number>>>;
}) {
  const { colors, tokens } = useTheme();
  const haptics = useHaptics();
  return (
    <ScrollView
      accessibilityRole="tablist"
      contentContainerStyle={{ gap: tokens.space["2"] }}
      horizontal
      showsHorizontalScrollIndicator={false}
      style={styles.strip}
    >
      {tabs.map((tab) => {
        const selected = tab === value;
        const count = counts?.[tab];
        return (
          <Pressable
            accessibilityLabel={
              count ? `${labels[tab]}, ${count}` : labels[tab]
            }
            accessibilityRole="tab"
            accessibilityState={{ selected }}
            key={tab}
            onPress={() => {
              if (!selected) haptics.selection();
              onChange(tab);
            }}
            style={[
              styles.tab,
              {
                borderRadius: tokens.radius.pill,
                borderColor: selected ? colors.action : colors.line,
                borderWidth: selected ? 1.5 : 1,
                backgroundColor: selected ? colors.surface : "transparent",
                gap: tokens.space["1"],
              },
            ]}
            testID={`tour-tab-${tab}`}
          >
            <Text maxFontSizeMultiplier={1.6} variant="phone-meta" weight={600}>
              {labels[tab]}
            </Text>
            {count ? (
              <Text
                maxFontSizeMultiplier={1.6}
                tabular
                tone="text-2"
                variant="phone-meta"
                weight={600}
              >
                {String(count)}
              </Text>
            ) : null}
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

/** Whose results these are and how old: said under everything they feed. */
export function SourceLine({
  freshness,
  onSurface = false,
}: {
  readonly freshness: TourFreshness;
  readonly onSurface?: boolean;
}) {
  const { colors, tokens } = useTheme();
  return (
    <View
      accessibilityLiveRegion={freshness.stale ? "polite" : "none"}
      style={[styles.source, { gap: tokens.space["2"] }]}
      testID="tour-source"
    >
      <Icon
        color={onSurface ? colors["on-sf-muted"] : undefined}
        name={freshness.stale ? "alert" : "clock"}
        size="inline"
        tone={freshness.stale && !onSurface ? "warning" : "text-2"}
      />
      <Text
        style={[
          styles.flex,
          onSurface ? { color: colors["on-sf-muted"] } : null,
        ]}
        tone="text-2"
        variant="phone-meta"
      >
        {freshness.text}
      </Text>
    </View>
  );
}

/** A tour's own mark, as the tour supplies it; its name when it cannot load. */
export function TourMark({ source }: { readonly source: string }) {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [source]);
  if (source !== "avp" && source !== "fivb") return null;
  const name = source === "avp" ? "AVP" : "Volleyball World Beach Pro Tour";
  return (
    <View accessibilityLabel={name} accessibilityRole="image" accessible>
      {failed ? (
        <Text tone="text-2" variant="phone-meta" weight={600}>
          {source === "avp" ? "AVP" : "Beach Pro Tour"}
        </Text>
      ) : (
        <SvgUri
          height={24}
          onError={() => setFailed(true)}
          uri={`${dunaWebUrl}/media/tours/${source === "avp" ? "avp.svg" : "beach-pro-tour.svg"}`}
          width={56}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  head: { flexDirection: "row", alignItems: "center" },
  scoreRow: {
    minHeight: 44,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  name: { flex: 1, flexDirection: "row", alignItems: "center" },
  sets: { flexDirection: "row", alignItems: "center" },
  net: { height: StyleSheet.hairlineWidth },
  strip: { flexGrow: 0 },
  tab: {
    minHeight: 44,
    paddingHorizontal: 16,
    flexDirection: "row",
    alignItems: "center",
  },
  source: { flexDirection: "row", alignItems: "flex-start" },
  columns: { flexDirection: "row", flexWrap: "wrap", alignItems: "flex-start" },
  column: { flexBasis: "48%", flexGrow: 1, minWidth: 0 },
});
