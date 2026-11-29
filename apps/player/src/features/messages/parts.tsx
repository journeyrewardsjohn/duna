/**
 * Messages' small parts (M-P6) on the Duna Design System: the mark for who a
 * thread is with (a club's monogram, a person's photo or initials, the Duna
 * mark for Duna Support, a pair of avatars for a group), the round header
 * buttons, the Messages / Duna AI switch and the chips a row carries. Every
 * press has a pressed state and a haptic.
 */
import type { MessagingPrincipal } from "@duna/messaging-client";
import {
  Pressable,
  StyleSheet,
  useWindowDimensions,
  View,
  type ViewStyle,
} from "react-native";
import {
  DunaMark,
  Icon,
  Text,
  useHaptics,
  useTheme,
  type GlyphName,
  type NativeColorRole,
} from "@duna/ui/native";
import { initialsOf, PersonAvatar } from "../../shared/PersonAvatar";

const PRESSED: ViewStyle = { opacity: 0.72, transform: [{ scale: 0.97 }] };

/** A principal's mark at a size: club monogram, person, or the Duna mark. */
export function PrincipalMark({
  principal,
  size,
  ring = false,
}: {
  readonly principal?: MessagingPrincipal;
  readonly size: number;
  readonly ring?: boolean;
}) {
  const { tokens, colors, scheme } = useTheme();
  const { fontScale } = useWindowDimensions();
  if (!principal || principal.type === "agent") {
    return (
      <View
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        style={[
          styles.center,
          {
            width: size,
            height: size,
            borderRadius: size / 2,
            // On the dark ground the mark sits on the lifted court tone.
            backgroundColor:
              scheme === "dark"
                ? colors["mesh-night-court-b"]
                : tokens.brand["night-court"],
          },
        ]}
      >
        <DunaMark
          color={tokens.brand.dune}
          decorative
          micro={size < 40}
          size={Math.min(24, Math.round(size * 0.46))}
        />
      </View>
    );
  }
  if (principal.type === "organization") {
    if (principal.avatarUrl)
      return (
        <PersonAvatar
          name={principal.displayName}
          photoUrl={principal.avatarUrl}
          size={size}
        />
      );
    // A club's two-letter monogram on the club colour, in a rounded square.
    // Its letters stop growing at 1.2x so it stays a mark beside the words.
    const scaled = Math.round(size * Math.min(fontScale, 1.2));
    return (
      <View
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        style={[
          styles.center,
          {
            width: scaled,
            height: scaled,
            borderRadius: Math.round(scaled * 0.24),
            backgroundColor: colors["club-core"],
          },
        ]}
      >
        <Text
          maxFontSizeMultiplier={1.2}
          numberOfLines={1}
          style={{
            color: colors["on-club-core"],
            fontSize: Math.max(12, Math.round(size * 0.34)),
            lineHeight: Math.max(14, Math.round(size * 0.42)),
          }}
          weight={600}
        >
          {initialsOf(principal.displayName)}
        </Text>
      </View>
    );
  }
  return (
    <PersonAvatar
      name={principal.displayName}
      photoUrl={principal.avatarUrl}
      ring={ring}
      size={size}
    />
  );
}

/** Two overlapping avatars for a member group, the first in front. */
export function GroupMark({
  people,
  size,
}: {
  readonly people: readonly MessagingPrincipal[];
  readonly size: number;
}) {
  const { colors } = useTheme();
  const [first, second] = people;
  if (!first) return <PrincipalMark size={size} />;
  if (!second) return <PrincipalMark principal={first} size={size} />;
  const small = Math.round(size * 0.66);
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{ width: size, height: size }}
    >
      <View style={styles.groupBack}>
        <PrincipalMark principal={second} size={small} />
      </View>
      <View
        style={[
          styles.groupFront,
          {
            borderRadius: small / 2 + 2,
            borderWidth: 2,
            borderColor: colors.ground,
          },
        ]}
      >
        <PrincipalMark principal={first} size={small} />
      </View>
    </View>
  );
}

/** A 44 pt round icon button for a header (light or on Night Court). */
export function HeaderButton({
  icon,
  label,
  hint,
  onPress,
  onDark = false,
  testID,
}: {
  readonly icon: GlyphName;
  readonly label: string;
  readonly hint?: string;
  readonly onPress: () => void;
  readonly onDark?: boolean;
  readonly testID?: string;
}) {
  const { colors, tokens } = useTheme();
  const haptics = useHaptics();
  return (
    <Pressable
      accessibilityHint={hint}
      accessibilityLabel={label}
      accessibilityRole="button"
      hitSlop={6}
      onPress={() => {
        haptics.selection();
        onPress();
      }}
      style={({ pressed }) => [
        styles.headerButton,
        {
          backgroundColor: onDark
            ? "rgba(244,242,236,0.12)"
            : colors["surface-sunken"],
        },
        pressed ? PRESSED : null,
      ]}
      testID={testID}
    >
      <Icon
        color={onDark ? tokens.brand.salt : colors.text}
        name={icon}
        size="control"
      />
    </Pressable>
  );
}

export type MessagesSpace = "messages" | "ai";

