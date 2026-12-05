/**
 * Sharing a moment: the link is made when the sheet opens (rating off,
 * opponents named only as the server allows), then the system share sheet
 * does the sending: the link, the tall image, the animation. "Stop
 * sharing" turns the link off for everyone. The card itself is built and
 * cleaned on the server; nothing about money, health or a junior's rating
 * can be switched on from here.
 */
// First, so the readable-type check reads this import by itself.
import { View } from "react-native";
import { report } from "@duna/observability";
import { AdaptiveSheet, Text, useHaptics } from "@duna/ui/native";
import { useCallback, useEffect, useRef, useState } from "react";
import { usePlayerRuntime } from "../../../runtime";
import { Row } from "../../app/ui";
import { Button } from "../messages/parts";
import { ToggleRow } from "../pickup/parts";
import { Notice } from "../score/parts";
import {
  canShareFiles,
  createMomentShare,
  revokeMomentShare,
  shareMomentFile,
  shareMomentLink,
  type MomentShareLink,
} from "./moment-share";
import {
  shareActions,
  shareToggles,
  type ShareActionKey,
} from "./moments-model";

/** What a screen hands the host to share. */
export interface ShareTarget {
  /** The moment's key; several when the screen cannot know which applies. */
  readonly keys: readonly string[];
  readonly kind: string;
  readonly title: string;
  readonly share: "lead" | "quiet" | "none";
  /** The moment has powder, so the server draws an animation for it. */
  readonly animation: boolean;
}

type State =
  | { readonly phase: "making" }
  | { readonly phase: "ready"; readonly link: MomentShareLink }
  | { readonly phase: "failed"; readonly text: string }
  | { readonly phase: "stopped" };

const ICONS = {
  link: "send",
  image: "film",
  animation: "film",
  stop: "close",
} as const;

