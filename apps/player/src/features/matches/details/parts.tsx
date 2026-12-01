/**
 * The non-video parts of the "Film and notes" sheet in the Duna Live look
 * (M-TOUR): the scoreboard that sits on the sheet's Night court band, section
 * titles, a saved note with its Duna AI summary, the private-note composer
 * with voice, the gates, shares, and the match conversation. They only draw:
 * every load, save, share, revoke and post stays in `match-details.tsx`.
 */
import type { MatchSummary } from "@duna/core";
import type { ReactNode } from "react";
import { Linking, Pressable, StyleSheet, View } from "react-native";
import {
  Icon,
  LoadingState,
  Numerals,
  Text,
  useHaptics,
  useTheme,
  type GlyphName,
} from "@duna/ui/native";
import { dunaWebUrl } from "../../../../mobile-api";
import { Card } from "../../../app/ui";
import { PersonAvatar } from "../../../shared/PersonAvatar";
import { Button, useLargeText } from "../../messages/parts";
import { DunaTextInput } from "../../score/duna-text";
import {
  noteKind,
  scoreSentence,
  shareWords,
  shortDate,
  teamName,
  voiceLabel,
} from "./details-model";
import type {
  CommunityComment,
  MatchJournalNote,
  MatchJournalShare,
} from "./types";

const PRESSED = { opacity: 0.6 } as const;

/** The two teams and their set scores over a hairline net. */
export function Scoreboard({ match }: { readonly match: MatchSummary }) {
  const { colors, tokens } = useTheme();
  const row = (side: "A" | "B") => {
    const won = match.winner === side;
    return (
      <View style={[styles.team, { gap: tokens.space["3"] }]}>
        <View style={[styles.teamName, { gap: tokens.space["2"] }]}>
          <Text
            numberOfLines={2}
            style={styles.shrink}
            weight={won ? 600 : 500}
          >
            {teamName(side === "A" ? match.teamA : match.teamB)}
          </Text>
          {won ? <Icon name="check" size="inline" tone="positive" /> : null}
        </View>
        <View style={[styles.sets, { gap: tokens.space["3"] }]}>
          {match.score.map((set, index) => (
            <Numerals key={index} tone={won ? "text" : "text-2"}>
              {String(side === "A" ? set[0] : set[1])}
            </Numerals>
          ))}
        </View>
      </View>
    );
  };
  return (
    <View accessibilityLabel={scoreSentence(match)} accessible>
      {row("A")}
      <View style={[styles.net, { backgroundColor: colors["glass-edge"] }]} />
      {row("B")}
    </View>
  );
}

/** A section's heading: a Tideline icon, the name, and one line under it. */
export function SectionTitle({
  icon,
  title,
  detail,
}: {
  readonly icon: GlyphName;
  readonly title: string;
  readonly detail?: string;
}) {
  const { colors, tokens } = useTheme();
  return (
    <View style={[styles.sectionTitle, { gap: tokens.space["3"] }]}>
      <View
        style={[
          styles.tile,
          {
            backgroundColor: colors["surface-sunken"],
            borderRadius: tokens.radius.lg,
          },
        ]}
      >
        <Icon name={icon} size="control" />
      </View>
      <View style={styles.flex}>
        <Text accessibilityRole="header" variant="phone-heading">
          {title}
        </Text>
        {detail ? (
          <Text tone="text-2" variant="phone-meta">
            {detail}
          </Text>
        ) : null}
      </View>
    </View>
  );
}

/** A quiet text action inside a row: Revoke, Remove. At least 48 pt. */
function TextAction({
  label,
  accessibilityLabel,
  onPress,
}: {
  readonly label: string;
  readonly accessibilityLabel?: string;
  readonly onPress: () => void;
}) {
  const haptics = useHaptics();
  return (
    <Pressable
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityRole="button"
      hitSlop={8}
      onPress={() => {
        haptics.selection();
        onPress();
      }}
      style={({ pressed }) => [styles.textAction, pressed ? PRESSED : null]}
    >
      <Text tone="action" variant="phone-meta" weight={600}>
        {label}
      </Text>
    </Pressable>
  );
}