/** The Messages / Duna AI switch at the top of both windows. */
export function SpaceSwitch({
  value,
  onChange,
  onDark = false,
}: {
  readonly value: MessagesSpace;
  readonly onChange: (space: MessagesSpace) => void;
  readonly onDark?: boolean;
}) {
  const { colors, tokens } = useTheme();
  const haptics = useHaptics();
  const options: readonly { key: MessagesSpace; label: string }[] = [
    { key: "messages", label: "Messages" },
    { key: "ai", label: "Duna AI" },
  ];
  return (
    <View
      accessibilityLabel="Messages or Duna AI"
      accessibilityRole="tablist"
      style={[
        styles.switch,
        {
          backgroundColor: onDark
            ? "rgba(244,242,236,0.10)"
            : colors["surface-sunken"],
          borderRadius: tokens.radius.pill,
        },
      ]}
    >
      {options.map((option) => {
        const selected = option.key === value;
        return (
          <Pressable
            accessibilityLabel={option.label}
            accessibilityRole="tab"
            accessibilityState={{ selected }}
            key={option.key}
            onPress={() => {
              if (selected) return;
              haptics.selection();
              onChange(option.key);
            }}
            style={({ pressed }) => [
              styles.switchOption,
              {
                borderRadius: tokens.radius.pill,
                backgroundColor: selected
                  ? onDark
                    ? tokens.brand.salt
                    : colors.surface
                  : "transparent",
                opacity: pressed && !selected ? 0.7 : 1,
              },
            ]}
            testID={`space-${option.key}`}
          >
            <Text
              maxFontSizeMultiplier={1.6}
              numberOfLines={1}
              style={{
                color: selected
                  ? tokens.brand["night-court"]
                  : onDark
                    ? tokens.brand.dune
                    : colors["text-2"],
              }}
              variant="phone-meta"
              weight={600}
            >
              {option.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

/** A small chip: an icon with a word, padded to contain its label. */
export function Chip({
  label,
  icon,
  tone = "text-2",
  wash = "surface-sunken",
}: {
  readonly label: string;
  readonly icon?: GlyphName;
  readonly tone?: NativeColorRole;
  readonly wash?: NativeColorRole;
}) {
  const { colors, tokens } = useTheme();
  return (
    <View
      style={[
        styles.chip,
        { backgroundColor: colors[wash], borderRadius: tokens.radius.pill },
      ]}
    >
      {icon ? <Icon name={icon} size="chip" tone={tone} /> : null}
      <Text
        maxFontSizeMultiplier={2}
        numberOfLines={1}
        style={styles.shrink}
        tone={tone}
        variant="micro"
        weight={600}
      >
        {label}
      </Text>
    </View>
  );
}

/** The unread count on a row. */
export function UnreadBadge({ count }: { readonly count: number }) {
  const { colors } = useTheme();
  return (
    <View
      accessibilityLabel={`${count} unread`}
      style={[styles.badge, { backgroundColor: colors.action }]}
    >
      <Text
        maxFontSizeMultiplier={1.5}
        style={{ color: colors["on-action"] }}
        tabular
        variant="micro"
        weight={600}
      >
        {count > 99 ? "99+" : String(count)}
      </Text>
    </View>
  );
}

/** A full-width button: primary (Night Court) or quiet. */
export function Button({
  label,
  onPress,
  kind = "primary",
  icon,
  disabled = false,
  busy = false,
  testID,
}: {
  readonly label: string;
  readonly onPress: () => void;
  readonly kind?: "primary" | "quiet" | "danger";
  readonly icon?: GlyphName;
  readonly disabled?: boolean;
  readonly busy?: boolean;
  readonly testID?: string;
}) {
  const { colors, tokens } = useTheme();
  const haptics = useHaptics();
  const fill =
    kind === "primary"
      ? colors.action
      : kind === "danger"
        ? colors.danger
        : colors["surface-sunken"];
  const ink =
    kind === "primary"
      ? colors["on-action"]
      : kind === "danger"
        ? colors["on-danger"]
        : colors.text;
  return (
    <Pressable
      accessibilityLabel={label}
      accessibilityRole="button"
      accessibilityState={{ disabled: disabled || busy, busy }}
      disabled={disabled || busy}
      onPress={() => {
        haptics.confirmed(kind === "quiet" ? 0 : 1);
        onPress();
      }}
      style={({ pressed }) => [
        styles.button,
        {
          backgroundColor: fill,
          borderRadius: tokens.radius.lg,
          opacity: disabled ? 0.45 : busy ? 0.7 : 1,
        },
        pressed ? PRESSED : null,
      ]}
      testID={testID}
    >
      {icon ? <Icon color={ink} name={icon} size="control" /> : null}
      <Text
        maxFontSizeMultiplier={2}
        style={{ color: ink }}
        variant="phone-body"
        weight={600}
      >
        {label}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  center: { alignItems: "center", justifyContent: "center" },
  groupBack: { position: "absolute", top: 0, right: 0 },
  groupFront: { position: "absolute", bottom: -2, left: -2 },
  headerButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: "center",
    justifyContent: "center",
  },
  switch: { flexDirection: "row", padding: 3, alignSelf: "center" },
  switchOption: {
    minHeight: 38,
    paddingHorizontal: 16,
    justifyContent: "center",
    alignItems: "center",
  },
  chip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 3,
    alignSelf: "flex-start",
    maxWidth: "100%",
  },
  shrink: { flexShrink: 1 },
  badge: {
    minWidth: 22,
    height: 22,
    borderRadius: 11,
    paddingHorizontal: 6,
    alignItems: "center",
    justifyContent: "center",
  },
  button: {
    minHeight: 52,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    paddingHorizontal: 18,
  },
});

/** The largest accessibility text sizes: rows stack instead of sharing a line. */
export function useLargeText(): boolean {
  return useWindowDimensions().fontScale >= 1.6;
}
