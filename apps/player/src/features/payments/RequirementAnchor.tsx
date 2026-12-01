/**
 * A required part of a checkout that the pay button can point at. When the
 * button is tapped while this is still missing, the page scrolls here, the
 * part is outlined, and it says what to do, in words a screen reader hears
 * too. `pointedAt` changes on every such tap, so a second tap points again.
 */
import { useEffect, useRef, type ReactNode } from "react";
import {
  AccessibilityInfo,
  View,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import { Text, useTheme } from "@duna/ui/native";
import { useScrollToView, type ViewInstance } from "../pickup/sheet";

export function RequirementAnchor({
  pointedAt,
  message,
  children,
  style,
  testID,
}: {
  /** Set while the button points here; a new value points again. */
  readonly pointedAt?: number;
  /** What to do, e.g. "Choose a session to continue". */
  readonly message: string;
  readonly children: ReactNode;
  readonly style?: StyleProp<ViewStyle>;
  readonly testID?: string;
}) {
  const { colors, tokens } = useTheme();
  const anchor = useRef<ViewInstance | null>(null);
  const scrollTo = useScrollToView();
  useEffect(() => {
    if (pointedAt === undefined) return;
    scrollTo(anchor.current);
    AccessibilityInfo.announceForAccessibility(message);
  }, [pointedAt, message, scrollTo]);
  const pointed = pointedAt !== undefined;
  return (
    <View
      collapsable={false}
      ref={anchor}
      style={[
        style,
        pointed
          ? {
              borderColor: colors.danger,
              borderRadius: tokens.radius.md,
              borderWidth: 2,
              padding: tokens.space["2"],
              gap: tokens.space["2"],
            }
          : null,
      ]}
      testID={testID}
    >
      {children}
      {pointed ? (
        <Text
          testID={testID ? `${testID}-needed` : undefined}
          tone="danger"
          variant="phone-meta"
          weight={600}
        >
          {message}
        </Text>
      ) : null}
    </View>
  );
}