/** A saved note: what was written, and what Duna AI made of it. */
export function JournalNote({
  note,
  onRetry,
  retrying,
}: {
  readonly note: MatchJournalNote;
  readonly onRetry?: () => void;
  readonly retrying?: boolean;
}) {
  const { colors, tokens } = useTheme();
  return (
    <Card>
      <View style={styles.spread}>
        <Text tone="text-2" variant="phone-meta" weight={600}>
          {noteKind(note.source)}
        </Text>
        <Text tone="text-2" variant="phone-meta">
          {shortDate(note.createdAt)}
        </Text>
      </View>
      <Text>{note.body}</Text>
      {note.aiSummary ? (
        <View
          style={{
            backgroundColor: colors["surface-sunken"],
            borderRadius: tokens.radius.lg,
            padding: tokens.space["3"],
            gap: tokens.space["2"],
          }}
        >
          <Text tone="text-2" variant="phone-meta" weight={600}>
            Duna AI summary
          </Text>
          <Text weight={600}>{note.aiSummary}</Text>
          {note.aiInsights?.playerInsights.map((insight, index) => (
            <View
              key={`${note.id}:${insight.personId ?? insight.name}:${index}`}
              style={[
                styles.insight,
                {
                  borderTopColor: colors.line,
                  paddingTop: tokens.space["2"],
                },
              ]}
            >
              <Text variant="phone-meta" weight={600}>
                {insight.name}
              </Text>
              <Text tone="text-2" variant="phone-meta">
                {insight.observation}
              </Text>
            </View>
          ))}
          {note.aiInsights?.nextActions.length ? (
            <View style={{ gap: tokens.space["1"] }}>
              <Text variant="phone-meta" weight={600}>
                Carry forward
              </Text>
              {note.aiInsights.nextActions.map((action, index) => (
                <Text
                  key={`${note.id}:action:${index}`}
                  tone="text-2"
                  variant="phone-meta"
                >
                  {`${index + 1}. ${action}`}
                </Text>
              ))}
            </View>
          ) : null}
        </View>
      ) : note.aiStatus === "unavailable" ? (
        onRetry ? (
          <Button
            busy={retrying}
            kind="quiet"
            label={retrying ? "Organizing…" : "Organize with Duna AI"}
            onPress={onRetry}
          />
        ) : (
          <Text tone="text-2" variant="phone-meta">
            This private note is saved. Its AI summary is unavailable.
          </Text>
        )
      ) : (
        <LoadingState label="Organizing your reflection" loading />
      )}
    </Card>
  );
}

/** The private-note composer: type or speak, then save. */
export function JournalComposer({
  draft,
  onDraft,
  canUseAi,
  recording,
  durationMillis,
  transcribing,
  saving,
  onVoice,
  onSave,
}: {
  readonly draft: string;
  readonly onDraft: (value: string) => void;
  readonly canUseAi: boolean;
  readonly recording: boolean;
  readonly durationMillis: number;
  readonly transcribing: boolean;
  readonly saving: boolean;
  readonly onVoice: () => void;
  readonly onSave: () => void;
}) {
  const { colors, tokens } = useTheme();
  return (
    <Card>
      <DunaTextInput
        accessibilityLabel="Private match note"
        maxLength={5000}
        multiline
        onChangeText={onDraft}
        placeholder="What worked? What did you notice about their tendencies? What changes next time?"
        style={[
          styles.noteInput,
          {
            backgroundColor: colors.surface,
            borderColor: colors["border-control"],
            borderRadius: tokens.radius.md,
          },
        ]}
        testID="match-note-input"
        textAlignVertical="top"
        value={draft}
      />
      <Button
        busy={saving}
        disabled={!draft.trim() || saving || transcribing}
        label={saving ? "Saving…" : "Save privately"}
        onPress={onSave}
        testID="match-note-save"
      />
      <Button
        disabled={!canUseAi || transcribing || saving}
        icon={recording ? "record" : "microphone"}
        kind="quiet"
        label={voiceLabel({ transcribing, recording, durationMillis })}
        onPress={onVoice}
        testID="match-note-voice"
      />
      <Text tone="text-2" variant="phone-meta">
        {canUseAi
          ? "Voice audio is sent for transcription, then discarded. You can edit the transcript before saving."
          : "Typed reflections remain private. AI voice tools require an adult account."}
      </Text>
    </Card>
  );
}

/** A gate or an invitation: an icon, what it is, and one action. */
export function GateCard({
  icon,
  title,
  body,
  children,
}: {
  readonly icon: GlyphName;
  readonly title: string;
  readonly body: string;
  readonly children?: ReactNode;
}) {
  const { tokens } = useTheme();
  return (
    <Card>
      <View style={[styles.sectionTitle, { gap: tokens.space["3"] }]}>
        <Icon name={icon} size="control" />
        <View style={styles.flex}>
          <Text weight={600}>{title}</Text>
          <Text tone="text-2" variant="phone-meta">
            {body}
          </Text>
        </View>
      </View>
      {children}
    </Card>
  );
}