export function MomentShareSheet({
  target,
  onClose,
}: {
  readonly target: ShareTarget | null;
  readonly onClose: () => void;
}) {
  const runtime = usePlayerRuntime();
  const haptics = useHaptics();
  const [state, setState] = useState<State>({ phase: "making" });
  const [showRating, setShowRating] = useState(false);
  const [hideOpponents, setHideOpponents] = useState(false);
  const [animation, setAnimation] = useState(true);
  const [busy, setBusy] = useState<ShareActionKey | null>(null);
  const [notice, setNotice] = useState<string>();
  const request = useRef(0);

  const make = useCallback(
    async (options: { showRating: boolean; hideOpponents: boolean }) => {
      if (!target) return;
      const mine = ++request.current;
      setState({ phase: "making" });
      setNotice(undefined);
      let failure: unknown;
      for (const key of target.keys) {
        try {
          const link = await createMomentShare(runtime, {
            key,
            title: target.title,
            ...options,
          });
          if (mine === request.current) setState({ phase: "ready", link });
          return;
        } catch (reason) {
          failure = reason;
          const code = (reason as { data?: { code?: string } } | null)?.data
            ?.code;
          // Not this key: the next one may be the moment (a first match).
          if (code !== "NOT_FOUND") break;
        }
      }
      if (mine !== request.current) return;
      const code = (failure as { data?: { code?: string } } | null)?.data?.code;
      setState({
        phase: "failed",
        text:
          code === "NOT_FOUND"
            ? "There is nothing to share here yet. A result can be shared once it is confirmed."
            : code === "FORBIDDEN"
              ? failure instanceof Error
                ? failure.message
                : "This cannot be shared."
              : code
                ? `The link could not be made. Reference ${report(failure, { event: "player.moments.share_failed" })}.`
                : "You are offline. Try again when you are connected.",
      });
    },
    [runtime, target],
  );

  useEffect(() => {
    if (!target) return;
    setShowRating(false);
    setHideOpponents(false);
    setAnimation(target.animation);
    setBusy(null);
    void make({ showRating: false, hideOpponents: false });
  }, [make, target]);

  if (!target) return null;
  const toggles = shareToggles(target.kind);
  const link = state.phase === "ready" ? state.link : undefined;
  const actions = shareActions({
    share: target.share,
    hasLink: Boolean(link),
    animation,
    files: canShareFiles,
  });

  const run = (key: ShareActionKey) => {
    if (!link || busy) return;
    setBusy(key);
    setNotice(undefined);
    const work = async () => {
      if (key === "link") {
        if (await shareMomentLink(link)) haptics.confirmed(1);
        return;
      }
      if (key === "stop") {
        await revokeMomentShare(runtime, link);
        haptics.confirmed(1);
        setState({ phase: "stopped" });
        return;
      }
      const outcome = await shareMomentFile(
        link,
        key === "image" ? "story" : "animation",
      );
      if (outcome === "shared") haptics.confirmed(1);
      if (outcome === "missing") {
        if (key === "animation") setAnimation(false);
        setNotice(
          key === "animation"
            ? "This moment has no animation. The link and the image still work."
            : "The image is not ready. Share the link instead.",
        );
      }
    };
    void work()
      .catch((reason: unknown) => {
        const code = (reason as { data?: { code?: string } } | null)?.data
          ?.code;
        setNotice(
          code
            ? `That did not work. Reference ${report(reason, { event: "player.moments.share_action_failed" })}.`
            : "That did not work. Check your connection and try again.",
        );
      })
      .finally(() => setBusy(null));
  };

  return (
    <AdaptiveSheet
      accessibilityLabel="Share"
      kind="dialog"
      onClose={onClose}
      testID="moment-share-sheet"
      visible
    >
      <View style={{ gap: 16, padding: 16, paddingBottom: 24 }}>
        <View style={{ gap: 4 }}>
          <Text accessibilityRole="header" variant="phone-heading">
            Share
          </Text>
          <Text tone="text-2" variant="phone-meta">
            {target.title}
          </Text>
        </View>
        {state.phase === "stopped" ? (
          <Notice tone="info" title="Sharing is off">
            The link no longer opens your card. You can share again any time.
          </Notice>
        ) : (
          <>
            {toggles.rating ? (
              <ToggleRow
                body="Your own rating on the card. Off unless you turn it on."
                onChange={(next) => {
                  setShowRating(next);
                  void make({ showRating: next, hideOpponents });
                }}
                title="Show my rating"
                value={showRating}
              />
            ) : null}
            {toggles.opponents ? (
              <ToggleRow
                body="The other side reads “Opponents”."
                onChange={(next) => {
                  setHideOpponents(next);
                  void make({ showRating, hideOpponents: next });
                }}
                title="Hide opponents' names"
                value={hideOpponents}
              />
            ) : null}
            {state.phase === "making" ? (
              <Text tone="text-2" variant="phone-meta">
                Making your card…
              </Text>
            ) : null}
            {state.phase === "failed" ? (
              <Notice tone="danger">{state.text}</Notice>
            ) : null}
            {link?.preview ? (
              <Notice tone="info">
                This is a preview: the link is an example and will not open.
              </Notice>
            ) : null}
            {notice ? <Notice tone="warning">{notice}</Notice> : null}
            <View style={{ gap: 4 }}>
              {actions.map((action) => (
                <Row
                  icon={ICONS[action.key]}
                  key={action.key}
                  onPress={() => run(action.key)}
                  summary={busy === action.key ? "One moment…" : action.summary}
                  testID={`moment-share-${action.key}`}
                  title={action.label}
                />
              ))}
            </View>
            {state.phase === "failed" ? (
              <Button
                label="Try again"
                onPress={() => void make({ showRating, hideOpponents })}
              />
            ) : null}
          </>
        )}
        <Button kind="quiet" label="Done" onPress={onClose} />
      </View>
    </AdaptiveSheet>
  );
}
