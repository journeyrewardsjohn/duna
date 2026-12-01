/**
 * "Film and notes" for one match (M-TOUR, the Duna Live look): the sheet's
 * Night court band with the match and its score on glass, then the film
 * connected to it, the player's private journal (typed or spoken, organized
 * by Duna AI, shared with one verified member at a time) and the public
 * match conversation.
 *
 * The loading, saving, voice, sharing, revoking and commenting are unchanged
 * from the screen this replaces; the parts that only draw are in
 * `src/features/matches/details/`. The film card opens the same player with
 * the same video as before.
 */
import type { MatchSummary } from "@duna/core";
import { report } from "@duna/observability";
import {
  AudioModule,
  RecordingPresets,
  setAudioModeAsync,
  useAudioRecorder,
  useAudioRecorderState,
} from "expo-audio";
import * as Crypto from "expo-crypto";
import { useCallback, useEffect, useState } from "react";
import {
  Alert,
  Image,
  Modal,
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import {
  ErrorState,
  Icon,
  LoadingState,
  Rise,
  StatusChip,
  Text,
  Title,
  useHaptics,
  useTheme,
} from "@duna/ui/native";
import { dunaWebUrl, type DunaApiClient } from "./mobile-api";
import { BandGlass, BrandBand, useBandGround } from "./src/app/BrandBand";
import {
  errorMessage,
  filmMeta,
  matchDate,
  teamName,
  verificationWord,
  weatherLine,
} from "./src/features/matches/details/details-model";
import {
  CommentComposer,
  CommentRow,
  GateCard,
  JournalComposer,
  JournalNote,
  Scoreboard,
  SectionTitle,
  ShareRow,
} from "./src/features/matches/details/parts";
import type {
  CommunityComment,
  MatchJournal,
  MatchVideo,
} from "./src/features/matches/details/types";
import { Button } from "./src/features/messages/parts";
import { Notice } from "./src/features/score/parts";
import { SheetTopRow } from "./src/shared/BackControl";
import { VideoPlayerModal } from "./video-studio";

const PRESSED = { opacity: 0.72 } as const;

function MatchFilmCard({
  onPress,
  video,
}: {
  readonly onPress: () => void;
  readonly video: MatchVideo;
}) {
  const { colors, tokens } = useTheme();
  return (
    <Pressable
      accessibilityLabel={`Watch ${video.title}`}
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [
        styles.videoCard,
        {
          backgroundColor: colors.surface,
          borderColor: colors.line,
          borderRadius: tokens.radius.xl,
          gap: tokens.space["3"],
          paddingRight: tokens.space["3"],
        },
        pressed ? PRESSED : null,
      ]}
    >
      {video.posterUrl ? (
        <Image source={{ uri: video.posterUrl }} style={styles.videoPoster} />
      ) : (
        <View
          style={[
            styles.videoPoster,
            styles.center,
            { backgroundColor: colors["photo-placeholder"] },
          ]}
        >
          <Icon name="film" size="nav" tone="text-2" />
        </View>
      )}
      <View style={styles.videoCopy}>
        <Text numberOfLines={2} weight={600}>
          {video.title}
        </Text>
        {video.status === "live" ? (
          <StatusChip size="sm" tone="live">
            Live
          </StatusChip>
        ) : null}
        <Text tone="text-2" variant="phone-meta">
          {filmMeta(video)}
        </Text>
      </View>
      <Icon name="chevron-right" size="inline" tone="text-3" />
    </Pressable>
  );
}