/** Someone the journal is shared with, or an invite still waiting. */
export function ShareRow({
  share,
  onRevoke,
}: {
  readonly share: MatchJournalShare;
  readonly onRevoke: () => void;
}) {
  const large = useLargeText();
  const { tokens } = useTheme();
  const words = shareWords(share);
  return (
    <View
      style={[
        large ? styles.stacked : styles.shareRow,
        { gap: tokens.space["3"] },
      ]}
    >
      <View style={large ? null : styles.flex}>
        <Text numberOfLines={2} weight={600}>
          {words.name}
        </Text>
        <Text tone="text-2" variant="phone-meta">
          {words.meta}
        </Text>
      </View>
      <TextAction
        accessibilityLabel={`Revoke access for ${words.name}`}
        label="Revoke"
        onPress={onRevoke}
      />
    </View>
  );
}

/** One comment in the match conversation. */
export function CommentRow({
  comment,
  onRemove,
}: {
  readonly comment: CommunityComment;
  readonly onRemove: () => void;
}) {
  const { tokens } = useTheme();
  return (
    <View style={[styles.comment, { gap: tokens.space["3"] }]}>
      <Pressable
        accessibilityLabel={`Open ${comment.author.displayName}'s profile`}
        accessibilityRole="link"
        hitSlop={6}
        onPress={() =>
          void Linking.openURL(`${dunaWebUrl}${comment.author.publicPath}`)
        }
        style={({ pressed }) => (pressed ? PRESSED : null)}
      >
        <PersonAvatar
          name={comment.author.displayName}
          photoUrl={comment.author.avatarUrl ?? undefined}
          size={40}
        />
      </Pressable>
      <View style={[styles.flex, { gap: tokens.space["1"] }]}>
        <View style={[styles.spread, { gap: tokens.space["2"] }]}>
          <Text numberOfLines={1} style={styles.shrink} weight={600}>
            {comment.author.displayName}
          </Text>
          <Text tone="text-2" variant="phone-meta">
            {shortDate(comment.createdAt)}
          </Text>
        </View>
        <Text tone="text-2">{comment.body}</Text>
        {comment.viewerCanDelete ? (
          <TextAction
            accessibilityLabel="Remove your comment"
            label="Remove"
            onPress={onRemove}
          />
        ) : null}
      </View>
    </View>
  );
}

/** The public comment field and its Post button. */
export function CommentComposer({
  draft,
  onDraft,
  posting,
  onPost,
}: {
  readonly draft: string;
  readonly onDraft: (value: string) => void;
  readonly posting: boolean;
  readonly onPost: () => void;
}) {
  const { colors, tokens } = useTheme();
  return (
    <Card>
      <DunaTextInput
        accessibilityLabel="Public match comment"
        maxLength={1500}
        multiline
        onChangeText={onDraft}
        placeholder="Share encouragement, analysis, or a question"
        style={[
          styles.commentInput,
          {
            backgroundColor: colors.surface,
            borderColor: colors["border-control"],
            borderRadius: tokens.radius.md,
          },
        ]}
        testID="match-comment-input"
        value={draft}
      />
      <Button
        busy={posting}
        disabled={!draft.trim() || posting}
        kind="quiet"
        label={posting ? "Checking…" : "Post"}
        onPress={onPost}
        testID="match-comment-post"
      />
    </Card>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  shrink: { flexShrink: 1 },
  spread: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  stacked: { flexDirection: "column", alignItems: "flex-start" },
  team: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    minHeight: 48,
  },
  teamName: { flex: 1, flexDirection: "row", alignItems: "center" },
  sets: { flexDirection: "row", alignItems: "center" },
  net: { height: StyleSheet.hairlineWidth },
  sectionTitle: { flexDirection: "row", alignItems: "flex-start" },
  tile: {
    width: 40,
    height: 40,
    alignItems: "center",
    justifyContent: "center",
  },
  textAction: { minHeight: 48, minWidth: 48, justifyContent: "center" },
  insight: { borderTopWidth: StyleSheet.hairlineWidth, gap: 2 },
  noteInput: {
    minHeight: 116,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  shareRow: { flexDirection: "row", alignItems: "center" },
  comment: { flexDirection: "row", alignItems: "flex-start" },
  commentInput: {
    minHeight: 56,
    maxHeight: 140,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
});
