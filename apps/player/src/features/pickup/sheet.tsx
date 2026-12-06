/**
 * A page sheet in the Duna Live look (M-TOUR), shared by the Pickup host
 * flow and booking management: the Night court top, the scrolling page
 * under it, the footer for the one action, and a readable column measured
 * from the sheet itself. Everything reads the theme.
 */
import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
  type ComponentRef,
  type ReactNode,
} from "react";
import {
  ScrollView,
  StyleSheet,
  View,
  type LayoutChangeEvent,
  type ScrollViewInstance,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Rise, splitAlpha, Text, Title, useTheme } from "@duna/ui/native";
import { BrandBand, useBandGround } from "../../app/BrandBand";
import { SheetTopRow } from "../../shared/BackControl";
import type { MobileSocialPalette } from "../../../player-social";

/** The widest a reading column grows inside a sheet. */
const READABLE_COLUMN = 680;

/**
 * A page sheet is narrower than the pane under it, so its readable column
 * is measured from the sheet: 16 pt at least, a 680 pt column at most.
 */
const SheetInsetContext = createContext(16);

export function useSheetInset(): number {
  return useContext(SheetInsetContext);
}

export function SheetColumn({
  children,
  style,
  testID,
}: {
  readonly children: ReactNode;
  readonly style?: StyleProp<ViewStyle>;
  readonly testID?: string;
}) {
  const [width, setWidth] = useState(0);
  const inset = Math.max(16, Math.round((width - READABLE_COLUMN) / 2));
  const onLayout = (event: LayoutChangeEvent) => {
    const next = event.nativeEvent.layout.width;
    setWidth((current) => (current === next ? current : next));
  };
  return (
    <SheetInsetContext.Provider value={inset}>
      <View onLayout={onLayout} style={[styles.fill, style]} testID={testID}>
        {children}
      </View>
    </SheetInsetContext.Provider>
  );
}

/**
 * The top of a sheet on the Night court surface: Close (and Back to a step
 * inside the sheet), the one Jost title, a line under it, and what the
 * sheet puts first, which may sit on glass.
 */
export function SheetBand({
  title,
  line,
  back,
  onClose,
  closeLabel,
  children,
  testID,
}: {
  /** Words only: Jost never sets a numeral. */
  readonly title: string;
  readonly line?: string;
  readonly back?: { readonly to: string; readonly onPress: () => void };
  readonly onClose?: () => void;
  readonly closeLabel?: string;
  readonly children?: ReactNode;
  readonly testID?: string;
}) {
  const { colors, tokens } = useTheme();
  const inset = useSheetInset();
  return (
    <BrandBand testID={testID}>
      <SafeAreaView edges={["top"]}>
        <View
          style={{
            paddingHorizontal: inset,
            paddingTop: tokens.space["3"],
            paddingBottom: tokens.space["5"],
            gap: tokens.space["3"],
          }}
        >
          <SheetTopRow
            back={back}
            closeLabel={closeLabel}
            onClose={onClose}
            tone="surface"
          />
          <Rise trigger={title}>
            <View style={{ gap: tokens.space["1"] }}>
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
          </Rise>
          {children}
        </View>
      </SafeAreaView>
    </BrandBand>
  );
}

/**
 * A sheet's scrolling page: the band first (it scrolls away with the page,
 * so a keyboard never squeezes the form), then the reading ground with its
 * cards in the readable column. Pulling down shows more Night court, never
 * the page colour above the band.
 */
export type ViewInstance = ComponentRef<typeof View>;

export const ScrollToContext = createContext<
  (target: ViewInstance | null) => void
>(() => undefined);

/**
 * Brings a view of the enclosing `SheetScroll` into sight, a little below
 * its top edge. Outside a `SheetScroll` it does nothing.
 */
export function useScrollToView(): (target: ViewInstance | null) => void {
  return useContext(ScrollToContext);
}

