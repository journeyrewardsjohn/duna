/**
 * The parts of a club's page (M-TOUR, the Duna Live look): the club's own
 * mark, the Night court top of each view, a choice in the checkout card, a
 * card that opens something, and a titled section. Everything reads the
 * theme; a club's colour appears only inside its mark.
 */
import { clubMarkModel } from "@duna/tideline-core";
import type { ReactNode } from "react";
import { Image, Pressable, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import {
  fontFace,
  Icon,
  Rise,
  StatusChip,
  Text,
  Title,
  titleHasDigit,
  useHaptics,
  useTheme,
  type GlyphName,
} from "@duna/ui/native";
import { BrandBand } from "../../../app/BrandBand";
import { Card, SectionHead } from "../../../app/ui";
import { SheetTopRow } from "../../../shared/BackControl";
import { useLargeText } from "../../messages/parts";
import { useSheetInset } from "../../pickup/sheet";

/**
 * The club's mark: its logo on the colour it chose, its uploaded tile, or
 * its two-character monogram. No border, never faded; the club's colour
 * stays inside this frame.
 */
export function ClubMark({
  name,
  color,
  logo,
  logoLight,
  logoDark,
  tile,
  source,
  size = 56,
}: {
  readonly name: string;
  readonly color?: string;
  readonly logo?: string | null;
  readonly logoLight?: string;
  readonly logoDark?: string;
  /** A logo that carries its own ground: drawn edge to edge. */
  readonly tile?: string | null;
  readonly source?: "logo" | "tile" | "monogram";
  readonly size?: number;
}) {
  const model = clubMarkModel({
    name,
    color,
    logo,
    logoLight,
    logoDark,
    tile,
    source,
    size,
  });
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[
        styles.mark,
        {
          width: size,
          height: size,
          borderRadius: model.radius,
          backgroundColor: model.background,
        },
      ]}
    >
      {model.src ? (
        <Image
          resizeMode={model.form === "tile" ? "cover" : "contain"}
          source={{ uri: model.src }}
          style={
            model.form === "tile"
              ? StyleSheet.absoluteFill
              : { width: size * 0.72, height: size * 0.72 }
          }
        />
      ) : (
        <Text
          maxFontSizeMultiplier={1}
          style={{
            color: model.foreground,
            fontFamily: model.monogramHasNumeral
              ? fontFace("ui", 600)
              : fontFace("brand", 500),
            fontSize: Math.max(12, Math.round(size * 0.42)),
            lineHeight: Math.round(size * 0.5),
          }}
        >
          {model.monogram ?? ""}
        </Text>
      )}
    </View>
  );
}

function BandWords({
  title,
  line,
  mark,
}: {
  readonly title: string;
  readonly line?: string;
  readonly mark?: ReactNode;
}) {
  const { colors, tokens } = useTheme();
  const large = useLargeText();
  return (
    <View
      style={[large ? styles.stack : styles.row, { gap: tokens.space["3"] }]}
    >
      {mark}
      <View style={[large ? null : styles.flex, { gap: tokens.space["1"] }]}>
        {titleHasDigit(title) ? (
          // Jost never sets a numeral: a name with a digit is set in Geist.
          <Text
            accessibilityRole="header"
            numberOfLines={3}
            style={{ color: colors["on-sf"] }}
            variant="phone-heading"
          >
            {title}
          </Text>
        ) : (
          <Title numberOfLines={3} style={{ color: colors["on-sf"] }}>
            {title}
          </Title>
        )}
        {line ? (
          <Text style={{ color: colors["on-sf-muted"] }} variant="phone-meta">
            {line}
          </Text>
        ) : null}
      </View>
    </View>
  );
}

/**
 * The top of a view of the club's page, on the Night court surface: Close
 * (and Back to the club from a product), the one title, a line under it,
 * and what the view puts first on glass.
 */
export function ClubBand({
  title,
  line,
  mark,
  back,
  onClose,
  closeLabel,
  children,
  testID,
}: {
  readonly title: string;
  readonly line?: string;
  readonly mark?: ReactNode;
  readonly back?: { readonly to: string; readonly onPress: () => void };
  readonly onClose?: () => void;
  readonly closeLabel?: string;
  readonly children?: ReactNode;
  readonly testID?: string;
}) {
  const { tokens } = useTheme();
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
            <BandWords line={line} mark={mark} title={title} />
          </Rise>
          {children}
        </View>
      </SafeAreaView>
    </BrandBand>
  );
}

/** A titled section on the reading ground; it rises in once. */
export function Section({
  title,
  delay = 0,
  children,
}: {
  readonly title: string;
  readonly delay?: number;
  readonly children: ReactNode;
}) {
  const { tokens } = useTheme();
  return (
    <Rise delay={delay}>
      <View style={{ gap: tokens.space["2"] }}>
        <SectionHead title={title} />
        {children}
      </View>
    </Rise>
  );
}