export function NativeMatchDetails({
  client,
  match,
  onClose,
  onPremium,
  publicClient,
  shareToken,
  transcribeVoice,
  visible,
}: {
  readonly client?: DunaApiClient;
  readonly match?: MatchSummary;
  readonly onClose: () => void;
  /** Opens the Premium screen, with what the person was doing here. */
  readonly onPremium?: (reason: "journal" | "comments") => void;
  readonly publicClient?: DunaApiClient;
  readonly shareToken?: string;
  readonly transcribeVoice?: (input: {
    readonly uri: string;
    readonly name?: string;
  }) => Promise<string>;
  readonly visible: boolean;
}) {
  const { colors, tokens } = useTheme();
  const haptics = useHaptics();
  // The sheet is narrower than the window on iPad: measure the sheet itself.
  const [sheetWidth, setSheetWidth] = useState(0);
  const inset = Math.max(16, Math.round((sheetWidth - 680) / 2));
  const bandGround = useBandGround();
  const recorder = useAudioRecorder(RecordingPresets.LOW_QUALITY);
  const recorderState = useAudioRecorderState(recorder);
  const [journal, setJournal] = useState<MatchJournal>();
  const [comments, setComments] = useState<CommunityComment[]>([]);
  const [videos, setVideos] = useState<MatchVideo[]>([]);
  const [selectedVideo, setSelectedVideo] = useState<MatchVideo>();
  const [draft, setDraft] = useState("");
  const [draftSource, setDraftSource] = useState<"typed" | "voice">("typed");
  const [commentDraft, setCommentDraft] = useState("");
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [transcribing, setTranscribing] = useState(false);
  const [commenting, setCommenting] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [acceptingShare, setAcceptingShare] = useState(false);
  const [retryingNoteId, setRetryingNoteId] = useState<string>();
  const [notice, setNotice] = useState("");
  const [failure, setFailure] = useState<{
    readonly text: string;
    readonly reference: string;
  }>();

  const refresh = useCallback(async () => {
    if (!match) return;
    setLoading(true);
    setFailure(undefined);
    const reader = client ?? publicClient;
    try {
      const [nextJournal, nextVideos, nextComments] = await Promise.all([
        client?.player.matchJournal.query({ matchId: match.id }),
        client
          ? client.player.matchVideos.query({ matchId: match.id })
          : reader?.public.videos.query({ matchId: match.id }),
        reader?.public.communityComments.query({
          subject: { type: "match", id: match.id },
        }),
      ]);
      setJournal(nextJournal);
      setVideos([...(nextVideos ?? [])]);
      setComments([...(nextComments ?? [])]);
    } catch (error) {
      setFailure({
        text: errorMessage(error, "This match could not refresh yet."),
        reference: report(error, {
          event: "player.match.details.refresh_failed",
        }),
      });
    } finally {
      setLoading(false);
    }
  }, [client, match, publicClient, shareToken]);

  useEffect(() => {
    if (!visible || !match) return;
    setJournal(undefined);
    setComments([]);
    setVideos([]);
    setSelectedVideo(undefined);
    setDraft("");
    setDraftSource("typed");
    setCommentDraft("");
    setNotice("");
    void refresh();
  }, [match, refresh, visible]);

  const startVoice = async () => {
    if (!journal?.access.canUseAi) {
      setNotice("AI voice tools require an adult account.");
      return;
    }
    if (!transcribeVoice) {
      setNotice("Voice notes are available after signing in on this device.");
      return;
    }
    try {
      const permission = await AudioModule.requestRecordingPermissionsAsync();
      if (!permission.granted) {
        haptics.refused();
        Alert.alert(
          "Microphone permission needed",
          "Allow microphone access to record a private match reflection.",
        );
        return;
      }
      await setAudioModeAsync({
        playsInSilentMode: true,
        allowsRecording: true,
      });
      await recorder.prepareToRecordAsync();
      recorder.record();
      setNotice("Recording privately. Tap again when you are finished.");
    } catch (error) {
      setNotice(errorMessage(error, "Voice recording could not start."));
    }
  };

  const stopVoice = async () => {
    setTranscribing(true);
    setNotice("Transcribing your reflection…");
    try {
      await recorder.stop();
      if (!recorder.uri || !transcribeVoice) {
        throw new Error("The recording was not available.");
      }
      const transcript = await transcribeVoice({
        uri: recorder.uri,
        name: `duna-match-note-${Date.now()}.m4a`,
      });
      setDraft(transcript);
      setDraftSource("voice");
      setNotice("Transcript ready. Edit anything before saving.");
    } catch (error) {
      setNotice(errorMessage(error, "Duna could not transcribe that note."));
    } finally {
      await setAudioModeAsync({
        playsInSilentMode: true,
        allowsRecording: false,
      }).catch(() => undefined);
      setTranscribing(false);
    }
  };

  const saveNote = async () => {
    if (!client || !match || !draft.trim() || saving) return;
    setSaving(true);
    setNotice("Saving privately and organizing your feedback…");
    try {
      await client.player.createMatchJournalNote.mutate({
        matchId: match.id,
        body: draft.trim(),
        source: draftSource,
        idempotencyKey: Crypto.randomUUID(),
      });
      setDraft("");
      setDraftSource("typed");
      setNotice("Saved to your private match journal.");
      await refresh();
    } catch (error) {
      setNotice(errorMessage(error, "Your note could not be saved yet."));
    } finally {
      setSaving(false);
    }
  };

  const retrySummary = async (noteId: string) => {
    if (!client) return;
    setRetryingNoteId(noteId);
    try {
      await client.player.refreshMatchJournalSummary.mutate({ noteId });
      await refresh();
    } catch (error) {
      setNotice(
        errorMessage(error, "Duna AI could not organize that note yet."),
      );
    } finally {
      setRetryingNoteId(undefined);
    }
  };

  const shareNotes = async () => {
    if (!client || !match || sharing) return;
    setSharing(true);
    let createdShareId: string | undefined;
    try {
      const share = await client.player.createMatchNoteShare.mutate({
        matchId: match.id,
      });
      createdShareId = share.id;
      const url = `${dunaWebUrl}${share.path}`;
      const result = await Share.share({
        title: "Private Duna match notes",
        message: `I invited you to see my private notes from ${teamName(match.teamA)} vs ${teamName(match.teamB)}. Sign in with your verified Duna account to accept: ${url}`,
        url,
      });
      if (result.action === Share.dismissedAction) {
        await client.player.revokeMatchNoteShare.mutate({ shareId: share.id });
        createdShareId = undefined;
        setNotice("Sharing canceled. No private access was granted.");
        await refresh();
        return;
      }
      setNotice(
        "Invite created. It can be accepted by one verified Duna member.",
      );
      await refresh();
    } catch (error) {
      if (createdShareId) {
        await client.player.revokeMatchNoteShare
          .mutate({ shareId: createdShareId })
          .catch(() => undefined);
      }
      setNotice(errorMessage(error, "Duna could not create that invite."));
    } finally {
      setSharing(false);
    }
  };

  const acceptSharedNotes = async () => {
    if (!client || !shareToken || acceptingShare) return;
    setAcceptingShare(true);
    try {
      await client.player.claimMatchNoteShare.mutate({ token: shareToken });
      setNotice(
        "Private notes accepted. Only you and the player can see them.",
      );
      await refresh();
    } catch (error) {
      setNotice(errorMessage(error, "That private invite is not available."));
    } finally {
      setAcceptingShare(false);
    }
  };

  const revokeShare = async (shareId: string) => {
    if (!client) return;
    try {
      await client.player.revokeMatchNoteShare.mutate({ shareId });
      setNotice("Private-note access revoked.");
      await refresh();
    } catch (error) {
      setNotice(errorMessage(error, "That invite could not be revoked."));
    }
  };

  const postComment = async () => {
    if (!client || !match || !commentDraft.trim() || commenting) return;
    setCommenting(true);
    try {
      const comment = await client.player.createCommunityComment.mutate({
        subject: { type: "match", id: match.id },
        body: commentDraft.trim(),
        idempotencyKey: Crypto.randomUUID(),
      });
      setCommentDraft("");
      if (comment.status === "visible") {
        setComments((current) => [...current, comment]);
        setNotice("Posted to the match conversation.");
      } else {
        setNotice("Your comment is being reviewed before it appears publicly.");
      }
    } catch (error) {
      setNotice(errorMessage(error, "Your comment could not be posted."));
    } finally {
      setCommenting(false);
    }
  };

  const removeComment = async (commentId: string) => {
    if (!client) return;
    try {
      await client.player.deleteCommunityComment.mutate({ commentId });
      setComments((current) =>
        current.filter((comment) => comment.id !== commentId),
      );
      setNotice("Comment removed.");
    } catch (error) {
      setNotice(errorMessage(error, "That comment could not be removed."));
    }
  };

  if (!match) return null;
  const recordedWeather = weatherLine(match);
  const canWrite = Boolean(journal?.access.canWriteNotes);
  const canComment = Boolean(journal?.access.canComment);
  const canUseAi = Boolean(journal?.access.canUseAi);
  const title = match.eventName ?? "Beach volleyball match";
  const facts = [match.formatSummary, match.roundLabel, recordedWeather].filter(
    (fact): fact is string => Boolean(fact),
  );
  const activeShares =
    journal?.shares.filter((share) => share.status === "active") ?? [];

  return (
    <Modal
      animationType="slide"
      onRequestClose={onClose}
      presentationStyle="pageSheet"
      visible={visible}
    >
      <SafeAreaView
        edges={["top", "left", "right"]}
        style={[styles.safe, { backgroundColor: bandGround }]}
      >
        <ScrollView
          contentContainerStyle={{ paddingBottom: tokens.space["16"] }}
          keyboardShouldPersistTaps="handled"
          onLayout={(event) => setSheetWidth(event.nativeEvent.layout.width)}
          style={{ backgroundColor: colors.ground }}
          testID="match-details"
        >
          <BrandBand
            style={{
              paddingTop: tokens.space["3"],
              paddingHorizontal: inset,
              paddingBottom: tokens.space["5"],
              gap: tokens.space["4"],
            }}
            testID="match-details-band"
          >
            <SheetTopRow
              closeLabel="Close film and notes"
              onClose={onClose}
              title="Film and notes"
              tone="surface"
            />
            <Rise>
              <View style={{ gap: tokens.space["2"] }}>
                {/\d/.test(title) ? (
                  <Text accessibilityRole="header" variant="phone-heading">
                    {title}
                  </Text>
                ) : (
                  <Title size={26} style={{ color: colors["on-sf"] }}>
                    {title}
                  </Title>
                )}
                <Text
                  style={{ color: colors["on-sf-muted"] }}
                  variant="phone-meta"
                >
                  {`${matchDate(match.playedAt)} · ${match.venueName}`}
                </Text>
                <StatusChip
                  tone={match.status === "pending-verification" ? "warn" : "ok"}
                >
                  {verificationWord(match.status)}
                </StatusChip>
              </View>
            </Rise>
            <Rise delay={80}>
              <BandGlass style={{ gap: tokens.space["2"] }}>
                <Scoreboard match={match} />
                {facts.map((fact) => (
                  <Text
                    key={fact}
                    style={{ color: colors["on-sf-muted"] }}
                    variant="phone-meta"
                  >
                    {fact}
                  </Text>
                ))}
              </BandGlass>
            </Rise>
          </BrandBand>

          <View
            style={{
              paddingTop: tokens.space["5"],
              paddingHorizontal: inset,
              gap: tokens.space["6"],
            }}
          >
            {failure ? (
              <ErrorState
                compact
                onRetry={() => void refresh()}
                reference={failure.reference}
                text={failure.text}
              />
            ) : null}
            {notice ? (
              <View accessibilityLiveRegion="polite">
                <Notice tone="info">{notice}</Notice>
              </View>
            ) : null}
            <LoadingState label="Loading film and notes" loading={loading} />

            <View style={{ gap: tokens.space["3"] }}>
              <SectionTitle
                detail="Uploads, recordings, and livestream replays connected to this match."
                icon="film"
                title="Match film"
              />
              {videos.length ? (
                videos.map((video) => (
                  <MatchFilmCard
                    key={video.id}
                    onPress={() => setSelectedVideo(video)}
                    video={video}
                  />
                ))
              ) : (
                <Text tone="text-2">
                  No video has been connected to this match yet.
                </Text>
              )}
            </View>

            <View style={{ gap: tokens.space["3"] }}>
              <SectionTitle
                detail="Only you can see this. Invite one verified member when you choose."
                icon="key"
                title="Your match journal"
              />
              {shareToken && !journal?.sharedJournals.length ? (
                <GateCard
                  body="This invite binds to the first verified Duna member who accepts it. The player can revoke access at any time."
                  icon="eye"
                  title="A player shared private notes with you"
                >
                  <Button
                    busy={acceptingShare}
                    disabled={!client || acceptingShare}
                    kind={canWrite ? "quiet" : "primary"}
                    label={
                      acceptingShare ? "Accepting…" : "Accept private notes"
                    }
                    onPress={() => void acceptSharedNotes()}
                    testID="match-share-accept"
                  />
                </GateCard>
              ) : null}
              {journal?.access.participant ? (
                canWrite ? (
                  <JournalComposer
                    canUseAi={canUseAi}
                    draft={draft}
                    durationMillis={recorderState.durationMillis}
                    onDraft={setDraft}
                    onSave={() => void saveNote()}
                    onVoice={() =>
                      void (recorderState.isRecording
                        ? stopVoice()
                        : startVoice())
                    }
                    recording={recorderState.isRecording}
                    saving={saving}
                    transcribing={transcribing}
                  />
                ) : (
                  <GateCard
                    body="Build a private journal, record voice reflections, and let Duna AI organize self, teammate, and opponent feedback."
                    icon="member-card"
                    title="Player Premium"
                  >
                    <Button
                      kind="quiet"
                      label="See Duna Premium"
                      onPress={() => onPremium?.("journal")}
                      testID="match-premium"
                    />
                  </GateCard>
                )
              ) : (
                <Text tone="text-2">
                  Private journals are available to players listed in this
                  match.
                </Text>
              )}

              {journal?.notes.map((note) => (
                <JournalNote
                  key={note.id}
                  note={note}
                  onRetry={
                    canWrite && canUseAi
                      ? () => void retrySummary(note.id)
                      : undefined
                  }
                  retrying={retryingNoteId === note.id}
                />
              ))}
              {journal?.notes.length ? (
                <Button
                  busy={sharing}
                  disabled={!canWrite || sharing}
                  icon="eye"
                  kind="quiet"
                  label={
                    sharing
                      ? "Creating invite…"
                      : "Invite someone to these notes"
                  }
                  onPress={() => void shareNotes()}
                  testID="match-notes-share"
                />
              ) : null}
              {activeShares.map((share) => (
                <ShareRow
                  key={share.id}
                  onRevoke={() => void revokeShare(share.id)}
                  share={share}
                />
              ))}
              {journal?.sharedJournals.map((shared) => (
                <View key={shared.owner.id} style={{ gap: tokens.space["3"] }}>
                  <Text weight={600}>
                    {`${shared.owner.displayName} shared this journal with you`}
                  </Text>
                  {shared.notes.map((note) => (
                    <JournalNote key={note.id} note={note} />
                  ))}
                </View>
              ))}
            </View>

            <View style={{ gap: tokens.space["3"] }}>
              <SectionTitle
                detail="Public, match-specific conversation from verified Duna members."
                icon="thread"
                title="Match conversation"
              />
              {comments.length ? (
                comments.map((comment) => (
                  <CommentRow
                    comment={comment}
                    key={comment.id}
                    onRemove={() => void removeComment(comment.id)}
                  />
                ))
              ) : (
                <Text tone="text-2">
                  Start the conversation with a thoughtful match takeaway.
                </Text>
              )}
              {canComment ? (
                <CommentComposer
                  draft={commentDraft}
                  onDraft={setCommentDraft}
                  onPost={() => void postComment()}
                  posting={commenting}
                />
              ) : (
                <>
                  <Notice icon="key" tone="info">
                    {journal?.access.reason ??
                      "Verified Player Premium members can comment."}
                  </Notice>
                  {journal?.access.verified && !journal.access.paidPremium ? (
                    <Button
                      kind="quiet"
                      label="See Duna Premium"
                      onPress={() => onPremium?.("comments")}
                      testID="match-comments-premium"
                    />
                  ) : null}
                </>
              )}
            </View>
          </View>
        </ScrollView>
      </SafeAreaView>
      {selectedVideo && (client ?? publicClient) ? (
        <VideoPlayerModal
          client={(client ?? publicClient)!}
          onClose={() => setSelectedVideo(undefined)}
          video={selectedVideo}
        />
      ) : null}
    </Modal>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  center: { alignItems: "center", justifyContent: "center" },
  videoCard: {
    flexDirection: "row",
    alignItems: "center",
    overflow: "hidden",
    borderWidth: StyleSheet.hairlineWidth,
  },
  videoPoster: { height: 78, width: 118 },
  videoCopy: { flex: 1, minWidth: 0, gap: 4, paddingVertical: 8 },
});
