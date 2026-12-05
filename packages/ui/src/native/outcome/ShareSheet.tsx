/**
 * ShareSheet on native (docs/design/celebrations.md): one way to share every
 * outcome. A page sheet with the card as it will look (drawn by the web
 * app's image route from the card rules), then Share, which opens the system
 * share sheet with the link and words (Copy, Messages, Mail and the rest
 * live there). The card goes through `toShareCard` first: no money, no
 * health data, juniors as first name + initial with no rating, no photo.
 *
 * Sharing the image itself to Stories needs a native file-share module in
 * each app (a new dependency, not added here); until then the link carries
 * the card as its preview image.
 */
import { useMemo } from "react";
import { Image, Modal, Platform, Share, StyleSheet, View } from "react-native";
import {
  shareCardQuery,
  toShareCard,
  type ShareCardInput,
} from "../../tideline/outcome/celebration-core";
import { StateAction } from "../states/StateAction";
import { useTheme } from "../theme/ThemeProvider";
import { Text } from "../type/Text";

/** The web app's image route, on the origin the app talks to. */
export function shareCardImageUri(
  origin: string,
  input: ShareCardInput,
  format: "story" | "link" = "story",
): string {
  return `${origin.replace(/\/$/, "")}/api/og/share?${shareCardQuery(toShareCard(input), format)}`;
}

/**
 * What the system share sheet gets: the link, and the words with it. iOS
 * takes the link as `url`; Android only reads `message`, so the link goes
 * in the words there.
 */
export function shareContent(
  input: ShareCardInput,
  url: string,
  text?: string,
  os: string = Platform.OS,
) {
  const card = toShareCard(input);
  const words = text ?? card.title;
  return {
    title: card.title,
    message: os === "android" ? `${words} ${url}` : words,
    url,
  } as const;
}

export interface ShareSheetProps {
  readonly visible: boolean;
  readonly onClose: () => void;
  readonly input: ShareCardInput;
  /** The page the share links to. */
  readonly url: string;
  /** The web origin that draws the card (`https://duna.coach`). */
  readonly imageOrigin: string;
  readonly text?: string;
  readonly title?: string;
  /** Called after the system sheet reports a share (for analytics). */
  readonly onShared?: () => void;
  readonly testID?: string;
}

export function ShareSheet({
  visible,
  onClose,
  input,
  url,
  imageOrigin,
  text,
  title = "Share",
  onShared,
  testID,
}: ShareSheetProps) {
  const { colors, tokens } = useTheme();
  const card = useMemo(() => toShareCard(input), [input]);
  const uri = shareCardImageUri(imageOrigin, input);
  const share = async () => {
    try {
      const result = await Share.share(shareContent(input, url, text));
      if (result.action === Share.sharedAction) onShared?.();
    } catch {
      // The system sheet failing leaves this sheet open; nothing else to do.
    }
  };
  return (
    <Modal
      animationType="slide"
      onRequestClose={onClose}
      presentationStyle="pageSheet"
      visible={visible}
    >
      <View
        style={[
          styles.body,
          {
            backgroundColor: colors.ground,
            padding: tokens.space["5"],
            gap: tokens.space["4"],
          },
        ]}
        testID={testID}
      >
        <Text accessibilityRole="header" variant="phone-title-sm">
          {title}
        </Text>
        <Image
          accessibilityLabel={`Share card: ${card.title}`}
          resizeMode="contain"
          source={{ uri }}
          style={[
            styles.preview,
            {
              borderRadius: tokens.radius.card,
              backgroundColor: tokens.brand["night-court"],
            },
          ]}
          testID={testID ? `${testID}-preview` : undefined}
        />
        <StateAction label="Share" onPress={() => void share()} />
        <StateAction kind="quiet" label="Done" onPress={onClose} />
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  body: { flex: 1 },
  preview: { alignSelf: "center", width: "62%", aspectRatio: 9 / 16 },
});