export function SheetScroll({
  band,
  children,
  testID,
}: {
  readonly band: ReactNode;
  readonly children: ReactNode;
  readonly testID?: string;
}) {
  const { tokens } = useTheme();
  const inset = useSheetInset();
  const bandGround = useBandGround();
  const scroll = useRef<ScrollViewInstance | null>(null);
  const scrollTo = useCallback((target: ViewInstance | null) => {
    const page = scroll.current;
    const inner = page?.getInnerViewRef();
    if (!target || !page || !inner) return;
    target.measureLayout(inner, (_x: number, y: number) =>
      page.scrollTo({ y: Math.max(0, y - 24), animated: true }),
    );
  }, []);
  return (
    <ScrollToContext.Provider value={scrollTo}>
      <ScrollView
        keyboardShouldPersistTaps="handled"
        ref={scroll}
        showsVerticalScrollIndicator={false}
        style={styles.fill}
        testID={testID}
      >
        <View style={[styles.overscroll, { backgroundColor: bandGround }]} />
        {band}
        <View
          style={{
            paddingHorizontal: inset,
            paddingTop: tokens.space["4"],
            paddingBottom: tokens.space["8"],
            gap: tokens.space["3"],
          }}
        >
          {children}
        </View>
      </ScrollView>
    </ScrollToContext.Provider>
  );
}

/** The sheet's one action, above the home indicator, on the page's surface. */
export function SheetFooter({ children }: { readonly children: ReactNode }) {
  const { colors, tokens } = useTheme();
  const inset = useSheetInset();
  return (
    <View
      style={{
        backgroundColor: colors.surface,
        borderTopColor: colors.line,
        borderTopWidth: StyleSheet.hairlineWidth,
      }}
    >
      <SafeAreaView edges={["bottom"]}>
        <View
          style={{
            paddingHorizontal: inset,
            paddingVertical: tokens.space["3"],
            gap: tokens.space["2"],
          }}
        >
          {children}
        </View>
      </SafeAreaView>
    </View>
  );
}

/**
 * The palette the parts not rebuilt yet still ask for (the player picker,
 * the host panel, the place picker), drawn from the theme so they follow
 * light and dark with the sheet around them. It goes when they are rebuilt.
 */
export function useLegacyPalette(): MobileSocialPalette {
  const { colors, tokens } = useTheme();
  return useMemo(() => {
    const rgb = (value: string) => {
      const number = Number.parseInt(splitAlpha(value).color.slice(1, 7), 16);
      return `${(number >> 16) & 255},${(number >> 8) & 255},${number & 255}`;
    };
    const white = tokens.ramp["haze-0"];
    return {
      canvas: colors.ground,
      ink: colors.text,
      depth: colors.surface,
      navy: colors["surface-sunken"],
      navyLift: colors["surface-sunken"],
      bone: colors.text,
      muted: colors["text-3"],
      aqua: colors.action,
      aquaDeep: colors["action-hover"],
      sand: colors.sun,
      flare: colors["sun-ink"],
      positive: colors.positive,
      warning: colors.warning,
      danger: colors.danger,
      onAccent: colors["on-action"],
      white,
      overlayRgb: rgb(colors.text),
      accentRgb: rgb(colors.action),
      warningRgb: rgb(colors.warning),
      positiveRgb: rgb(colors.positive),
      dangerRgb: rgb(colors.danger),
      flareRgb: rgb(colors["sun-ink"]),
      inkRgb: rgb(colors.text),
      depthRgb: rgb(colors.surface),
      navyRgb: rgb(colors["surface-sunken"]),
      boneRgb: rgb(colors.text),
      whiteRgb: rgb(white),
    };
  }, [colors, tokens]);
}

const styles = StyleSheet.create({
  fill: { flex: 1, minWidth: 0 },
  overscroll: {
    position: "absolute",
    top: -600,
    left: 0,
    right: 0,
    height: 600,
  },
});