/** A square picture for a row: the photograph, or a quiet tile with an icon. */
export function Thumb({
  uri,
  icon,
  size = 64,
  children,
}: {
  readonly uri?: string;
  readonly icon?: GlyphName;
  readonly size?: number;
  /** In place of the icon (a day number). */
  readonly children?: ReactNode;
}) {
  const { colors, tokens } = useTheme();
  const frame = {
    width: size,
    height: size,
    borderRadius: tokens.radius.lg,
    backgroundColor: colors["surface-sunken"],
  };
  if (uri) {
    return (
      <Image accessibilityIgnoresInvertColors source={{ uri }} style={frame} />
    );
  }
  return (
    <View style={[styles.center, frame]}>
      {children ??
        (icon ? <Icon name={icon} size="control" tone="text-2" /> : null)}
    </View>
  );
}

/**
 * A white card that opens something (an event, a product): a picture, a
 * quiet line, the name, one more line or a price, and a chevron. One
 * sentence to VoiceOver.
 */
export function LinkCard({
  thumb,
  meta,
  title,
  detail,
  accessibilityLabel,
  accessibilityHint,
  onPress,
  testID,
}: {
  readonly thumb: ReactNode;
  readonly meta?: string;
  readonly title: string;
  readonly detail?: ReactNode;
  readonly accessibilityLabel: string;
  readonly accessibilityHint?: string;
  readonly onPress: () => void;
  readonly testID?: string;
}) {
  const { tokens } = useTheme();
  const large = useLargeText();
  return (
    <Card
      accessibilityHint={accessibilityHint}
      accessibilityLabel={accessibilityLabel}
      onPress={onPress}
      style={[
        large ? styles.stack : styles.row,
        { gap: tokens.space["3"], minHeight: 56 },
      ]}
      testID={testID}
    >
      {thumb}
      <View style={[large ? null : styles.flex, { gap: 2 }]}>
        {meta ? (
          <Text numberOfLines={1} tone="text-2" variant="phone-meta">
            {meta}
          </Text>
        ) : null}
        <Text numberOfLines={2} variant="phone-body" weight={600}>
          {title}
        </Text>
        {typeof detail === "string" ? (
          <Text numberOfLines={1} tone="text-2" variant="phone-meta">
            {detail}
          </Text>
        ) : (
          detail
        )}
      </View>
      {large ? null : <Icon name="chevron-right" size="inline" tone="text-3" />}
    </Card>
  );
}

/** The small label over a group of choices. */
export function GroupLabel({ children }: { readonly children: string }) {
  return (
    <Text tone="text-2" variant="phone-meta" weight={600}>
      {children}
    </Text>
  );
}

/**
 * One choice in the checkout card: a radio (one of several) or a box (an
 * agreement), at least 56 pt, with its name, an amount, a line and a chip.
 * The whole row is the control and reads as one sentence.
 */
export function Choice({
  kind = "radio",
  checked,
  onPress,
  title,
  amount,
  note,
  chip,
  disabled = false,
  testID,
}: {
  readonly kind?: "radio" | "checkbox";
  readonly checked: boolean;
  readonly onPress: () => void;
  readonly title: string;
  /** A price, set in tabular figures. */
  readonly amount?: string;
  readonly note?: string;
  readonly chip?: string;
  readonly disabled?: boolean;
  readonly testID?: string;
}) {
  const { colors, tokens } = useTheme();
  const haptics = useHaptics();
  return (
    <Pressable
      accessibilityLabel={[title, amount, chip, note]
        .filter(Boolean)
        .join(". ")}
      accessibilityRole={kind}
      accessibilityState={{ checked, disabled }}
      disabled={disabled}
      onPress={() => {
        haptics.selection();
        onPress();
      }}
      style={({ pressed }) => [
        styles.choice,
        {
          gap: tokens.space["3"],
          padding: tokens.space["3"],
          borderRadius: tokens.radius.lg,
          backgroundColor: colors.surface,
          borderColor: checked ? colors.action : colors.line,
          opacity: disabled ? 0.45 : pressed ? 0.8 : 1,
        },
      ]}
      testID={testID}
    >
      <View
        style={[
          styles.center,
          styles.box,
          {
            borderRadius: kind === "radio" ? 12 : tokens.radius.sm,
            borderColor: checked ? colors.action : colors["border-control"],
            backgroundColor: checked ? colors.action : colors.surface,
          },
        ]}
      >
        {checked ? (
          <Icon color={colors["on-action"]} name="check" size="inline" />
        ) : null}
      </View>
      <View style={[styles.flex, { gap: 2 }]}>
        <Text variant="phone-body" weight={600}>
          {title}
        </Text>
        {amount ? (
          <Text tabular variant="phone-body" weight={600}>
            {amount}
          </Text>
        ) : null}
        {note ? (
          <Text tone="text-2" variant="phone-meta">
            {note}
          </Text>
        ) : null}
        {chip ? <StatusChip size="sm">{chip}</StatusChip> : null}
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  row: { flexDirection: "row", alignItems: "center" },
  stack: { flexDirection: "column", alignItems: "flex-start" },
  center: { alignItems: "center", justifyContent: "center" },
  mark: { alignItems: "center", justifyContent: "center", overflow: "hidden" },
  choice: {
    flexDirection: "row",
    alignItems: "center",
    minHeight: 56,
    borderWidth: 1,
  },
  box: { width: 24, height: 24, borderWidth: 1.5 },
});
