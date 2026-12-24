import { MEMBERSHIP_PLANS, type PersonSummary } from "@duna/core";
import type { DunaTheme } from "@duna/ui/tokens";
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as Crypto from "expo-crypto";
import { File } from "expo-file-system";
import * as Haptics from "expo-haptics";
import * as ImagePicker from "expo-image-picker";
import * as ScreenOrientation from "expo-screen-orientation";
import { VideoView, useVideoPlayer, type VideoSource } from "expo-video";
import * as WebBrowser from "expo-web-browser";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Animated,
  AppState,
  BackHandler,
  Image,
  KeyboardAvoidingView,
  Modal,
  PanResponder,
  Platform,
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
  Switch,
  useWindowDimensions,
  type LayoutChangeEvent,
  View,
} from "react-native";
import QRCode from "react-native-qrcode-svg";
import {
  SafeAreaView,
  useSafeAreaInsets,
} from "react-native-safe-area-context";
import VideoCapture, {
  DunaVideoCaptureView,
  type CaptureHealth,
  type CaptureGuidance,
  type CapturePoint,
  type DunaCourtCalibration,
  type PreparedVideo,
  type VideoFrameSample,
} from "./modules/duna-video-capture";
import type { CourtObservation } from "./modules/duna-capture";
import {
  calibrationFromRecording,
  courtDimensions,
  courtHeadline,
  courtSizeForLength,
  guidanceFromCourt,
  healthFromStatus,
  preparedFromRecording,
  type CourtGuidance,
  type RecordedCourtCalibration,
} from "./src/features/film/court-guidance";
import {
  onFilmMatchRequest,
  secondCameraLink,
  takeFilmMatchRequest,
} from "./src/features/film/camera-join";
import {
  cameraCodeExpiryLabel,
  cameraJoinNotice,
  createMatchCameraSession,
  parseStoredMatchCamera,
  startCameraCheckIn,
  type CameraCode,
} from "./src/features/film/match-camera";
import {
  Recorder,
  RecorderView,
  openRecorder,
  recordingsLeftOnDevice,
  subscribeToRecorder,
} from "./src/features/film/recorder";
import { dunaWebUrl, type DunaApiClient } from "./mobile-api";
import type { PlayerRuntime } from "./runtime";
import {
  MobilePlacePicker,
  type MobilePlaceSelection,
} from "./components/mobile-place-picker";
import { PlayerAvatar, PlayerTouchRow } from "./components/player-identity";
import {
  SatoshiText as Text,
  SatoshiTextInput as TextInput,
} from "./satoshi-text";
import {
  acknowledgeWatchVisionEvents,
  getPendingWatchVisionEvents,
  subscribeToWatchPreference,
  subscribeToWatchVisionEvents,
  syncVisionSessionToWatch,
  type WatchScoreSnapshot,
  type WatchVisionEvent,
} from "./watch-scoring";
import { hasOtherLiveScorer } from "./src/features/score/watch-overlay";
import {
  edgeVisibility,
  geometryFromGuidance,
  geometrySettings,
  interpolatePoint,
  isCapturePointVisible,
  moveAntennaAnchor,
  moveCourtCorner,
  anchorScreenPoint,
  draggedAnchorPoint,
  nearLineStep,
  shiftNearLine,
  moveNetTopAnchor,
  moveNetTopLine,
  toggleAntennas,
  visibleCornerCount,
  withFullCourtVisible,
  withNearLineOffscreen,
  type CourtCornerIndex,
  type CourtGeometry,
} from "./court-calibration";
import {
  canUseVideoTransport,
  defaultVideoNetworkPreferences,
  enqueueOfflineVideoDraft,
  loadOfflineVideoDrafts,
  loadVideoNetworkPreferences,
  removeOfflineVideoDraft,
  retainVideoForOfflineUpload,
  subscribeToVideoNetwork,
  uploadOfflineVideoRange,
  updateOfflineVideoDraft,
  type OfflineVideoDraft,
  type VideoNetworkPreferences,
} from "./video-offline";
import {
  cancelFileBackedUpload,
  enqueueFileBackedParts,
  getCompletedFileBackedParts,
  isBackgroundUploadAvailable,
} from "@duna/expo-background-upload";
import { isUploadRefusal } from "./video-upload-refusal";
import { PlayerPickerModal, type MobileSocialPalette } from "./player-social";
import { startDunaLiveActivity } from "./live-activities";
import {
  PLACEMENT_SHOT_LABELS,
  type PlacementShot,
  placementShares,
  placementSummary,
} from "@duna/core/shot-placement";
import { DunaIcon } from "./duna-icon";
import { FilmTagsPicker } from "./video-film-tags-picker";
import {
  filmTagsHasSomeone,
  filmTagsInput,
  suggestedFilmTitle,
  type FilmTagsDraft,
} from "./video-film-tags-draft";
import { DunaTextInput } from "./src/features/score/duna-text";
import {
  EmptyState,
  ErrorState,
  Glass,
  Icon,
  LoadingState,
  Numerals,
  Rise,
  StatusChip,
  Surface,
  Text as TideText,
  ThemeOverride,
  Title,
  nativeTokens,
  useHaptics,
  useTheme,
  withAlpha,
  type GlyphName,
  type NativeColors,
  type NativeTokens,
} from "@duna/ui/native";
import type { ProvisionalParticipant } from "./score-upload";
import {
  acknowledgeLegacyVisionConsentRevocation,
  createVisionLearningConsentReceipt,
  legacyVisionConsentRevocationLocator,
  normalizeVisionLearningConsent,
  resetVisionLearningConsent,
  type VisionLearningConsentReceipt,
} from "./video-learning-consent";

type VideoStudioData = Awaited<
  ReturnType<DunaApiClient["player"]["videoStudio"]["query"]>
>;
export type VideoSummary = VideoStudioData["videos"][number];
type VideoAssociation = Awaited<
  ReturnType<DunaApiClient["player"]["videoAssociations"]["query"]>
>[number];
type VideoMetric = Awaited<
  ReturnType<DunaApiClient["player"]["videoMetrics"]["query"]>
>[number];
type LiveVideoSession = Awaited<
  ReturnType<DunaApiClient["player"]["createLiveVideo"]["mutate"]>
>;
type VideoPlayback = Awaited<
  ReturnType<DunaApiClient["public"]["videoPlayback"]["query"]>
>;
type VideoAnalysisReport = Awaited<
  ReturnType<DunaApiClient["player"]["videoAnalysisReport"]["query"]>
>;
type VideoPerformanceReview = Awaited<
  ReturnType<
    DunaApiClient["player"]["requestOwnerVideoPerformanceReview"]["mutate"]
  >
>;
type VisionSessionAccess = Awaited<
  ReturnType<DunaApiClient["player"]["createVisionSession"]["mutate"]>
>;
type VisionSession = VisionSessionAccess["session"];
type VisionSettings = VisionSession["settings"];
type VisionScore = NonNullable<VideoPlayback["liveScore"]>;
type VisionTimelineEvent = NonNullable<
  NonNullable<VideoPlayback["vision"]>["events"]
>[number];
type MatchScoringState = Awaited<
  ReturnType<DunaApiClient["player"]["matchScoringState"]["query"]>
>;
type MatchScoreEvent = Parameters<
  DunaApiClient["player"]["appendMatchEvents"]["mutate"]
>[0]["events"][number]["event"];

type VideoCategory = "practice" | "event" | "match" | "social";
type RecordingVisibility = "public" | "private";
type LiveVisibility = "public" | "link-only";
type CaptureOrientation = "landscape" | "portrait";

type VenueSelection = MobilePlaceSelection;

interface CaptureForm {
  readonly title: string;
  readonly category: VideoCategory;
  readonly association?: VideoAssociation;
  /** Who is playing, for a match that is not on Duna. */
  readonly filmTags?: FilmTagsDraft;
  readonly venue?: VenueSelection;
  readonly hasAudio: boolean;
  readonly liveVisibility: LiveVisibility;
  readonly recordingVisibility: RecordingVisibility;
  readonly simulcastToDunaYoutube: boolean;
  readonly youtubeConnectionIds: readonly string[];
  readonly publishedToProfile: boolean;
  readonly courtWidthMeters: number;
  readonly courtLengthMeters: number;
  readonly netHeightMeters: number;
  readonly orientation: CaptureOrientation;
  readonly contributeCalibration: boolean;
}

interface OfflineUploadPayload {
  readonly form: CaptureForm;
  /** Proves that a current, default-off UI recorded an affirmative choice. */
  readonly visionLearningConsentReceipt?: VisionLearningConsentReceipt;
  /** Written with the local draft before begin, so a lost response is safe. */
  readonly beginIdempotencyKey: string;
  /** Completion can also be retried after a database/network acknowledgement loss. */
  readonly completeIdempotencyKey: string;
  readonly cancelIdempotencyKey: string;
  readonly visionSessionId?: string;
  readonly calibration?: DunaCourtCalibration;
  readonly importedVision?: ImportedVisionPayload;
  /** Stable server-side multipart identity. Native completion is reconciled
   * against this session on foreground rather than trusting local progress. */
  readonly upload?: {
    readonly videoId: string;
    readonly uploadId: string;
  };
  /** The video reserved when this phone joined the match as a camera. */
  readonly reservedVideoId?: string;
}

interface ImportedVisionPayload {
  readonly courtFrame?: VideoFrameSample;
  readonly playerFrameAtSeconds?: number;
  readonly playerIds: readonly string[];
  readonly geometry?: CourtGeometry;
}

interface ImportedVisionSetup {
  readonly frames: readonly VideoFrameSample[];
  readonly courtFrameId?: string;
  readonly playerFrameId?: string;
  readonly players: readonly PersonSummary[];
  readonly geometry?: CourtGeometry;
}

export interface VideoTransferStatus {
  readonly id: string;
  readonly stage:
    | "importing"
    | "waiting"
    | "uploading"
    | "processing"
    | "complete"
    | "failed";
  readonly title: string;
  readonly detail: string;
  readonly progress?: number;
}

function offlineUploadPayload(
  value: Record<string, unknown>,
): OfflineUploadPayload | undefined {
  const candidate = value as Partial<OfflineUploadPayload>;
  if (
    !candidate.form ||
    typeof candidate.form.title !== "string" ||
    !candidate.form.category
  ) {
    return undefined;
  }
  return {
    ...candidate,
    form: {
      ...candidate.form,
      contributeCalibration: normalizeVisionLearningConsent({
        requested: candidate.form.contributeCalibration,
        receipt: candidate.visionLearningConsentReceipt,
      }),
    },
  } as OfflineUploadPayload;
}

const initialCaptureForm: CaptureForm = {
  title: "",
  category: "match",
  hasAudio: true,
  liveVisibility: "public",
  recordingVisibility: "private",
  simulcastToDunaYoutube: false,
  youtubeConnectionIds: [],
  publishedToProfile: false,
  courtWidthMeters: 8,
  courtLengthMeters: 16,
  netHeightMeters: 2.43,
  orientation: "landscape",
  // This decision belongs to this recording only and always starts off. It is
  // intentionally not included in saved capture defaults, so consent cannot
  // silently carry into a future recording or library upload.
  contributeCalibration: false,
};

interface StoredCaptureDefaults {
  readonly category?: VideoCategory;
  readonly venue?: VenueSelection;
  readonly hasAudio?: boolean;
  readonly liveVisibility?: LiveVisibility;
  readonly recordingVisibility?: RecordingVisibility;
  readonly publishedToProfile?: boolean;
  readonly courtWidthMeters?: number;
  readonly courtLengthMeters?: number;
  readonly netHeightMeters?: number;
  readonly orientation?: CaptureOrientation;
}

const captureDefaultsKey = "duna.video.capture-defaults.v2";
const videoMatchDeviceKey = "duna.video.match-device.v1";
const matchCameraKey = "duna.video.match-camera.v1";

function captureFormFromDefaults(
  stored: StoredCaptureDefaults | undefined,
  overrides: Partial<CaptureForm> = {},
): CaptureForm {
  const category = overrides.category ?? stored?.category ?? "match";
  const recordingVisibility =
    category === "practice"
      ? "private"
      : (overrides.recordingVisibility ??
        stored?.recordingVisibility ??
        "private");
  return resetVisionLearningConsent({
    ...initialCaptureForm,
    ...stored,
    ...overrides,
    category,
    recordingVisibility,
    publishedToProfile:
      recordingVisibility === "public" &&
      Boolean(overrides.publishedToProfile ?? stored?.publishedToProfile),
  });
}

function storedDefaults(form: CaptureForm): StoredCaptureDefaults {
  return {
    category: form.category,
    venue: form.venue,
    hasAudio: form.hasAudio,
    liveVisibility: form.liveVisibility,
    recordingVisibility: form.recordingVisibility,
    publishedToProfile: form.publishedToProfile,
    courtWidthMeters: form.courtWidthMeters,
    courtLengthMeters: form.courtLengthMeters,
    netHeightMeters: form.netHeightMeters,
    orientation: form.orientation,
  };
}

// Brand grounds: Night Court, Salt and Dune. Solar is for live states only.
/** Room around the drawn court for balls that landed out. */
const LANDING_MARGIN_METERS = 1.5;
/** One colour a shot, matching the shot placement map on the web. */
const LANDING_COLORS: Readonly<Record<PlacementShot, string>> = {
  attack: "#e2934d",
  serve: "#8fb4ea",
  block: "#6fcf97",
  "free-ball": "#f2c46b",
  other: "#5f88b3",
  unlabelled: "#bacde0",
};

const palette = {
  canvas: "#f4f2ec",
  depth: "#ffffff",
  ink: "#1b1b19",
  muted: "#766f61",
  navy: "#0e1a22",
  aqua: "#3d6672",
  aquaSoft: "#dfe5e4",
  sand: "#d9c3a0",
  hardwood: "#b5814f",
  live: "#f2542d",
  positive: "#2f6b3a",
  warning: "#8a6a2f",
  danger: "#9a4a2e",
  line: "#dedbd3",
};

const importedPlayerPalette: MobileSocialPalette = {
  canvas: palette.canvas,
  ink: palette.ink,
  depth: palette.depth,
  navy: palette.navy,
  navyLift: "#31484f",
  bone: palette.ink,
  muted: palette.muted,
  aqua: palette.aqua,
  aquaDeep: "#274f5b",
  sand: palette.sand,
  flare: palette.hardwood,
  positive: palette.positive,
  warning: palette.warning,
  danger: palette.danger,
  onAccent: "#ffffff",
  white: "#ffffff",
  overlayRgb: "27,27,25",
  accentRgb: "61,102,114",
  warningRgb: "138,106,47",
  positiveRgb: "47,107,58",
  dangerRgb: "154,74,46",
  flareRgb: "181,129,79",
  inkRgb: "27,27,25",
  depthRgb: "255,255,255",
  navyRgb: "34,52,59",
  boneRgb: "27,27,25",
  whiteRgb: "255,255,255",
};

function formatDuration(seconds: number): string {
  const hours = Math.floor(seconds / 3_600);
  const minutes = Math.floor((seconds % 3_600) / 60);
  return hours > 0 ? `${hours}h ${minutes}m` : `${minutes}m`;
}

function formatClock(seconds: number): string {
  const whole = Math.max(0, Math.floor(seconds));
  const hours = Math.floor(whole / 3_600);
  const minutes = Math.floor((whole % 3_600) / 60);
  const remainder = whole % 60;
  return hours > 0
    ? `${hours}:${String(minutes).padStart(2, "0")}:${String(remainder).padStart(2, "0")}`
    : `${minutes}:${String(remainder).padStart(2, "0")}`;
}

function formatBytes(bytes: number): string {
  if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(1)} GB`;
  return `${Math.max(1, Math.round(bytes / 1024 ** 2))} MB`;
}

function displayError(error: unknown): string {
  const payload =
    typeof error === "object" && error !== null
      ? (error as { readonly code?: unknown; readonly message?: unknown })
      : undefined;
  const code = typeof payload?.code === "string" ? payload.code : "";
  const rawMessage =
    error instanceof Error
      ? error.message
      : typeof payload?.message === "string"
        ? payload.message
        : "";
  const message = rawMessage.trim();
  if (
    code === "ERR_DUNA_VIDEO_PICKER" ||
    code === "ERR_DUNA_VIDEO_EXPORT" ||
    message.includes("ERR_DUNA_VIDEO_PICKER") ||
    message.includes("ERR_DUNA_VIDEO_EXPORT")
  ) {
    return "That video could not be read from Photos. Download it to this iPhone if it is stored in iCloud, then choose it again.";
  }
  if (!message) return "Duna could not complete that video request.";
  if (
    message.includes("new_asset_settings.passthrough") ||
    /^\d{3}\s*\{/.test(message)
  ) {
    return "Duna could not open the video provider. Please try again in a moment.";
  }
  return message.length > 280
    ? "Duna could not complete that video request. Please try again."
    : message;
}

function frameForId(
  setup: ImportedVisionSetup | undefined,
  frameId: string | undefined,
): VideoFrameSample | undefined {
  if (!setup || !frameId) return undefined;
  return setup.frames.find((frame) => frame.id === frameId);
}

function importedVisionPayload(
  setup: ImportedVisionSetup | undefined,
): ImportedVisionPayload | undefined {
  if (!setup) return undefined;
  const courtFrame = frameForId(setup, setup.courtFrameId);
  const playerFrame = frameForId(setup, setup.playerFrameId);
  return {
    courtFrame,
    playerFrameAtSeconds: playerFrame?.timestampSeconds,
    playerIds: setup.players.map((player) => player.id),
    geometry: setup.geometry,
  };
}

function importedVisionSettings(
  form: CaptureForm,
  imported: ImportedVisionPayload | undefined,
): VisionSettings {
  return {
    captureMode: "upload",
    courtWidthMeters: form.courtWidthMeters,
    courtLengthMeters: form.courtLengthMeters,
    netHeightMeters: form.netHeightMeters,
    cameraHeightMeters: 2.1,
    overlayScoreboard: true,
    teamA: "Side A",
    teamB: "Side B",
    ...(imported?.geometry ? geometrySettings(imported.geometry) : {}),
  };
}

/**
 * Why "Public" may not stick on a video linked to a match or an event: the
 * server keeps it private unless the person has standing there.
 */
const linkedPublicHint =
  "On a match or event, public video is for its players, their guardians, the club and Premium members. Anyone else's video stays private.";

function idempotencyKey(): string {
  return Crypto.randomUUID();
}

function associationInput(association: VideoAssociation | undefined): {
  readonly eventId?: string;
  readonly matchId?: string;
} {
  if (association?.type === "match") {
    return { eventId: association.eventId, matchId: association.id };
  }
  return association?.type === "event" ? { eventId: association.id } : {};
}

function teamLabels(form: CaptureForm): {
  readonly teamA: string;
  readonly teamB: string;
} {
  if (form.association?.type !== "match") {
    return { teamA: "Side A", teamB: "Side B" };
  }
  const separators = /\s+(?:vs\.?|v\.?|—|–|-)\s+/i;
  const [left, right] = form.association.title.split(separators);
  return {
    teamA: left?.trim() || "Side A",
    teamB: right?.trim() || "Side B",
  };
}

function matchLabelTeams(label: string | undefined): {
  readonly teamA: string;
  readonly teamB: string;
} {
  if (!label) return { teamA: "Side A", teamB: "Side B" };
  const [left, right] = label.split(/\s+(?:vs\.?|v\.?|—|–|-)\s+/i);
  return {
    teamA: left?.trim() || "Side A",
    teamB: right?.trim() || "Side B",
  };
}

function scoreAtTime(
  playback: VideoPlayback | undefined,
  seconds: number,
): VisionScore | undefined {
  if (playback?.video.status === "live" && playback.liveScore) {
    return playback.liveScore;
  }

  const events = playback?.vision?.events ?? [];
  let score: VisionScore | undefined;
  for (const event of events) {
    if (event.elapsedMs > seconds * 1_000) break;
    if (event.score) score = event.score;
  }
  return score;
}

function heartRateAtTime(
  playback: VideoPlayback | undefined,
  playbackSeconds: number,
): number | undefined {
  const points = playback?.healthOverlay?.points;
  if (!points?.length) return undefined;
  const elapsedMs = Math.max(0, playbackSeconds * 1_000);
  let low = 0;
  let high = points.length - 1;
  let selected = points[0];
  while (low <= high) {
    const middle = Math.floor((low + high) / 2);
    const point = points[middle]!;
    if (point.elapsedMs <= elapsedMs) {
      selected = point;
      low = middle + 1;
    } else {
      high = middle - 1;
    }
  }
  return selected?.beatsPerMinute;
}

function compactScore(
  score: MatchScoringState["score"] | WatchScoreSnapshot,
): VisionScore {
  return {
    setIndex: score.setIndex,
    sets: score.sets.map((set) => ({ a: set.a, b: set.b })),
    serving: score.serving,
    status: score.status,
  };
}

function VisionScoreboard({
  compact = false,
  landscape = false,
  score,
  teamA,
  teamB,
}: {
  readonly compact?: boolean;
  readonly landscape?: boolean;
  readonly score: VisionScore;
  readonly teamA: string;
  readonly teamB: string;
}) {
  const current = score.sets[
    Math.min(score.setIndex, score.sets.length - 1)
  ] ?? {
    a: 0,
    b: 0,
  };
  const setsWon = score.sets.reduce(
    (total, set, index) => {
      if (index >= score.setIndex && score.status !== "complete") return total;
      if (set.a > set.b) total.a += 1;
      if (set.b > set.a) total.b += 1;
      return total;
    },
    { a: 0, b: 0 },
  );
  return (
    <View
      style={[
        styles.visionScoreboard,
        compact && styles.visionScoreboardCompact,
        landscape && styles.visionScoreboardLandscape,
      ]}
    >
      <View style={styles.visionScoreHeader}>
        <Text style={styles.visionScoreBrand}>DUNA</Text>
        <Text style={styles.visionScoreSet}>SET {score.setIndex + 1}</Text>
      </View>
      {[
        { key: "A", label: teamA, point: current.a, sets: setsWon.a },
        { key: "B", label: teamB, point: current.b, sets: setsWon.b },
      ].map((team) => (
        <View key={team.key} style={styles.visionScoreRow}>
          <View
            style={[
              styles.visionServeDot,
              score.serving !== team.key && styles.visionServeDotOff,
            ]}
          />
          <Text numberOfLines={1} style={styles.visionTeamName}>
            {team.label}
          </Text>
          <Text style={styles.visionSetCount}>{team.sets}</Text>
          <Text style={styles.visionPointCount}>{team.point}</Text>
        </View>
      ))}
    </View>
  );
}

function ChoiceRow<Value extends string>({
  body,
  label,
  onChange,
  options,
  value,
}: {
  readonly label: string;
  readonly body?: string;
  readonly value: Value;
  readonly onChange: (value: Value) => void;
  readonly options: readonly {
    readonly label: string;
    readonly value: Value;
    readonly body?: string;
    readonly recommended?: boolean;
  }[];
}) {
  return (
    <View style={styles.field}>
      <Text style={styles.fieldLabel}>{label}</Text>
      {!!body && <Text style={styles.fieldDescription}>{body}</Text>}
      <View style={styles.choiceRow}>
        {options.map((option) => (
          <Pressable
            key={option.value}
            onPress={() => onChange(option.value)}
            style={[
              styles.choice,
              value === option.value && styles.choiceActive,
            ]}
          >
            <Text
              style={[
                styles.choiceText,
                value === option.value && styles.choiceTextActive,
              ]}
            >
              {option.label}
            </Text>
            {!!option.body && (
              <Text
                style={[
                  styles.choiceBody,
                  value === option.value && styles.choiceBodyActive,
                ]}
              >
                {option.body}
              </Text>
            )}
            {option.recommended && (
              <Text style={styles.recommendedLabel}>RECOMMENDED</Text>
            )}
          </Pressable>
        ))}
      </View>
    </View>
  );
}

function ToggleRow({
  body,
  label,
  onChange,
  value,
}: {
  readonly label: string;
  readonly body: string;
  readonly value: boolean;
  readonly onChange: (value: boolean) => void;
}) {
  return (
    <View style={styles.toggleRow}>
      <View style={styles.flex}>
        <Text style={styles.toggleTitle}>{label}</Text>
        <Text style={styles.toggleBody}>{body}</Text>
      </View>
      <Switch
        onValueChange={onChange}
        thumbColor="#ffffff"
        trackColor={{ false: "#d0d5dd", true: palette.aqua }}
        value={value}
      />
    </View>
  );
}

type CaptureSetupSheet = "audio" | "court" | "more" | "orientation" | "privacy";

type RecordingSetupStyles = ReturnType<typeof createRecordingSetupStyles>;

function CaptureSettingTile({
  icon,
  label,
  onPress,
  styles: setupStyles,
  value,
}: {
  readonly icon: GlyphName;
  readonly label: string;
  readonly onPress: () => void;
  readonly styles: RecordingSetupStyles;
  readonly value: string;
}) {
  const haptics = useHaptics();
  return (
    <Pressable
      accessibilityHint={`Opens ${label.toLowerCase()} choices`}
      accessibilityLabel={`${label}, ${value}`}
      accessibilityRole="button"
      onPress={() => {
        haptics.selection();
        onPress();
      }}
      style={({ pressed }) => [
        setupStyles.settingTile,
        pressed && setupStyles.pressed,
      ]}
    >
      <View style={setupStyles.settingTileHeader}>
        <View style={setupStyles.settingIcon}>
          <Icon name={icon} size="control" />
        </View>
        <Icon name="chevron-right" size="inline" tone="text-3" />
      </View>
      <View style={setupStyles.settingCopy}>
        <TideText tone="text-2" variant="phone-meta">
          {label}
        </TideText>
        <TideText numberOfLines={1} variant="phone-body" weight={600}>
          {value}
        </TideText>
      </View>
    </Pressable>
  );
}

function RecordingChoiceSheet({
  description,
  onClose,
  onSelect,
  options,
  styles: setupStyles,
  title,
  value,
  visible,
}: {
  readonly description: string;
  readonly onClose: () => void;
  readonly onSelect: (value: string) => void;
  readonly options: readonly {
    readonly detail: string;
    readonly icon: GlyphName;
    readonly label: string;
    readonly value: string;
  }[];
  readonly styles: RecordingSetupStyles;
  readonly title: string;
  readonly value: string;
  readonly visible: boolean;
}) {
  const haptics = useHaptics();
  const { colors } = useTheme();
  return (
    <Modal
      animationType="slide"
      onRequestClose={onClose}
      presentationStyle="overFullScreen"
      statusBarTranslucent
      transparent
      visible={visible}
    >
      <Pressable
        accessibilityLabel="Close options"
        onPress={onClose}
        style={setupStyles.sheetBackdrop}
      >
        <Pressable
          accessibilityViewIsModal
          onPress={(event) => event.stopPropagation()}
          style={setupStyles.sheet}
        >
          <View style={setupStyles.sheetHandle} />
          <View style={setupStyles.sheetHeader}>
            <View style={setupStyles.flex}>
              <TideText accessibilityRole="header" variant="phone-heading">
                {title}
              </TideText>
              <TideText tone="text-2" variant="phone-meta">
                {description}
              </TideText>
            </View>
            <Pressable
              accessibilityLabel="Close options"
              accessibilityRole="button"
              hitSlop={10}
              onPress={() => {
                haptics.selection();
                onClose();
              }}
              style={setupStyles.sheetClose}
            >
              <Icon name="close" size="control" />
            </Pressable>
          </View>
          <View style={setupStyles.sheetOptionList}>
            {options.map((option) => {
              const selected = option.value === value;
              return (
                <Pressable
                  accessibilityLabel={`${option.label}. ${option.detail}`}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: selected }}
                  key={option.value}
                  onPress={() => {
                    haptics.selection();
                    onSelect(option.value);
                    onClose();
                  }}
                  style={({ pressed }) => [
                    setupStyles.sheetOption,
                    selected && setupStyles.sheetOptionSelected,
                    pressed && setupStyles.pressed,
                  ]}
                >
                  <View style={setupStyles.sheetOptionIcon}>
                    <Icon name={option.icon} size="control" />
                  </View>
                  <View style={setupStyles.flex}>
                    <TideText variant="phone-body" weight={600}>
                      {option.label}
                    </TideText>
                    <TideText tone="text-2" variant="phone-meta">
                      {option.detail}
                    </TideText>
                  </View>
                  <View
                    style={[
                      setupStyles.radio,
                      selected && setupStyles.radioSelected,
                    ]}
                  >
                    {selected && (
                      <Icon
                        color={colors["on-action"]}
                        name="check"
                        size="chip"
                      />
                    )}
                  </View>
                </Pressable>
              );
            })}
          </View>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

function CaptureSetupForm({
  broadcast,
  client,
  form,
  mode,
  notice,
  onCancel,
  onChange,
  onContinue,
  onCreateMatch,
  onYoutubeConnectionsChanged,
}: {
  readonly broadcast?: VideoStudioData["broadcast"];
  readonly client?: DunaApiClient;
  readonly form: CaptureForm;
  readonly mode: "live" | "record";
  /** What happened when this phone joined a match as a camera. */
  readonly notice?: string;
  readonly onCancel: () => void;
  readonly onChange: (form: CaptureForm) => void;
  readonly onContinue: () => void;
  readonly onCreateMatch?: () => void;
  readonly onYoutubeConnectionsChanged?: () => Promise<void>;
  readonly theme: DunaTheme;
}) {
  const insets = useSafeAreaInsets();
  const [sheet, setSheet] = useState<CaptureSetupSheet>();
  const [linkingYoutube, setLinkingYoutube] = useState(false);
  const [disconnectingYoutubeId, setDisconnectingYoutubeId] =
    useState<string>();
  const [youtubeNotice, setYoutubeNotice] = useState<string>();
  const { colors, tokens } = useTheme();
  const haptics = useHaptics();
  const setupStyles = useMemo(
    () => createRecordingSetupStyles(colors, tokens),
    [colors, tokens],
  );
  const associationRequired =
    form.category === "event" || form.category === "match";
  const valid =
    form.title.trim().length >= 2 &&
    (!associationRequired ||
      Boolean(form.association) ||
      (mode === "record" &&
        form.category === "match" &&
        filmTagsHasSomeone(form.filmTags)));
  const courtValue =
    courtSizeForLength(form.courtLengthMeters) === "full"
      ? "Full · 18×9m"
      : "Short · 16×8m";
  const netValue =
    form.netHeightMeters === 2.43
      ? "Men · 2.43m"
      : form.netHeightMeters === 2.24
        ? "Women · 2.24m"
        : "Juniors · 2.12m";

  const connectYoutube = async (scope: "personal" | "organization") => {
    if (!client || linkingYoutube) return;
    setLinkingYoutube(true);
    setYoutubeNotice(undefined);
    try {
      const connection =
        await client.player.beginYoutubeChannelConnection.mutate({
          scope,
          returnUrl: "duna://video",
        });
      const result = await WebBrowser.openAuthSessionAsync(
        connection.authorizationUrl,
        "duna://video",
      );
      if (result.type === "success") {
        const callback = new URL(result.url);
        if (callback.searchParams.get("youtube") === "connected") {
          setYoutubeNotice(
            callback.searchParams.get("channel")
              ? `${callback.searchParams.get("channel")} is connected.`
              : "YouTube channel connected.",
          );
          await onYoutubeConnectionsChanged?.();
        } else {
          setYoutubeNotice(
            callback.searchParams.get("reason") ||
              "YouTube did not finish connecting.",
          );
        }
      } else if (result.type !== "cancel") {
        setYoutubeNotice("YouTube did not finish connecting.");
      }
    } catch (error) {
      setYoutubeNotice(displayError(error));
    } finally {
      setLinkingYoutube(false);
    }
  };

  const disconnectYoutube = (
    connection: VideoStudioData["broadcast"]["youtube"]["connections"][number],
  ) => {
    if (!client || disconnectingYoutubeId) return;
    Alert.alert(
      `Disconnect ${connection.channelTitle}?`,
      "Duna will revoke its YouTube access. Existing YouTube videos are not deleted.",
      [
        { text: "Keep connected", style: "cancel" },
        {
          text: "Disconnect",
          style: "destructive",
          onPress: () => {
            setDisconnectingYoutubeId(connection.id);
            setYoutubeNotice(undefined);
            void client.player.disconnectYoutubeChannel
              .mutate({
                connectionId: connection.id,
                idempotencyKey: idempotencyKey(),
              })
              .then(async () => {
                onChange({
                  ...form,
                  youtubeConnectionIds: form.youtubeConnectionIds.filter(
                    (id) => id !== connection.id,
                  ),
                });
                setYoutubeNotice(`${connection.channelTitle} is disconnected.`);
                await onYoutubeConnectionsChanged?.();
              })
              .catch((error: unknown) => {
                setYoutubeNotice(displayError(error));
              })
              .finally(() => setDisconnectingYoutubeId(undefined));
          },
        },
      ],
    );
  };

  const applyAssociation = (association: VideoAssociation | undefined) => {
    if (!association) {
      onChange({ ...form, association: undefined });
      return;
    }
    onChange({
      ...form,
      association,
      title:
        !form.title.trim() || form.title === "Match recording"
          ? association.title
          : form.title,
      venue: association.venue ?? form.venue,
      courtWidthMeters:
        association.captureDefaults?.courtWidthMeters ?? form.courtWidthMeters,
      courtLengthMeters:
        association.captureDefaults?.courtLengthMeters ??
        form.courtLengthMeters,
      netHeightMeters:
        association.captureDefaults?.netHeightMeters ?? form.netHeightMeters,
      orientation: association.captureDefaults?.orientation ?? form.orientation,
    });
  };

  const changeCategory = (category: VideoCategory) => {
    onChange({
      ...form,
      category,
      association: undefined,
      recordingVisibility:
        category === "practice" ? "private" : form.recordingVisibility,
      publishedToProfile:
        category === "practice" ? false : form.publishedToProfile,
    });
  };

  const choiceSheet = (() => {
    switch (sheet) {
      case "orientation":
        return {
          description:
            "Landscape captures the full court. Duna opens the camera in the selected orientation.",
          onSelect: (value: string) =>
            onChange({ ...form, orientation: value as CaptureOrientation }),
          options: [
            {
              detail: "Best for a full court and Duna Vision",
              icon: "layout" as const,
              label: "Landscape",
              value: "landscape",
            },
            {
              detail: "Best for vertical and social viewing",
              icon: "film" as const,
              label: "Portrait",
              value: "portrait",
            },
          ],
          title: "Orientation",
          value: form.orientation,
        };
      case "court":
        return {
          description:
            "Duna works this out from the net or a LiDAR height reading when it can. Your choice is used when it cannot.",
          onSelect: (value: string) =>
            onChange({
              ...form,
              ...courtDimensions(value === "full" ? "full" : "short"),
            }),
          options: [
            {
              detail: "The usual court on sand",
              icon: "court" as const,
              label: "Short · 16×8m",
              value: "short",
            },
            {
              detail: "Indoor size, sometimes marked out on sand",
              icon: "court" as const,
              label: "Full · 18×9m",
              value: "full",
            },
          ],
          title: "Court",
          value: courtSizeForLength(form.courtLengthMeters),
        };
      case "privacy":
        return {
          description:
            form.category === "practice"
              ? "Practice recordings begin private. You can publish them later from your library."
              : "You can change this later from your video library.",
          onSelect: (value: string) =>
            onChange({
              ...form,
              recordingVisibility: value as RecordingVisibility,
              publishedToProfile: value === "public" && form.publishedToProfile,
            }),
          options:
            form.category === "practice"
              ? [
                  {
                    detail: "Only you can find it",
                    icon: "key" as const,
                    label: "Private",
                    value: "private",
                  },
                ]
              : [
                  {
                    detail: "Only you can find it",
                    icon: "key" as const,
                    label: "Private",
                    value: "private",
                  },
                  {
                    detail: "Eligible for Duna pages",
                    icon: "eye" as const,
                    label: "Public",
                    value: "public",
                  },
                ],
          title: "Recording privacy",
          value: form.recordingVisibility,
        };
      case "audio":
        return {
          description:
            "Audio can help with review and match context. Turn it off for a silent recording.",
          onSelect: (value: string) =>
            onChange({ ...form, hasAudio: value === "on" }),
          options: [
            {
              detail: "Record court sound",
              icon: "microphone" as const,
              label: "Audio on",
              value: "on",
            },
            {
              detail: "Record video only",
              icon: "microphone" as const,
              label: "Audio off",
              value: "off",
            },
          ],
          title: "Audio",
          value: form.hasAudio ? "on" : "off",
        };
      default:
        return undefined;
    }
  })();

  const switchColors = {
    thumbColor: colors.surface,
    trackColor: { false: colors["line-strong"], true: colors.action },
  } as const;

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === "ios" ? "padding" : undefined}
      style={setupStyles.safe}
    >
      <SafeAreaView
        edges={["bottom", "left", "right"]}
        style={setupStyles.safe}
      >
        <View
          style={[
            setupStyles.header,
            {
              minHeight: 56 + insets.top,
              paddingTop: insets.top,
            },
          ]}
        >
          <Pressable
            accessibilityLabel="Cancel setup"
            accessibilityRole="button"
            hitSlop={10}
            onPress={() => {
              haptics.selection();
              onCancel();
            }}
            style={setupStyles.headerAction}
          >
            <TideText variant="phone-body" weight={600}>
              Cancel
            </TideText>
          </Pressable>
          <TideText
            style={setupStyles.headerTitle}
            variant="phone-body"
            weight={600}
          >
            {mode === "live" ? "Go live" : "Record"}
          </TideText>
          <Pressable
            accessibilityLabel="Open recording details"
            accessibilityRole="button"
            onPress={() => {
              haptics.selection();
              setSheet("more");
            }}
            style={setupStyles.headerIconButton}
          >
            <Icon name="more" size="control" />
          </Pressable>
        </View>

        <ScrollView
          contentContainerStyle={[setupStyles.content, { paddingBottom: 160 }]}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          <Rise>
            <Surface
              radius="card"
              style={setupStyles.intro}
              variant="first-light"
            >
              <Title>
                {mode === "live"
                  ? "Set up your live stream"
                  : "Set up your recording"}
              </Title>
              <TideText tone="text-2" variant="phone-body">
                Pick the game and check the camera essentials. Next, Duna helps
                you line up the court.
              </TideText>
              {!!notice && (
                <TideText
                  accessibilityLiveRegion="polite"
                  variant="phone-body"
                  weight={600}
                >
                  {notice}
                </TideText>
              )}
            </Surface>
          </Rise>

          <View style={setupStyles.section}>
            <TideText accessibilityRole="header" variant="phone-heading">
              What are you filming?
            </TideText>
            <View
              accessibilityRole="radiogroup"
              style={setupStyles.segmentedControl}
            >
              {(["practice", "event", "match", "social"] as const).map(
                (category) => {
                  const selected = form.category === category;
                  const label = category[0]!.toUpperCase() + category.slice(1);
                  return (
                    <Pressable
                      accessibilityLabel={label}
                      accessibilityRole="radio"
                      accessibilityState={{ checked: selected }}
                      key={category}
                      onPress={() => {
                        haptics.selection();
                        changeCategory(category);
                      }}
                      style={[
                        setupStyles.segment,
                        selected && setupStyles.segmentSelected,
                      ]}
                    >
                      <TideText
                        maxFontSizeMultiplier={1.6}
                        tone={selected ? "text" : "text-2"}
                        variant="phone-meta"
                        weight={selected ? 600 : 500}
                      >
                        {label}
                      </TideText>
                    </Pressable>
                  );
                },
              )}
            </View>
          </View>

          <AssociationPicker
            category={form.category}
            client={client}
            onCreateMatch={onCreateMatch}
            onChange={applyAssociation}
            value={form.association}
          />

          {mode === "record" &&
            form.category === "match" &&
            !form.association && (
              <FilmTagsPicker
                onChange={(filmTags) => {
                  const before = form.filmTags
                    ? suggestedFilmTitle(form.filmTags)
                    : undefined;
                  const untouched =
                    !form.title.trim() || form.title.trim() === before;
                  onChange({
                    ...form,
                    filmTags,
                    title: untouched
                      ? (suggestedFilmTitle(filmTags) ?? "")
                      : form.title,
                  });
                }}
                pickerPalette={importedPlayerPalette}
                value={form.filmTags}
              />
            )}

          <View style={setupStyles.section}>
            <TideText accessibilityRole="header" variant="phone-heading">
              Name
            </TideText>
            <DunaTextInput
              accessibilityLabel="Recording name"
              autoCapitalize="sentences"
              maxLength={180}
              onChangeText={(title) => onChange({ ...form, title })}
              placeholder={
                associationRequired
                  ? "Choose a game or add a name"
                  : "Morning practice · Court 2"
              }
              style={setupStyles.nameInput}
              value={form.title}
            />
          </View>

          <View style={setupStyles.settingGrid}>
            <CaptureSettingTile
              icon="layout"
              label="Orientation"
              onPress={() => setSheet("orientation")}
              styles={setupStyles}
              value={
                form.orientation === "landscape" ? "Landscape" : "Portrait"
              }
            />
            <CaptureSettingTile
              icon="court"
              label="Court"
              onPress={() => setSheet("court")}
              styles={setupStyles}
              value={courtValue}
            />
            <CaptureSettingTile
              icon="key"
              label="Visibility"
              onPress={() => setSheet("privacy")}
              styles={setupStyles}
              value={
                form.recordingVisibility === "private" ? "Private" : "Public"
              }
            />
            <CaptureSettingTile
              icon="microphone"
              label="Audio"
              onPress={() => setSheet("audio")}
              styles={setupStyles}
              value={form.hasAudio ? "On" : "Off"}
            />
          </View>

          {mode === "live" && (
            <View style={setupStyles.destinationSection}>
              <View style={setupStyles.destinationHeading}>
                <View style={setupStyles.detailsIcon}>
                  <Icon name="signal-angle" size="control" />
                </View>
                <View style={setupStyles.flex}>
                  <TideText accessibilityRole="header" variant="phone-heading">
                    Also stream to YouTube
                  </TideText>
                  <TideText tone="text-2" variant="phone-meta">
                    Duna stays the main stream. Choose every YouTube channel
                    that should get this match.
                  </TideText>
                </View>
              </View>

              {!broadcast?.preferredProvider ? (
                <TideText tone="text-2" variant="phone-meta">
                  YouTube becomes available when Duna Live is set up for your
                  account.
                </TideText>
              ) : (
                <>
                  {broadcast.youtube.dunaChannel && (
                    <View style={setupStyles.advancedToggle}>
                      <View style={setupStyles.flex}>
                        <TideText variant="phone-body" weight={600}>
                          {broadcast.youtube.dunaChannel.channelTitle}
                        </TideText>
                        <TideText tone="text-2" variant="phone-meta">
                          Duna’s official YouTube channel
                        </TideText>
                      </View>
                      <Switch
                        accessibilityLabel={`Simulcast to ${broadcast.youtube.dunaChannel.channelTitle}`}
                        onValueChange={(simulcastToDunaYoutube) => {
                          haptics.selection();
                          onChange({ ...form, simulcastToDunaYoutube });
                        }}
                        {...switchColors}
                        value={form.simulcastToDunaYoutube}
                      />
                    </View>
                  )}

                  {broadcast.youtube.connections.map((connection) => {
                    const selected = form.youtubeConnectionIds.includes(
                      connection.id,
                    );
                    return (
                      <View
                        key={connection.id}
                        style={setupStyles.advancedToggle}
                      >
                        <View style={setupStyles.flex}>
                          <TideText variant="phone-body" weight={600}>
                            {connection.channelTitle}
                          </TideText>
                          <TideText
                            tone={
                              connection.status === "error"
                                ? "danger"
                                : "text-2"
                            }
                            variant="phone-meta"
                          >
                            {connection.scope === "organization"
                              ? "Organization YouTube channel"
                              : "Your YouTube channel"}
                            {connection.status === "error"
                              ? " · Reconnect required"
                              : ""}
                          </TideText>
                        </View>
                        <View style={setupStyles.destinationControls}>
                          <Switch
                            accessibilityLabel={`Simulcast to ${connection.channelTitle}`}
                            disabled={connection.status === "error"}
                            onValueChange={(enabled) => {
                              haptics.selection();
                              onChange({
                                ...form,
                                youtubeConnectionIds: enabled
                                  ? [
                                      ...new Set([
                                        ...form.youtubeConnectionIds,
                                        connection.id,
                                      ]),
                                    ]
                                  : form.youtubeConnectionIds.filter(
                                      (id) => id !== connection.id,
                                    ),
                              });
                            }}
                            {...switchColors}
                            value={selected}
                          />
                          {(connection.scope === "personal" ||
                            broadcast.youtube
                              .canManageOrganizationConnections) && (
                            <Pressable
                              accessibilityLabel={`Disconnect ${connection.channelTitle}`}
                              accessibilityRole="button"
                              disabled={Boolean(disconnectingYoutubeId)}
                              hitSlop={8}
                              onPress={() => disconnectYoutube(connection)}
                              style={setupStyles.youtubeDisconnectButton}
                            >
                              {disconnectingYoutubeId === connection.id ? (
                                <ActivityIndicator
                                  color={colors["text-3"]}
                                  size="small"
                                />
                              ) : (
                                <Icon
                                  name="close"
                                  size="inline"
                                  tone="text-3"
                                />
                              )}
                            </Pressable>
                          )}
                        </View>
                      </View>
                    );
                  })}

                  {broadcast.youtube.linkingConfigured && (
                    <View style={setupStyles.youtubeActions}>
                      <Pressable
                        accessibilityLabel="Link your YouTube channel"
                        accessibilityRole="button"
                        disabled={linkingYoutube}
                        onPress={() => {
                          haptics.selection();
                          void connectYoutube("personal");
                        }}
                        style={setupStyles.youtubeLinkButton}
                      >
                        {linkingYoutube ? (
                          <ActivityIndicator color={colors.text} size="small" />
                        ) : (
                          <Icon name="plus" size="control" />
                        )}
                        <TideText variant="phone-body" weight={600}>
                          Link your YouTube
                        </TideText>
                      </Pressable>
                      {broadcast.youtube.canManageOrganizationConnections && (
                        <Pressable
                          accessibilityLabel="Link your organization's YouTube channel"
                          accessibilityRole="button"
                          disabled={linkingYoutube}
                          onPress={() => {
                            haptics.selection();
                            void connectYoutube("organization");
                          }}
                          style={setupStyles.youtubeLinkButton}
                        >
                          <Icon name="plus" size="control" />
                          <TideText variant="phone-body" weight={600}>
                            Link organization channel
                          </TideText>
                        </Pressable>
                      )}
                    </View>
                  )}
                  {youtubeNotice && (
                    <TideText tone="text-2" variant="phone-meta">
                      {youtubeNotice}
                    </TideText>
                  )}
                </>
              )}
            </View>
          )}

          <Pressable
            accessibilityHint="Venue, net height and sharing choices"
            accessibilityLabel={`Recording details. ${netValue}${form.venue?.name ? `, ${form.venue.name}` : ""}`}
            accessibilityRole="button"
            onPress={() => {
              haptics.selection();
              setSheet("more");
            }}
            style={({ pressed }) => [
              setupStyles.detailsRow,
              pressed && setupStyles.pressed,
            ]}
          >
            <View style={setupStyles.detailsIcon}>
              <Icon name="more" size="control" />
            </View>
            <View style={setupStyles.flex}>
              <TideText variant="phone-body" weight={600}>
                Recording details
              </TideText>
              <TideText tone="text-2" variant="phone-meta">
                {netValue}
                {form.venue?.name ? ` · ${form.venue.name}` : " · Add venue"}
              </TideText>
            </View>
            <Icon name="chevron-right" size="inline" tone="text-3" />
          </Pressable>

          <View style={setupStyles.aiNote}>
            <Icon name="highlight" size="inline" tone="text-2" />
            <TideText
              style={setupStyles.flex}
              tone="text-2"
              variant="phone-meta"
            >
              On the next step Duna guides orientation, court lines, the
              scoreboard and Watch scoring.
            </TideText>
          </View>
        </ScrollView>

        <View style={setupStyles.footer}>
          {!valid && (
            <TideText
              style={setupStyles.validationText}
              tone="text-2"
              variant="phone-meta"
            >
              {associationRequired && !form.association
                ? `Choose the ${form.category} this recording belongs to.`
                : "Add a recording name to continue."}
            </TideText>
          )}
          <Pressable
            accessibilityLabel="Continue to camera guide"
            accessibilityRole="button"
            accessibilityState={{ disabled: !valid }}
            disabled={!valid}
            onPress={() => {
              haptics.confirmed(0);
              onContinue();
            }}
            style={({ pressed }) => [
              setupStyles.continueButton,
              !valid && setupStyles.continueButtonDisabled,
              pressed && setupStyles.pressed,
            ]}
          >
            <TideText
              style={{ color: colors["on-action"] }}
              variant="phone-body"
              weight={600}
            >
              Continue to camera guide
            </TideText>
            <Icon
              color={colors["on-action"]}
              name="chevron-right"
              size="control"
            />
          </Pressable>
        </View>

        {choiceSheet && (
          <RecordingChoiceSheet
            description={choiceSheet.description}
            onClose={() => setSheet(undefined)}
            onSelect={choiceSheet.onSelect}
            options={choiceSheet.options}
            styles={setupStyles}
            title={choiceSheet.title}
            value={choiceSheet.value}
            visible={Boolean(sheet && sheet !== "more")}
          />
        )}

        <Modal
          animationType="slide"
          onRequestClose={() => setSheet(undefined)}
          presentationStyle="overFullScreen"
          statusBarTranslucent
          transparent
          visible={sheet === "more"}
        >
          <Pressable
            accessibilityLabel="Close recording details"
            onPress={() => setSheet(undefined)}
            style={setupStyles.sheetBackdrop}
          >
            <Pressable
              accessibilityViewIsModal
              onPress={(event) => event.stopPropagation()}
              style={setupStyles.sheetTall}
            >
              <View style={setupStyles.sheetHandle} />
              <View style={[setupStyles.sheetHeader, setupStyles.sheetInset]}>
                <View style={setupStyles.flex}>
                  <TideText accessibilityRole="header" variant="phone-heading">
                    Recording details
                  </TideText>
                  <TideText tone="text-2" variant="phone-meta">
                    These choices are remembered. Duna Vision learning is asked
                    for every video.
                  </TideText>
                </View>
                <Pressable
                  accessibilityLabel="Close recording details"
                  accessibilityRole="button"
                  onPress={() => {
                    haptics.selection();
                    setSheet(undefined);
                  }}
                  style={setupStyles.sheetClose}
                >
                  <Icon name="close" size="control" />
                </Pressable>
              </View>
              <ScrollView
                contentContainerStyle={setupStyles.advancedContent}
                keyboardShouldPersistTaps="handled"
                showsVerticalScrollIndicator={false}
              >
                <View style={setupStyles.section}>
                  <TideText variant="phone-meta" weight={600}>
                    Name
                  </TideText>
                  <DunaTextInput
                    accessibilityLabel="Recording name"
                    autoCapitalize="sentences"
                    maxLength={180}
                    onChangeText={(title) => onChange({ ...form, title })}
                    placeholder="AVP qualifier · Court 2"
                    style={setupStyles.nameInput}
                    value={form.title}
                  />
                </View>

                <MobilePlacePicker
                  baseUrl={dunaWebUrl}
                  label="Venue (optional)"
                  onChange={(venue) => onChange({ ...form, venue })}
                  value={form.venue}
                />

                <View style={setupStyles.section}>
                  <TideText variant="phone-meta" weight={600}>
                    Net height
                  </TideText>
                  <View
                    accessibilityRole="radiogroup"
                    style={setupStyles.inlineChoices}
                  >
                    {[
                      { label: "Men · 2.43m", value: 2.43 },
                      { label: "Women · 2.24m", value: 2.24 },
                      { label: "Juniors · 2.12m", value: 2.12 },
                    ].map((option) => {
                      const selected = form.netHeightMeters === option.value;
                      return (
                        <Pressable
                          accessibilityLabel={option.label}
                          accessibilityRole="radio"
                          accessibilityState={{ checked: selected }}
                          key={option.value}
                          onPress={() => {
                            haptics.selection();
                            onChange({
                              ...form,
                              netHeightMeters: option.value,
                            });
                          }}
                          style={[
                            setupStyles.inlineChoice,
                            selected && setupStyles.inlineChoiceSelected,
                          ]}
                        >
                          <TideText
                            style={
                              selected ? { color: colors["on-action"] } : null
                            }
                            variant="phone-body"
                            weight={selected ? 600 : 500}
                          >
                            {option.label}
                          </TideText>
                          {selected && (
                            <Icon
                              color={colors["on-action"]}
                              name="check"
                              size="inline"
                            />
                          )}
                        </Pressable>
                      );
                    })}
                  </View>
                  <TideText tone="text-2" variant="phone-meta">
                    Junior heights vary by age and division. Check the event
                    setting when it differs.
                  </TideText>
                </View>

                {mode === "live" && (
                  <View style={setupStyles.advancedToggle}>
                    <View style={setupStyles.flex}>
                      <TideText variant="phone-body" weight={600}>
                        Public live stream
                      </TideText>
                      <TideText tone="text-2" variant="phone-meta">
                        Turn off to make this stream link-only.
                      </TideText>
                    </View>
                    <Switch
                      accessibilityLabel="Public live stream"
                      onValueChange={(isPublic) => {
                        haptics.selection();
                        onChange({
                          ...form,
                          liveVisibility: isPublic ? "public" : "link-only",
                        });
                      }}
                      {...switchColors}
                      value={form.liveVisibility === "public"}
                    />
                  </View>
                )}

                <View style={setupStyles.advancedToggle}>
                  <View style={setupStyles.flex}>
                    <TideText variant="phone-body" weight={600}>
                      Help improve Duna Vision
                    </TideText>
                    <TideText tone="text-2" variant="phone-meta">
                      Share de-identified court lines, a small setup frame and
                      quality signals. Your full video stays private.
                    </TideText>
                  </View>
                  <Switch
                    accessibilityLabel="Help improve Duna Vision"
                    onValueChange={(contributeCalibration) => {
                      haptics.selection();
                      onChange({ ...form, contributeCalibration });
                    }}
                    {...switchColors}
                    value={form.contributeCalibration}
                  />
                </View>
              </ScrollView>
              <View style={setupStyles.sheetFooter}>
                <Pressable
                  accessibilityLabel="Done"
                  accessibilityRole="button"
                  onPress={() => {
                    haptics.confirmed(0);
                    setSheet(undefined);
                  }}
                  style={({ pressed }) => [
                    setupStyles.sheetDoneButton,
                    pressed && setupStyles.pressed,
                  ]}
                >
                  <TideText
                    style={{ color: colors["on-action"] }}
                    variant="phone-body"
                    weight={600}
                  >
                    Done
                  </TideText>
                </Pressable>
              </View>
            </Pressable>
          </Pressable>
        </Modal>
      </SafeAreaView>
    </KeyboardAvoidingView>
  );
}

function createRecordingSetupStyles(
  colors: NativeColors,
  tokens: NativeTokens,
) {
  const card = {
    backgroundColor: colors.surface,
    borderColor: colors.line,
    borderRadius: tokens.radius.card,
    borderWidth: StyleSheet.hairlineWidth,
  } as const;
  const iconTile = {
    alignItems: "center",
    backgroundColor: colors["surface-sunken"],
    borderRadius: 12,
    height: 40,
    justifyContent: "center",
    width: 40,
  } as const;
  const primary = {
    alignItems: "center",
    backgroundColor: colors.action,
    borderRadius: tokens.radius.pill,
    justifyContent: "center",
    minHeight: 56,
  } as const;
  return StyleSheet.create({
    flex: { flex: 1, minWidth: 0 },
    pressed: { opacity: 0.86, transform: [{ scale: 0.98 }] },
    safe: { backgroundColor: colors["ground-site"], flex: 1 },
    header: {
      alignItems: "center",
      backgroundColor: colors["ground-site"],
      borderBottomColor: colors.line,
      borderBottomWidth: StyleSheet.hairlineWidth,
      flexDirection: "row",
      paddingHorizontal: tokens.space["4"],
    },
    headerAction: {
      alignItems: "flex-start",
      justifyContent: "center",
      minHeight: 44,
      minWidth: 72,
    },
    headerTitle: { flex: 1, textAlign: "center" },
    headerIconButton: {
      alignItems: "flex-end",
      height: 44,
      justifyContent: "center",
      minWidth: 72,
    },
    content: {
      gap: tokens.space["6"],
      paddingHorizontal: tokens.space["4"],
      paddingTop: tokens.space["4"],
    },
    intro: { gap: tokens.space["2"], padding: tokens.space["5"] },
    section: { gap: tokens.space["3"] },
    segmentedControl: {
      backgroundColor: colors["surface-sunken"],
      borderRadius: tokens.radius.pill,
      flexDirection: "row",
      minHeight: 48,
      padding: 4,
    },
    segment: {
      alignItems: "center",
      borderRadius: tokens.radius.pill,
      flex: 1,
      justifyContent: "center",
      minHeight: 40,
      paddingHorizontal: 4,
    },
    segmentSelected: {
      backgroundColor: colors.surface,
      borderColor: colors.line,
      borderWidth: StyleSheet.hairlineWidth,
    },
    nameInput: {
      ...card,
      borderColor: colors["line-strong"],
      borderRadius: tokens.radius.field,
      minHeight: 52,
      paddingHorizontal: tokens.space["4"],
    },
    settingGrid: {
      flexDirection: "row",
      flexWrap: "wrap",
      gap: tokens.space["3"],
    },
    destinationSection: {
      ...card,
      gap: tokens.space["3"],
      padding: tokens.space["4"],
    },
    destinationHeading: {
      alignItems: "flex-start",
      flexDirection: "row",
      gap: tokens.space["3"],
    },
    youtubeActions: { gap: tokens.space["2"] },
    destinationControls: {
      alignItems: "center",
      flexDirection: "row",
      gap: tokens.space["1"],
    },
    youtubeDisconnectButton: {
      alignItems: "center",
      height: 44,
      justifyContent: "center",
      width: 44,
    },
    youtubeLinkButton: {
      alignItems: "center",
      borderColor: colors["line-strong"],
      borderRadius: tokens.radius.pill,
      borderWidth: StyleSheet.hairlineWidth,
      flexDirection: "row",
      gap: tokens.space["2"],
      justifyContent: "center",
      minHeight: 48,
      paddingHorizontal: tokens.space["4"],
    },
    settingTile: {
      ...card,
      flexBasis: "47%",
      flexGrow: 1,
      gap: tokens.space["3"],
      minHeight: 112,
      padding: tokens.space["4"],
    },
    settingTileHeader: {
      alignItems: "center",
      flexDirection: "row",
      justifyContent: "space-between",
    },
    settingIcon: iconTile,
    settingCopy: { flex: 1, gap: 2, minWidth: 0 },
    detailsRow: {
      ...card,
      alignItems: "center",
      flexDirection: "row",
      gap: tokens.space["3"],
      minHeight: 64,
      padding: tokens.space["4"],
    },
    detailsIcon: iconTile,
    aiNote: {
      alignItems: "flex-start",
      flexDirection: "row",
      gap: tokens.space["2"],
      paddingHorizontal: tokens.space["1"],
    },
    footer: {
      backgroundColor: colors["ground-site"],
      borderTopColor: colors.line,
      borderTopWidth: StyleSheet.hairlineWidth,
      bottom: 0,
      gap: tokens.space["2"],
      left: 0,
      paddingHorizontal: tokens.space["4"],
      paddingBottom: tokens.space["4"],
      paddingTop: tokens.space["3"],
      position: "absolute",
      right: 0,
    },
    validationText: { textAlign: "center" },
    continueButton: {
      ...primary,
      flexDirection: "row",
      gap: tokens.space["2"],
      paddingHorizontal: tokens.space["5"],
    },
    continueButtonDisabled: { opacity: 0.4 },
    sheetBackdrop: {
      backgroundColor: colors.scrim,
      flex: 1,
      justifyContent: "flex-end",
    },
    sheet: {
      backgroundColor: colors.surface,
      borderTopLeftRadius: tokens.radius.panel,
      borderTopRightRadius: tokens.radius.panel,
      gap: tokens.space["4"],
      paddingBottom: tokens.space["8"],
      paddingHorizontal: tokens.space["4"],
      paddingTop: tokens.space["2"],
    },
    sheetTall: {
      backgroundColor: colors.surface,
      borderTopLeftRadius: tokens.radius.panel,
      borderTopRightRadius: tokens.radius.panel,
      gap: tokens.space["3"],
      maxHeight: "88%",
      paddingTop: tokens.space["2"],
    },
    sheetInset: { paddingHorizontal: tokens.space["4"] },
    sheetHandle: {
      alignSelf: "center",
      backgroundColor: colors["line-strong"],
      borderRadius: tokens.radius.pill,
      height: 4,
      width: 36,
    },
    sheetHeader: {
      alignItems: "flex-start",
      flexDirection: "row",
      gap: tokens.space["3"],
    },
    sheetClose: {
      alignItems: "center",
      backgroundColor: colors["surface-sunken"],
      borderRadius: tokens.radius.pill,
      height: 44,
      justifyContent: "center",
      width: 44,
    },
    sheetOptionList: { gap: tokens.space["2"] },
    sheetOption: {
      ...card,
      alignItems: "center",
      borderRadius: tokens.radius.field,
      flexDirection: "row",
      gap: tokens.space["3"],
      minHeight: 64,
      padding: tokens.space["3"],
    },
    sheetOptionSelected: { borderColor: colors.action, borderWidth: 1.5 },
    sheetOptionIcon: iconTile,
    radio: {
      alignItems: "center",
      borderColor: colors["line-strong"],
      borderRadius: tokens.radius.pill,
      borderWidth: 1.5,
      height: 22,
      justifyContent: "center",
      width: 22,
    },
    radioSelected: {
      backgroundColor: colors.action,
      borderColor: colors.action,
    },
    advancedContent: {
      gap: tokens.space["5"],
      paddingBottom: tokens.space["4"],
      paddingHorizontal: tokens.space["4"],
      paddingTop: tokens.space["2"],
    },
    inlineChoices: { gap: tokens.space["2"] },
    inlineChoice: {
      alignItems: "center",
      borderColor: colors["line-strong"],
      borderRadius: tokens.radius.field,
      borderWidth: StyleSheet.hairlineWidth,
      flexDirection: "row",
      gap: tokens.space["2"],
      justifyContent: "space-between",
      minHeight: 48,
      paddingHorizontal: tokens.space["4"],
    },
    inlineChoiceSelected: {
      backgroundColor: colors.action,
      borderColor: colors.action,
    },
    advancedToggle: {
      ...card,
      alignItems: "center",
      borderRadius: tokens.radius.field,
      flexDirection: "row",
      gap: tokens.space["3"],
      minHeight: 64,
      padding: tokens.space["4"],
    },
    sheetFooter: {
      borderTopColor: colors.line,
      borderTopWidth: StyleSheet.hairlineWidth,
      paddingBottom: tokens.space["6"],
      paddingHorizontal: tokens.space["4"],
      paddingTop: tokens.space["3"],
    },
    sheetDoneButton: primary,
  });
}

function AssociationPicker({
  category,
  client,
  onCreateMatch,
  onChange,
  value,
}: {
  readonly category: VideoCategory;
  readonly client?: DunaApiClient;
  readonly onCreateMatch?: () => void;
  readonly value?: VideoAssociation;
  readonly onChange: (value: VideoAssociation | undefined) => void;
}) {
  const [query, setQuery] = useState("");
  const [options, setOptions] = useState<readonly VideoAssociation[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!client || (category !== "event" && category !== "match")) {
      setOptions([]);
      return;
    }
    let cancelled = false;
    const timer = setTimeout(
      () => {
        setLoading(true);
        void client.player.videoAssociations
          .query({ query })
          .then((results) => {
            if (!cancelled) {
              setOptions(
                results
                  .filter((option) => option.type === category)
                  .slice(0, 12),
              );
            }
          })
          .finally(() => {
            if (!cancelled) setLoading(false);
          });
      },
      query ? 280 : 0,
    );
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [category, client, query]);

  if (category !== "event" && category !== "match") return null;
  const scheduledMatches =
    category === "match"
      ? options.filter((option) => option.associated).slice(0, 3)
      : [];

  return (
    <View style={styles.field}>
      <Text style={styles.fieldLabel}>
        {category === "match" ? "Which match?" : "Which event?"}
      </Text>
      {value ? (
        <View style={styles.selectedAssociation}>
          <View style={styles.flex}>
            <Text style={styles.associationTitle}>{value.title}</Text>
            <Text style={styles.associationMeta}>{value.subtitle}</Text>
          </View>
          <Pressable onPress={() => onChange(undefined)}>
            <Text style={styles.textAction}>Change</Text>
          </Pressable>
        </View>
      ) : (
        <>
          {category === "match" && onCreateMatch && (
            <Pressable
              onPress={onCreateMatch}
              style={styles.createMatchInlineButton}
            >
              <Text style={styles.createMatchInlineText}>
                + Create a new match
              </Text>
            </Pressable>
          )}
          {scheduledMatches.length > 0 && (
            <View style={styles.scheduledAssociationSection}>
              <View style={styles.scheduledAssociationHeading}>
                <View style={styles.flex}>
                  <Text style={styles.scheduledAssociationEyebrow}>
                    YOUR SCHEDULE
                  </Text>
                  <Text style={styles.scheduledAssociationTitle}>
                    Today + next scheduled match
                  </Text>
                </View>
                <Text style={styles.scheduledAssociationHint}>TAP TO LINK</Text>
              </View>
              {scheduledMatches.map((option) => (
                <Pressable
                  key={`scheduled-${option.id}`}
                  onPress={() => onChange(option)}
                  style={styles.scheduledAssociationCard}
                >
                  <View style={styles.scheduledAssociationDot} />
                  <View style={styles.flex}>
                    <Text style={styles.associationTitle}>{option.title}</Text>
                    <Text style={styles.associationMeta}>
                      {option.subtitle}
                    </Text>
                  </View>
                  <Text style={styles.textAction}>Select</Text>
                </Pressable>
              ))}
            </View>
          )}
          <TextInput
            autoCapitalize="words"
            onChangeText={setQuery}
            placeholder={`Search ${category === "match" ? "teams, event, or match" : "events"}`}
            placeholderTextColor="#98a2b3"
            style={styles.input}
            value={query}
          />
          {loading && <ActivityIndicator color={palette.aqua} />}
          <View style={styles.optionList}>
            {options.map((option) => (
              <Pressable
                key={option.id}
                onPress={() => onChange(option)}
                style={styles.option}
              >
                <View style={styles.flex}>
                  <Text style={styles.associationTitle}>{option.title}</Text>
                  <Text style={styles.associationMeta}>{option.subtitle}</Text>
                </View>
                {option.associated && (
                  <Text style={styles.yoursBadge}>YOURS</Text>
                )}
              </Pressable>
            ))}
            {!loading && options.length === 0 && (
              <View style={styles.matchEmptyState}>
                <Text style={styles.helper}>
                  Search all Duna events. Your registrations appear first.
                </Text>
              </View>
            )}
          </View>
        </>
      )}
    </View>
  );
}

type QuickMatchParticipant =
  | { readonly kind: "duna"; readonly person: PersonSummary }
  | ProvisionalParticipant;

function QuickRecordingMatchSetup({
  client,
  host,
  onCancel,
  onCreated,
  venue,
}: {
  readonly client: DunaApiClient;
  readonly host: PersonSummary;
  readonly onCancel: () => void;
  readonly onCreated: (association: VideoAssociation) => void;
  readonly venue?: VenueSelection;
}) {
  const [recorderRole, setRecorderRole] = useState<"player" | "spectator">(
    "player",
  );
  const [players, setPlayers] = useState<
    readonly (QuickMatchParticipant | undefined)[]
  >([undefined, undefined, undefined, undefined]);
  const [pickerTarget, setPickerTarget] = useState<number>();
  const [guestTarget, setGuestTarget] = useState<number>();
  const [guestGivenName, setGuestGivenName] = useState("");
  const [guestFamilyName, setGuestFamilyName] = useState("");
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const requiredPlayerCount = recorderRole === "player" ? 3 : 4;
  const activePlayers = players.slice(0, requiredPlayerCount);
  const rosterComplete = activePlayers.every(Boolean);

  const participantSide = (index: number): "A" | "B" =>
    recorderRole === "player"
      ? index === 0
        ? "A"
        : "B"
      : index < 2
        ? "A"
        : "B";
  const participantLabel = (index: number): string => {
    if (recorderRole === "player") {
      return index === 0 ? "Choose your partner" : `Choose opponent ${index}`;
    }
    const side = participantSide(index);
    return `Choose Team ${side} player ${side === "A" ? index + 1 : index - 1}`;
  };

  const create = async () => {
    const selected = activePlayers.filter(
      (participant): participant is QuickMatchParticipant =>
        Boolean(participant),
    );
    if (selected.length !== requiredPlayerCount || !consent || busy) return;
    setBusy(true);
    setError(undefined);
    try {
      let deviceId = await AsyncStorage.getItem(videoMatchDeviceKey);
      if (!deviceId) {
        deviceId = `video-${Crypto.randomUUID()}`;
        await AsyncStorage.setItem(videoMatchDeviceKey, deviceId);
      }
      const selectedWithSides = selected.map((participant, index) => ({
        participant,
        side: participantSide(index),
      }));
      const teamAIds = [
        ...(recorderRole === "player" ? [host.id] : []),
        ...selectedWithSides.flatMap(({ participant, side }) =>
          side === "A" && participant.kind === "duna"
            ? [participant.person.id]
            : [],
        ),
      ];
      const teamBIds = selectedWithSides.flatMap(({ participant, side }) =>
        side === "B" && participant.kind === "duna"
          ? [participant.person.id]
          : [],
      );
      const provisionalParticipants = selectedWithSides.flatMap(
        ({ participant, side }) =>
          participant.kind === "provisional"
            ? [
                {
                  side,
                  givenName: participant.givenName,
                  familyName: participant.familyName,
                  email: participant.email,
                  phoneE164: participant.phoneE164,
                },
              ]
            : [],
      );
      const scoring = await client.player.startMatch.mutate({
        teamAIds,
        teamBIds,
        provisionalParticipants,
        venueId: venue?.venueId,
        scoringSystem: "rally",
        matchType: "competitive",
        allPlayersAgreedToRecord: true,
        serviceOrder: { A: teamAIds, B: teamBIds },
        initialServerPersonId: teamAIds[0],
        initialServerSide: "A",
        deviceId,
        idempotencyKey: idempotencyKey(),
      });
      if (scoring.participantClaims?.shareUrl) {
        const shareUrl = scoring.participantClaims.shareUrl;
        Alert.alert(
          "Guest claim link ready",
          "The match stays private and unrated until every guest claims their place.",
          [
            { text: "Share later", style: "cancel" },
            {
              text: "Share now",
              onPress: () =>
                void Share.share({
                  message: `Claim your player place in our Duna match.\n${shareUrl}`,
                  url: shareUrl,
                }),
            },
          ],
        );
      }
      onCreated({
        type: "match",
        id: scoring.matchId,
        title: `${scoring.teamA.name} vs ${scoring.teamB.name}`,
        subtitle: `Live scoring · ${scoring.venueName}`,
        associated: true,
        venue,
        captureDefaults: {
          courtWidthMeters: 8,
          courtLengthMeters: 16,
          netHeightMeters: 2.43,
          orientation: "landscape",
        },
      });
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    } catch (reason) {
      setError(displayError(reason));
    } finally {
      setBusy(false);
    }
  };

  if (pickerTarget !== undefined) {
    return (
      <PlayerPickerModal
        embedded
        excludedPersonIds={[
          host.id,
          ...players.flatMap((participant, index) =>
            index !== pickerTarget && participant?.kind === "duna"
              ? [participant.person.id]
              : [],
          ),
        ]}
        maxSelected={1}
        onAddProvisional={() => {
          setGuestTarget(pickerTarget);
          setPickerTarget(undefined);
        }}
        onChange={(selected) => {
          const person = selected[0];
          if (!person) return;
          setPlayers((current) =>
            current.map((participant, index) =>
              index === pickerTarget ? { kind: "duna", person } : participant,
            ),
          );
        }}
        onClose={() => setPickerTarget(undefined)}
        palette={importedPlayerPalette}
        selected={
          players[pickerTarget]?.kind === "duna"
            ? [players[pickerTarget].person]
            : []
        }
        title={participantLabel(pickerTarget)}
        visible
      />
    );
  }

  if (guestTarget !== undefined) {
    const saveGuest = () => {
      const givenName = guestGivenName.trim();
      const familyName = guestFamilyName.trim();
      if (!givenName || !familyName) {
        setError("Add the guest's first and last name.");
        return;
      }
      setPlayers((current) =>
        current.map((participant, index) =>
          index === guestTarget
            ? {
                kind: "provisional",
                id: Crypto.randomUUID(),
                givenName,
                familyName,
              }
            : participant,
        ),
      );
      setGuestGivenName("");
      setGuestFamilyName("");
      setGuestTarget(undefined);
      setError(undefined);
    };
    return (
      <SafeAreaView style={styles.quickMatchSafe}>
        <View style={styles.quickMatchHeader}>
          <Pressable
            onPress={() => setGuestTarget(undefined)}
            style={styles.headerTap}
          >
            <Text style={styles.headerAction}>Back</Text>
          </Pressable>
          <Text style={styles.modalTitle}>Add guest</Text>
          <View style={styles.headerSpacer} />
        </View>
        <ScrollView contentContainerStyle={styles.quickMatchContent}>
          <Text style={styles.formTitle}>Who is playing?</Text>
          <Text style={styles.formIntro}>
            No email or phone is required. Duna will create one share link so
            they can claim and correct their player place later.
          </Text>
          <TextInput
            autoCapitalize="words"
            onChangeText={setGuestGivenName}
            placeholder="First name"
            placeholderTextColor="#98a2b3"
            style={styles.input}
            value={guestGivenName}
          />
          <TextInput
            autoCapitalize="words"
            onChangeText={setGuestFamilyName}
            placeholder="Last name"
            placeholderTextColor="#98a2b3"
            style={styles.input}
            value={guestFamilyName}
          />
          {!!error && <Text style={styles.errorText}>{error}</Text>}
        </ScrollView>
        <View style={styles.modalFooter}>
          <Pressable onPress={saveGuest} style={styles.primaryButton}>
            <Text style={styles.primaryButtonText}>Add guest player</Text>
          </Pressable>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.quickMatchSafe}>
      <View style={styles.quickMatchHeader}>
        <Pressable onPress={onCancel} style={styles.headerTap}>
          <Text style={styles.headerAction}>Cancel</Text>
        </Pressable>
        <Text style={styles.modalTitle}>New match</Text>
        <View style={styles.headerSpacer} />
      </View>
      <ScrollView contentContainerStyle={styles.quickMatchContent}>
        <View style={styles.formHero}>
          <Text style={styles.formStep}>RECORD + SCORE</Text>
          <Text style={styles.formTitle}>Create the match first.</Text>
          <Text style={styles.formIntro}>
            The recording, second-screen scoreboard, Watch events, and replay
            markers will all share this match timeline.
          </Text>
        </View>
        <View style={styles.recorderRoleSection}>
          <Text style={styles.quickMatchTeamLabel}>WHO IS RECORDING?</Text>
          <View style={styles.recorderRoleRow}>
            {(
              [
                {
                  key: "player",
                  title: "I’m playing",
                  body: "Put me on Team A",
                },
                {
                  key: "spectator",
                  title: "I’m filming",
                  body: "I’m not in the match",
                },
              ] as const
            ).map((choice) => {
              const selected = recorderRole === choice.key;
              return (
                <Pressable
                  accessibilityRole="radio"
                  accessibilityState={{ selected }}
                  key={choice.key}
                  onPress={() => {
                    if (choice.key === recorderRole) return;
                    setRecorderRole(choice.key);
                    setPlayers([undefined, undefined, undefined, undefined]);
                    setConsent(false);
                  }}
                  style={[
                    styles.recorderRoleChoice,
                    selected && styles.recorderRoleChoiceSelected,
                  ]}
                >
                  <View
                    style={[
                      styles.recorderRoleRadio,
                      selected && styles.recorderRoleRadioSelected,
                    ]}
                  >
                    {selected && <View style={styles.recorderRoleRadioCore} />}
                  </View>
                  <Text style={styles.recorderRoleTitle}>{choice.title}</Text>
                  <Text style={styles.recorderRoleBody}>{choice.body}</Text>
                </Pressable>
              );
            })}
          </View>
        </View>
        <View style={styles.quickMatchRoster}>
          <Text style={styles.quickMatchTeamLabel}>
            {recorderRole === "player" ? "YOUR TEAM" : "RECORDER"}
          </Text>
          <View style={styles.quickMatchHostRow}>
            <PlayerAvatar
              palette={importedPlayerPalette}
              person={host}
              size={54}
            />
            <View style={styles.flex}>
              <Text style={styles.quickMatchHostName}>{host.displayName}</Text>
              <Text style={styles.quickMatchHostMeta}>
                {recorderRole === "player"
                  ? "Recorder · Team A"
                  : "Filming this match · not in the roster"}
              </Text>
            </View>
            <View style={styles.quickMatchYouPill}>
              <Text style={styles.quickMatchYouText}>You</Text>
            </View>
          </View>
          {recorderRole === "spectator" && (
            <Text style={styles.quickMatchTeamLabel}>TEAM A</Text>
          )}
          {(recorderRole === "player" ? [0] : [0, 1]).map((index) => {
            const participant = players[index];
            return (
              <PlayerTouchRow
                actionLabel={participant ? "Change" : "Add"}
                detail={
                  participant?.kind === "duna"
                    ? participant.person.homeMarket
                    : participant
                      ? "Guest player"
                      : "Choose a Duna player or add a guest"
                }
                displayName={
                  participant?.kind === "provisional"
                    ? `${participant.givenName} ${participant.familyName}`
                    : undefined
                }
                key={index}
                label={participantLabel(index)}
                onPress={() => setPickerTarget(index)}
                palette={importedPlayerPalette}
                person={
                  participant?.kind === "duna" ? participant.person : undefined
                }
                selected={Boolean(participant)}
              />
            );
          })}
          <Text style={styles.quickMatchTeamLabel}>
            {recorderRole === "player" ? "OPPONENTS" : "TEAM B"}
          </Text>
          {(recorderRole === "player" ? [1, 2] : [2, 3]).map((index) => {
            const participant = players[index];
            return (
              <PlayerTouchRow
                actionLabel={participant ? "Change" : "Add"}
                detail={
                  participant?.kind === "duna"
                    ? participant.person.homeMarket
                    : participant
                      ? "Guest player"
                      : "Choose a Duna player or add a guest"
                }
                displayName={
                  participant?.kind === "provisional"
                    ? `${participant.givenName} ${participant.familyName}`
                    : undefined
                }
                key={index}
                label={participantLabel(index)}
                onPress={() => setPickerTarget(index)}
                palette={importedPlayerPalette}
                person={
                  participant?.kind === "duna" ? participant.person : undefined
                }
                selected={Boolean(participant)}
              />
            );
          })}
        </View>
        <View style={styles.quickMatchConsent}>
          <View style={styles.flex}>
            <Text style={styles.quickMatchConsentTitle}>
              Everyone agreed to be recorded
            </Text>
            <Text style={styles.quickMatchConsentBody}>
              Confirm with all four players. Linked Duna players will be
              notified and will choose whether this video appears on their
              profile.
            </Text>
          </View>
          <Switch onValueChange={setConsent} value={consent} />
        </View>
        {!!error && <Text style={styles.errorText}>{error}</Text>}
      </ScrollView>
      <View style={styles.modalFooter}>
        <Pressable
          disabled={busy || !rosterComplete || !consent}
          onPress={() => void create()}
          style={[
            styles.primaryButton,
            (busy || !rosterComplete || !consent) && styles.disabled,
          ]}
        >
          {busy ? (
            <ActivityIndicator color="#ffffff" />
          ) : (
            <Text style={styles.primaryButtonText}>
              Create match + continue
            </Text>
          )}
        </Pressable>
      </View>
    </SafeAreaView>
  );
}

function ImportedVisionSetupCard({
  loading,
  onChange,
  onEditCourt,
  onIdentifyPlayers,
  setup,
}: {
  readonly loading: boolean;
  readonly setup?: ImportedVisionSetup;
  readonly onChange: (setup: ImportedVisionSetup) => void;
  readonly onEditCourt: () => void;
  readonly onIdentifyPlayers: () => void;
}) {
  const courtFrame = frameForId(setup, setup?.courtFrameId);
  const playerFrame = frameForId(setup, setup?.playerFrameId);
  const frames = setup?.frames ?? [];
  const update = (partial: Partial<ImportedVisionSetup>) => {
    if (!setup) return;
    onChange({ ...setup, ...partial });
  };
  return (
    <View style={styles.importedVisionCard}>
      <View style={styles.importedVisionHeading}>
        <View style={styles.importedVisionMark}>
          <Text style={styles.importedVisionMarkText}>✦</Text>
        </View>
        <View style={styles.flex}>
          <Text style={styles.importedVisionEyebrow}>DUNA VISION SETUP</Text>
          <Text style={styles.importedVisionTitle}>
            Make the analysis fit this video.
          </Text>
        </View>
      </View>
      <Text style={styles.importedVisionBody}>
        Duna sampled clear moments across this recording on your iPhone. Pick
        only what helps: a court view and player hints are optional.
      </Text>

      {loading ? (
        <View style={styles.importedVisionLoading}>
          <ActivityIndicator color={palette.aqua} />
          <Text style={styles.importedVisionLoadingText}>
            Finding useful court and player views…
          </Text>
        </View>
      ) : frames.length > 0 ? (
        <>
          <Text style={styles.importedVisionLabel}>
            COURT + NET · TAP THE BEST VIEW
          </Text>
          <ScrollView
            contentContainerStyle={styles.importedFrameRail}
            horizontal
            showsHorizontalScrollIndicator={false}
          >
            {frames.map((frame) => {
              const selected = courtFrame?.id === frame.id;
              return (
                <Pressable
                  accessibilityLabel={`Use ${formatClock(frame.timestampSeconds)} for court setup`}
                  key={`court-${frame.id}`}
                  onPress={() => update({ courtFrameId: frame.id })}
                  style={[
                    styles.importedFrame,
                    selected && styles.importedFrameSelected,
                  ]}
                >
                  <Image
                    source={{
                      uri: `data:image/jpeg;base64,${frame.jpegBase64}`,
                    }}
                    style={styles.importedFrameImage}
                  />
                  <Text style={styles.importedFrameTime}>
                    {formatClock(frame.timestampSeconds)}
                  </Text>
                  {selected && (
                    <View style={styles.importedFrameCheck}>
                      <Text style={styles.importedFrameCheckText}>✓</Text>
                    </View>
                  )}
                </Pressable>
              );
            })}
          </ScrollView>
          <Pressable
            disabled={!courtFrame}
            onPress={onEditCourt}
            style={[
              styles.importedVisionAction,
              !courtFrame && styles.disabled,
            ]}
          >
            <Text style={styles.importedVisionActionText}>
              {setup?.geometry
                ? "Refine court + net"
                : "Mark court + net (optional)"}
            </Text>
            <Text style={styles.importedVisionActionArrow}>›</Text>
          </Pressable>

          <Text style={styles.importedVisionLabel}>
            PLAYERS · OPTIONAL PRIVATE HINT
          </Text>
          <ScrollView
            contentContainerStyle={styles.importedFrameRail}
            horizontal
            showsHorizontalScrollIndicator={false}
          >
            {frames.map((frame) => {
              const selected = playerFrame?.id === frame.id;
              return (
                <Pressable
                  accessibilityLabel={`Use ${formatClock(frame.timestampSeconds)} for player hints`}
                  key={`players-${frame.id}`}
                  onPress={() => update({ playerFrameId: frame.id })}
                  style={[
                    styles.importedFrame,
                    selected && styles.importedFrameSelected,
                  ]}
                >
                  <Image
                    source={{
                      uri: `data:image/jpeg;base64,${frame.jpegBase64}`,
                    }}
                    style={styles.importedFrameImage}
                  />
                  <Text style={styles.importedFrameTime}>
                    {frame.playerCount > 0
                      ? `${frame.playerCount} seen · ${formatClock(frame.timestampSeconds)}`
                      : formatClock(frame.timestampSeconds)}
                  </Text>
                  {selected && (
                    <View style={styles.importedFrameCheck}>
                      <Text style={styles.importedFrameCheckText}>✓</Text>
                    </View>
                  )}
                </Pressable>
              );
            })}
          </ScrollView>
          <Pressable
            onPress={onIdentifyPlayers}
            style={styles.importedVisionAction}
          >
            <Text style={styles.importedVisionActionText}>
              {setup?.players.length
                ? `${setup.players.length} player${setup.players.length === 1 ? "" : "s"} identified`
                : "Identify players (optional)"}
            </Text>
            <Text style={styles.importedVisionActionArrow}>›</Text>
          </Pressable>
        </>
      ) : (
        <Text style={styles.importedVisionUnavailable}>
          Duna could not make a useful filmstrip from this format. You can still
          set the court size and net height below, or upload now.
        </Text>
      )}
      <Text style={styles.importedVisionPrivacy}>
        Selected moments and player tags are private analysis instructions for
        this video—not identity-model training.
      </Text>
    </View>
  );
}

function VideoDetailsForm({
  broadcast,
  client,
  form,
  importedVision,
  importedVisionLoading,
  mode,
  notice,
  onCreateMatch,
  onCancel,
  onChange,
  onContinue,
  onEditImportedCourt,
  onIdentifyImportedPlayers,
  onImportedVisionChange,
  onYoutubeConnectionsChanged,
  preparedVideo,
  foregroundOnlyUpload,
  theme,
}: {
  readonly broadcast?: VideoStudioData["broadcast"];
  readonly client?: DunaApiClient;
  readonly form: CaptureForm;
  readonly importedVision?: ImportedVisionSetup;
  readonly importedVisionLoading: boolean;
  readonly mode: "live" | "record" | "upload";
  readonly notice?: string;
  readonly preparedVideo?: PreparedVideo;
  readonly onCreateMatch?: () => void;
  readonly onChange: (form: CaptureForm) => void;
  readonly onCancel: () => void;
  readonly onContinue: () => void;
  readonly onEditImportedCourt: () => void;
  readonly onIdentifyImportedPlayers: () => void;
  readonly onImportedVisionChange: (setup: ImportedVisionSetup) => void;
  readonly onYoutubeConnectionsChanged?: () => Promise<void>;
  readonly foregroundOnlyUpload: boolean;
  readonly theme: DunaTheme;
}) {
  if (mode === "live" || mode === "record") {
    return (
      <CaptureSetupForm
        broadcast={broadcast}
        client={client}
        form={form}
        mode={mode}
        notice={notice}
        onCancel={onCancel}
        onChange={onChange}
        onContinue={onContinue}
        onCreateMatch={onCreateMatch}
        onYoutubeConnectionsChanged={onYoutubeConnectionsChanged}
        theme={theme}
      />
    );
  }

  const associationRequired =
    form.category === "event" || form.category === "match";
  const valid =
    form.title.trim().length >= 2 &&
    (!associationRequired ||
      Boolean(form.association) ||
      (form.category === "match" && filmTagsHasSomeone(form.filmTags)));
  const applyAssociation = (association: VideoAssociation | undefined) => {
    if (!association) {
      onChange({ ...form, association: undefined });
      return;
    }
    onChange({
      ...form,
      association,
      title: form.title.trim() || association.title,
      venue: association.venue ?? form.venue,
      courtWidthMeters:
        association.captureDefaults?.courtWidthMeters ?? form.courtWidthMeters,
      courtLengthMeters:
        association.captureDefaults?.courtLengthMeters ??
        form.courtLengthMeters,
      netHeightMeters:
        association.captureDefaults?.netHeightMeters ?? form.netHeightMeters,
      orientation: association.captureDefaults?.orientation ?? form.orientation,
    });
  };
  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === "ios" ? "padding" : undefined}
      style={styles.modalSafe}
    >
      <SafeAreaView style={styles.modalSafe}>
        <View style={styles.modalHeader}>
          <Pressable hitSlop={12} onPress={onCancel} style={styles.headerTap}>
            <Text style={styles.headerAction}>Cancel</Text>
          </Pressable>
          <Text style={styles.modalTitle}>Duna Video</Text>
          <View style={styles.headerSpacer} />
        </View>
        <ScrollView
          contentContainerStyle={styles.formContent}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          <View style={styles.formHero}>
            <Text style={styles.formStep}>VIDEO DETAILS</Text>
            <Text style={styles.formTitle}>Give this video a home.</Text>
            <Text style={styles.formIntro}>
              Confirm the essentials once; Duna will keep uploading and
              processing while you use the rest of the app.
            </Text>
          </View>

          {preparedVideo && (
            <View style={styles.fileSummary}>
              <View style={styles.fileSummaryIcon}>
                <Text style={styles.fileSummaryIconText}>✓</Text>
              </View>
              <View style={styles.flex}>
                <Text style={styles.fileSummaryTitle}>Video ready</Text>
                <Text style={styles.helper}>
                  {formatDuration(preparedVideo.durationSeconds)} ·{" "}
                  {formatBytes(preparedVideo.bytes)} · MP4
                </Text>
                {mode === "upload" && (
                  <Text style={styles.importedVideoNote}>
                    Imported video · Duna can process it, but it was not
                    captured with on-court Duna Vision calibration.
                  </Text>
                )}
              </View>
            </View>
          )}

          {mode === "upload" && (
            <ImportedVisionSetupCard
              loading={importedVisionLoading}
              onChange={onImportedVisionChange}
              onEditCourt={onEditImportedCourt}
              onIdentifyPlayers={onIdentifyImportedPlayers}
              setup={importedVision}
            />
          )}

          <View style={styles.field}>
            <Text style={styles.fieldLabel}>Title</Text>
            <Text style={styles.fieldDescription}>
              Make it recognizable in your archive and on a match page.
            </Text>
            <TextInput
              autoCapitalize="sentences"
              maxLength={180}
              onChangeText={(title) => onChange({ ...form, title })}
              placeholder="AVP qualifier · Court 2"
              placeholderTextColor="#8b96a7"
              style={styles.input}
              value={form.title}
            />
          </View>

          <ChoiceRow
            body="This controls where Duna files the video and which defaults it uses."
            label="What are you capturing?"
            onChange={(category) =>
              onChange({
                ...form,
                category,
                association: undefined,
                recordingVisibility:
                  category === "practice"
                    ? "private"
                    : form.recordingVisibility,
                publishedToProfile:
                  category === "practice" ? false : form.publishedToProfile,
              })
            }
            options={[
              {
                label: "Practice",
                value: "practice",
                body: "Private archive by default",
              },
              {
                label: "Event",
                value: "event",
                body: "Connect to event history",
              },
              {
                label: "Match",
                value: "match",
                body: "Show on the match page",
                recommended: true,
              },
              {
                label: "Social",
                value: "social",
                body: "A moment beyond competition",
              },
            ]}
            value={form.category}
          />

          <AssociationPicker
            category={form.category}
            client={client}
            onCreateMatch={onCreateMatch}
            onChange={applyAssociation}
            value={form.association}
          />

          {form.category === "match" && !form.association && (
            <FilmTagsPicker
              onChange={(filmTags) => {
                const before = form.filmTags
                  ? suggestedFilmTitle(form.filmTags)
                  : undefined;
                const untouched =
                  !form.title.trim() || form.title.trim() === before;
                onChange({
                  ...form,
                  filmTags,
                  title: untouched
                    ? (suggestedFilmTitle(filmTags) ?? "")
                    : form.title,
                });
              }}
              pickerPalette={importedPlayerPalette}
              value={form.filmTags}
            />
          )}

          <MobilePlacePicker
            baseUrl={dunaWebUrl}
            label="Venue (optional)"
            onChange={(venue) => onChange({ ...form, venue })}
            value={form.venue}
          />

          {form.category === "practice" ? (
            <View style={styles.privatePracticeCard}>
              <View style={styles.privateIcon}>
                <Text style={styles.privateIconText}>✓</Text>
              </View>
              <View style={styles.flex}>
                <Text style={styles.toggleTitle}>Practice starts private</Text>
                <Text style={styles.toggleBody}>
                  It goes to your private archive. You can publish it later.
                </Text>
              </View>
            </View>
          ) : (
            <ChoiceRow
              body="You can change this later from your archive."
              label="Recording privacy"
              onChange={(recordingVisibility) =>
                onChange({
                  ...form,
                  recordingVisibility,
                  publishedToProfile:
                    recordingVisibility === "public" && form.publishedToProfile,
                })
              }
              options={[
                {
                  label: "Keep private",
                  value: "private",
                  body: "Only you can find it",
                },
                {
                  label: "Public",
                  value: "public",
                  body: "Eligible for Duna pages",
                },
              ]}
              value={form.recordingVisibility}
            />
          )}
          {form.recordingVisibility === "public" && !!form.association && (
            <TideText tone="text-2" variant="phone-meta">
              {linkedPublicHint}
            </TideText>
          )}

          {mode === "upload" && form.recordingVisibility === "public" && (
            <ToggleRow
              body="Show it in the public video section on your player profile."
              label="Publish to profile"
              onChange={(publishedToProfile) =>
                onChange({ ...form, publishedToProfile })
              }
              value={form.publishedToProfile}
            />
          )}

          <ToggleRow
            body="Turn this off for a silent stream or recording."
            label="Include audio"
            onChange={(hasAudio) => onChange({ ...form, hasAudio })}
            value={form.hasAudio}
          />

          <ToggleRow
            body="Share de-identified court geometry, a low-resolution setup frame, and quality signals to improve Duna Vision’s court guidance and video-analysis models. Your full video stays private. Nothing is used for model training without reviewed approval."
            label="Help improve Duna Vision"
            onChange={(contributeCalibration) =>
              onChange({ ...form, contributeCalibration })
            }
            value={form.contributeCalibration}
          />

          <>
            <ChoiceRow
              body={
                mode === "upload"
                  ? "Tell Duna how this video was framed. Landscape usually gives Vision more court context."
                  : "We guide you if the iPhone is held the wrong way. Landscape captures more of a full court."
              }
              label={
                mode === "upload"
                  ? "How was this video framed?"
                  : "How will you hold the phone?"
              }
              onChange={(orientation) => onChange({ ...form, orientation })}
              options={[
                {
                  label: "Landscape",
                  value: "landscape",
                  body: "Best for full-court video",
                  recommended: true,
                },
                {
                  label: "Portrait",
                  value: "portrait",
                  body: "Best for social viewing",
                },
              ]}
              value={form.orientation}
            />
            <ChoiceRow
              body="Official beach is 16 × 8 meters. Short court is useful for junior or adapted play."
              label="Court"
              onChange={(court) =>
                onChange({
                  ...form,
                  courtLengthMeters: court === "full" ? 16 : 12,
                  courtWidthMeters: court === "full" ? 8 : 6,
                })
              }
              options={[
                { label: "Full · 16×8m", value: "full" },
                { label: "Short · 12×6m", value: "short" },
              ]}
              value={form.courtLengthMeters === 16 ? "full" : "short"}
            />
            <ChoiceRow
              body="Match settings are applied automatically when Duna has them."
              label="Net height"
              onChange={(net) =>
                onChange({
                  ...form,
                  netHeightMeters:
                    net === "men" ? 2.43 : net === "women" ? 2.24 : 2.12,
                })
              }
              options={[
                { label: "Men · 2.43m", value: "men" },
                { label: "Women · 2.24m", value: "women" },
                { label: "Juniors · 2.12m", value: "juniors" },
              ]}
              value={
                form.netHeightMeters === 2.43
                  ? "men"
                  : form.netHeightMeters === 2.24
                    ? "women"
                    : "juniors"
              }
            />
            <Text style={styles.disclosure}>
              Junior net heights vary by age and division. Confirm the event’s
              setting when it differs from this default.
            </Text>
          </>
        </ScrollView>
        <View style={styles.modalFooter}>
          <Pressable
            accessibilityRole="button"
            disabled={!valid}
            onPress={onContinue}
            style={[styles.primaryButton, !valid && styles.disabled]}
          >
            <Text style={styles.primaryButtonText}>
              {mode === "upload"
                ? foregroundOnlyUpload
                  ? "Start foreground upload"
                  : "Start upload in background"
                : "Continue to camera guide"}
            </Text>
          </Pressable>
        </View>
      </SafeAreaView>
    </KeyboardAvoidingView>
  );
}

function CourtLine({
  color,
  dashed = false,
  end,
  opacity = 1,
  size,
  start,
  thickness = 2,
}: {
  readonly color: string;
  readonly dashed?: boolean;
  readonly start: { readonly x: number; readonly y: number };
  readonly end: { readonly x: number; readonly y: number };
  readonly opacity?: number;
  readonly size: { readonly width: number; readonly height: number };
  readonly thickness?: number;
}) {
  const startX = start.x * size.width;
  const startY = start.y * size.height;
  const endX = end.x * size.width;
  const endY = end.y * size.height;
  const deltaX = endX - startX;
  const deltaY = endY - startY;
  const length = Math.sqrt(deltaX ** 2 + deltaY ** 2);
  const angle = `${(Math.atan2(deltaY, deltaX) * 180) / Math.PI}deg`;
  return (
    <View
      style={[
        styles.dynamicCourtLine,
        {
          backgroundColor: dashed ? "transparent" : color,
          borderColor: color,
          borderStyle: dashed ? "dashed" : "solid",
          borderTopWidth: dashed ? thickness : 0,
          height: thickness,
          left: (startX + endX) / 2 - length / 2,
          opacity,
          top: (startY + endY) / 2 - thickness / 2,
          transform: [{ rotate: angle }],
          width: length,
        },
      ]}
    />
  );
}

function CourtOverlay({
  forceVisible = false,
  geometry,
  guidance,
}: {
  readonly geometry: CourtGeometry;
  readonly guidance?: CaptureGuidance;
  /** The editor may deliberately begin from an assisted shape. */
  readonly forceVisible?: boolean;
}) {
  const [size, setSize] = useState({ width: 0, height: 0 });
  const onLayout = (event: LayoutChangeEvent) => {
    const { width, height } = event.nativeEvent.layout;
    setSize({ width, height });
  };
  const color = guidance?.acceptable
    ? night.positive
    : guidance?.groundPlaneDetected || geometry.mode !== "automatic"
      ? brand.dune
      : night["on-sf-muted"];
  const points = geometry.corners;
  const [topLeft, topRight, bottomRight, bottomLeft] = points;
  const centerFar = interpolatePoint(topLeft!, topRight!, 0.5);
  const centerNear = interpolatePoint(bottomLeft!, bottomRight!, 0.5);
  const courtCenter = interpolatePoint(centerFar, centerNear, 0.5);
  const safePoints = points.map((point) =>
    interpolatePoint(point, courtCenter, 0.09),
  );
  const hasCourtGeometry = Boolean(
    forceVisible || guidance?.courtDetected || geometry.mode !== "automatic",
  );
  const hasNetEvidence = Boolean(
    !hasCourtGeometry && guidance?.netDetected && geometry.netTopLine,
  );
  const hasFramingGuide = Boolean(
    guidance?.groundPlaneDetected || hasCourtGeometry || hasNetEvidence,
  );
  const alignmentCorners =
    !hasCourtGeometry && guidance?.alignmentCorners?.length === 4
      ? guidance.alignmentCorners
      : undefined;
  const alignmentNetStart = alignmentCorners
    ? interpolatePoint(alignmentCorners[0]!, alignmentCorners[3]!, 0.5)
    : undefined;
  const alignmentNetEnd = alignmentCorners
    ? interpolatePoint(alignmentCorners[1]!, alignmentCorners[2]!, 0.5)
    : undefined;
  const alignmentNetCenter =
    alignmentNetStart && alignmentNetEnd
      ? interpolatePoint(alignmentNetStart, alignmentNetEnd, 0.5)
      : undefined;
  return (
    <View
      onLayout={onLayout}
      pointerEvents="none"
      style={StyleSheet.absoluteFill}
    >
      {size.width > 0 && (
        <>
          {hasCourtGeometry && (
            <>
              {points.map((point, index) => (
                <CourtLine
                  color={color}
                  dashed={
                    ![
                      geometry.edgeVisibility.far,
                      geometry.edgeVisibility.right,
                      geometry.edgeVisibility.near,
                      geometry.edgeVisibility.left,
                    ][index]
                  }
                  end={points[(index + 1) % points.length]!}
                  key={`outside-${index}`}
                  size={size}
                  start={point}
                  thickness={3}
                />
              ))}
              <CourtLine
                color={color}
                dashed
                end={geometry.netLine[1]}
                opacity={0.72}
                size={size}
                start={geometry.netLine[0]}
              />
              <CourtLine
                color={color}
                end={centerNear}
                opacity={0.42}
                size={size}
                start={centerFar}
              />
              {safePoints.map((point, index) => (
                <CourtLine
                  color={color}
                  dashed
                  end={safePoints[(index + 1) % safePoints.length]!}
                  key={`safe-${index}`}
                  size={size}
                  start={point}
                />
              ))}
            </>
          )}
          {alignmentCorners && (
            <>
              {alignmentCorners.map((point, index) => (
                <CourtLine
                  color={brand.dune}
                  dashed
                  end={alignmentCorners[(index + 1) % 4]!}
                  key={`alignment-${index}`}
                  opacity={0.34}
                  size={size}
                  start={point}
                />
              ))}
              <CourtLine
                color={brand.dune}
                dashed
                end={alignmentNetEnd!}
                opacity={0.46}
                size={size}
                start={alignmentNetStart!}
              />
              <View
                style={[
                  captureStyles.netLabel,
                  {
                    left: alignmentNetCenter!.x * size.width - 25,
                    top: alignmentNetCenter!.y * size.height - 13,
                  },
                ]}
              >
                <TideText
                  maxFontSizeMultiplier={1.2}
                  style={{ color: brand.dune }}
                  variant="micro"
                  weight={600}
                >
                  Net
                </TideText>
              </View>
            </>
          )}
          {(hasCourtGeometry || hasNetEvidence) && geometry.netTopLine && (
            <CourtLine
              color={color}
              end={geometry.netTopLine[1]}
              size={size}
              start={geometry.netTopLine[0]}
              thickness={4}
            />
          )}
          {hasCourtGeometry &&
            geometry.netTopLine &&
            geometry.antennaPoints && (
              <>
                <CourtLine
                  color={brand.dune}
                  end={geometry.antennaPoints[0]}
                  size={size}
                  start={geometry.netTopLine[0]}
                  thickness={4}
                />
                <CourtLine
                  color={brand.dune}
                  end={geometry.antennaPoints[1]}
                  size={size}
                  start={geometry.netTopLine[1]}
                  thickness={4}
                />
              </>
            )}
          {hasFramingGuide && (
            <>
              <View
                style={[
                  styles.dynamicHorizon,
                  {
                    backgroundColor: color,
                    top: (guidance?.horizonY ?? 0.16) * size.height,
                  },
                ]}
              />
            </>
          )}
        </>
      )}
    </View>
  );
}

function CalibrationAnchor({
  label,
  onMove,
  point,
  size,
  tone = "court",
}: {
  readonly label: string;
  readonly onMove: (point: CapturePoint) => void;
  readonly point: CapturePoint;
  readonly size: { readonly width: number; readonly height: number };
  readonly tone?: "court" | "net" | "antenna";
}) {
  const start = useRef(point);
  const pointRef = useRef(point);
  const onMoveRef = useRef(onMove);
  const sizeRef = useRef(size);
  pointRef.current = point;
  onMoveRef.current = onMove;
  sizeRef.current = size;
  const responder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onStartShouldSetPanResponderCapture: () => true,
        onMoveShouldSetPanResponderCapture: () => true,
        onPanResponderGrant: () => {
          start.current = pointRef.current;
        },
        onPanResponderMove: (_event, gesture) => {
          const currentSize = sizeRef.current;
          if (currentSize.width <= 0 || currentSize.height <= 0) return;
          // Beyond the frame a short drag carries the point much further.
          onMoveRef.current(
            draggedAnchorPoint(
              start.current,
              gesture.dx / currentSize.width,
              gesture.dy / currentSize.height,
            ),
          );
        },
        onPanResponderTerminationRequest: () => false,
      }),
    [],
  );
  const display = anchorScreenPoint(point);
  const offscreen = !isCapturePointVisible(point);
  const ring =
    tone === "net"
      ? brand.dune
      : tone === "antenna"
        ? brand.hardwood
        : brand.salt;
  return (
    <View
      {...responder.panHandlers}
      accessibilityLabel={`${label} ${offscreen ? "outside the current frame" : "anchor"}`}
      accessibilityRole="adjustable"
      style={[
        captureStyles.anchor,
        { borderColor: ring },
        offscreen && captureStyles.anchorOffscreen,
        {
          left: display.x * size.width - 27,
          top: display.y * size.height - 27,
        },
      ]}
    >
      <View style={[captureStyles.anchorCore, { backgroundColor: ring }]} />
      <View pointerEvents="none" style={captureStyles.anchorLabel}>
        <TideText
          maxFontSizeMultiplier={1.2}
          numberOfLines={1}
          style={{ color: night["on-sf"] }}
          variant="micro"
          weight={600}
        >
          {label}
        </TideText>
      </View>
    </View>
  );
}

function defaultNetTop(geometry: CourtGeometry): CourtGeometry {
  const rise = 0.15;
  const netTopLine = [
    { x: geometry.netLine[0].x, y: geometry.netLine[0].y - rise },
    { x: geometry.netLine[1].x, y: geometry.netLine[1].y - rise },
  ] as const;
  return {
    ...geometry,
    netTopLine,
    edgeVisibility: edgeVisibility(geometry.corners, netTopLine),
    mode: "manual",
  };
}

function CourtCalibrationEditor({
  automaticGeometry,
  geometry,
  guidance,
  onCancel,
  onChange,
  onSave,
}: {
  readonly automaticGeometry: CourtGeometry;
  readonly geometry: CourtGeometry;
  readonly guidance?: CaptureGuidance;
  readonly onCancel: () => void;
  readonly onChange: (geometry: CourtGeometry) => void;
  readonly onSave: () => void;
}) {
  const [size, setSize] = useState({ width: 0, height: 0 });
  const hasNet = Boolean(geometry.netTopLine);
  const presets: readonly {
    readonly label: string;
    readonly selected?: boolean;
    readonly disabled?: boolean;
    readonly apply: () => void;
  }[] = [
    { label: "Auto detect", apply: () => onChange(automaticGeometry) },
    {
      label: "Near line off-screen",
      apply: () => onChange(withNearLineOffscreen(geometry)),
    },
    {
      label: "Near line further",
      apply: () => onChange(shiftNearLine(geometry, nearLineStep)),
    },
    {
      label: "Near line closer",
      apply: () => onChange(shiftNearLine(geometry, -nearLineStep)),
    },
    {
      label: "All lines visible",
      apply: () => onChange(withFullCourtVisible(geometry)),
    },
    {
      label: hasNet ? "Clear net" : "Mark net top",
      selected: hasNet,
      apply: () =>
        onChange(
          hasNet
            ? {
                ...geometry,
                netTopLine: undefined,
                antennaPoints: undefined,
                edgeVisibility: edgeVisibility(geometry.corners),
                mode: "manual",
              }
            : defaultNetTop(geometry),
        ),
    },
    {
      label: "Antennas",
      selected: Boolean(geometry.antennaPoints),
      disabled: !hasNet,
      apply: () => onChange(toggleAntennas(geometry, !geometry.antennaPoints)),
    },
  ];
  return (
    <ThemeOverride theme="dark">
      <View
        onLayout={(event) => {
          const { width, height } = event.nativeEvent.layout;
          setSize({ width, height });
        }}
        style={captureStyles.editor}
      >
        <View pointerEvents="none" style={captureStyles.editorShade} />
        <CourtOverlay forceVisible geometry={geometry} guidance={guidance} />
        {size.width > 0 &&
          geometry.corners.map((corner, index) => (
            <CalibrationAnchor
              key={`corner-${index}`}
              label={
                ["Far left", "Far right", "Near right", "Near left"][index]!
              }
              onMove={(next) =>
                onChange(
                  moveCourtCorner(geometry, index as CourtCornerIndex, next),
                )
              }
              point={corner}
              size={size}
            />
          ))}
        {size.width > 0 &&
          geometry.netTopLine?.map((anchor, index) => (
            <CalibrationAnchor
              key={`net-${index}`}
              label={index === 0 ? "Net left" : "Net right"}
              onMove={(next) =>
                onChange(moveNetTopAnchor(geometry, index as 0 | 1, next))
              }
              point={anchor}
              size={size}
              tone="net"
            />
          ))}
        {size.width > 0 && geometry.netTopLine && (
          <CalibrationAnchor
            label="Move net"
            onMove={(next) => onChange(moveNetTopLine(geometry, next))}
            point={interpolatePoint(
              geometry.netTopLine[0],
              geometry.netTopLine[1],
              0.5,
            )}
            size={size}
            tone="net"
          />
        )}
        {size.width > 0 &&
          geometry.antennaPoints?.map((anchor, index) => (
            <CalibrationAnchor
              key={`antenna-${index}`}
              label={index === 0 ? "Antenna left" : "Antenna right"}
              onMove={(next) =>
                onChange(moveAntennaAnchor(geometry, index as 0 | 1, next))
              }
              point={anchor}
              size={size}
              tone="antenna"
            />
          ))}
        <SafeAreaView pointerEvents="box-none" style={captureStyles.editorUi}>
          <View style={captureStyles.top}>
            <Pressable
              accessibilityLabel="Cancel court changes"
              accessibilityRole="button"
              onPress={() => {
                void Haptics.selectionAsync();
                onCancel();
              }}
              style={({ pressed }) => [
                captureStyles.glassPill,
                captureStyles.topPill,
                pressed && captureStyles.pressed,
              ]}
            >
              <TideText
                style={{ color: night["on-sf"] }}
                variant="phone-meta"
                weight={600}
              >
                Cancel
              </TideText>
            </Pressable>
            <View style={[captureStyles.glassPill, captureStyles.status]}>
              <TideText
                accessibilityRole="header"
                maxFontSizeMultiplier={1.4}
                numberOfLines={1}
                style={{ color: night["on-sf"] }}
                variant="phone-meta"
                weight={600}
              >
                Match the real lines
              </TideText>
            </View>
            <Pressable
              accessibilityLabel="Save court lines"
              accessibilityRole="button"
              onPress={onSave}
              style={({ pressed }) => [
                captureStyles.solidPill,
                captureStyles.topPill,
                pressed && captureStyles.pressed,
              ]}
            >
              <Icon color={brand["night-court"]} name="check" size="inline" />
              <TideText
                style={{ color: brand["night-court"] }}
                variant="phone-meta"
                weight={600}
              >
                Save
              </TideText>
            </Pressable>
          </View>
          <View style={[captureStyles.pane, captureStyles.editorBottom]}>
            <TideText
              style={{ color: night["on-sf-muted"] }}
              variant="phone-meta"
            >
              Drag the court corners, net tape and antenna tips. Past the edge
              of the screen a corner moves faster, so a short drag pushes it
              well beyond the frame. "Near line further" slides the near line
              out along the sidelines.
            </TideText>
            <ScrollView
              contentContainerStyle={captureStyles.presets}
              horizontal
              showsHorizontalScrollIndicator={false}
            >
              {presets.map((preset) => (
                <Pressable
                  accessibilityLabel={preset.label}
                  accessibilityRole="button"
                  accessibilityState={{
                    disabled: Boolean(preset.disabled),
                    selected: Boolean(preset.selected),
                  }}
                  disabled={preset.disabled}
                  key={preset.label}
                  onPress={() => {
                    void Haptics.selectionAsync();
                    preset.apply();
                  }}
                  style={({ pressed }) => [
                    preset.selected
                      ? captureStyles.solidPill
                      : captureStyles.glassPill,
                    preset.disabled && captureStyles.disabled,
                    pressed && captureStyles.pressed,
                  ]}
                >
                  <TideText
                    style={{
                      color: preset.selected
                        ? brand["night-court"]
                        : night["on-sf"],
                    }}
                    variant="phone-meta"
                    weight={600}
                  >
                    {preset.label}
                  </TideText>
                </Pressable>
              ))}
            </ScrollView>
            <View style={captureStyles.rowBetween}>
              <TideText
                style={{ color: night["on-sf"] }}
                variant="phone-meta"
                weight={600}
              >
                {`${visibleCornerCount(geometry)}/4 corners visible · ${
                  hasNet ? "net marked" : "net not marked"
                }`}
              </TideText>
              <StatusChip size="sm">
                {geometry.mode === "automatic"
                  ? "Automatic"
                  : geometry.mode === "assisted"
                    ? "Assisted"
                    : "Manual"}
              </StatusChip>
            </View>
          </View>
        </SafeAreaView>
      </View>
    </ThemeOverride>
  );
}

type CaptureNoticeTone = "error" | "info" | "success" | "warning";

interface CaptureNotice {
  readonly id: number;
  readonly message: string;
  readonly tone: CaptureNoticeTone;
}

/** Closes whichever camera is open: the recorder or the live broadcaster. */
function releaseCamera(): void {
  VideoCapture?.releasePreview();
  Recorder?.release();
}

function CaptureExperience({
  client,
  form,
  mode,
  networkPreferences,
  onActiveChange,
  onClose,
  onFallbackToRecord,
  onFinished,
  onRecorded,
  onRecordingStarted,
  onRestartOrientation,
  preferSrt,
}: {
  readonly client: DunaApiClient;
  readonly form: CaptureForm;
  readonly mode: "live" | "record";
  readonly networkPreferences: VideoNetworkPreferences;
  readonly onActiveChange: (active: boolean) => void;
  readonly onClose: () => void;
  readonly onFallbackToRecord: () => void;
  readonly onFinished: () => Promise<void>;
  /** The first frame is in the file. Must not delay or fail the recording. */
  readonly onRecordingStarted?: () => void;
  readonly onRecorded: (
    video: PreparedVideo,
    calibration: DunaCourtCalibration,
    visionSessionId?: string,
  ) => void;
  readonly onRestartOrientation: (
    orientation: "landscape" | "portrait",
  ) => void;
  readonly preferSrt: boolean;
}) {
  const { height, width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const isLandscapeViewport = width > height;
  // The recorder's picture is 16:9. It is shown whole, centred, with the
  // court outline and the corner editor laid over exactly that rectangle,
  // so a point on the outline is the same point in the saved video.
  const frameBox = useMemo(() => {
    const aspect = form.orientation === "landscape" ? 16 / 9 : 9 / 16;
    const boxWidth = Math.min(width, height * aspect);
    const boxHeight = boxWidth / aspect;
    return {
      height: boxHeight,
      left: (width - boxWidth) / 2,
      overflow: "hidden",
      position: "absolute",
      top: (height - boxHeight) / 2,
      width: boxWidth,
    } as const;
  }, [form.orientation, height, width]);
  const labels = useMemo(() => teamLabels(form), [form]);
  const matchId =
    form.association?.type === "match" ? form.association.id : undefined;
  const initialScore = useMemo<VisionScore>(
    () => ({
      setIndex: 0,
      sets: [{ a: 0, b: 0 }],
      status: "not-started",
    }),
    [],
  );
  const [permissionsReady, setPermissionsReady] = useState(false);
  const [guidance, setGuidance] = useState<CourtGuidance>();
  const [automaticGeometry, setAutomaticGeometry] = useState<CourtGeometry>(
    geometryFromGuidance(undefined),
  );
  const [courtGeometry, setCourtGeometry] = useState<CourtGeometry>(
    geometryFromGuidance(undefined),
  );
  const [calibrationDraft, setCalibrationDraft] = useState<CourtGeometry>();
  const [captureError, setCaptureError] = useState<string>();
  const [captureNotice, setCaptureNotice] = useState<CaptureNotice>();
  const [busy, setBusy] = useState(false);
  const [streamState, setStreamState] = useState<
    "preview" | "connecting" | "live" | "stopped"
  >("preview");
  const [streamTransport, setStreamTransport] = useState<"srt" | "rtmps">();
  const [session, setSession] = useState<LiveVideoSession>();
  const [recording, setRecording] = useState(false);
  const isActive =
    recording || streamState === "connecting" || streamState === "live";
  const [orientationLockState, setOrientationLockState] = useState<
    "locking" | "ready" | "unavailable"
  >("locking");
  const [reviewing, setReviewing] = useState(false);
  const [recordingVisibility, setRecordingVisibility] =
    useState<RecordingVisibility>(form.recordingVisibility);
  const [publishProfile, setPublishProfile] = useState(form.publishedToProfile);
  const [removeMusic, setRemoveMusic] = useState(false);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [visionAccess, setVisionAccess] = useState<VisionSessionAccess>();
  const [visionSession, setVisionSession] = useState<VisionSession>();
  const [visionSettings, setVisionSettings] = useState<VisionSettings>({
    captureMode: mode,
    courtWidthMeters: form.courtWidthMeters,
    courtLengthMeters: form.courtLengthMeters,
    netHeightMeters: form.netHeightMeters,
    cameraHeightMeters: 2.1,
    overlayScoreboard: true,
    teamA: labels.teamA,
    teamB: labels.teamB,
    program: {
      scoreboardVisible: true,
      score: initialScore,
    },
  });
  const [visionScore, setVisionScore] = useState<VisionScore>(initialScore);
  const [matchScoring, setMatchScoring] = useState<MatchScoringState>();
  const [showRemote, setShowRemote] = useState(false);
  /** What the sheet's code is for: a remote control, or another camera. */
  const [remoteView, setRemoteView] = useState<"remote" | "camera">("remote");
  // Another phone can film the same match: the code opens Duna there on
  // "Film this match". Only an event's match has a page to send it to.
  const cameraMatch =
    form.association?.type === "match" && form.association.eventSlug
      ? { id: form.association.id, slug: form.association.eventSlug }
      : undefined;
  // The code another phone scans to film this match as this person's guest.
  // It is made only when the person asks for it and works for a few minutes.
  const [cameraCode, setCameraCode] = useState<CameraCode>({ kind: "none" });
  useEffect(() => {
    if (cameraCode.kind !== "ready") return;
    const timer = setTimeout(
      () => setCameraCode({ kind: "none" }),
      Math.max(0, Date.parse(cameraCode.expiresAt) - Date.now()),
    );
    return () => clearTimeout(timer);
  }, [cameraCode]);
  // A broadcast that is on its match as a camera says so once a minute, so
  // the match does not keep showing it live after the phone has gone.
  const liveCameraVideoId = session?.matchCamera?.joined
    ? session.video.id
    : undefined;
  useEffect(() => {
    if (!liveCameraVideoId) return;
    return startCameraCheckIn(liveCameraVideoId, {
      touch: (input) => client.player.touchMatchCamera.mutate(input),
      every: (run, ms) => setInterval(run, ms),
      cancel: (timer) => clearInterval(timer as ReturnType<typeof setInterval>),
    });
  }, [client, liveCameraVideoId]);
  const createCameraCode = async () => {
    if (!cameraMatch || cameraCode.kind === "creating") return;
    setCameraCode({ kind: "creating" });
    try {
      const minted = await client.player.live.streams.mintJoinToken.mutate({
        matchId: cameraMatch.id,
        confirmed: true,
        idempotencyKey: idempotencyKey(),
      });
      setCameraCode(
        !minted.minted
          ? { kind: "refused", message: minted.message }
          : minted.token
            ? {
                kind: "ready",
                token: minted.token,
                expiresAt: minted.joinToken.expiresAt,
              }
            : { kind: "failed" },
      );
    } catch {
      setCameraCode({ kind: "failed" });
    }
  };
  const secondCameraUrl = cameraMatch
    ? secondCameraLink({
        webUrl: dunaWebUrl,
        slug: cameraMatch.slug,
        matchId: cameraMatch.id,
        joinToken: cameraCode.kind === "ready" ? cameraCode.token : undefined,
      })
    : undefined;
  const [previewHidden, setPreviewHidden] = useState(false);
  const [captureHealth, setCaptureHealth] = useState<CaptureHealth>();
  const [replayBusy, setReplayBusy] = useState(false);
  const [measuringHeight, setMeasuringHeight] = useState(false);
  const activeRef = useRef(false);
  const expectedStreamStopRef = useRef(false);
  const finalizingInterruptedStreamRef = useRef(false);
  const busyRef = useRef(false);
  const permissionRef = useRef(false);
  const sessionRef = useRef<VisionSession | undefined>(undefined);
  const liveSessionRef = useRef<LiveVideoSession | undefined>(undefined);
  const settingsRef = useRef(visionSettings);
  /** Match events this phone and its Watch sent (lowercased ids), so the
   * Watch can tell another live scorer apart from itself. */
  const ownMatchEventIds = useRef(new Set<string>());
  const geometryRef = useRef(courtGeometry);
  const guidanceRef = useRef<CaptureGuidance | undefined>(undefined);
  /** What the recording engine's court finder last reported. */
  const courtRef = useRef<CourtObservation | undefined>(undefined);
  const recorderStatusRef = useRef<
    Parameters<typeof healthFromStatus>[0] | undefined
  >(undefined);
  const lastHealthMessageRef = useRef<string | undefined>(undefined);
  const manualCalibrationRef = useRef(false);
  const scoreRef = useRef<VisionScore>(initialScore);
  const scoreUpdatedAtRef = useRef<string | undefined>(undefined);
  const elapsedRef = useRef(0);
  const captureStartedAtMs = useRef<number | undefined>(undefined);
  const previewUploadBusy = useRef(false);
  const watchEventChain = useRef<Promise<void>>(Promise.resolve());
  const visionCreation = useRef<Promise<void> | undefined>(undefined);
  const remoteCommand = useRef<string | undefined>(undefined);
  const remoteScoreCommand = useRef<string | undefined>(undefined);
  const remoteMatchScoreCommand = useRef<string | undefined>(undefined);
  const remoteReplayCommand = useRef<string | undefined>(undefined);
  const startRef = useRef<() => void>(() => undefined);
  const stopRef = useRef<() => void>(() => undefined);
  const captureNoticeOpacity = useRef(new Animated.Value(0)).current;
  const captureNoticeTranslateY = useRef(new Animated.Value(-8)).current;
  const captureNoticeTimer = useRef<ReturnType<typeof setTimeout> | undefined>(
    undefined,
  );

  const showCaptureNotice = useCallback(
    (message: string, tone: CaptureNoticeTone = "info") => {
      if (captureNoticeTimer.current) {
        clearTimeout(captureNoticeTimer.current);
      }
      captureNoticeOpacity.stopAnimation();
      captureNoticeTranslateY.stopAnimation();
      captureNoticeOpacity.setValue(0);
      captureNoticeTranslateY.setValue(-8);
      setCaptureNotice({ id: Date.now(), message, tone });
      Animated.parallel([
        Animated.timing(captureNoticeOpacity, {
          duration: 180,
          toValue: 1,
          useNativeDriver: true,
        }),
        Animated.timing(captureNoticeTranslateY, {
          duration: 180,
          toValue: 0,
          useNativeDriver: true,
        }),
      ]).start();
      captureNoticeTimer.current = setTimeout(() => {
        Animated.parallel([
          Animated.timing(captureNoticeOpacity, {
            duration: 400,
            toValue: 0,
            useNativeDriver: true,
          }),
          Animated.timing(captureNoticeTranslateY, {
            duration: 400,
            toValue: -4,
            useNativeDriver: true,
          }),
        ]).start(({ finished }) => {
          if (finished) setCaptureNotice(undefined);
        });
      }, 1_600);
    },
    [captureNoticeOpacity, captureNoticeTranslateY],
  );
  const reportCaptureError = useCallback(
    (message: string) => {
      setCaptureError(message);
      showCaptureNotice(message, "error");
    },
    [showCaptureNotice],
  );

  useEffect(
    () => () => {
      if (captureNoticeTimer.current) {
        clearTimeout(captureNoticeTimer.current);
      }
      captureNoticeOpacity.stopAnimation();
      captureNoticeTranslateY.stopAnimation();
    },
    [captureNoticeOpacity, captureNoticeTranslateY],
  );

  sessionRef.current = visionSession;
  settingsRef.current = visionSettings;
  geometryRef.current = courtGeometry;
  guidanceRef.current = guidance;
  scoreRef.current = visionScore;
  elapsedRef.current = elapsedSeconds;
  permissionRef.current = permissionsReady;
  busyRef.current = busy;

  useEffect(() => {
    onActiveChange(isActive || busy);
    return () => onActiveChange(false);
  }, [busy, isActive, onActiveChange]);

  useEffect(() => {
    if (Platform.OS !== "android") return;
    return BackHandler.addEventListener("hardwareBackPress", () => {
      if (showRemote) {
        setShowRemote(false);
        return true;
      }
      if (calibrationDraft) {
        setCalibrationDraft(undefined);
        return true;
      }
      return isActive || busy;
    }).remove;
  }, [busy, calibrationDraft, isActive, showRemote]);

  useEffect(() => {
    if (Platform.OS === "web") {
      setOrientationLockState("unavailable");
      return;
    }
    let active = true;
    let previousLock: ScreenOrientation.OrientationLock | undefined;
    const requestedLock =
      form.orientation === "landscape"
        ? ScreenOrientation.OrientationLock.LANDSCAPE
        : ScreenOrientation.OrientationLock.PORTRAIT_UP;
    void (async () => {
      try {
        previousLock = await ScreenOrientation.getOrientationLockAsync();
        await ScreenOrientation.lockAsync(requestedLock);
        if (active) setOrientationLockState("ready");
      } catch {
        // The physical-orientation guidance remains useful on an older build
        // or a platform which declines a runtime orientation lock.
        if (active) setOrientationLockState("unavailable");
      }
    })();
    return () => {
      active = false;
      if (previousLock !== undefined) {
        void ScreenOrientation.lockAsync(previousLock).catch(() => undefined);
      } else {
        void ScreenOrientation.unlockAsync().catch(() => undefined);
      }
    };
  }, [form.orientation]);

  const updateSessionState = useCallback((next: VisionSession) => {
    sessionRef.current = next;
    settingsRef.current = next.settings;
    setVisionSession(next);
    setVisionSettings(next.settings);
    if (
      next.settings.program?.score &&
      !(activeRef.current && scoreUpdatedAtRef.current)
    ) {
      scoreRef.current = next.settings.program.score;
      setVisionScore(next.settings.program.score);
    }
    if (next.settings.corners?.length === 4) {
      const nextGeometry = geometryFromGuidance(guidanceRef.current, {
        corners: next.settings.corners,
        netLine: next.settings.netLine,
        netTopLine: next.settings.netTopLine,
        antennaPoints: next.settings.antennaPoints,
        nearLineVisible: next.settings.nearLineVisible,
        edgeVisibility: next.settings.edgeVisibility,
        calibrationMode: next.settings.calibrationMode,
      });
      manualCalibrationRef.current = nextGeometry.mode !== "automatic";
      geometryRef.current = nextGeometry;
      setCourtGeometry(nextGeometry);
    }
  }, []);

  useEffect(() => {
    // A recording is a clean camera original: the score is laid over it at
    // playback from the timeline, never burned in. Only a live broadcast
    // has graphics mixed into the picture.
    if (!VideoCapture || mode !== "live") return;
    const score =
      activeRef.current || !matchScoring
        ? visionScore
        : compactScore(matchScoring.score);
    const currentSet = score.sets[
      Math.min(score.setIndex, score.sets.length - 1)
    ] ?? {
      a: 0,
      b: 0,
    };
    const sponsor = visionSettings.program?.sponsor;
    void VideoCapture.updateProgramState(
      JSON.stringify({
        teamA: visionSettings.teamA,
        teamB: visionSettings.teamB,
        scoreA: currentSet.a,
        scoreB: currentSet.b,
        setLabel: `SET ${score.setIndex + 1}`,
        scoreboardVisible:
          visionSettings.overlayScoreboard &&
          (visionSettings.program?.scoreboardVisible ?? true),
        sponsorHeadline: sponsor?.headline,
        sponsorBody: sponsor?.body,
        sponsorVisible: sponsor?.active ?? false,
      }),
    ).catch((error: unknown) => {
      showCaptureNotice(
        `Program graphics are unavailable: ${displayError(error)}`,
        "warning",
      );
    });
  }, [matchScoring, mode, showCaptureNotice, visionScore, visionSettings]);

  useEffect(() => {
    const current = sessionRef.current;
    if (
      !current ||
      current.status === "ended" ||
      current.status === "expired"
    ) {
      return;
    }
    const currentScore = current.settings.program?.score;
    if (JSON.stringify(currentScore) === JSON.stringify(visionScore)) return;
    const timer = setTimeout(() => {
      const latest = sessionRef.current;
      if (!latest) return;
      const settings: VisionSettings = {
        ...latest.settings,
        program: {
          ...latest.settings.program,
          scoreboardVisible:
            latest.settings.program?.scoreboardVisible ??
            latest.settings.overlayScoreboard,
          score: visionScore,
        },
      };
      void client.player.updateVisionSession
        .mutate({ sessionId: latest.id, settings })
        .then(updateSessionState)
        .catch(() => undefined);
    }, 300);
    return () => clearTimeout(timer);
  }, [client, updateSessionState, visionScore]);

  useEffect(() => {
    let active = true;
    const creation = client.player.createVisionSession
      .mutate({
        title: form.title,
        matchId,
        settings: visionSettings,
        idempotencyKey: idempotencyKey(),
      })
      .then((created) => {
        if (!active) return;
        setVisionAccess(created);
        updateSessionState(created.session);
      })
      .catch((error) => {
        if (active) {
          showCaptureNotice(
            `Remote, Watch tagging, and timed overlays are unavailable: ${displayError(error)}`,
            "warning",
          );
        }
      });
    visionCreation.current = creation;
    void creation;
    return () => {
      active = false;
    };
    // The capture form is frozen while this screen is mounted.
  }, [client, matchId, showCaptureNotice, updateSessionState]);

  useEffect(() => {
    if (mode === "record") {
      let active = true;
      void openRecorder({
        audioEnabled: form.hasAudio,
        orientation: form.orientation,
      })
        .then(() => {
          if (!active) return;
          setCaptureError(undefined);
          setPermissionsReady(true);
        })
        .catch((error) => {
          if (active) reportCaptureError(displayError(error));
        });
      return () => {
        active = false;
      };
    }
    if (!VideoCapture) {
      reportCaptureError("Live video is unavailable in this build.");
      return;
    }
    const capture = VideoCapture;
    let active = true;
    void capture
      .requestPermissions(form.hasAudio)
      .then(async (permissions) => {
        if (!permissions.camera || !permissions.audio) {
          throw new Error(
            form.hasAudio
              ? "Camera and microphone access are required for this setup."
              : "Camera access is required for this setup.",
          );
        }
        await capture.preparePreview(form.hasAudio);
        if (active) {
          setCaptureError(undefined);
          setPermissionsReady(true);
        }
      })
      .catch((error) => {
        if (active) reportCaptureError(displayError(error));
      });
    return () => {
      active = false;
    };
  }, [form.hasAudio, form.orientation, mode, reportCaptureError]);

  useEffect(() => {
    if (streamState !== "live" && !recording) return;
    const timer = setInterval(
      () => setElapsedSeconds((current) => current + 1),
      1_000,
    );
    return () => clearInterval(timer);
  }, [recording, streamState]);

  useEffect(() => {
    if (!matchId) return;
    let active = true;
    const loadScore = async () => {
      try {
        const next = await client.player.matchScoringState.query({ matchId });
        if (!active) return;
        setMatchScoring(next);
        // Once capture is active, Watch or second-screen actions own score
        // recency. A lagging match projection may update format/authority, but
        // it must not repaint an older score back onto the phone and Watch.
        if (activeRef.current && scoreUpdatedAtRef.current) return;
        const compact = compactScore(next.score);
        scoreRef.current = compact;
        setVisionScore(compact);
      } catch {
        // A linked match may not have entered live scoring yet. Watch scoring
        // still remains durable in the Duna Vision timeline.
      }
    };
    void loadScore();
    const timer = setInterval(() => void loadScore(), 3_000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [client, matchId]);

  const calibration = (): RecordedCourtCalibration => {
    const locked =
      mode === "live" ? VideoCapture?.lockCalibration() : undefined;
    const settings = settingsRef.current;
    const geometry = geometryRef.current;
    const base = locked ?? {
      courtWidthMeters: form.courtWidthMeters,
      courtLengthMeters: form.courtLengthMeters,
      netHeightMeters: form.netHeightMeters,
      preferredOrientation: form.orientation,
      qualityGrade: guidance?.qualityGrade ?? "poor",
      qualityScore: guidance?.qualityScore ?? 0,
      confidence: guidance?.confidence ?? 0,
      warnings: guidance?.warnings ?? ["Camera calibration was unavailable"],
      corners: guidance?.corners,
      horizonY: guidance?.horizonY,
      projectionSource: guidance?.projectionSource,
      lidarAvailable: guidance?.lidarAvailable,
      groundPlaneDetected: guidance?.groundPlaneDetected,
      courtDetected: guidance?.courtDetected,
      foregroundObstructionLikely: guidance?.foregroundObstructionLikely,
      cameraHeightMeters: guidance?.cameraHeightMeters,
      deviceOrientation: guidance?.deviceOrientation,
      orientationMatches: guidance?.orientationMatches,
      trackingState: guidance?.trackingState,
      deviceAttitude: guidance?.deviceAttitude,
      lens: guidance?.lens,
      zoomFactor: guidance?.zoomFactor,
      calibratedAt: guidance?.calibratedAt ?? new Date().toISOString(),
      acceptable: guidance?.acceptable ?? false,
    };
    const hasCourtEvidence = Boolean(
      guidance?.courtDetected ||
      guidance?.netDetected ||
      geometry.mode !== "automatic",
    );
    // The court's size comes from evidence when there is any (a LiDAR
    // height or a clearly read net); otherwise from what the player chose.
    const found = mode === "record" ? courtRef.current : undefined;
    const size = found?.sizeCertain
      ? courtDimensions(found.size)
      : courtDimensions(courtSizeForLength(settings.courtLengthMeters));
    const recorded: Partial<RecordedCourtCalibration> =
      mode === "record"
        ? {
            ...size,
            netHeightMeters: found?.netHeightSeen
              ? found.netHeightMeters
              : settings.netHeightMeters,
            courtSize: courtSizeForLength(size.courtLengthMeters),
            courtSizeCertain: found?.sizeCertain ?? false,
            netHeightSeen: found?.netHeightSeen ?? false,
            needsConfirmation: found?.needsConfirmation,
            gravity: found?.gravity,
            focalLengthOverWidth: found?.focalLengthOverWidth,
          }
        : {};
    return {
      ...base,
      courtWidthMeters: settings.courtWidthMeters,
      courtLengthMeters: settings.courtLengthMeters,
      netHeightMeters: settings.netHeightMeters,
      ...recorded,
      preferredOrientation: form.orientation,
      corners: hasCourtEvidence ? geometry.corners : undefined,
      netLine: hasCourtEvidence ? geometry.netLine : undefined,
      netTopLine: hasCourtEvidence ? geometry.netTopLine : undefined,
      antennaPoints: hasCourtEvidence ? geometry.antennaPoints : undefined,
      visibleCornerCount: hasCourtEvidence ? visibleCornerCount(geometry) : 0,
      nearLineVisible: hasCourtEvidence && geometry.nearLineVisible,
      partialCourt: !hasCourtEvidence || visibleCornerCount(geometry) < 4,
      edgeVisibility: hasCourtEvidence ? geometry.edgeVisibility : undefined,
      netDetected: hasCourtEvidence && Boolean(geometry.netTopLine),
      antennaDetected: hasCourtEvidence && Boolean(geometry.antennaPoints),
      calibrationMode: geometry.mode,
      modelVersion: guidance?.modelVersion ?? "court-v5-obstruction-2026-09-02",
    };
  };

  const appendPhoneEvent = async (
    type:
      | "recording-started"
      | "favorite"
      | "recording-stopped"
      | "calibration-updated"
      | "review-marker",
    label?: string,
    occurredAt = new Date(),
    payload?: Record<string, unknown>,
  ) => {
    const current = sessionRef.current;
    if (!current) return;
    const event: VisionTimelineEvent = {
      id: Crypto.randomUUID(),
      sessionId: current.id,
      source: "iphone",
      type,
      elapsedMs:
        type === "recording-started" || !captureStartedAtMs.current
          ? 0
          : Math.min(
              43_200_000,
              Math.max(0, occurredAt.getTime() - captureStartedAtMs.current),
            ),
      occurredAt: occurredAt.toISOString(),
      score: scoreRef.current,
      label,
      payload,
    };
    await client.player.appendVisionTimelineEvents.mutate({
      sessionId: current.id,
      events: [event],
    });
  };

  const saveCalibration = async () => {
    const nextGeometry = calibrationDraft;
    if (!nextGeometry) return;
    manualCalibrationRef.current = nextGeometry.mode !== "automatic";
    geometryRef.current = nextGeometry;
    setCourtGeometry(nextGeometry);
    setCalibrationDraft(undefined);
    const nextSettings: VisionSettings = {
      ...settingsRef.current,
      ...geometrySettings(nextGeometry),
    };
    settingsRef.current = nextSettings;
    setVisionSettings(nextSettings);
    if (mode === "record" && Recorder) {
      if (nextGeometry.mode === "automatic") {
        // Back to letting Duna find it.
        Recorder.setCourtDetection(true);
      } else {
        // The engine works out the camera's height and position from the
        // marked corners, so analysis gets the same data either way.
        const solved = await Recorder.setCourtCorners(
          nextGeometry.corners,
          courtSizeForLength(nextSettings.courtLengthMeters),
        ).catch(() => null);
        if (solved) {
          courtRef.current = solved;
          const marked = guidanceFromCourt({
            court: solved,
            status: recorderStatusRef.current,
            orientation: form.orientation,
            now: new Date(),
          });
          guidanceRef.current = marked;
          setGuidance(marked);
        } else {
          showCaptureNotice(
            "Those corners do not make a court from here. Check each one sits on a corner of the lines.",
            "warning",
          );
        }
      }
    }
    try {
      if (!sessionRef.current) await visionCreation.current;
      const current = sessionRef.current;
      if (current) {
        const next = await client.player.updateVisionSession.mutate({
          sessionId: current.id,
          settings: nextSettings,
        });
        updateSessionState(next);
        await appendPhoneEvent(
          "calibration-updated",
          `${nextGeometry.mode} court calibration saved`,
          new Date(),
          {
            ...geometrySettings(nextGeometry),
            visibleCornerCount: visibleCornerCount(nextGeometry),
          },
        );
      }
      showCaptureNotice(
        nextGeometry.nearLineVisible
          ? "Court and net calibration saved."
          : "Calibration saved with the near line outside the frame.",
        "success",
      );
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    } catch (error) {
      showCaptureNotice(
        `Calibration is saved on this iPhone but remote sync is waiting: ${displayError(error)}`,
        "warning",
      );
    }
  };

  const updateVisionStatus = async (
    status: "recording" | "ended",
  ): Promise<void> => {
    const current = sessionRef.current;
    if (!current) return;
    try {
      const next = await client.player.updateVisionSession.mutate({
        sessionId: current.id,
        status,
      });
      updateSessionState(next);
    } catch (error) {
      showCaptureNotice(
        `Vision status did not sync: ${displayError(error)}`,
        "warning",
      );
    }
  };

  const dimPreview = (dimmed: boolean) => {
    if (mode === "record") {
      void Recorder?.setPreviewDimmed(dimmed).catch(() => undefined);
    } else {
      VideoCapture?.setPreviewDimmed(dimmed);
    }
  };

  const start = async () => {
    if (busyRef.current || activeRef.current) return;
    if (mode === "record" ? !Recorder : !VideoCapture) return;
    if (guidanceRef.current?.orientationMatches === false) {
      const required = form.orientation;
      const actual = guidanceRef.current.deviceOrientation;
      reportCaptureError(
        `Rotate your phone to ${required} to start, or restart this recording in ${actual === "unknown" || !actual ? "the phone's current" : actual} mode.`,
      );
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
      return;
    }
    busyRef.current = true;
    onActiveChange(true);
    setBusy(true);
    setCaptureError(undefined);
    let createdSession: LiveVideoSession | undefined;
    try {
      expectedStreamStopRef.current = false;
      if (!sessionRef.current) await visionCreation.current;
      setElapsedSeconds(0);
      let startedAt: Date;
      if (mode === "record") {
        if (!Recorder) throw new Error("Recording is unavailable.");
        // Resolves once the first frame is in the file, so the clock below
        // is the video's own start time.
        const begun = await Recorder.startRecording();
        startedAt = begun.startedAt ? new Date(begun.startedAt) : new Date();
        activeRef.current = true;
        setRecording(true);
        try {
          onRecordingStarted?.();
        } catch {
          // Telling the match about this camera never touches the recording.
        }
        void Haptics.notificationAsync(
          Haptics.NotificationFeedbackType.Success,
        );
      } else {
        const connection = await canUseVideoTransport(
          "live",
          networkPreferences,
        );
        if (!connection.allowed) {
          throw new Error(
            `${connection.reason ?? "Offline"}. Live video needs an allowed internet connection.`,
          );
        }
        const created = await client.player.createLiveVideo.mutate({
          title: form.title,
          category: form.category,
          ...associationInput(form.association),
          venue: form.venue,
          liveVisibility: form.liveVisibility,
          recordingVisibility: form.recordingVisibility,
          hasAudio: form.hasAudio,
          simulcastToDunaYoutube: form.simulcastToDunaYoutube,
          youtubeConnectionIds: [...form.youtubeConnectionIds],
          visionLearningConsent: form.contributeCalibration,
          courtCalibration: calibration(),
          // A broadcast of an event's match joins it as a camera angle.
          matchCamera: cameraMatch ? {} : undefined,
          idempotencyKey: idempotencyKey(),
        });
        createdSession = created;
        liveSessionRef.current = created;
        setSession(created);
        const failedDestinations = created.destinations.filter(
          (destination) => destination.status === "failed",
        );
        if (failedDestinations.length > 0) {
          showCaptureNotice(
            `Duna is ready. ${failedDestinations.map((destination) => destination.channelTitle).join(", ")} could not connect to YouTube.`,
            "warning",
          );
        }
        if (created.matchCamera?.joined === false) {
          showCaptureNotice(
            `You are live, but not on the match page. ${created.matchCamera.message}`,
            "warning",
          );
        }
        const currentVision = sessionRef.current;
        if (currentVision) {
          const attached =
            await client.player.attachVisionSessionToVideo.mutate({
              sessionId: currentVision.id,
              videoId: created.video.id,
              idempotencyKey: idempotencyKey(),
            });
          updateSessionState(attached);
        }
        const srt = created.ingests.srt;
        const rtmps = created.ingests.rtmps;
        // Provider capability selects the preferred contribution protocol.
        // The native encoder falls back to RTMPS if SRT cannot connect or
        // drops; adaptive bitrate remains independent of this choice.
        const useSrt = Boolean(srt) && preferSrt;
        if (!VideoCapture) throw new Error("Live video is unavailable.");
        await VideoCapture.startStream(
          useSrt ? srt!.url : rtmps.url,
          useSrt ? srt!.streamId : rtmps.streamKey,
          form.hasAudio,
          useSrt ? "srt" : "rtmps",
          useSrt ? srt!.passphrase : undefined,
          useSrt ? rtmps.url : undefined,
          useSrt ? rtmps.streamKey : undefined,
        );
        setStreamTransport(useSrt ? "srt" : "rtmps");
        startedAt = new Date();
        activeRef.current = true;
      }
      captureStartedAtMs.current = startedAt.getTime();
      scoreUpdatedAtRef.current ??= startedAt.toISOString();
      await updateVisionStatus("recording");
      await appendPhoneEvent(
        "recording-started",
        "Duna Vision recording started",
        startedAt,
      );
    } catch (error) {
      if (createdSession) {
        void client.player.finishLiveVideo.mutate({
          videoId: createdSession.video.id,
          idempotencyKey: idempotencyKey(),
        });
      }
      reportCaptureError(displayError(error));
    } finally {
      busyRef.current = false;
      setBusy(false);
      if (!activeRef.current) onActiveChange(false);
    }
  };

  const stop = async () => {
    if (busyRef.current || !activeRef.current) return;
    if (mode === "record" ? !Recorder : !VideoCapture) return;
    busyRef.current = true;
    setBusy(true);
    dimPreview(false);
    setPreviewHidden(false);
    const stoppedAt = new Date();
    try {
      if (mode === "record") {
        const lockedCalibration = calibration();
        if (!Recorder) throw new Error("Recording is unavailable.");
        const video = preparedFromRecording(await Recorder.stopRecording());
        void Haptics.notificationAsync(
          Haptics.NotificationFeedbackType.Success,
        );
        activeRef.current = false;
        setRecording(false);
        await appendPhoneEvent(
          "recording-stopped",
          "Duna Vision recording stopped",
          stoppedAt,
        );
        await updateVisionStatus("ended");
        onRecorded(video, lockedCalibration, sessionRef.current?.id);
        return;
      }
      expectedStreamStopRef.current = true;
      if (!VideoCapture) throw new Error("Live video is unavailable.");
      await VideoCapture.stopStream();
      activeRef.current = false;
      const currentLiveSession = liveSessionRef.current;
      if (currentLiveSession) {
        await client.player.finishLiveVideo.mutate({
          videoId: currentLiveSession.video.id,
          idempotencyKey: idempotencyKey(),
        });
      }
      await appendPhoneEvent(
        "recording-stopped",
        "Duna Vision stream ended",
        stoppedAt,
      );
      await updateVisionStatus("ended");
      setReviewing(true);
    } catch (error) {
      reportCaptureError(displayError(error));
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };

  const finalizeInterruptedLiveStream = async () => {
    if (
      mode !== "live" ||
      expectedStreamStopRef.current ||
      finalizingInterruptedStreamRef.current
    ) {
      return;
    }
    finalizingInterruptedStreamRef.current = true;
    activeRef.current = false;
    setRecording(false);
    const stoppedAt = new Date();
    showCaptureNotice(
      "The broadcast connection ended. Duna is closing the stream and preserving the available replay.",
      "warning",
    );
    try {
      const currentLiveSession = liveSessionRef.current;
      if (currentLiveSession) {
        await client.player.finishLiveVideo.mutate({
          videoId: currentLiveSession.video.id,
          idempotencyKey: idempotencyKey(),
        });
      }
      await appendPhoneEvent(
        "recording-stopped",
        "Duna Vision stream ended after the contribution connection was lost",
        stoppedAt,
        { reason: "contribution-connection-lost" },
      );
      await updateVisionStatus("ended");
      setReviewing(true);
    } catch (error) {
      reportCaptureError(
        `The stream ended and its replay is still reconciling: ${displayError(error)}`,
      );
    } finally {
      finalizingInterruptedStreamRef.current = false;
    }
  };

  startRef.current = () => void start();
  stopRef.current = () => void stop();

  const appendRemoteProgramEvent = useCallback(
    async (input: {
      readonly id: string;
      readonly type: "rally-won" | "review-marker";
      readonly occurredAt: string;
      readonly winnerSide?: "A" | "B";
      readonly score?: VisionScore;
      readonly label: string;
      readonly payload?: Record<string, unknown>;
    }) => {
      const current = sessionRef.current;
      if (!current) return;
      await client.player.appendVisionTimelineEvents.mutate({
        sessionId: current.id,
        events: [
          {
            id: input.id,
            sessionId: current.id,
            source: "remote",
            type: input.type,
            winnerSide: input.winnerSide,
            elapsedMs: captureStartedAtMs.current
              ? Math.min(
                  43_200_000,
                  Math.max(
                    0,
                    Date.parse(input.occurredAt) - captureStartedAtMs.current,
                  ),
                )
              : 0,
            occurredAt: input.occurredAt,
            score: input.score,
            label: input.label,
            payload: input.payload,
          },
        ],
      });
    },
    [client],
  );

  const processRemoteProgram = useCallback(
    async (next: VisionSession) => {
      const scoreCommand = next.settings.program?.scoreCommand;
      if (scoreCommand && remoteScoreCommand.current !== scoreCommand.id) {
        remoteScoreCommand.current = scoreCommand.id;
        scoreUpdatedAtRef.current = scoreCommand.occurredAt;
        const score = next.settings.program?.score;
        if (score) {
          scoreRef.current = score;
          setVisionScore(score);
        }
        await appendRemoteProgramEvent({
          id: scoreCommand.id,
          type: "rally-won",
          occurredAt: scoreCommand.occurredAt,
          winnerSide: scoreCommand.winnerSide,
          score,
          label: `${scoreCommand.winnerSide === "A" ? next.settings.teamA : next.settings.teamB} won the rally`,
          payload: { command: "second-screen-score" },
        }).catch(() => undefined);
      }

      // Timeline acceptance and linked-match scoring are independent writes.
      // Keep retrying the authoritative match event if that write was the only
      // part interrupted; the event ID makes the retry naturally idempotent.
      if (
        scoreCommand &&
        matchId &&
        remoteMatchScoreCommand.current !== scoreCommand.id
      ) {
        remoteMatchScoreCommand.current = scoreCommand.id;
        ownMatchEventIds.current.add(scoreCommand.id.toLowerCase());
        try {
          const current = await client.player.matchScoringState.query({
            matchId,
          });
          const result = await client.player.appendMatchEvents.mutate({
            matchId,
            deviceId: current.deviceId,
            events: [
              {
                sequence: current.nextSequence,
                monotonicCounter: current.nextMonotonicCounter,
                event: {
                  id: scoreCommand.id,
                  type: "rally-won",
                  winner: scoreCommand.winnerSide,
                  occurredAt: scoreCommand.occurredAt,
                },
              },
            ],
            idempotencyKey: idempotencyKey(),
          });
          setMatchScoring(result.scoring);
          const authoritativeScore = compactScore(result.scoring.score);
          scoreRef.current = authoritativeScore;
          setVisionScore(authoritativeScore);
        } catch (error) {
          remoteMatchScoreCommand.current = undefined;
          showCaptureNotice(
            `Second-screen score received; linked match scoring is waiting to sync: ${displayError(error)}`,
            "warning",
          );
        }
      }

      const replayRequest = next.settings.program?.replayRequest;
      if (
        replayRequest &&
        remoteReplayCommand.current !== replayRequest.id &&
        activeRef.current
      ) {
        remoteReplayCommand.current = replayRequest.id;
        // Only a live broadcast has a picture to play a replay into. In a
        // recording the request marks the moment for review instead.
        const result =
          mode === "live"
            ? await VideoCapture?.insertReplay(replayRequest.durationSeconds)
            : {
                accepted: true,
                durationSeconds: replayRequest.durationSeconds,
              };
        await appendRemoteProgramEvent({
          id: replayRequest.id,
          type: "review-marker",
          occurredAt: replayRequest.requestedAt,
          score: scoreRef.current,
          label: result?.accepted
            ? `${replayRequest.durationSeconds}-second instant replay`
            : "Instant replay requested while buffer was warming up",
          payload: {
            command: "second-screen-replay",
            accepted: result?.accepted ?? false,
            durationSeconds: result?.durationSeconds ?? 0,
          },
        }).catch(() => undefined);
        showCaptureNotice(
          result?.accepted
            ? `Playing the last ${result.durationSeconds} seconds.`
            : "Replay is warming up. Try again after the next rally.",
          result?.accepted ? "info" : "warning",
        );
      }
    },
    [appendRemoteProgramEvent, client, matchId, showCaptureNotice],
  );

  useEffect(() => {
    const sessionId = visionSession?.id;
    if (!sessionId) return;
    let active = true;
    const poll = async () => {
      try {
        const next = await client.player.visionSession.query({ sessionId });
        if (!active) return;
        updateSessionState(next);
        await processRemoteProgram(next);
        const commandKey = `${next.controlVersion}:${next.status}`;
        if (
          next.status === "recording" &&
          !activeRef.current &&
          !busyRef.current &&
          permissionRef.current &&
          remoteCommand.current !== commandKey
        ) {
          remoteCommand.current = commandKey;
          startRef.current();
        } else if (
          next.status === "ended" &&
          activeRef.current &&
          !busyRef.current &&
          remoteCommand.current !== commandKey
        ) {
          remoteCommand.current = commandKey;
          stopRef.current();
        }
      } catch {
        // Keep capture usable during a temporary network interruption.
      }
    };
    const timer = setInterval(() => void poll(), 2_500);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [client, processRemoteProgram, updateSessionState, visionSession?.id]);

  const processWatchEvents = useCallback(
    async (events: readonly WatchVisionEvent[], sessionId: string) => {
      const applicable = events.filter(
        (event) => event.sessionId === sessionId,
      );
      if (applicable.length === 0) return;
      const timeline: VisionTimelineEvent[] = applicable.map((event) => ({
        id: event.eventId,
        sessionId,
        source: "apple-watch",
        type: event.eventType,
        winnerSide: event.winnerSide,
        targetEventId: event.targetEventId,
        elapsedMs: event.elapsedMs,
        occurredAt: event.occurredAt,
        score: event.score,
        label: event.label,
        payload: event.payload,
      }));
      await client.player.appendVisionTimelineEvents.mutate({
        sessionId,
        events: timeline,
      });
      // A replay asked for from the Watch. The marker is already on the
      // timeline; while broadcasting live the replay is also played into
      // the stream, and while recording the phone says what was marked.
      for (const event of applicable) {
        if (
          event.eventType !== "review-marker" ||
          event.payload?.command !== "watch-replay" ||
          !activeRef.current
        ) {
          continue;
        }
        const seconds =
          typeof event.payload.durationSeconds === "number"
            ? event.payload.durationSeconds
            : 10;
        if (mode === "live") {
          void VideoCapture?.insertReplay(seconds).catch(() => undefined);
        } else {
          showCaptureNotice(
            `Watch marked the last ${seconds} seconds for replay.`,
            "success",
          );
        }
      }
      const latest = applicable.at(-1);
      if (latest) {
        scoreUpdatedAtRef.current = latest.occurredAt;
        const compact = compactScore(latest.score);
        scoreRef.current = compact;
        setVisionScore(compact);
      }
      if (!matchId) {
        acknowledgeWatchVisionEvents(applicable.map((event) => event.eventId));
        return;
      }
      const scoreEvents: MatchScoreEvent[] = [];
      for (const event of applicable) {
        if (event.eventType === "rally-won" && event.winnerSide) {
          scoreEvents.push({
            id: event.eventId,
            type: "rally-won",
            winner: event.winnerSide,
            occurredAt: event.occurredAt,
          });
        }
        if (event.eventType === "undo" && event.targetEventId) {
          scoreEvents.push({
            id: event.eventId,
            type: "undo",
            targetEventId: event.targetEventId,
            occurredAt: event.occurredAt,
          });
        }
      }
      if (scoreEvents.length === 0) {
        acknowledgeWatchVisionEvents(applicable.map((event) => event.eventId));
        return;
      }
      scoreEvents.forEach((event) =>
        ownMatchEventIds.current.add(event.id.toLowerCase()),
      );
      try {
        const current = await client.player.matchScoringState.query({
          matchId,
        });
        const result = await client.player.appendMatchEvents.mutate({
          matchId,
          deviceId: current.deviceId,
          events: scoreEvents.map((event, index) => ({
            sequence: current.nextSequence + index,
            monotonicCounter: current.nextMonotonicCounter + index,
            event,
          })),
          idempotencyKey: idempotencyKey(),
        });
        setMatchScoring(result.scoring);
        const compact = compactScore(result.scoring.score);
        scoreRef.current = compact;
        setVisionScore(compact);
        acknowledgeWatchVisionEvents(applicable.map((event) => event.eventId));
      } catch (error) {
        showCaptureNotice(
          `Moment saved to Duna Vision; linked match scoring did not update: ${displayError(error)}`,
          "warning",
        );
        // Keep native pending events until both the Vision timeline and linked
        // match accept them. Retrying the same event IDs is idempotent.
        throw error;
      }
    },
    [client, matchId, mode, showCaptureNotice],
  );

  useEffect(() => {
    const sessionId = visionSession?.id;
    if (!sessionId) return;
    const queued = new Set<string>();
    const completed = new Set<string>();
    let retryTimer: ReturnType<typeof setTimeout> | undefined;
    const enqueue = (events: readonly WatchVisionEvent[]) => {
      const unique = events.filter(
        (event) => !queued.has(event.eventId) && !completed.has(event.eventId),
      );
      if (unique.length === 0) return;
      unique.forEach((event) => queued.add(event.eventId));
      watchEventChain.current = watchEventChain.current
        .then(() => processWatchEvents(unique, sessionId))
        .then(() => {
          unique.forEach((event) => {
            queued.delete(event.eventId);
            completed.add(event.eventId);
          });
        })
        .catch((error) => {
          unique.forEach((event) => queued.delete(event.eventId));
          showCaptureNotice(
            `Watch moments are waiting to sync: ${displayError(error)}`,
            "warning",
          );
          if (retryTimer) clearTimeout(retryTimer);
          retryTimer = setTimeout(
            () => enqueue(getPendingWatchVisionEvents()),
            2_500,
          );
        });
    };
    enqueue(getPendingWatchVisionEvents());
    const unsubscribe = subscribeToWatchVisionEvents((event) =>
      enqueue([event]),
    );
    return () => {
      if (retryTimer) clearTimeout(retryTimer);
      unsubscribe();
    };
  }, [processWatchEvents, showCaptureNotice, visionSession?.id]);

  // Someone else keeping the official live score of this match: the Watch
  // leaves the score overlay off so two scores are never drawn on one film.
  const officialScoring = hasOtherLiveScorer(
    matchScoring?.events,
    ownMatchEventIds.current,
    Date.now(),
  );

  // The score overlay switch on the Watch.
  useEffect(
    () =>
      subscribeToWatchPreference(({ scoreOverlay }) => {
        if (typeof scoreOverlay !== "boolean") return;
        if (scoreOverlay && officialScoring) return;
        const next: VisionSettings = {
          ...settingsRef.current,
          overlayScoreboard: scoreOverlay,
        };
        settingsRef.current = next;
        setVisionSettings(next);
        const latest = sessionRef.current;
        if (
          !latest ||
          latest.status === "ended" ||
          latest.status === "expired"
        ) {
          return;
        }
        void client.player.updateVisionSession
          .mutate({ sessionId: latest.id, settings: next })
          .then(updateSessionState)
          .catch(() => undefined);
      }),
    [client, officialScoring, updateSessionState],
  );

  useEffect(() => {
    const current = visionSession;
    if (!current || current.status === "expired") return;
    const players = (team: string) =>
      team
        .split(/\s*(?:\/|&)\s*/)
        .map((name) => name.trim())
        .filter(Boolean);
    syncVisionSessionToWatch({
      sessionId: current.id,
      captureMode: mode,
      videoId: current.videoId,
      matchId: current.matchId,
      teamA: visionSettings.teamA,
      teamB: visionSettings.teamB,
      playersA: players(visionSettings.teamA),
      playersB: players(visionSettings.teamB),
      scoreOverlay: visionSettings.overlayScoreboard && !officialScoring,
      officialScoring,
      recordingStartedAt: current.recordingStartedAt,
      status: current.status,
      score: visionScore,
      scoreUpdatedAt: scoreUpdatedAtRef.current,
      format: matchScoring
        ? {
            setsToWin: matchScoring.format.setsToWin,
            maximumSets: matchScoring.format.maximumSets,
            pointTargets: matchScoring.format.pointTargets,
            winBy: matchScoring.format.winBy,
            hardCaps: matchScoring.format.hardCaps.map((cap) => cap ?? 0),
            sideSwitchIntervals: matchScoring.format.sideSwitchIntervals,
          }
        : undefined,
    });
  }, [
    matchScoring?.format,
    mode,
    officialScoring,
    visionScore,
    visionSession,
    visionSettings.overlayScoreboard,
    visionSettings.teamA,
    visionSettings.teamB,
  ]);

  const uploadPreview = (jpegBase64: string, capturedAt: string) => {
    const current = sessionRef.current;
    if (!current || previewUploadBusy.current) return;
    previewUploadBusy.current = true;
    void client.player.updateVisionPreview
      .mutate({ sessionId: current.id, jpegBase64, capturedAt })
      .catch(() => undefined)
      .finally(() => {
        previewUploadBusy.current = false;
      });
  };

  const favoriteMoment = async () => {
    try {
      await appendPhoneEvent("favorite", "Favorite moment");
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      showCaptureNotice(
        `Moment saved at ${formatClock(elapsedRef.current)}`,
        "success",
      );
    } catch (error) {
      showCaptureNotice(
        `Favorite is waiting to sync: ${displayError(error)}`,
        "warning",
      );
    }
  };

  const handleCaptureHealth = (next: CaptureHealth) => {
    setCaptureHealth(next);
    if (!next.message) {
      lastHealthMessageRef.current = undefined;
      return;
    }
    // Say each thing once, not on every status update.
    if (next.message === lastHealthMessageRef.current) return;
    lastHealthMessageRef.current = next.message;
    const criticalBattery =
      next.batteryPercent >= 0 &&
      next.batteryPercent <= 3 &&
      !next.batteryCharging;
    showCaptureNotice(
      next.message,
      next.state === "failed"
        ? "error"
        : criticalBattery ||
            next.state === "interrupted" ||
            next.state === "obscured"
          ? "warning"
          : "info",
    );
  };

  const handleGuidance = (next: CourtGuidance) => {
    const detected = geometryFromGuidance(next);
    guidanceRef.current = next;
    setGuidance(next);
    setAutomaticGeometry(detected);
    if (!manualCalibrationRef.current && !calibrationDraft) {
      geometryRef.current = detected;
      setCourtGeometry(detected);
    }
  };

  /** iOS, not the player, ended the recording; the file is already safe. */
  const handleRecordingFinalized = (video: PreparedVideo) => {
    if (mode !== "record" || !activeRef.current) return;
    const stoppedAt = new Date();
    const lockedCalibration = calibration();
    activeRef.current = false;
    setRecording(false);
    showCaptureNotice(
      "Your recording was safely finalized after iOS interrupted capture.",
      "success",
    );
    void appendPhoneEvent(
      "recording-stopped",
      "Duna Vision recording safely finalized after an iOS interruption",
      stoppedAt,
    );
    void updateVisionStatus("ended");
    onRecorded(video, lockedCalibration, sessionRef.current?.id);
  };

  const recorderHandlers = useRef({
    handleCaptureHealth,
    handleGuidance,
    handleRecordingFinalized,
    uploadPreview,
  });
  recorderHandlers.current = {
    handleCaptureHealth,
    handleGuidance,
    handleRecordingFinalized,
    uploadPreview,
  };

  useEffect(() => {
    if (mode !== "record") return;
    const publishCourt = () =>
      recorderHandlers.current.handleGuidance(
        guidanceFromCourt({
          court: courtRef.current,
          status: recorderStatusRef.current,
          orientation: form.orientation,
          now: new Date(),
        }),
      );
    return subscribeToRecorder({
      onStatus: (status) => {
        const previous = recorderStatusRef.current;
        recorderStatusRef.current = status;
        recorderHandlers.current.handleCaptureHealth(healthFromStatus(status));
        if (
          previous?.orientationMatches !== status.orientationMatches ||
          previous?.deviceOrientation !== status.deviceOrientation
        ) {
          publishCourt();
        }
      },
      onCourt: (court) => {
        courtRef.current = court;
        publishCourt();
      },
      onPreview: (frame) =>
        recorderHandlers.current.uploadPreview(
          frame.jpegBase64,
          frame.capturedAt,
        ),
      onFinalized: (finished) => {
        // A stop the player asked for is handled where they asked for it.
        if (finished.endReason === "user-stopped") return;
        recorderHandlers.current.handleRecordingFinalized(
          preparedFromRecording(finished),
        );
      },
    });
  }, [form.orientation, mode]);

  const measureCameraHeight = async () => {
    if (!Recorder || measuringHeight || activeRef.current) return;
    setMeasuringHeight(true);
    void Haptics.selectionAsync();
    try {
      const metres = await Recorder.measureCameraHeight();
      if (metres == null) {
        showCaptureNotice(
          "The height could not be measured. It needs an iPhone with LiDAR and sand within about five metres.",
          "warning",
        );
      } else {
        void Haptics.notificationAsync(
          Haptics.NotificationFeedbackType.Success,
        );
        showCaptureNotice(
          `Camera is ${metres.toFixed(2)} m above the sand. Court size is now measured, not assumed.`,
          "success",
        );
      }
    } catch (error) {
      showCaptureNotice(displayError(error), "warning");
    } finally {
      setMeasuringHeight(false);
    }
  };

  const insertInstantReplay = async (durationSeconds = 10) => {
    if (replayBusy) return;
    if (mode === "record") {
      // A recording has no broadcast to cut a replay into: mark the moment
      // so it is one tap away when the film is reviewed.
      setReplayBusy(true);
      try {
        await appendPhoneEvent(
          "review-marker",
          `Last ${durationSeconds} seconds marked for review`,
          new Date(),
          { command: "camera-replay", accepted: true, durationSeconds },
        );
        void Haptics.selectionAsync();
        showCaptureNotice(
          `Marked the last ${durationSeconds} seconds for review.`,
          "success",
        );
      } catch (error) {
        showCaptureNotice(
          `That moment was not saved: ${displayError(error)}`,
          "warning",
        );
      } finally {
        setReplayBusy(false);
      }
      return;
    }
    if (!VideoCapture) return;
    setReplayBusy(true);
    try {
      const result = await VideoCapture.insertReplay(durationSeconds);
      await appendPhoneEvent(
        "review-marker",
        result.accepted
          ? `${result.durationSeconds}-second instant replay`
          : "Instant replay requested while buffer was warming up",
        new Date(),
        {
          command: "camera-replay",
          accepted: result.accepted,
          durationSeconds: result.durationSeconds,
        },
      ).catch(() => undefined);
      showCaptureNotice(
        result.accepted
          ? `Playing the last ${result.durationSeconds} seconds.`
          : "Replay is warming up. Try again after the next rally.",
        result.accepted ? "info" : "warning",
      );
    } catch (error) {
      showCaptureNotice(
        `Replay is unavailable: ${displayError(error)}`,
        "error",
      );
    } finally {
      setReplayBusy(false);
    }
  };

  const closeCapture = async () => {
    dimPreview(false);
    const current = sessionRef.current;
    if (current && current.status !== "ended" && current.status !== "expired") {
      try {
        await client.player.revokeVisionRemote.mutate({
          sessionId: current.id,
          idempotencyKey: idempotencyKey(),
        });
      } catch {
        // The remote is time-limited even if explicit revocation cannot sync.
      }
    }
    onClose();
  };

  const saveReview = async () => {
    if (!session) return;
    setBusy(true);
    try {
      await client.player.updateVideoPrivacy.mutate({
        videoId: session.video.id,
        liveVisibility: form.liveVisibility,
        recordingVisibility,
        publishedToProfile: recordingVisibility === "public" && publishProfile,
        idempotencyKey: idempotencyKey(),
      });
      if (removeMusic && form.hasAudio) {
        await client.player.requestVideoMusicRemoval.mutate({
          videoId: session.video.id,
          idempotencyKey: idempotencyKey(),
        });
      }
      await onFinished();
      await closeCapture();
    } catch (error) {
      setCaptureError(displayError(error));
    } finally {
      setBusy(false);
    }
  };

  const share = async () => {
    if (!session) return;
    await Share.share({
      message: `${form.title}\nWatch on Duna: ${session.shareUrl}`,
      url: session.shareUrl,
    });
  };

  if (reviewing) {
    return (
      <SafeAreaView style={styles.modalSafe}>
        <View style={styles.modalHeader}>
          <View style={styles.headerSpacer} />
          <Text style={styles.modalTitle}>Stream complete</Text>
          <View style={styles.headerSpacer} />
        </View>
        <ScrollView contentContainerStyle={styles.reviewContent}>
          <View style={styles.successMark}>
            <Text style={styles.successMarkText}>✓</Text>
          </View>
          <Text style={styles.reviewTitle}>Your recording is processing.</Text>
          <Text style={styles.reviewBody}>
            Choose what happens after Duna prepares it. You can change this
            again from your video archive.
          </Text>
          <ChoiceRow
            label="Recording visibility"
            onChange={setRecordingVisibility}
            options={[
              { label: "Keep private", value: "private" },
              { label: "Public", value: "public" },
            ]}
            value={recordingVisibility}
          />
          {recordingVisibility === "public" && !!form.association && (
            <Text style={styles.reviewBody}>{linkedPublicHint}</Text>
          )}
          {recordingVisibility === "public" && (
            <ToggleRow
              body="Add this recording to your public player profile."
              label="Publish to profile"
              onChange={setPublishProfile}
              value={publishProfile}
            />
          )}
          {form.hasAudio && (
            <ToggleRow
              body="Duna will queue audio isolation to reduce event music while preserving court sound when possible."
              label="Attempt to remove music"
              onChange={setRemoveMusic}
              value={removeMusic}
            />
          )}
          <Pressable
            onPress={() => void share()}
            style={styles.secondaryButton}
          >
            <Text style={styles.secondaryButtonText}>Share watch link</Text>
          </Pressable>
          {!!captureError && (
            <Text style={styles.errorText}>{captureError}</Text>
          )}
        </ScrollView>
        <View style={styles.modalFooter}>
          <Pressable
            disabled={busy}
            onPress={() => void saveReview()}
            style={[styles.primaryButton, busy && styles.disabled]}
          >
            {busy ? (
              <ActivityIndicator color="#ffffff" />
            ) : (
              <Text style={styles.primaryButtonText}>
                Save recording choice
              </Text>
            )}
          </Pressable>
        </View>
      </SafeAreaView>
    );
  }

  const lowBattery = Boolean(
    captureHealth &&
    captureHealth.batteryPercent >= 0 &&
    captureHealth.batteryPercent <= 3 &&
    !captureHealth.batteryCharging,
  );
  const broadcasting = mode === "live" && streamState === "live";
  const statusText =
    captureHealth?.state === "recovering" ||
    captureHealth?.state === "interrupted"
      ? "Camera recovering"
      : captureHealth?.state === "preparing"
        ? "Starting camera"
        : recording
          ? "Recording"
          : streamState === "live"
            ? `Live · ${streamTransport?.toUpperCase() ?? "video"}`
            : streamState === "connecting"
              ? "Connecting"
              : mode === "live"
                ? "Live setup"
                : "Camera guide";
  const shutterDisabled =
    !permissionsReady ||
    busy ||
    (!isActive && guidance?.orientationMatches === false);
  const shutterLabel = isActive
    ? mode === "live"
      ? "End stream"
      : "Stop recording"
    : mode === "live"
      ? guidance?.orientationMatches === false
        ? `Rotate to ${form.orientation}`
        : guidance?.acceptable
          ? "Lock + go live"
          : "Go live"
      : guidance?.orientationMatches === false
        ? `Rotate to ${form.orientation}`
        : guidance?.acceptable
          ? "Lock + record"
          : "Record";
  const courtHeadlineText =
    mode === "record"
      ? courtHeadline(guidance, form.orientation)
      : guidance?.orientationMatches === false
        ? `Rotate to ${form.orientation}`
        : guidance?.foregroundObstructionLikely
          ? "View may be obstructed"
          : guidance?.courtDetected
            ? "Court locked"
            : guidance?.netDetected
              ? "Net found · widen the frame"
              : guidance?.groundPlaneDetected
                ? "Ground mapped · find the net"
                : "Map the court";
  const signals = [
    { label: "Ground", on: Boolean(guidance?.groundPlaneDetected) },
    { label: "Net", on: Boolean(courtGeometry.netTopLine) },
    {
      label: guidance?.courtDetected
        ? `${visibleCornerCount(courtGeometry)}/4 corners`
        : "Court",
      on: Boolean(guidance?.courtDetected),
    },
  ];
  const noticeIcon: Record<
    CaptureNoticeTone,
    { name: GlyphName; color: string }
  > = {
    error: { name: "alert", color: night.danger },
    info: { name: "info", color: night["on-sf"] },
    success: { name: "check", color: night.positive },
    warning: { name: "alert", color: night.warning },
  };

  const guidanceCard = !isActive ? (
    <View
      accessibilityLabel={`${courtHeadlineText}. Quality ${guidance?.qualityScore ?? 0} of 100.`}
      style={[captureStyles.pane, captureStyles.guidance]}
      testID="capture-guidance"
    >
      <View style={captureStyles.row}>
        <Icon
          color={guidance?.acceptable ? night.positive : night["on-sf-muted"]}
          name={guidance?.acceptable ? "check" : "locate"}
          size="control"
        />
        <View style={captureStyles.flex}>
          <TideText
            style={{
              color: guidance?.acceptable ? night.positive : night["on-sf"],
            }}
            variant="phone-body"
            weight={600}
          >
            {courtHeadlineText}
          </TideText>
          <TideText
            numberOfLines={2}
            style={{ color: night["on-sf-muted"] }}
            variant="phone-meta"
          >
            {guidance?.orientationMatches === false
              ? `Rotate your phone to ${form.orientation} to start, or restart in ${guidance.deviceOrientation === "unknown" || !guidance.deviceOrientation ? "the phone's current" : guidance.deviceOrientation} mode.`
              : (guidance?.warnings[0] ??
                "Aim at the net and move slowly for a spatial lock.")}
          </TideText>
        </View>
        <View style={captureStyles.score}>
          <TideText
            maxFontSizeMultiplier={1.4}
            style={{ color: night["on-sf"] }}
            tabular
            variant="phone-heading"
          >
            {String(guidance?.qualityScore ?? 0)}
          </TideText>
          <TideText
            maxFontSizeMultiplier={1.4}
            style={{ color: night["on-sf-muted"] }}
            variant="micro"
          >
            Quality
          </TideText>
        </View>
      </View>
      {guidance?.orientationMatches === false &&
        guidance.deviceOrientation !== "unknown" &&
        guidance.deviceOrientation && (
          <Pressable
            accessibilityLabel={`Restart in ${guidance.deviceOrientation}`}
            accessibilityRole="button"
            onPress={() => {
              void Haptics.selectionAsync();
              onRestartOrientation(
                guidance.deviceOrientation as "landscape" | "portrait",
              );
            }}
            style={({ pressed }) => [
              captureStyles.solidPill,
              pressed && captureStyles.pressed,
            ]}
          >
            <Icon
              color={brand["night-court"]}
              name="side-switch"
              size="inline"
            />
            <TideText
              style={{ color: brand["night-court"] }}
              variant="phone-meta"
              weight={600}
            >
              Restart in {guidance.deviceOrientation}
            </TideText>
          </Pressable>
        )}
      <View style={captureStyles.signals}>
        {signals.map((signal) => (
          <View
            accessibilityLabel={`${signal.label}: ${signal.on ? "found" : "not found yet"}`}
            accessible
            key={signal.label}
            style={captureStyles.signal}
          >
            <Icon
              color={signal.on ? night.positive : night["on-sf-muted"]}
              name={signal.on ? "check" : "minus"}
              size="chip"
            />
            <TideText
              maxFontSizeMultiplier={1.4}
              style={{
                color: signal.on ? night["on-sf"] : night["on-sf-muted"],
              }}
              variant="phone-meta"
              weight={600}
            >
              {signal.label}
            </TideText>
          </View>
        ))}
      </View>
      <View style={captureStyles.signals}>
        {mode === "record" && (
          <Pressable
            accessibilityLabel="Measure the camera's height with LiDAR"
            accessibilityRole="button"
            accessibilityState={{ busy: measuringHeight }}
            disabled={measuringHeight}
            onPress={() => void measureCameraHeight()}
            style={({ pressed }) => [
              captureStyles.glassPill,
              pressed && captureStyles.pressed,
            ]}
          >
            <Icon color={night["on-sf"]} name="level" size="inline" />
            <TideText
              style={{ color: night["on-sf"] }}
              tabular
              variant="phone-meta"
              weight={600}
            >
              {measuringHeight
                ? "Measuring…"
                : guidance?.projectionSource === "lidar"
                  ? `${guidance.cameraHeightMeters?.toFixed(1) ?? "–"} m`
                  : "Height"}
            </TideText>
          </Pressable>
        )}
        <Pressable
          accessibilityLabel="Adjust the court lines"
          accessibilityRole="button"
          onPress={() => {
            void Haptics.selectionAsync();
            setCalibrationDraft(courtGeometry);
          }}
          style={({ pressed }) => [
            captureStyles.glassPill,
            pressed && captureStyles.pressed,
          ]}
        >
          <Icon color={night["on-sf"]} name="court" size="inline" />
          <TideText
            style={{ color: night["on-sf"] }}
            variant="phone-meta"
            weight={600}
          >
            Adjust
          </TideText>
        </Pressable>
      </View>
      {!courtGeometry.nearLineVisible && (
        <TideText style={{ color: night["on-sf-muted"] }} variant="phone-meta">
          The near line is off-screen. Recording still works.
        </TideText>
      )}
    </View>
  ) : null;

  const problems = (
    <>
      {!!captureError && !permissionsReady && !isActive && (
        <View style={[captureStyles.pane, captureStyles.row]}>
          <Icon color={night.danger} name="alert" size="control" />
          <TideText
            style={[captureStyles.flex, { color: night["on-sf"] }]}
            variant="phone-meta"
            weight={600}
          >
            {captureError}
          </TideText>
        </View>
      )}
      {mode === "live" && !!captureError && permissionsReady && !isActive && (
        <Pressable
          accessibilityLabel="Record with Duna instead"
          accessibilityRole="button"
          onPress={() => {
            void Haptics.selectionAsync();
            onFallbackToRecord();
          }}
          style={({ pressed }) => [
            captureStyles.solidPill,
            pressed && captureStyles.pressed,
          ]}
        >
          <TideText
            style={{ color: brand["night-court"] }}
            variant="phone-meta"
            weight={600}
          >
            Record with Duna instead
          </TideText>
        </Pressable>
      )}
    </>
  );

  const momentActions = (
    <>
      {isActive && visionSession && (
        <View style={captureStyles.moments}>
          <Pressable
            accessibilityLabel="Save favorite moment"
            accessibilityRole="button"
            onPress={() => void favoriteMoment()}
            style={({ pressed }) => [
              captureStyles.glassPill,
              captureStyles.momentButton,
              pressed && captureStyles.pressed,
            ]}
          >
            <Icon color={brand.dune} name="highlight" size="control" />
            <TideText
              style={{ color: night["on-sf"] }}
              variant="phone-meta"
              weight={600}
            >
              Moment
            </TideText>
          </Pressable>
          <Pressable
            accessibilityLabel={
              mode === "live"
                ? "Insert a ten second instant replay"
                : "Mark the last ten seconds for review"
            }
            accessibilityRole="button"
            accessibilityState={{ busy: replayBusy }}
            disabled={replayBusy}
            onPress={() => {
              if (mode === "live") void Haptics.selectionAsync();
              void insertInstantReplay();
            }}
            style={({ pressed }) => [
              captureStyles.glassPill,
              captureStyles.momentButton,
              pressed && captureStyles.pressed,
            ]}
          >
            {replayBusy ? (
              <ActivityIndicator color={night["on-sf"]} size="small" />
            ) : (
              <Icon color={night["on-sf"]} name="undo" size="control" />
            )}
            <TideText
              style={{ color: night["on-sf"] }}
              variant="phone-meta"
              weight={600}
            >
              Replay
            </TideText>
          </Pressable>
          <Pressable
            accessibilityLabel={
              previewHidden ? "Restore screen brightness" : "Dim screen"
            }
            accessibilityRole="button"
            onPress={() => {
              void Haptics.selectionAsync();
              setPreviewHidden((current) => {
                dimPreview(!current);
                return !current;
              });
            }}
            style={({ pressed }) => [
              captureStyles.glassPill,
              captureStyles.momentButton,
              pressed && captureStyles.pressed,
            ]}
          >
            <Icon
              color={night["on-sf"]}
              name={previewHidden ? "eye" : "too-dark"}
              size="control"
            />
            <TideText
              style={{ color: night["on-sf"] }}
              variant="phone-meta"
              weight={600}
            >
              {previewHidden ? "Bright" : "Dim"}
            </TideText>
          </Pressable>
        </View>
      )}
      {session && streamState === "live" && captureHealth?.cameraActive && (
        <Pressable
          accessibilityLabel="Share live link"
          accessibilityRole="button"
          onPress={() => {
            void Haptics.selectionAsync();
            void share();
          }}
          style={({ pressed }) => [
            captureStyles.glassPill,
            pressed && captureStyles.pressed,
          ]}
        >
          <Icon color={night["on-sf"]} name="send" size="inline" />
          <TideText
            style={{ color: night["on-sf"] }}
            variant="phone-meta"
            weight={600}
          >
            Share live link
          </TideText>
        </Pressable>
      )}
    </>
  );

  const shutter = (
    <View style={captureStyles.shutterColumn}>
      <Pressable
        accessibilityLabel={shutterLabel}
        accessibilityRole="button"
        accessibilityState={{ busy, disabled: shutterDisabled }}
        disabled={shutterDisabled}
        hitSlop={8}
        onPress={() => void (isActive ? stop() : start())}
        style={({ pressed }) => [
          captureStyles.shutter,
          shutterDisabled && captureStyles.disabled,
          pressed && captureStyles.pressed,
        ]}
        testID="capture-shutter"
      >
        {busy ? (
          <ActivityIndicator color={brand.salt} />
        ) : (
          <View
            style={[
              captureStyles.shutterCore,
              isActive && captureStyles.shutterCoreStop,
            ]}
          />
        )}
      </Pressable>
      <View style={[captureStyles.glassPill, captureStyles.shutterLabel]}>
        <TideText
          maxFontSizeMultiplier={1.6}
          style={{ color: night["on-sf"] }}
          variant="phone-meta"
          weight={600}
        >
          {shutterLabel}
        </TideText>
      </View>
    </View>
  );

  return (
    <ThemeOverride theme="dark">
      <View style={captureStyles.root}>
        {orientationLockState === "locking" ? (
          <View style={captureStyles.centerFill}>
            <ActivityIndicator color={brand.dune} />
            <TideText
              style={{ color: night["on-sf-muted"] }}
              variant="phone-body"
            >
              Opening the {form.orientation} recorder…
            </TideText>
          </View>
        ) : mode === "record" ? (
          <View style={frameBox}>
            <RecorderView fill style={StyleSheet.absoluteFill} />
            <CourtOverlay geometry={courtGeometry} guidance={guidance} />
          </View>
        ) : (
          <DunaVideoCaptureView
            audioEnabled={form.hasAudio}
            courtLengthMeters={visionSettings.courtLengthMeters}
            courtWidthMeters={visionSettings.courtWidthMeters}
            netHeightMeters={visionSettings.netHeightMeters}
            preferredOrientation={form.orientation}
            onCaptureError={(event) =>
              reportCaptureError(event.nativeEvent.message)
            }
            onCaptureHealth={(event) => handleCaptureHealth(event.nativeEvent)}
            onGuidance={(event) => handleGuidance(event.nativeEvent)}
            onPreview={(event) =>
              uploadPreview(
                event.nativeEvent.jpegBase64,
                event.nativeEvent.capturedAt,
              )
            }
            onStreamState={(event) => {
              const next = event.nativeEvent.state;
              const wasActive = activeRef.current;
              setStreamState(next);
              if (event.nativeEvent.transport) {
                setStreamTransport(event.nativeEvent.transport);
              }
              if (next === "connecting" || next === "live") {
                activeRef.current = true;
                if (next === "live") setCaptureError(undefined);
              }
              if (next === "stopped") {
                activeRef.current = false;
                setRecording(false);
                if (wasActive && !expectedStreamStopRef.current) {
                  void finalizeInterruptedLiveStream();
                }
              }
            }}
            style={StyleSheet.absoluteFill}
          />
        )}
        {mode === "live" && (
          <CourtOverlay geometry={courtGeometry} guidance={guidance} />
        )}
        {!!captureNotice && (
          <Animated.View
            accessibilityLiveRegion="polite"
            key={captureNotice.id}
            pointerEvents="none"
            style={[
              captureStyles.noticeHost,
              {
                opacity: captureNoticeOpacity,
                top: insets.top + (isLandscapeViewport ? 64 : 76),
                transform: [{ translateY: captureNoticeTranslateY }],
              },
            ]}
          >
            <View style={[captureStyles.pane, captureStyles.notice]}>
              <Icon
                color={noticeIcon[captureNotice.tone].color}
                name={noticeIcon[captureNotice.tone].name}
                size="inline"
              />
              <TideText
                numberOfLines={2}
                style={[captureStyles.noticeText, { color: night["on-sf"] }]}
                variant="phone-meta"
                weight={600}
              >
                {captureNotice.message}
              </TideText>
            </View>
          </Animated.View>
        )}
        {isActive && previewHidden && (
          <View pointerEvents="none" style={captureStyles.dimmed}>
            <Icon
              color={night["on-sf-muted"]}
              name={
                captureHealth?.cameraActive === false ? "alert" : "too-dark"
              }
              size="nav"
            />
            <Numerals style={{ color: night["on-sf"] }} variant="figure-xl">
              {formatClock(elapsedSeconds)}
            </Numerals>
            <TideText style={{ color: night["on-sf"] }} variant="phone-heading">
              {captureHealth?.cameraActive === false
                ? "Camera reconnecting"
                : mode === "live"
                  ? "Live stream in progress"
                  : "Recording in progress"}
            </TideText>
            <TideText
              style={[
                captureStyles.centerText,
                { color: night["on-sf-muted"] },
              ]}
              variant="phone-body"
            >
              {captureHealth?.cameraActive === false
                ? "Duna has paused video until the iPhone camera is working again."
                : "The screen is dimmed to save power. The camera, Watch scoring and the remote keep working."}
            </TideText>
          </View>
        )}
        <SafeAreaView
          pointerEvents="box-none"
          style={[
            captureStyles.chrome,
            isLandscapeViewport && captureStyles.chromeLandscape,
          ]}
        >
          <View style={captureStyles.top}>
            <Pressable
              accessibilityLabel="Close camera guide"
              accessibilityRole="button"
              accessibilityState={{ disabled: isActive || busy }}
              disabled={isActive || busy}
              onPress={() => {
                void Haptics.selectionAsync();
                void closeCapture();
              }}
              style={({ pressed }) => [
                captureStyles.roundButton,
                (isActive || busy) && captureStyles.disabled,
                pressed && captureStyles.pressed,
              ]}
            >
              <Icon color={night["on-sf"]} name="close" size="control" />
            </Pressable>
            <View
              accessibilityLabel={[
                statusText,
                isActive
                  ? lowBattery
                    ? `Connect power, battery ${captureHealth?.batteryPercent}%`
                    : formatClock(elapsedSeconds)
                  : undefined,
              ]
                .filter(Boolean)
                .join(", ")}
              accessibilityLiveRegion="polite"
              accessible
              style={[captureStyles.glassPill, captureStyles.status]}
            >
              {isActive &&
                (captureHealth?.cameraActive ? (
                  <View
                    style={[
                      captureStyles.statusDot,
                      {
                        backgroundColor: broadcasting
                          ? brand.solar
                          : brand.dune,
                      },
                    ]}
                  />
                ) : (
                  <ActivityIndicator color={brand.dune} size="small" />
                ))}
              <TideText
                maxFontSizeMultiplier={1.4}
                numberOfLines={1}
                style={{ color: night["on-sf"] }}
                variant="phone-meta"
                weight={600}
              >
                {statusText}
              </TideText>
              {isActive && (
                <TideText
                  maxFontSizeMultiplier={1.4}
                  style={{ color: lowBattery ? night.warning : night["on-sf"] }}
                  tabular
                  variant="phone-meta"
                  weight={600}
                >
                  {lowBattery
                    ? `Connect power · ${captureHealth?.batteryPercent}%`
                    : formatClock(elapsedSeconds)}
                </TideText>
              )}
            </View>
            <Pressable
              accessibilityHint="Shows a code another phone can scan"
              accessibilityLabel="Connect a remote device"
              accessibilityRole="button"
              accessibilityState={{ disabled: !visionAccess }}
              disabled={!visionAccess}
              onPress={() => {
                void Haptics.selectionAsync();
                setShowRemote(true);
              }}
              style={({ pressed }) => [
                captureStyles.glassPill,
                captureStyles.topPill,
                !visionAccess && captureStyles.disabled,
                pressed && captureStyles.pressed,
              ]}
            >
              <Icon color={night["on-sf"]} name="watch" size="inline" />
              <TideText
                maxFontSizeMultiplier={1.4}
                style={{ color: night["on-sf"] }}
                variant="phone-meta"
                weight={600}
              >
                Remote
              </TideText>
            </Pressable>
          </View>
          {isLandscapeViewport ? (
            <View style={captureStyles.bottomLandscape}>
              <View style={[captureStyles.side, captureStyles.sideStart]}>
                {guidanceCard}
                {problems}
              </View>
              {shutter}
              <View style={[captureStyles.side, captureStyles.sideEnd]}>
                {momentActions}
              </View>
            </View>
          ) : (
            <View style={captureStyles.bottom}>
              {guidanceCard}
              {problems}
              {momentActions}
              {shutter}
            </View>
          )}
        </SafeAreaView>
        {calibrationDraft && !isActive && mode === "live" && (
          <CourtCalibrationEditor
            automaticGeometry={automaticGeometry}
            geometry={calibrationDraft}
            guidance={guidance}
            onCancel={() => setCalibrationDraft(undefined)}
            onChange={setCalibrationDraft}
            onSave={() => void saveCalibration()}
          />
        )}
        {calibrationDraft && !isActive && mode === "record" && (
          // Covers the controls underneath, and keeps the handles on the
          // picture's own rectangle.
          <View style={[StyleSheet.absoluteFill, captureStyles.editorLayer]}>
            <View style={frameBox}>
              <CourtCalibrationEditor
                automaticGeometry={automaticGeometry}
                geometry={calibrationDraft}
                guidance={guidance}
                onCancel={() => setCalibrationDraft(undefined)}
                onChange={setCalibrationDraft}
                onSave={() => void saveCalibration()}
              />
            </View>
          </View>
        )}
        {showRemote && (
          <View accessibilityViewIsModal style={StyleSheet.absoluteFill}>
            <Pressable
              accessibilityLabel="Close remote"
              onPress={() => setShowRemote(false)}
              style={captureStyles.remoteBackdrop}
            >
              <Pressable
                onPress={(event) => event.stopPropagation()}
                style={captureStyles.remoteCard}
              >
                <View style={[captureStyles.rowTop, captureStyles.wide]}>
                  <TideText
                    accessibilityRole="header"
                    style={[captureStyles.flex, { color: night["on-sf"] }]}
                    variant="phone-heading"
                  >
                    {remoteView === "camera"
                      ? "Scan to add a camera"
                      : "Scan to control this camera"}
                  </TideText>
                  <Pressable
                    accessibilityLabel="Close remote"
                    accessibilityRole="button"
                    onPress={() => {
                      void Haptics.selectionAsync();
                      setShowRemote(false);
                    }}
                    style={({ pressed }) => [
                      captureStyles.roundButton,
                      pressed && captureStyles.pressed,
                    ]}
                  >
                    <Icon color={night["on-sf"]} name="close" size="control" />
                  </Pressable>
                </View>
                {!!secondCameraUrl && (
                  <View style={[captureStyles.rowTop, captureStyles.wide]}>
                    {(
                      [
                        ["remote", "Remote control"],
                        ["camera", "Another camera"],
                      ] as const
                    ).map(([value, label]) => (
                      <Pressable
                        accessibilityLabel={label}
                        accessibilityRole="button"
                        accessibilityState={{ selected: remoteView === value }}
                        key={value}
                        onPress={() => {
                          void Haptics.selectionAsync();
                          setRemoteView(value);
                        }}
                        style={({ pressed }) => [
                          remoteView === value
                            ? captureStyles.solidPill
                            : captureStyles.glassPill,
                          captureStyles.flex,
                          pressed && captureStyles.pressed,
                        ]}
                      >
                        <TideText
                          style={{
                            color:
                              remoteView === value
                                ? brand["night-court"]
                                : night["on-sf"],
                          }}
                          variant="phone-body"
                          weight={600}
                        >
                          {label}
                        </TideText>
                      </Pressable>
                    ))}
                  </View>
                )}
                {remoteView === "camera" && secondCameraUrl ? (
                  <>
                    <TideText
                      style={[
                        captureStyles.wide,
                        { color: night["on-sf-muted"] },
                      ]}
                      variant="phone-meta"
                    >
                      {cameraCode.kind === "ready"
                        ? "Someone with Duna on their own phone scans this to film the match from another spot, as your second camera. Their video is saved to their Film and sits with yours on the match."
                        : cameraCode.kind === "refused"
                          ? `${cameraCode.message} Someone can still scan this to film the match for their own Film.`
                          : "Someone with Duna on their own phone can film this match from another spot, as your second camera. Make a code for them to scan: it works for 15 minutes and anyone who scans it joins as your guest."}
                    </TideText>
                    {(cameraCode.kind === "ready" ||
                      cameraCode.kind === "refused") && (
                      <View style={captureStyles.qrFrame}>
                        <QRCode
                          backgroundColor="#ffffff"
                          color={brand["night-court"]}
                          size={214}
                          value={secondCameraUrl}
                        />
                      </View>
                    )}
                    {cameraCode.kind === "ready" && (
                      <TideText
                        accessibilityLiveRegion="polite"
                        style={{ color: night["on-sf"] }}
                        variant="phone-meta"
                        weight={600}
                      >
                        {cameraCodeExpiryLabel(cameraCode.expiresAt)}
                      </TideText>
                    )}
                    {cameraCode.kind === "failed" && (
                      <TideText
                        accessibilityLiveRegion="polite"
                        style={[captureStyles.wide, { color: night["on-sf"] }]}
                        variant="phone-meta"
                        weight={600}
                      >
                        Duna could not make a code just now. Check the
                        connection and try again.
                      </TideText>
                    )}
                    {cameraCode.kind === "ready" ||
                    cameraCode.kind === "refused" ? (
                      <Pressable
                        accessibilityLabel="Share the link to film this match"
                        accessibilityRole="button"
                        onPress={() => {
                          void Haptics.selectionAsync();
                          void Share.share({
                            message: `Film ${form.title} with me in Duna: ${secondCameraUrl}`,
                            url: secondCameraUrl,
                          });
                        }}
                        style={({ pressed }) => [
                          captureStyles.solidPill,
                          captureStyles.wide,
                          pressed && captureStyles.pressed,
                        ]}
                      >
                        <Icon
                          color={brand["night-court"]}
                          name="send"
                          size="control"
                        />
                        <TideText
                          style={{ color: brand["night-court"] }}
                          variant="phone-body"
                          weight={600}
                        >
                          Share the link
                        </TideText>
                      </Pressable>
                    ) : (
                      <Pressable
                        accessibilityLabel="Make a code for another camera"
                        accessibilityRole="button"
                        accessibilityState={{
                          busy: cameraCode.kind === "creating",
                          disabled: cameraCode.kind === "creating",
                        }}
                        disabled={cameraCode.kind === "creating"}
                        onPress={() => {
                          void Haptics.selectionAsync();
                          void createCameraCode();
                        }}
                        style={({ pressed }) => [
                          captureStyles.solidPill,
                          captureStyles.wide,
                          pressed && captureStyles.pressed,
                        ]}
                      >
                        {cameraCode.kind === "creating" ? (
                          <ActivityIndicator
                            color={brand["night-court"]}
                            size="small"
                          />
                        ) : (
                          <Icon
                            color={brand["night-court"]}
                            name="video"
                            size="control"
                          />
                        )}
                        <TideText
                          style={{ color: brand["night-court"] }}
                          variant="phone-body"
                          weight={600}
                        >
                          {cameraCode.kind === "creating"
                            ? "Making the code"
                            : "Make a code"}
                        </TideText>
                      </Pressable>
                    )}
                  </>
                ) : (
                  <>
                    <TideText
                      style={[
                        captureStyles.wide,
                        { color: night["on-sf-muted"] },
                      ]}
                      variant="phone-meta"
                    >
                      A trusted iPhone or iPad can watch the preview, run the
                      score, insert replays, show sponsor graphics, and start or
                      end this {mode === "live" ? "live stream" : "recording"}.
                      The link expires by itself.
                    </TideText>
                    {visionAccess ? (
                      <View style={captureStyles.qrFrame}>
                        <QRCode
                          backgroundColor="#ffffff"
                          color={brand["night-court"]}
                          size={214}
                          value={visionAccess.appUrl}
                        />
                      </View>
                    ) : (
                      <ActivityIndicator color={brand.dune} size="large" />
                    )}
                    <StatusChip
                      tone={visionSession?.remoteConnected ? "ok" : "neutral"}
                    >
                      {visionSession?.remoteConnected
                        ? "Remote is connected"
                        : "Waiting for a remote device"}
                    </StatusChip>
                    {!!visionAccess && (
                      <Pressable
                        accessibilityLabel="Share secure link"
                        accessibilityRole="button"
                        onPress={() => {
                          void Haptics.selectionAsync();
                          void Share.share({
                            message: `Control ${form.title} in the Duna app: ${visionAccess.appUrl}\n\nBrowser fallback: ${visionAccess.remoteUrl}`,
                            url: visionAccess.appUrl,
                          });
                        }}
                        style={({ pressed }) => [
                          captureStyles.solidPill,
                          captureStyles.wide,
                          pressed && captureStyles.pressed,
                        ]}
                      >
                        <Icon
                          color={brand["night-court"]}
                          name="send"
                          size="control"
                        />
                        <TideText
                          style={{ color: brand["night-court"] }}
                          variant="phone-body"
                          weight={600}
                        >
                          Share secure link
                        </TideText>
                      </Pressable>
                    )}
                  </>
                )}
              </Pressable>
            </Pressable>
          </View>
        )}
      </View>
    </ThemeOverride>
  );
}

function StableVideoSurface({
  onCompleted,
  onProgress,
  posterUrl,
  uri,
}: {
  readonly uri: string;
  readonly posterUrl?: string;
  readonly onProgress: (seconds: number) => void;
  readonly onCompleted: (seconds: number) => void;
}) {
  const source = useMemo<VideoSource>(
    () => ({
      uri,
      contentType: uri.includes(".m3u8") ? "hls" : "auto",
      metadata: { title: "Duna video" },
    }),
    [uri],
  );
  const [firstFrame, setFirstFrame] = useState(false);
  const [playerError, setPlayerError] = useState<string>();
  const player = useVideoPlayer(source, (next) => {
    next.audioMixingMode = "doNotMix";
    next.timeUpdateEventInterval = 1;
    next.play();
  });

  useEffect(() => {
    setFirstFrame(false);
    setPlayerError(undefined);
    const status = player.addListener("statusChange", (event) => {
      if (event.status === "error") {
        setPlayerError(
          event.error?.message ?? "This recording could not be opened.",
        );
      }
    });
    const progress = player.addListener("timeUpdate", (event) =>
      onProgress(event.currentTime),
    );
    const completed = player.addListener("playToEnd", () =>
      onCompleted(player.duration),
    );
    return () => {
      status.remove();
      progress.remove();
      completed.remove();
      player.pause();
    };
  }, [onCompleted, onProgress, player]);

  const retry = async () => {
    setPlayerError(undefined);
    setFirstFrame(false);
    try {
      await player.replaceAsync(source);
      player.play();
    } catch (reason) {
      setPlayerError(displayError(reason));
    }
  };

  return (
    <View style={styles.playerSurface}>
      <VideoView
        allowsVideoFrameAnalysis={false}
        contentFit="contain"
        nativeControls
        onFirstFrameRender={() => setFirstFrame(true)}
        player={player}
        style={styles.player}
      />
      {!firstFrame && posterUrl && !playerError && (
        <View pointerEvents="none" style={StyleSheet.absoluteFill}>
          <Image
            resizeMode="contain"
            source={{ uri: posterUrl }}
            style={StyleSheet.absoluteFill}
          />
        </View>
      )}
      {!firstFrame && !playerError && (
        <ActivityIndicator
          color={palette.sand}
          pointerEvents="none"
          size="large"
          style={styles.playerLoading}
        />
      )}
      {!!playerError && (
        <View style={styles.playerFailure}>
          <Text style={styles.playerFailureTitle}>Video paused safely</Text>
          <Text style={styles.playerFailureBody}>{playerError}</Text>
          <Pressable onPress={() => void retry()} style={styles.playerRetry}>
            <Text style={styles.playerRetryText}>Try again</Text>
          </Pressable>
        </View>
      )}
    </View>
  );
}

function analysisStatusLabel(report: VideoAnalysisReport | undefined): string {
  if (!report?.run) return "READY FOR EVIDENCE";
  switch (report.run.status) {
    case "queued":
      return "ANALYSIS QUEUED";
    case "processing":
      return "ANALYSIS IN PROGRESS";
    case "ready":
      return "MODEL EVIDENCE READY";
    case "needs-review":
      return "COACH REVIEW NEEDED";
    case "failed":
      return "ANALYSIS NEEDS RETRY";
    default:
      return "ANALYSIS CANCELLED";
  }
}

function VisionAnalysisCard({
  client,
  playbackSeconds,
  teamA,
  teamB,
  videoId,
}: {
  readonly client: DunaApiClient;
  readonly playbackSeconds: number;
  readonly teamA: string;
  readonly teamB: string;
  readonly videoId: string;
}) {
  const [report, setReport] = useState<VideoAnalysisReport>();
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string>();
  const [performanceReview, setPerformanceReview] =
    useState<VideoPerformanceReview>();
  const [courtSize, setCourtSize] = useState({ width: 0, height: 0 });

  const loadReport = useCallback(async () => {
    setLoading(true);
    try {
      setReport(await client.player.videoAnalysisReport.query({ videoId }));
      setNotice(undefined);
    } catch (reason) {
      setNotice(displayError(reason));
    } finally {
      setLoading(false);
    }
  }, [client, videoId]);

  useEffect(() => {
    void loadReport();
  }, [loadReport]);

  const requestAnalysis = async () => {
    setBusy(true);
    try {
      const run = await client.player.requestVideoAnalysis.mutate({
        videoId,
        idempotencyKey: idempotencyKey(),
      });
      setNotice(
        run.status === "queued"
          ? "Analysis is queued. Watch score and your court tags are already available below."
          : "Duna Vision is processing the available evidence.",
      );
      await loadReport();
    } catch (reason) {
      setNotice(displayError(reason));
    } finally {
      setBusy(false);
    }
  };

  const requestPerformanceReview = async () => {
    if (!report?.run || busy) return;
    setBusy(true);
    try {
      const review =
        await client.player.requestOwnerVideoPerformanceReview.mutate({
          videoId,
          idempotencyKey: idempotencyKey(),
        });
      setPerformanceReview(review);
      setNotice(
        review.status === "succeeded"
          ? "Your evidence-only review is ready as private draft insights."
          : (review.fallbackReason ??
              "The evidence-only review is unavailable. Your Vision report remains private and unchanged."),
      );
    } catch (reason) {
      setNotice(displayError(reason));
    } finally {
      setBusy(false);
    }
  };

  const markLanding = async (x: number, y: number) => {
    if (!report || courtSize.width <= 0 || courtSize.height <= 0 || busy) {
      return;
    }
    setBusy(true);
    try {
      const next = await client.player.createVideoAnalysisMarker.mutate({
        videoId,
        sessionTimeUs: Math.max(0, Math.floor(playbackSeconds * 1_000_000)),
        eventType: "ball-landing",
        courtPoint: {
          xMeters:
            Math.max(0, Math.min(1, x / courtSize.width)) *
              (report.court.widthMeters + LANDING_MARGIN_METERS * 2) -
            LANDING_MARGIN_METERS,
          yMeters:
            Math.max(0, Math.min(1, y / courtSize.height)) *
              (report.court.lengthMeters + LANDING_MARGIN_METERS * 2) -
            LANDING_MARGIN_METERS,
          observed: "visible",
        },
        label: `Coach-confirmed landing at ${formatClock(playbackSeconds)}`,
        idempotencyKey: idempotencyKey(),
      });
      setReport(next);
      setNotice(`Verified landing saved at ${formatClock(playbackSeconds)}.`);
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    } catch (reason) {
      setNotice(displayError(reason));
    } finally {
      setBusy(false);
    }
  };

  const reviewObservation = async (
    eventId: string,
    decision: "confirmed" | "rejected",
  ) => {
    if (busy) return;
    setBusy(true);
    try {
      const next = await client.player.reviewVideoAnalysisEvent.mutate({
        videoId,
        eventId,
        decision,
        note:
          decision === "confirmed"
            ? "Confirmed in Duna Player video review."
            : "Rejected in Duna Player video review.",
        idempotencyKey: idempotencyKey(),
      });
      setReport(next);
      setNotice(
        decision === "confirmed"
          ? "Observation confirmed and promoted into the report."
          : "Observation removed from report totals.",
      );
      void Haptics.notificationAsync(
        decision === "confirmed"
          ? Haptics.NotificationFeedbackType.Success
          : Haptics.NotificationFeedbackType.Warning,
      );
    } catch (reason) {
      setNotice(displayError(reason));
    } finally {
      setBusy(false);
    }
  };

  // The drawn court keeps a margin, so a ball that landed out has a place.
  const courtSpan = {
    width: (report?.court.widthMeters ?? 8) + LANDING_MARGIN_METERS * 2,
    length: (report?.court.lengthMeters ?? 16) + LANDING_MARGIN_METERS * 2,
  };
  const landings = report?.landings ?? [];
  const placedShots = [...new Set(landings.map((landing) => landing.shot))];
  const sideLabel = (side: "a" | "b" | "unknown") =>
    side === "a" ? teamA : side === "b" ? teamB : "Unattributed";
  // A newly built Player can briefly talk to the previous API deployment
  // while production rolls forward. Keep playback safe during that window.
  const performance = report?.performance;

  return (
    <View style={styles.visionAnalysisCard}>
      <View style={styles.visionAnalysisHeader}>
        <View style={styles.flex}>
          <Text style={styles.visionAnalysisEyebrow}>DUNA VISION REPORT</Text>
          <Text style={styles.visionAnalysisTitle}>Evidence, not guesses.</Text>
        </View>
        <Text style={styles.visionAnalysisStatus}>
          {analysisStatusLabel(report)}
        </Text>
      </View>

      {loading ? (
        <ActivityIndicator color={palette.aqua} />
      ) : report ? (
        <>
          <Text style={styles.visionAnalysisBody}>
            {landings.length === 0
              ? "No ball landings yet. Tap the court to mark one."
              : `Opponent’s side: ${placementSummary(placementShares(landings, report.court, "far"))}`}
          </Text>
          <Pressable
            accessibilityHint="Places a verified ball landing at the current playback time."
            accessibilityLabel={`Shot placement. Opponent’s side: ${placementSummary(placementShares(landings, report.court, "far"))} Your side: ${placementSummary(placementShares(landings, report.court, "near"))} Double tap to mark the ball landing at ${formatClock(playbackSeconds)}.`}
            disabled={busy}
            onLayout={(event) => {
              const { height, width } = event.nativeEvent.layout;
              setCourtSize({ width, height });
            }}
            onPress={(event) =>
              void markLanding(
                event.nativeEvent.locationX,
                event.nativeEvent.locationY,
              )
            }
            style={styles.visionCourt}
          >
            <View
              pointerEvents="none"
              style={[
                styles.visionCourtLines,
                {
                  left: `${(LANDING_MARGIN_METERS / courtSpan.width) * 100}%`,
                  right: `${(LANDING_MARGIN_METERS / courtSpan.width) * 100}%`,
                  top: `${(LANDING_MARGIN_METERS / courtSpan.length) * 100}%`,
                  bottom: `${(LANDING_MARGIN_METERS / courtSpan.length) * 100}%`,
                },
              ]}
            />
            <View pointerEvents="none" style={styles.visionCourtNet} />
            {landings.map((landing) => (
              <View
                key={landing.id}
                pointerEvents="none"
                style={[
                  styles.visionLanding,
                  {
                    borderColor: LANDING_COLORS[landing.shot],
                    backgroundColor:
                      landing.call === "in"
                        ? LANDING_COLORS[landing.shot]
                        : "transparent",
                    left: `${((landing.xMeters + LANDING_MARGIN_METERS) / courtSpan.width) * 100}%`,
                    top: `${((landing.yMeters + LANDING_MARGIN_METERS) / courtSpan.length) * 100}%`,
                    opacity: landing.confidence === "low" ? 0.55 : 1,
                  },
                ]}
              />
            ))}
            <View pointerEvents="none" style={styles.visionCourtLabels}>
              <Text style={styles.visionCourtLabel}>OPPONENT</Text>
              <Text style={styles.visionCourtLabel}>YOUR SIDE</Text>
            </View>
            <View pointerEvents="none" style={styles.visionCourtTapHint}>
              <Text style={styles.visionCourtTapText}>
                TAP TO VERIFY A LANDING · {formatClock(playbackSeconds)}
              </Text>
            </View>
          </Pressable>
          {landings.length > 0 && (
            <View style={styles.visionLandingKeys}>
              {placedShots.map((shot) => (
                <View key={shot} style={styles.visionLandingKey}>
                  <View
                    style={[
                      styles.visionLandingDot,
                      {
                        backgroundColor: LANDING_COLORS[shot],
                        borderColor: LANDING_COLORS[shot],
                      },
                    ]}
                  />
                  <Text style={styles.visionLandingKeyText}>
                    {PLACEMENT_SHOT_LABELS[shot]}
                  </Text>
                </View>
              ))}
              <View style={styles.visionLandingKey}>
                <View
                  style={[styles.visionLandingDot, { borderColor: "#ffffff" }]}
                />
                <Text style={styles.visionLandingKeyText}>Out</Text>
              </View>
            </View>
          )}

          <View style={styles.visionMetricsRow}>
            <View style={styles.visionMetric}>
              <Text style={styles.visionMetricValue}>
                {report.score.scoredRallies}
              </Text>
              <Text style={styles.visionMetricLabel}>SCORED RALLIES</Text>
            </View>
            <View style={styles.visionMetric}>
              <Text style={styles.visionMetricValue}>{landings.length}</Text>
              <Text style={styles.visionMetricLabel}>BALL LANDINGS</Text>
            </View>
            <View style={styles.visionMetric}>
              <Text style={styles.visionMetricValue}>
                {report.highlights.length}
              </Text>
              <Text style={styles.visionMetricLabel}>SAVED MOMENTS</Text>
            </View>
          </View>

          {performance && (
            <View style={styles.visionPerformanceCard}>
              <View style={styles.visionPerformanceHeader}>
                <View style={styles.flex}>
                  <Text style={styles.visionPerformanceEyebrow}>
                    VOLLEYBALL INTELLIGENCE
                  </Text>
                  <Text style={styles.visionPerformanceTitle}>
                    Rally and contact profile
                  </Text>
                </View>
                <Text style={styles.visionPerformanceCoverage}>
                  {performance.attributedContacts}/
                  {performance.contactObservations} ATTRIBUTED
                </Text>
              </View>
              <Text style={styles.visionPerformanceSummary}>
                {performance.summary}
              </Text>
              {performance.contactObservations > 0 ? (
                <>
                  <View style={styles.visionPerformanceMetrics}>
                    <View style={styles.visionPerformanceMetric}>
                      <Text style={styles.visionPerformanceValue}>
                        {performance.averageRallySeconds === undefined
                          ? "—"
                          : `${performance.averageRallySeconds}s`}
                      </Text>
                      <Text style={styles.visionPerformanceLabel}>
                        AVG RALLY
                      </Text>
                    </View>
                    <View style={styles.visionPerformanceMetric}>
                      <Text style={styles.visionPerformanceValue}>
                        {performance.averageContactsPerRally ?? "—"}
                      </Text>
                      <Text style={styles.visionPerformanceLabel}>
                        CONTACTS / RALLY
                      </Text>
                    </View>
                    <View style={styles.visionPerformanceMetric}>
                      <Text style={styles.visionPerformanceValue}>
                        {performance.maxAttackSpeedKph ??
                          performance.maxServeSpeedKph ??
                          "—"}
                      </Text>
                      <Text style={styles.visionPerformanceLabel}>
                        TOP SPEED KPH
                      </Text>
                    </View>
                  </View>
                  {performance.sides
                    .filter((side) => side.side !== "unknown")
                    .map((side) => (
                      <View key={side.side} style={styles.visionSideRow}>
                        <View style={styles.flex}>
                          <Text numberOfLines={1} style={styles.visionSideName}>
                            {sideLabel(side.side)}
                          </Text>
                          <Text style={styles.visionSideDetail}>
                            {side.kills}/{side.attacks} kills · {side.aces}/
                            {side.serves} aces · {side.blocks} blocks ·{" "}
                            {side.digs} digs
                          </Text>
                        </View>
                        <View style={styles.visionSideEfficiency}>
                          <Text style={styles.visionSideEfficiencyValue}>
                            {side.attackEfficiency === undefined
                              ? "—"
                              : `${Math.round(side.attackEfficiency * 100)}%`}
                          </Text>
                          <Text style={styles.visionSideEfficiencyLabel}>
                            ATTACK EFF.
                          </Text>
                        </View>
                      </View>
                    ))}
                </>
              ) : (
                <Text style={styles.visionPerformanceEmpty}>
                  Typed serve, pass, set, attack, block, and dig observations
                  will appear here when the analysis worker has real evidence.
                  Duna will not turn an unavailable contact into a zero.
                </Text>
              )}
              {performance.needsReview > 0 && (
                <Text style={styles.visionPerformanceReview}>
                  {performance.needsReview} lower-confidence model{" "}
                  {performance.needsReview === 1
                    ? "observation is"
                    : "observations are"}{" "}
                  held for review and excluded from these totals.
                </Text>
              )}
            </View>
          )}

          {report.run &&
            (report.run.status === "ready" ||
              report.run.status === "needs-review") && (
              <View style={styles.visionOwnerReviewCard}>
                <Text style={styles.visionOwnerReviewEyebrow}>
                  OWNER REVIEW · ADULT ONLY
                </Text>
                <Text style={styles.visionOwnerReviewTitle}>
                  Turn this evidence into private coaching drafts.
                </Text>
                <Text style={styles.visionOwnerReviewBody}>
                  Duna sends the completed 2D report—not raw video, identity, or
                  unseen play—to the governed review service. Nothing trains or
                  promotes a model. Available only to the adult video owner;
                  eligibility is checked again when requested.
                </Text>
                <Pressable
                  accessibilityLabel="Request an evidence-only performance review"
                  disabled={busy}
                  onPress={() => void requestPerformanceReview()}
                  style={[
                    styles.visionOwnerReviewButton,
                    busy && styles.disabled,
                  ]}
                >
                  <Text style={styles.visionOwnerReviewButtonText}>
                    {busy
                      ? "Preparing review…"
                      : performanceReview?.status === "succeeded"
                        ? "Request another evidence review"
                        : "Request evidence-only review"}
                  </Text>
                </Pressable>
                {performanceReview?.status === "succeeded" &&
                  performanceReview.recommendations.length > 0 && (
                    <View style={styles.visionOwnerReviewDrafts}>
                      {performanceReview.recommendations.map(
                        (recommendation) => (
                          <View
                            key={`${recommendation.category}-${recommendation.headline}`}
                            style={styles.visionOwnerReviewDraft}
                          >
                            <Text style={styles.visionOwnerReviewDraftTitle}>
                              {recommendation.headline}
                            </Text>
                            <Text style={styles.visionOwnerReviewDraftBody}>
                              {recommendation.guidance}
                            </Text>
                          </View>
                        ),
                      )}
                    </View>
                  )}
              </View>
            )}

          {report.reviewQueue.length > 0 && (
            <View style={styles.visionReviewRail}>
              <Text style={styles.visionReviewTitle}>COURTSIDE REVIEW</Text>
              {report.reviewQueue.slice(0, 3).map((item) => (
                <View key={item.id} style={styles.visionReviewItem}>
                  <View style={styles.flex}>
                    <Text style={styles.visionReviewItemTitle}>
                      {formatClock(item.sessionTimeUs / 1_000_000)} ·{" "}
                      {item.label}
                    </Text>
                    <Text style={styles.visionReviewItemMeta}>
                      {item.contactKind?.toUpperCase() ??
                        item.eventType?.replaceAll("-", " ").toUpperCase() ??
                        item.source.toUpperCase()}
                      {item.confidence === undefined
                        ? ""
                        : ` · ${Math.round(item.confidence * 100)}% confidence`}
                    </Text>
                  </View>
                  {item.reviewable && (
                    <View style={styles.visionReviewActions}>
                      <Pressable
                        accessibilityLabel={`Reject ${item.label}`}
                        disabled={busy}
                        onPress={() =>
                          void reviewObservation(item.id, "rejected")
                        }
                        style={styles.visionReviewReject}
                      >
                        <Text style={styles.visionReviewRejectText}>
                          Reject
                        </Text>
                      </Pressable>
                      <Pressable
                        accessibilityLabel={`Confirm ${item.label}`}
                        disabled={busy}
                        onPress={() =>
                          void reviewObservation(item.id, "confirmed")
                        }
                        style={styles.visionReviewConfirm}
                      >
                        <Text style={styles.visionReviewConfirmText}>
                          Confirm
                        </Text>
                      </Pressable>
                    </View>
                  )}
                </View>
              ))}
            </View>
          )}

          <Text style={styles.visionEvidenceNote}>
            {report.evidence.disclaimer}
          </Text>
          <Pressable
            disabled={busy}
            onPress={() =>
              void (report.run &&
              report.run.status !== "failed" &&
              report.run.status !== "cancelled"
                ? loadReport()
                : requestAnalysis())
            }
            style={[styles.visionAnalysisButton, busy && styles.disabled]}
          >
            <Text style={styles.visionAnalysisButtonText}>
              {busy
                ? "Working…"
                : report.run
                  ? "Refresh analysis status"
                  : "Analyze available evidence"}
            </Text>
          </Pressable>
        </>
      ) : (
        <Pressable
          disabled={busy}
          onPress={() => void requestAnalysis()}
          style={[styles.visionAnalysisButton, busy && styles.disabled]}
        >
          <Text style={styles.visionAnalysisButtonText}>
            {busy ? "Starting…" : "Start Duna Vision analysis"}
          </Text>
        </Pressable>
      )}
      {!!notice && <Text style={styles.visionAnalysisNotice}>{notice}</Text>}
    </View>
  );
}

export function VideoPlayerModal({
  client,
  metric,
  onClose,
  video,
}: {
  readonly client: DunaApiClient;
  readonly metric?: VideoMetric;
  readonly video: VideoSummary;
  readonly onClose: () => void;
}) {
  const [playback, setPlayback] = useState<VideoPlayback>();
  const [error, setError] = useState<string>();
  const [playbackSeconds, setPlaybackSeconds] = useState(0);
  const [privateNote, setPrivateNote] = useState("");
  const [noteSavedAt, setNoteSavedAt] = useState<string>();
  const [savingNote, setSavingNote] = useState(false);
  const [noteNotice, setNoteNotice] = useState<string>();
  const lastHeartbeat = useRef(0);
  const fallbackTeams = matchLabelTeams(video.match?.label);

  useEffect(() => {
    let active = true;
    void client.public.videoPlayback
      .query({ videoId: video.id, platform: "ios" })
      .then((result) => {
        if (active) {
          setPlayback(result);
          setPrivateNote(result.privateNote?.body ?? "");
          setNoteSavedAt(result.privateNote?.updatedAt);
        }
      })
      .catch((reason) => {
        if (active) setError(displayError(reason));
      });
    return () => {
      active = false;
    };
  }, [client, video.id]);

  useEffect(() => {
    if (video.status !== "live" || !video.match?.id) return;
    let active = true;
    const refresh = async () => {
      try {
        const scoring = await client.public.liveMatch.query({
          matchId: video.match!.id,
        });
        if (active) {
          setPlayback((current) =>
            current
              ? { ...current, liveScore: compactScore(scoring.score) }
              : current,
          );
        }
      } catch {
        // Keep playing if live scoring briefly becomes unavailable.
      }
    };
    void refresh();
    const timer = setInterval(() => void refresh(), 3_000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [client, video.match, video.status]);

  const heartbeat = useCallback(
    (seconds: number, completed = false) => {
      if (!playback) return;
      const rounded = Math.max(0, Math.floor(seconds));
      if (!completed && rounded - lastHeartbeat.current < 10) return;
      lastHeartbeat.current = rounded;
      void client.public.videoViewHeartbeat.mutate({
        videoId: video.id,
        viewSessionId: playback.viewSessionId,
        watchedSeconds: rounded,
        completed,
      });
    },
    [client, playback, video.id],
  );

  const uri = playback?.sourceUrl;
  const handlePlaybackProgress = useCallback(
    (seconds: number) => {
      setPlaybackSeconds(seconds);
      heartbeat(seconds);
    },
    [heartbeat],
  );
  const handlePlaybackCompleted = useCallback(
    (seconds: number) => heartbeat(seconds || video.durationSeconds || 0, true),
    [heartbeat, video.durationSeconds],
  );
  const playbackScore = playback
    ? scoreAtTime(playback, playbackSeconds)
    : undefined;
  const playbackScoreboardEnabled = playback
    ? (playback.vision?.settings.overlayScoreboard ??
      (video.status === "live" && Boolean(video.match)))
    : false;
  const playbackHeartRate = heartRateAtTime(playback, playbackSeconds);
  const portrait = video.courtCalibration?.preferredOrientation === "portrait";

  const savePrivateNote = async () => {
    const body = privateNote.trim();
    if (!body || savingNote) return;
    setSavingNote(true);
    setNoteNotice(undefined);
    try {
      const saved = await client.player.saveVideoPrivateNote.mutate({
        videoId: video.id,
        body,
        idempotencyKey: idempotencyKey(),
      });
      setPrivateNote(saved.body);
      setNoteSavedAt(saved.updatedAt);
      setNoteNotice("Private note saved");
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    } catch (reason) {
      setNoteNotice(displayError(reason));
    } finally {
      setSavingNote(false);
    }
  };

  return (
    <Modal animationType="slide" onRequestClose={onClose} visible>
      <SafeAreaView style={styles.playerModal}>
        <View style={styles.modalHeaderDark}>
          <Pressable hitSlop={12} onPress={onClose} style={styles.playerDone}>
            <Text style={styles.headerActionLight}>Done</Text>
          </Pressable>
          <Text numberOfLines={1} style={styles.modalTitleLight}>
            {video.title}
          </Text>
          <View style={styles.headerSpacer} />
        </View>
        <View
          style={[styles.playerStage, portrait && styles.playerStagePortrait]}
        >
          {!uri && !error && <ActivityIndicator color="#d4b77c" size="large" />}
          {!!error && <Text style={styles.playerError}>{error}</Text>}
          {uri && (
            <StableVideoSurface
              onCompleted={handlePlaybackCompleted}
              onProgress={handlePlaybackProgress}
              posterUrl={playback?.posterUrl}
              uri={uri}
            />
          )}
          {playback && playbackScoreboardEnabled && playbackScore && (
            <VisionScoreboard
              score={playbackScore}
              teamA={playback.vision?.settings.teamA ?? fallbackTeams.teamA}
              teamB={playback.vision?.settings.teamB ?? fallbackTeams.teamB}
            />
          )}
          {playbackHeartRate !== undefined && (
            <View style={styles.healthVideoOverlay}>
              <Text style={styles.healthVideoHeart}>♥</Text>
              <View>
                <Text style={styles.healthVideoValue}>
                  {Math.round(playbackHeartRate)} BPM
                </Text>
                <Text style={styles.healthVideoLabel}>PRIVATE DUNA HEALTH</Text>
              </View>
            </View>
          )}
        </View>
        <ScrollView
          contentContainerStyle={styles.playerInfo}
          showsVerticalScrollIndicator={false}
          style={styles.playerDetailsScroll}
        >
          <View style={styles.playerKickerRow}>
            {video.status === "live" && <View style={styles.liveDot} />}
            <Text style={styles.playerPrivacy}>
              {video.status === "live" ? "LIVE NOW" : "DUNA VIDEO"} ·{" "}
              {video.recordingVisibility === "public" ? "PUBLIC" : "PRIVATE"}
            </Text>
          </View>
          <Text style={styles.playerTitle}>{video.title}</Text>
          <Text style={styles.playerMeta}>
            {video.owner.displayName} · {video.category}
            {video.event ? ` · ${video.event.title}` : ""}
          </Text>
          {!!video.venue && (
            <View style={styles.playerVenue}>
              <Text style={styles.playerVenueIcon}>⌖</Text>
              <View style={styles.flex}>
                <Text style={styles.playerVenueName}>{video.venue.name}</Text>
                {!!video.venue.address && (
                  <Text style={styles.playerVenueAddress}>
                    {video.venue.address}
                  </Text>
                )}
              </View>
            </View>
          )}
          {metric && (
            <View style={styles.playerMetricCard}>
              <View style={styles.playerMetricItem}>
                <Text style={styles.playerMetricValue}>{metric.views}</Text>
                <Text style={styles.playerMetricLabel}>VIEWS</Text>
              </View>
              <View style={styles.playerMetricDivider} />
              <View style={styles.playerMetricItem}>
                <Text style={styles.playerMetricValue}>
                  {formatDuration(metric.watchedSeconds)}
                </Text>
                <Text style={styles.playerMetricLabel}>WATCHED</Text>
              </View>
              <View style={styles.playerMetricDivider} />
              <View style={styles.playerMetricItem}>
                <Text style={styles.playerMetricValue}>
                  {Math.round(metric.completionRate * 100)}%
                </Text>
                <Text style={styles.playerMetricLabel}>COMPLETION</Text>
              </View>
            </View>
          )}
          {playback?.canEditPrivateNote && (
            <View style={styles.videoNoteCard}>
              <View style={styles.videoNoteHeading}>
                <View style={styles.flex}>
                  <Text style={styles.videoNoteEyebrow}>
                    PRIVATE FILM NOTES
                  </Text>
                  <Text style={styles.videoNoteTitle}>
                    What did you notice?
                  </Text>
                </View>
                <DunaIcon color={palette.aqua} name="lock" size={20} />
              </View>
              <Text style={styles.videoNoteBody}>
                Save cues, tendencies, and moments to revisit. Only you can see
                this note—even when the recording is shared.
              </Text>
              <TextInput
                multiline
                onChangeText={setPrivateNote}
                placeholder="Example: stay patient in transition; review the block touch at 8:42…"
                placeholderTextColor="#8D969D"
                style={styles.videoNoteInput}
                textAlignVertical="top"
                value={privateNote}
              />
              <View style={styles.videoNoteFooter}>
                <Text style={styles.videoNoteStatus}>
                  {noteNotice ??
                    (noteSavedAt
                      ? `Saved ${new Date(noteSavedAt).toLocaleDateString()}`
                      : "Not saved yet")}
                </Text>
                <Pressable
                  disabled={!privateNote.trim() || savingNote}
                  onPress={() => void savePrivateNote()}
                  style={[
                    styles.videoNoteSave,
                    (!privateNote.trim() || savingNote) && styles.disabled,
                  ]}
                >
                  {savingNote ? (
                    <ActivityIndicator color="#ffffff" size="small" />
                  ) : (
                    <Text style={styles.videoNoteSaveText}>Save note</Text>
                  )}
                </Pressable>
              </View>
            </View>
          )}
          {playback?.isOwner && (
            <VisionAnalysisCard
              client={client}
              playbackSeconds={playbackSeconds}
              teamA={playback.vision?.settings.teamA ?? fallbackTeams.teamA}
              teamB={playback.vision?.settings.teamB ?? fallbackTeams.teamB}
              videoId={video.id}
            />
          )}
        </ScrollView>
      </SafeAreaView>
    </Modal>
  );
}

function VideoCard({
  metric,
  onPress,
  video,
}: {
  readonly video: VideoSummary;
  readonly metric?: VideoMetric;
  readonly onPress: () => void;
}) {
  const { colors, tokens } = useTheme();
  const haptics = useHaptics();
  const isLive = video.status === "live";
  const meta = [
    video.owner.displayName,
    video.match?.label ?? video.event?.title,
  ]
    .filter(Boolean)
    .join(" · ");
  const detail = metric
    ? `${metric.views} views · ${formatDuration(metric.watchedSeconds)} watched`
    : `${video.recordingVisibility === "public" ? "Public" : "Private"} · ${
        video.source === "live"
          ? "Duna Live"
          : video.source === "upload"
            ? "Uploaded"
            : "Duna archive"
      }`;
  const length = video.durationSeconds
    ? formatDuration(video.durationSeconds)
    : isLive
      ? undefined
      : video.status[0]!.toUpperCase() + video.status.slice(1);
  return (
    <Pressable
      accessibilityHint="Plays the video"
      accessibilityLabel={[
        video.title,
        isLive ? "Live now" : length,
        meta,
        detail,
      ]
        .filter(Boolean)
        .join(". ")}
      accessibilityRole="button"
      onPress={() => {
        haptics.confirmed(0);
        onPress();
      }}
      style={({ pressed }) => [
        filmStyles.videoCard,
        {
          backgroundColor: colors.surface,
          borderColor: colors.line,
          borderRadius: tokens.radius.card,
        },
        pressed && filmStyles.pressed,
      ]}
    >
      <View
        style={[
          filmStyles.videoThumb,
          {
            backgroundColor: tokens.brand["night-court"],
            borderRadius: tokens.radius.field,
          },
        ]}
      >
        {video.posterUrl && (
          <Image
            accessibilityIgnoresInvertColors
            resizeMode="cover"
            source={{ uri: video.posterUrl }}
            style={StyleSheet.absoluteFill}
          />
        )}
        <View
          style={[
            filmStyles.videoPlay,
            { backgroundColor: colors["float-fill"] },
          ]}
        >
          <Icon
            color={tokens.brand["night-court"]}
            name="media-play"
            size="inline"
          />
        </View>
        {isLive && (
          <View style={filmStyles.videoLive}>
            <StatusChip size="sm" tone="live">
              Live
            </StatusChip>
          </View>
        )}
        {length && (
          <View
            style={[
              filmStyles.videoDuration,
              { backgroundColor: colors["photo-wash"] },
            ]}
          >
            <TideText
              maxFontSizeMultiplier={1.4}
              style={{ color: colors["on-sf"] }}
              tabular
              variant="micro"
              weight={600}
            >
              {length}
            </TideText>
          </View>
        )}
      </View>
      <View style={filmStyles.videoBody}>
        <TideText numberOfLines={2} variant="phone-body" weight={600}>
          {video.title}
        </TideText>
        {!!meta && (
          <TideText numberOfLines={1} tone="text-2" variant="phone-meta">
            {meta}
          </TideText>
        )}
        <TideText numberOfLines={1} tone="text-3" variant="phone-meta">
          {detail}
        </TideText>
      </View>
    </Pressable>
  );
}

export function ProfileVideoSection({
  onOpenLibrary,
  runtime,
}: {
  readonly onOpenLibrary: () => void;
  readonly runtime: PlayerRuntime;
}) {
  const client = runtime.client;
  const [studio, setStudio] = useState<VideoStudioData>();
  const [metrics, setMetrics] = useState<readonly VideoMetric[]>([]);
  const [loading, setLoading] = useState(Boolean(client));
  const [error, setError] = useState<string>();
  const [decisionVideoId, setDecisionVideoId] = useState<string>();
  const [selectedVideo, setSelectedVideo] = useState<VideoSummary>();

  const load = useCallback(async () => {
    if (!client) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const [nextStudio, nextMetrics] = await Promise.all([
        client.player.videoStudio.query(),
        client.player.videoMetrics.query(),
      ]);
      setStudio(nextStudio);
      setMetrics(nextMetrics);
      setError(undefined);
    } catch (reason) {
      setError(displayError(reason));
    } finally {
      setLoading(false);
    }
  }, [client]);

  useEffect(() => {
    void load();
  }, [load]);

  const decide = async (videoId: string, status: "included" | "hidden") => {
    if (!client || decisionVideoId) return;
    setDecisionVideoId(videoId);
    try {
      await client.player.updateVideoParticipantProfile.mutate({
        videoId,
        status,
        idempotencyKey: idempotencyKey(),
      });
      await load();
    } catch (reason) {
      setError(displayError(reason));
    } finally {
      setDecisionVideoId(undefined);
    }
  };

  const entitlement = studio?.entitlement ?? runtime.settings?.dunaPlus;
  const plan = MEMBERSHIP_PLANS[entitlement?.plan ?? "free"];
  const liveUsed = studio?.usage.live.usedSeconds ?? 0;
  const liveLimit = studio?.usage.live.limitSeconds ?? plan.monthlyLiveSeconds;
  const uploadUsed = studio?.usage.uploads.usedSeconds ?? 0;
  const uploadLimit =
    studio?.usage.uploads.limitSeconds ?? plan.monthlyUploadSeconds;
  const metricByVideo = new Map(
    metrics.map((metric) => [metric.video.id, metric]),
  );

  return (
    <View style={styles.profileVideoSection}>
      <View style={styles.profileVideoHeading}>
        <View style={styles.flex}>
          <Text style={styles.eyebrow}>YOUR FILM ROOM</Text>
          <Text style={styles.profileVideoTitle}>Videos</Text>
          <Text style={styles.profileVideoBody}>
            Your recordings, linked match film, private notes, and monthly
            allowance live here.
          </Text>
        </View>
        <Pressable onPress={onOpenLibrary} style={styles.profileVideoOpen}>
          <Text style={styles.profileVideoOpenText}>Record + upload</Text>
        </Pressable>
      </View>

      {loading && <ActivityIndicator color={palette.aqua} />}
      {!!error && (
        <View style={styles.errorCard}>
          <Text style={styles.errorText}>{error}</Text>
          <Pressable onPress={() => void load()}>
            <Text style={styles.textAction}>Try again</Text>
          </Pressable>
        </View>
      )}

      {(studio?.profileInvitations.length ?? 0) > 0 && (
        <View style={styles.profileVideoInvitations}>
          <Text style={styles.profileVideoInvitationEyebrow}>
            MATCH FILM WAITING FOR YOU
          </Text>
          {studio?.profileInvitations.map((invitation) => (
            <View
              key={invitation.video.id}
              style={styles.profileVideoInvitation}
            >
              <Pressable
                onPress={() => setSelectedVideo(invitation.video)}
                style={styles.profileVideoInvitationMain}
              >
                {invitation.video.posterUrl ? (
                  <Image
                    source={{ uri: invitation.video.posterUrl }}
                    style={styles.profileVideoInvitationThumb}
                  />
                ) : (
                  <View style={styles.profileVideoInvitationThumbFallback}>
                    <DunaIcon color={palette.aqua} name="video" size={22} />
                  </View>
                )}
                <View style={styles.flex}>
                  <Text
                    numberOfLines={2}
                    style={styles.profileVideoInvitationTitle}
                  >
                    {invitation.video.title}
                  </Text>
                  <Text style={styles.profileVideoInvitationMeta}>
                    Recorded by {invitation.video.owner.displayName}
                  </Text>
                </View>
              </Pressable>
              <Text style={styles.profileVideoInvitationBody}>
                You can always review this privately. Choose whether it may also
                appear on your profile if the recorder publishes it.
              </Text>
              <View style={styles.profileVideoDecisionRow}>
                <Pressable
                  disabled={Boolean(decisionVideoId)}
                  onPress={() => void decide(invitation.video.id, "hidden")}
                  style={styles.profileVideoDecisionSecondary}
                >
                  <Text style={styles.profileVideoDecisionSecondaryText}>
                    Keep off profile
                  </Text>
                </Pressable>
                <Pressable
                  disabled={Boolean(decisionVideoId)}
                  onPress={() => void decide(invitation.video.id, "included")}
                  style={styles.profileVideoDecisionPrimary}
                >
                  {decisionVideoId === invitation.video.id ? (
                    <ActivityIndicator color="#ffffff" size="small" />
                  ) : (
                    <Text style={styles.profileVideoDecisionPrimaryText}>
                      Add to profile
                    </Text>
                  )}
                </Pressable>
              </View>
            </View>
          ))}
        </View>
      )}

      {studio && (
        <View style={styles.profileVideoUsage}>
          <View style={styles.profileVideoUsageTop}>
            <Text style={styles.profileVideoUsageTitle}>This month</Text>
            <Text style={styles.usagePlan}>{studio.quotaScope.label}</Text>
          </View>
          {(
            [
              {
                label: "Live",
                used: liveUsed,
                limit: liveLimit,
                sand: false,
              },
              {
                label: "Uploads",
                used: uploadUsed,
                limit: uploadLimit,
                sand: true,
              },
            ] as const
          ).map((usage) => (
            <View key={usage.label} style={styles.profileVideoUsageRow}>
              <View style={styles.usageLabels}>
                <Text style={styles.usageTitle}>{usage.label}</Text>
                <Text style={styles.usageValue}>
                  {formatDuration(usage.used)} of {formatDuration(usage.limit)}
                </Text>
              </View>
              <View style={styles.progressTrack}>
                <View
                  style={[
                    usage.sand ? styles.progressFillSand : styles.progressFill,
                    {
                      width: `${Math.min(1, usage.used / Math.max(1, usage.limit)) * 100}%`,
                    },
                  ]}
                />
              </View>
            </View>
          ))}
        </View>
      )}

      <View style={styles.profileVideoArchiveHeading}>
        <Text style={styles.sectionTitle}>Your archive</Text>
        <Text style={styles.countBadge}>{studio?.videos.length ?? 0}</Text>
      </View>
      {studio?.videos.map((video) => (
        <VideoCard
          key={video.id}
          metric={metricByVideo.get(video.id)}
          onPress={() => setSelectedVideo(video)}
          video={video}
        />
      ))}
      {!loading && (studio?.videos.length ?? 0) === 0 && (
        <View style={styles.emptyCard}>
          <Text style={styles.emptyTitle}>Your film room is ready.</Text>
          <Text style={styles.emptyBody}>
            Record, livestream, or upload a match. Every video starts with the
            visibility you choose.
          </Text>
        </View>
      )}

      {selectedVideo && client && (
        <VideoPlayerModal
          client={client}
          metric={metricByVideo.get(selectedVideo.id)}
          onClose={() => setSelectedVideo(undefined)}
          video={selectedVideo}
        />
      )}
    </View>
  );
}

export function VideoStudioScreen({
  active = true,
  onCreateMatch,
  onTransferStatus,
  runtime,
  theme = "light",
}: {
  /** Keep the offline-sync worker mounted while another Duna tab is open. */
  readonly active?: boolean;
  readonly onCreateMatch?: () => void;
  readonly onTransferStatus?: (status: VideoTransferStatus | undefined) => void;
  readonly runtime: PlayerRuntime;
  readonly theme?: DunaTheme;
}) {
  const client = runtime.client;
  const [studio, setStudio] = useState<VideoStudioData>();
  const [metrics, setMetrics] = useState<readonly VideoMetric[]>([]);
  const [loading, setLoading] = useState(Boolean(client));
  const [error, setError] = useState<string>();
  const [detailsMode, setDetailsMode] = useState<
    "live" | "record" | "upload"
  >();
  const [captureMode, setCaptureMode] = useState<"live" | "record">();
  const [captureActive, setCaptureActive] = useState(false);
  const [quickMatchOpen, setQuickMatchOpen] = useState(false);
  const [form, setForm] = useState<CaptureForm>(initialCaptureForm);
  const [savedCaptureDefaults, setSavedCaptureDefaults] =
    useState<StoredCaptureDefaults>();
  const [preparedVideo, setPreparedVideo] = useState<PreparedVideo>();
  /** A recording found on this iPhone that never reached the upload queue. */
  const [leftRecording, setLeftOnDevice] = useState<{
    readonly recordingId: string;
    readonly recovered: boolean;
    readonly durationSeconds: number;
  }>();
  const leftOnDevice =
    leftRecording &&
    preparedVideo &&
    "recordingId" in preparedVideo &&
    preparedVideo.recordingId === leftRecording.recordingId
      ? leftRecording
      : undefined;
  const [visionSessionId, setVisionSessionId] = useState<string>();
  const [preparedCalibration, setPreparedCalibration] =
    useState<DunaCourtCalibration>();
  const [importedVision, setImportedVision] = useState<ImportedVisionSetup>();
  const [samplingImportedFrames, setSamplingImportedFrames] = useState(false);
  const [importedCourtDraft, setImportedCourtDraft] = useState<CourtGeometry>();
  const [editingImportedCourt, setEditingImportedCourt] = useState(false);
  const [identifyingImportedPlayers, setIdentifyingImportedPlayers] =
    useState(false);
  const [selectedVideo, setSelectedVideo] = useState<VideoSummary>();
  const [networkPreferences, setNetworkPreferences] =
    useState<VideoNetworkPreferences>(defaultVideoNetworkPreferences);
  const [offlineDrafts, setOfflineDrafts] = useState<
    readonly OfflineVideoDraft[]
  >([]);
  const [offlineNotice, setOfflineNotice] = useState<string>();
  // This phone as a camera on a match: the video the server reserved for it.
  const [cameraNotice, setCameraNotice] = useState<string>();
  const cameraSession = useMemo(
    () =>
      client
        ? createMatchCameraSession({
            join: (input) => client.player.joinMatchAsCamera.mutate(input),
            leave: (input) => client.player.leaveMatchCamera.mutate(input),
            newKey: idempotencyKey,
            now: () => new Date(),
            save: (camera) => {
              void (
                camera
                  ? AsyncStorage.setItem(matchCameraKey, JSON.stringify(camera))
                  : AsyncStorage.removeItem(matchCameraKey)
              ).catch(() => undefined);
            },
            checkIn: (videoId) =>
              startCameraCheckIn(videoId, {
                touch: (input) => client.player.touchMatchCamera.mutate(input),
                every: (run, ms) => setInterval(run, ms),
                cancel: (timer) =>
                  clearInterval(timer as ReturnType<typeof setInterval>),
              }),
          })
        : undefined,
    [client],
  );
  useEffect(() => {
    if (!cameraSession) return;
    void AsyncStorage.getItem(matchCameraKey)
      .then((stored) =>
        cameraSession.restore(parseStoredMatchCamera(stored, new Date())),
      )
      .catch(() => undefined);
  }, [cameraSession]);
  const flushingOfflineUploads = useRef(false);
  const activeScreenRef = useRef(active);
  const uploadLiveActivity = useRef<
    Awaited<ReturnType<typeof startDunaLiveActivity>> | undefined
  >(undefined);

  useEffect(() => {
    activeScreenRef.current = active;
  }, [active]);

  const reportTransfer = useCallback(
    (status: VideoTransferStatus | undefined) => onTransferStatus?.(status),
    [onTransferStatus],
  );

  const updateUploadLiveActivity = useCallback(
    async (
      draft: OfflineVideoDraft,
      stage: "waiting" | "uploading" | "processing" | "complete",
      progress?: number,
    ) => {
      const status =
        stage === "waiting"
          ? "Waiting for Wi‑Fi"
          : stage === "uploading"
            ? "Uploading"
            : stage === "processing"
              ? "Duna Vision processing"
              : "Duna Vision processing";
      const props = {
        subjectId: draft.id,
        kind: "upload" as const,
        title: stage === "complete" ? "Upload complete" : "Duna video",
        subtitle: draft.fileName,
        status,
        progress,
        updatedAt: new Date().toISOString(),
      };
      if (stage === "complete") {
        const current = uploadLiveActivity.current;
        uploadLiveActivity.current = undefined;
        if (current) await current.end("default", props).catch(() => undefined);
        return;
      }
      if (!uploadLiveActivity.current) {
        uploadLiveActivity.current = await startDunaLiveActivity(props);
        return;
      }
      await uploadLiveActivity.current.update(props).catch(() => undefined);
    },
    [],
  );

  const load = useCallback(async () => {
    if (!client) return;
    setLoading(true);
    setError(undefined);
    try {
      const [nextStudio, nextMetrics] = await Promise.all([
        client.player.videoStudio.query(),
        client.player.videoMetrics.query(),
      ]);
      setStudio(nextStudio);
      setMetrics(nextMetrics);
    } catch (reason) {
      setError(displayError(reason));
    } finally {
      setLoading(false);
    }
  }, [client]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    let active = true;
    void AsyncStorage.getItem(captureDefaultsKey).then((stored) => {
      if (!active || !stored) return;
      try {
        const parsed = JSON.parse(stored) as StoredCaptureDefaults;
        if (
          parsed.orientation &&
          parsed.orientation !== "landscape" &&
          parsed.orientation !== "portrait"
        ) {
          return;
        }
        setSavedCaptureDefaults(parsed);
      } catch {
        // Ignore a stale local preference and use safe Duna defaults.
      }
    });
    return () => {
      active = false;
    };
  }, []);

  const refreshOfflineDrafts = useCallback(async () => {
    const [preferences, drafts] = await Promise.all([
      loadVideoNetworkPreferences(),
      loadOfflineVideoDrafts(),
    ]);
    setNetworkPreferences(preferences);
    setOfflineDrafts(drafts);
    return { preferences, drafts };
  }, []);

  useEffect(() => {
    void refreshOfflineDrafts();
  }, [refreshOfflineDrafts]);

  // A recording that never reached the upload queue is still on this
  // iPhone: one a crash or a dead battery cut short (the recorder repairs
  // it), or one that finished just as the app was closed. Offer it back.
  useEffect(() => {
    let current = true;
    void recordingsLeftOnDevice().then((left) => {
      const oldest = left[0];
      if (!current || !oldest) return;
      setLeftOnDevice({
        recordingId: oldest.recordingId,
        recovered: oldest.state === "recovered",
        durationSeconds: oldest.durationSeconds,
      });
      setPreparedVideo((existing) => existing ?? preparedFromRecording(oldest));
      setPreparedCalibration(
        (existing) => existing ?? calibrationFromRecording(oldest, new Date()),
      );
    });
    return () => {
      current = false;
    };
  }, []);

  const discardLeftRecording = () => {
    const video = preparedVideo;
    if (!video || !("recordingId" in video)) return;
    const recordingId = String(video.recordingId);
    Alert.alert(
      "Delete this recording?",
      "It has not been uploaded. Deleting it removes it from this iPhone for good.",
      [
        { style: "cancel", text: "Keep it" },
        {
          style: "destructive",
          text: "Delete",
          onPress: () => {
            void Recorder?.discardRecording(recordingId).catch(() => undefined);
            cameraSession?.leave();
            setPreparedVideo(undefined);
            setPreparedCalibration(undefined);
            setLeftOnDevice(undefined);
          },
        },
      ],
    );
  };

  const rememberCaptureDefaults = (nextForm: CaptureForm) => {
    const defaults = storedDefaults(nextForm);
    setSavedCaptureDefaults(defaults);
    void AsyncStorage.setItem(captureDefaultsKey, JSON.stringify(defaults));
  };

  const metricByVideo = useMemo(
    () => new Map(metrics.map((metric) => [metric.video.id, metric])),
    [metrics],
  );

  const openLive = async () => {
    const preferences = await loadVideoNetworkPreferences();
    const connection = await canUseVideoTransport("live", preferences);
    setNetworkPreferences(preferences);
    if (!connection.allowed) {
      setOfflineNotice(
        `${connection.reason ?? "Offline"}. Recording works locally; live video starts when an allowed connection is available.`,
      );
      return;
    }
    setPreparedVideo(undefined);
    setVisionSessionId(undefined);
    setPreparedCalibration(undefined);
    setImportedVision(undefined);
    setForm(captureFormFromDefaults(savedCaptureDefaults));
    setDetailsMode("live");
  };

  const chooseLibrary = async () => {
    const importId = Crypto.randomUUID();
    reportTransfer({
      id: importId,
      stage: "importing",
      title: "Importing your video",
      detail:
        "Duna is preparing a reliable local upload. You can keep using the app.",
    });
    try {
      const pickWithExpo = async (): Promise<PreparedVideo | null> => {
        const permission =
          await ImagePicker.requestMediaLibraryPermissionsAsync();
        if (!permission.granted) {
          throw new Error(
            "Photo library permission is needed to upload a video.",
          );
        }
        const result = await ImagePicker.launchImageLibraryAsync({
          mediaTypes: ["videos"],
        });
        const asset = result.assets?.[0];
        if (result.canceled || !asset?.uri) return null;
        const localFile = new File(asset.uri);
        const bytes = asset.fileSize ?? localFile.size;
        if (!bytes || bytes <= 0) {
          throw new Error("Duna could not read the selected video size.");
        }
        const quickTime =
          asset.mimeType === "video/quicktime" ||
          asset.fileName?.toLowerCase().endsWith(".mov");
        const mimeType = quickTime ? "video/quicktime" : "video/mp4";
        const extension = quickTime ? "mov" : "mp4";
        return {
          fileUri: asset.uri,
          fileName: asset.fileName ?? `duna-upload-${Date.now()}.${extension}`,
          mimeType,
          bytes,
          durationSeconds: Math.max(
            1,
            Math.ceil((asset.duration ?? 1_000) / 1_000),
          ),
        };
      };
      let selected: PreparedVideo | null;
      try {
        // Expo's Photos picker is the most reliable route for iCloud-backed
        // and very large library assets, and returns a durable local URI.
        selected = await pickWithExpo();
      } catch (expoError) {
        if (Platform.OS !== "ios" || !VideoCapture) throw expoError;
        try {
          selected = await VideoCapture.pickVideo();
        } catch (nativeError) {
          throw nativeError instanceof Error ? nativeError : expoError;
        }
      }
      if (!selected) {
        reportTransfer(undefined);
        return;
      }
      setPreparedVideo(selected);
      setVisionSessionId(undefined);
      setPreparedCalibration(undefined);
      setImportedVision({ frames: [], players: [] });
      setForm(
        captureFormFromDefaults(savedCaptureDefaults, {
          category: "practice",
          title: "",
        }),
      );
      setSamplingImportedFrames(true);
      const sampler = VideoCapture?.sampleVideoFrames;
      if (typeof sampler === "function") {
        void sampler(selected.fileUri, 14)
          .then((frames) => {
            const bestCourt = [...frames].sort(
              (left, right) => right.courtScore - left.courtScore,
            )[0];
            const bestPlayers = [...frames].sort(
              (left, right) =>
                right.playerCount - left.playerCount ||
                right.courtScore - left.courtScore,
            )[0];
            setImportedVision((current) => ({
              frames,
              players: current?.players ?? [],
              courtFrameId: current?.courtFrameId ?? bestCourt?.id,
              playerFrameId: current?.playerFrameId ?? bestPlayers?.id,
              geometry: current?.geometry,
            }));
          })
          .catch(() => {
            // Imported footage remains uploadable even if its local filmstrip
            // cannot be generated on this particular format.
          })
          .finally(() => setSamplingImportedFrames(false));
      } else {
        setSamplingImportedFrames(false);
      }
      if (activeScreenRef.current) {
        setDetailsMode("upload");
        reportTransfer(undefined);
      } else {
        reportTransfer({
          id: importId,
          stage: "complete",
          title: "Video ready to review",
          detail: "Tap to add optional Duna Vision setup and start the upload.",
        });
      }
    } catch (reason) {
      setError(displayError(reason));
      reportTransfer({
        id: importId,
        stage: "failed",
        title: "Video import paused",
        detail: displayError(reason),
      });
    }
  };

  // Another phone invited this one to film a match ("Film this match"):
  // open the record setup with that match and its court settings filled in.
  useEffect(() => {
    const open = () => {
      const request = takeFilmMatchRequest();
      const association = request?.association as VideoAssociation | undefined;
      if (!request || association?.id !== request.matchId) return;
      setPreparedVideo(undefined);
      setVisionSessionId(undefined);
      setPreparedCalibration(undefined);
      setImportedVision(undefined);
      const base = captureFormFromDefaults(savedCaptureDefaults, {
        title: association.title,
        category: "match",
      });
      setForm({
        ...base,
        association,
        venue: association.venue ?? base.venue,
        courtWidthMeters:
          association.captureDefaults?.courtWidthMeters ??
          base.courtWidthMeters,
        courtLengthMeters:
          association.captureDefaults?.courtLengthMeters ??
          base.courtLengthMeters,
        netHeightMeters:
          association.captureDefaults?.netHeightMeters ?? base.netHeightMeters,
        orientation:
          association.captureDefaults?.orientation ?? base.orientation,
      });
      setDetailsMode("record");
      // Join now: the scanned code works for minutes, the match for longer.
      setCameraNotice(undefined);
      const invited = Boolean(request.joinToken);
      void cameraSession
        ?.join({
          matchId: request.matchId,
          title: association.title,
          joinToken: request.joinToken,
        })
        .then((outcome) => setCameraNotice(cameraJoinNotice(outcome, invited)));
    };
    open();
    return onFilmMatchRequest(open);
  }, [cameraSession, savedCaptureDefaults]);

  const recordNew = () => {
    setPreparedVideo(undefined);
    setVisionSessionId(undefined);
    setPreparedCalibration(undefined);
    setImportedVision(undefined);
    setForm(
      captureFormFromDefaults(savedCaptureDefaults, {
        title: "",
        category: "match",
      }),
    );
    setDetailsMode("record");
  };

  const queuePreparedVideo = useCallback(
    async (input: {
      readonly video: PreparedVideo;
      readonly nextForm: CaptureForm;
      readonly calibration?: DunaCourtCalibration;
      readonly sessionId?: string;
      readonly importedVision?: ImportedVisionPayload;
      readonly reservedVideoId?: string;
    }) => {
      const id = Crypto.randomUUID();
      // A recording made by Duna is moved into the upload queue, not copied.
      const recordingId =
        "recordingId" in input.video &&
        typeof input.video.recordingId === "string"
          ? input.video.recordingId
          : undefined;
      const fileUri = await retainVideoForOfflineUpload({
        id,
        fileUri: input.video.fileUri,
        extension: input.video.fileName.split(".").at(-1),
        move: recordingId !== undefined,
      });
      const draft: OfflineVideoDraft = {
        id,
        createdAt: new Date().toISOString(),
        fileUri,
        fileName: input.video.fileName,
        mimeType: input.video.mimeType,
        bytes: input.video.bytes,
        durationSeconds: input.video.durationSeconds,
        payload: {
          form: input.nextForm,
          visionLearningConsentReceipt: createVisionLearningConsentReceipt(
            input.nextForm.contributeCalibration,
          ),
          beginIdempotencyKey: idempotencyKey(),
          completeIdempotencyKey: idempotencyKey(),
          cancelIdempotencyKey: idempotencyKey(),
          visionSessionId: input.sessionId,
          calibration: input.calibration,
          importedVision: input.importedVision,
          reservedVideoId: input.reservedVideoId,
        },
      };
      await enqueueOfflineVideoDraft(draft);
      if (recordingId) {
        // The video now lives in the upload queue; clear the recorder's own
        // record of it so it is not offered again as "left on this iPhone".
        void Recorder?.discardRecording(recordingId).catch(() => undefined);
        setLeftOnDevice(undefined);
      }
      setOfflineDrafts((current) => [
        ...current.filter((item) => item.id !== draft.id),
        draft,
      ]);
      return draft;
    },
    [],
  );

  const ensureImportedVisionSession = useCallback(
    async (
      draft: OfflineVideoDraft,
      payload: OfflineUploadPayload,
    ): Promise<OfflineUploadPayload> => {
      if (!client || payload.visionSessionId || !payload.importedVision) {
        return payload;
      }
      const created = await client.player.createVisionSession.mutate({
        title: payload.form.title,
        matchId: associationInput(payload.form.association).matchId,
        settings: importedVisionSettings(payload.form, payload.importedVision),
        idempotencyKey: idempotencyKey(),
      });
      const sessionId = created.session.id;
      const courtFrame = payload.importedVision.courtFrame;
      if (courtFrame) {
        await client.player.updateVisionPreview
          .mutate({
            sessionId,
            jpegBase64: courtFrame.jpegBase64,
            capturedAt: new Date().toISOString(),
          })
          .catch(() => undefined);
      }
      await client.player.appendVisionTimelineEvents
        .mutate({
          sessionId,
          events: [
            {
              id: Crypto.randomUUID(),
              sessionId,
              source: "iphone",
              type: "review-marker",
              elapsedMs: Math.max(
                0,
                Math.round((courtFrame?.timestampSeconds ?? 0) * 1_000),
              ),
              occurredAt: new Date().toISOString(),
              label: "Imported-video setup",
              payload: {
                source: "library-upload",
                courtFrameAtSeconds: courtFrame?.timestampSeconds,
                playerFrameAtSeconds:
                  payload.importedVision.playerFrameAtSeconds,
                playerPersonIds: payload.importedVision.playerIds,
                ...(payload.importedVision.geometry
                  ? geometrySettings(payload.importedVision.geometry)
                  : {}),
              },
            },
          ],
        })
        .catch(() => undefined);
      const nextPayload: OfflineUploadPayload = {
        ...payload,
        visionSessionId: sessionId,
      };
      const updatedDraft: OfflineVideoDraft = {
        ...draft,
        payload: { ...nextPayload },
      };
      await updateOfflineVideoDraft(updatedDraft);
      setOfflineDrafts((current) =>
        current.map((item) => (item.id === draft.id ? updatedDraft : item)),
      );
      return nextPayload;
    },
    [client],
  );

  const transferOfflineDraft = useCallback(
    async (
      draft: OfflineVideoDraft,
      onProgress?: (progress: number) => void,
      allowCellular = false,
    ) => {
      if (!client) {
        throw new Error(
          "Duna will upload this video when the Player app is ready.",
        );
      }
      const rawPayload = offlineUploadPayload(draft.payload);
      if (!rawPayload) {
        throw new Error("This local video is missing its Duna upload details.");
      }
      const payloadWithStableKeys: OfflineUploadPayload = {
        ...rawPayload,
        beginIdempotencyKey: rawPayload.beginIdempotencyKey ?? idempotencyKey(),
        completeIdempotencyKey:
          rawPayload.completeIdempotencyKey ?? idempotencyKey(),
        cancelIdempotencyKey:
          rawPayload.cancelIdempotencyKey ?? idempotencyKey(),
      };
      const storedForm =
        draft.payload.form && typeof draft.payload.form === "object"
          ? (draft.payload.form as Record<string, unknown>)
          : undefined;
      const consentWasNormalized =
        storedForm?.contributeCalibration !==
        rawPayload.form.contributeCalibration;
      const stableKeysChanged =
        payloadWithStableKeys.beginIdempotencyKey !==
          rawPayload.beginIdempotencyKey ||
        payloadWithStableKeys.completeIdempotencyKey !==
          rawPayload.completeIdempotencyKey ||
        payloadWithStableKeys.cancelIdempotencyKey !==
          rawPayload.cancelIdempotencyKey;
      const legacyConsentRevocation = legacyVisionConsentRevocationLocator({
        requested: storedForm?.contributeCalibration,
        receipt: rawPayload.visionLearningConsentReceipt,
        beginIdempotencyKey: payloadWithStableKeys.beginIdempotencyKey,
        uploadVideoId: payloadWithStableKeys.upload?.videoId,
        completedVideoId: draft.completedVideoId,
      });
      if (stableKeysChanged && !legacyConsentRevocation) {
        await updateOfflineVideoDraft({
          ...draft,
          payload: { ...payloadWithStableKeys },
        });
      }
      const reconciledLegacyVideo = legacyConsentRevocation
        ? await acknowledgeLegacyVisionConsentRevocation({
            locator: legacyConsentRevocation,
            revoke: (locator) =>
              client.player.revokeVideoVisionLearningConsent.mutate(locator),
            persistNormalizedConsent: () =>
              updateOfflineVideoDraft({
                ...draft,
                payload: { ...payloadWithStableKeys },
              }),
          })
        : undefined;
      if (consentWasNormalized && !legacyConsentRevocation) {
        await updateOfflineVideoDraft({
          ...draft,
          payload: { ...payloadWithStableKeys },
        });
      }
      let payload = await ensureImportedVisionSession(
        draft,
        payloadWithStableKeys,
      );
      const attachVisionSession = async (videoId: string) => {
        if (!payload.visionSessionId) return true;
        try {
          await client.player.attachVisionSessionToVideo.mutate({
            sessionId: payload.visionSessionId,
            videoId,
            idempotencyKey: payload.beginIdempotencyKey,
          });
          return true;
        } catch {
          // The video is already safe in Duna Cloud. Keep this tiny queue item
          // so the court-session link retries without uploading the original a
          // second time.
          return false;
        }
      };

      if (draft.completedVideoId) {
        return (await attachVisionSession(draft.completedVideoId))
          ? "complete"
          : "vision-link-pending";
      }

      const resumableVideoId =
        payload.upload?.videoId ?? reconciledLegacyVideo?.videoId;
      const session = resumableVideoId
        ? await client.player.resumeVideoUpload.query({
            videoId: resumableVideoId,
          })
        : await client.player.beginVideoUpload.mutate({
            title: payload.form.title,
            category: payload.form.category,
            ...associationInput(payload.form.association),
            ...(payload.form.category === "match" && !payload.form.association
              ? { tags: filmTagsInput(payload.form.filmTags) }
              : {}),
            venue: payload.form.venue,
            recordingVisibility: payload.form.recordingVisibility,
            publishedToProfile: payload.form.publishedToProfile,
            hasAudio: payload.form.hasAudio,
            visionLearningConsent: payload.form.contributeCalibration,
            originalFileName: draft.fileName,
            mimeType: draft.mimeType,
            bytes: draft.bytes,
            durationSeconds: draft.durationSeconds,
            courtCalibration: payload.calibration,
            videoId: payload.reservedVideoId,
            idempotencyKey: payload.beginIdempotencyKey,
          });
      if (!payload.upload) {
        payload = {
          ...payload,
          upload: { videoId: session.videoId, uploadId: session.uploadId },
        };
        await updateOfflineVideoDraft({ ...draft, payload: { ...payload } });
      }
      // Background URLSession may have finished while React Native was not
      // running. Its persisted ETags are submitted only as reconciliation
      // hints; the API verifies each one with R2 ListParts.
      const completedParts = await getCompletedFileBackedParts(
        session.uploadId,
      );
      for (const part of completedParts) {
        await client.player.recordVideoUploadPart.mutate({
          videoId: session.videoId,
          partNumber: part.partNumber,
          etag: part.etag,
          sizeBytes: part.sizeBytes,
        });
      }
      const authoritative = await client.player.resumeVideoUpload.query({
        videoId: session.videoId,
      });
      const uploadedPartNumbers = new Set(authoritative.uploadedParts);
      const missingPartNumbers = Array.from(
        { length: session.totalParts },
        (_, index) => index + 1,
      ).filter((partNumber) => !uploadedPartNumbers.has(partNumber));
      onProgress?.(uploadedPartNumbers.size / session.totalParts);
      if (missingPartNumbers.length > 0) {
        // Presign first, then enqueue all missing parts in one native call.
        // Returning now is intentional: iOS owns the persisted URLSession
        // tasks after React Native is suspended, and foreground reconciliation
        // below will record ETags and complete only after R2 confirms them.
        const queuedParts: Array<{
          partNumber: number;
          uploadUrl: string;
          offset: number;
          length: number;
          contentType: string;
        }> = [];
        // Sign serially so a multi-gigabyte recording cannot create a burst of
        // dozens of simultaneous API mutations before iOS owns the transfer.
        for (const partNumber of missingPartNumbers) {
          const offset = (partNumber - 1) * session.partSizeBytes;
          const signed = await client.player.videoUploadPartUrl.mutate({
            videoId: session.videoId,
            partNumber,
          });
          queuedParts.push({
            partNumber,
            uploadUrl: signed.url,
            offset,
            length: Math.min(session.partSizeBytes, draft.bytes - offset),
            contentType: draft.mimeType,
          });
        }
        if (Platform.OS === "ios" && isBackgroundUploadAvailable()) {
          await enqueueFileBackedParts({
            uploadId: session.uploadId,
            fileUri: draft.fileUri,
            allowCellular,
            parts: queuedParts,
          });
          return "upload-queued";
        }
        // Android and web keep their original foreground behavior. This path
        // uses a file slice directly and makes no background-durability claim.
        for (const part of queuedParts) {
          const etag = await uploadOfflineVideoRange({
            fileUri: draft.fileUri,
            uploadUrl: part.uploadUrl,
            offset: part.offset,
            length: part.length,
            contentType: part.contentType,
          });
          await client.player.recordVideoUploadPart.mutate({
            videoId: session.videoId,
            partNumber: part.partNumber,
            etag,
            sizeBytes: part.length,
          });
          onProgress?.(part.partNumber / session.totalParts);
        }
      }
      await client.player.completeVideoUpload.mutate({
        videoId: session.videoId,
        idempotencyKey: payload.completeIdempotencyKey,
      });
      // R2 completion is authoritative. Only now may native local state be
      // discarded; a transient completion failure keeps every staged retry.
      await cancelFileBackedUpload(session.uploadId).catch(() => undefined);
      const completedDraft = {
        ...draft,
        completedVideoId: session.videoId,
        payload: { ...payload },
      };
      // Persist the completed object before attaching metadata. If Wi-Fi
      // drops on the next request, the retry only links Vision evidence; it
      // never creates a duplicate full-video upload.
      await updateOfflineVideoDraft(completedDraft);
      return (await attachVisionSession(session.videoId))
        ? "complete"
        : "vision-link-pending";
    },
    [client, ensureImportedVisionSession],
  );

  const cancelOfflineVideoDraft = useCallback(
    async (draft: OfflineVideoDraft) => {
      const rawPayload = offlineUploadPayload(draft.payload);
      let payload = rawPayload;
      if (rawPayload && !rawPayload.cancelIdempotencyKey) {
        payload = {
          ...rawPayload,
          beginIdempotencyKey:
            rawPayload.beginIdempotencyKey ?? idempotencyKey(),
          completeIdempotencyKey:
            rawPayload.completeIdempotencyKey ?? idempotencyKey(),
          cancelIdempotencyKey: idempotencyKey(),
        };
        await updateOfflineVideoDraft({ ...draft, payload: { ...payload } });
      }
      if (payload?.upload) {
        if (!client) {
          throw new Error("Reconnect Duna before cancelling an active upload.");
        }
        await client.player.abortVideoUpload.mutate({
          videoId: payload.upload.videoId,
          idempotencyKey: payload.cancelIdempotencyKey,
        });
        await cancelFileBackedUpload(payload.upload.uploadId).catch(
          () => undefined,
        );
      }
      await removeOfflineVideoDraft(draft.id);
      setOfflineDrafts((current) =>
        current.filter((item) => item.id !== draft.id),
      );
      setOfflineNotice("Saved video upload cancelled and local copy removed.");
    },
    [client],
  );

  const flushOfflineUploads = useCallback(async () => {
    if (!client || flushingOfflineUploads.current) return;
    flushingOfflineUploads.current = true;
    try {
      const { preferences, drafts } = await refreshOfflineDrafts();
      const connection = await canUseVideoTransport("upload", preferences);
      if (drafts.length === 0) return;
      if (!connection.allowed) {
        const draft = drafts[0]!;
        reportTransfer({
          id: draft.id,
          stage: "waiting",
          title: "Video safely saved",
          detail:
            connection.reason ??
            "Duna will begin the upload on your next allowed connection.",
        });
        void updateUploadLiveActivity(draft, "waiting");
        return;
      }
      for (const draft of drafts) {
        try {
          reportTransfer({
            id: draft.id,
            stage: "uploading",
            title: "Uploading to Duna Cloud",
            detail: "You can keep using Duna while this video uploads.",
            progress: 0,
          });
          void updateUploadLiveActivity(draft, "uploading", 0);
          const result = await transferOfflineDraft(
            draft,
            (progress) => {
              reportTransfer({
                id: draft.id,
                stage: "uploading",
                title: "Uploading to Duna Cloud",
                detail: `${Math.round(progress * 100)}% · You can keep using Duna.`,
                progress,
              });
              void updateUploadLiveActivity(draft, "uploading", progress);
            },
            preferences.allowCellularUploads,
          );
          if (result === "upload-queued") {
            setOfflineNotice(
              "All video parts are safely queued with iOS. Duna will reconcile them when the app returns to the foreground.",
            );
            reportTransfer({
              id: draft.id,
              stage: "uploading",
              title: "Upload running in the background",
              detail:
                "Every remaining video part is scheduled. Keep the original safe until Duna confirms completion.",
            });
            break;
          }
          if (result === "vision-link-pending") {
            setOfflineNotice(
              "Your video reached Duna Cloud. Its court evidence will link as soon as the connection is stable.",
            );
            reportTransfer({
              id: draft.id,
              stage: "processing",
              title: "Video uploaded",
              detail:
                "Duna Vision will connect its court setup when the connection is stable.",
              progress: 1,
            });
            void updateUploadLiveActivity(draft, "complete", 1);
            break;
          }
          await removeOfflineVideoDraft(draft.id);
          setOfflineDrafts((current) =>
            current.filter((item) => item.id !== draft.id),
          );
          setOfflineNotice(
            "A saved video reached Duna Cloud and is processing.",
          );
          reportTransfer({
            id: draft.id,
            stage: "processing",
            title: "Upload complete",
            detail:
              "Duna Vision is processing your video. We’ll let you know when it is ready.",
            progress: 1,
          });
          void updateUploadLiveActivity(draft, "complete", 1);
          await load();
        } catch (reason) {
          if (isUploadRefusal(reason)) {
            // The server said no; another connection will not change that.
            // Say why, keep the local original, and let the next saved video
            // go rather than holding the whole queue behind this one.
            reportTransfer({
              id: draft.id,
              stage: "waiting",
              title: "Upload needs attention",
              detail: `${displayError(reason)} The video is still safe on this iPhone.`,
            });
            continue;
          }
          // Keep the protected local original and retry after the next network
          // change rather than surfacing a disruptive failure during capture.
          reportTransfer({
            id: draft.id,
            stage: "waiting",
            title: "Upload paused safely",
            detail: `${displayError(reason)} Duna will retry automatically.`,
          });
          break;
        }
      }
    } finally {
      flushingOfflineUploads.current = false;
    }
  }, [
    client,
    load,
    refreshOfflineDrafts,
    reportTransfer,
    transferOfflineDraft,
    updateUploadLiveActivity,
  ]);

  useEffect(() => {
    void flushOfflineUploads();
    const network = subscribeToVideoNetwork(() => {
      void flushOfflineUploads();
    });
    const appState = AppState.addEventListener("change", (state) => {
      if (state === "active") void flushOfflineUploads();
    });
    return () => {
      network.remove();
      appState.remove();
    };
  }, [flushOfflineUploads]);

  const upload = async () => {
    if (!preparedVideo) return;
    setError(undefined);
    try {
      // Copy first. A recorded video can be a temporary OS file; this ensures
      // it survives a flight, tunnel, or an interrupted upload.
      const draft = await queuePreparedVideo({
        video: preparedVideo,
        nextForm: form,
        calibration: preparedCalibration,
        sessionId: visionSessionId,
        importedVision: importedVisionPayload(importedVision),
        // A recording made as a camera on this match goes into the video
        // the server reserved for it. An imported file never does.
        reservedVideoId:
          "recordingId" in preparedVideo
            ? cameraSession?.take(
                form.association?.type === "match"
                  ? form.association.id
                  : undefined,
              )
            : undefined,
      });
      setCameraNotice(undefined);
      setOfflineNotice(
        Platform.OS === "ios"
          ? "Your video is safe on this iPhone. Duna will upload it in the background on your next allowed connection."
          : "Your video is saved on this device. Keep Duna open while its foreground upload runs; it will pause safely if you leave the app.",
      );
      reportTransfer({
        id: draft.id,
        stage: "waiting",
        title: "Video queued safely",
        detail:
          "Duna will upload while you keep playing, planning, and browsing.",
      });
      void updateUploadLiveActivity(draft, "waiting");
      setDetailsMode(undefined);
      setPreparedVideo(undefined);
      setVisionSessionId(undefined);
      setPreparedCalibration(undefined);
      setImportedVision(undefined);
      rememberCaptureDefaults(form);
      setForm(captureFormFromDefaults(savedCaptureDefaults));
      void flushOfflineUploads();
    } catch (reason) {
      setError(displayError(reason));
    }
  };

  const isIos = Platform.OS === "ios";
  const entitlement = studio?.entitlement ?? runtime.settings?.dunaPlus;
  const plan = MEMBERSHIP_PLANS[entitlement?.plan ?? "free"];
  const canBroadcast = Boolean(
    studio?.canBroadcast ??
    (entitlement?.active && plan.monthlyLiveSeconds > 0),
  );
  const liveUsed = studio?.usage.live.usedSeconds ?? 0;
  const liveLimit = studio?.usage.live.limitSeconds ?? plan.monthlyLiveSeconds;
  const uploadUsed = studio?.usage.uploads.usedSeconds ?? 0;
  const uploadLimit =
    studio?.usage.uploads.limitSeconds ?? plan.monthlyUploadSeconds;
  const livePercent = Math.min(1, liveUsed / Math.max(1, liveLimit));
  const uploadPercent = Math.min(1, uploadUsed / Math.max(1, uploadLimit));
  const videoSurfaceVisible = Boolean(
    detailsMode || captureMode || quickMatchOpen,
  );
  const closeVideoSurface = () => {
    if (captureMode) {
      if (captureActive) {
        Alert.alert(
          captureMode === "live"
            ? "End the live stream first"
            : "Stop recording first",
          "Duna is keeping the camera session open so the video can finish safely.",
        );
        return;
      }
      releaseCamera();
      setCaptureMode(undefined);
      return;
    }
    if (identifyingImportedPlayers) {
      setIdentifyingImportedPlayers(false);
      return;
    }
    if (editingImportedCourt) {
      setEditingImportedCourt(false);
      return;
    }
    if (quickMatchOpen) {
      setQuickMatchOpen(false);
      return;
    }
    setDetailsMode(undefined);
  };

  const openQuickMatch = () => {
    if (client && runtime.dashboard?.player) {
      setQuickMatchOpen(true);
      return;
    }
    setDetailsMode(undefined);
    setTimeout(() => onCreateMatch?.(), 280);
  };

  const { colors, tokens } = useTheme();
  const haptics = useHaptics();
  const insets = useSafeAreaInsets();

  if (!active) return null;

  const pad = tokens.space["4"];
  const onSurface = { color: colors["on-sf"] };
  const onSurfaceMuted = { color: colors["on-sf-muted"] };
  const recordDisabled = !isIos || !client;
  const liveDisabled = !isIos || !client || !canBroadcast;
  const liveReason = !isIos
    ? "Live starts on iPhone first."
    : canBroadcast
      ? "Stream to people who are not at the court."
      : "Live needs Premium+. Recording is included.";
  const liveCount = studio?.liveNow.length ?? 0;
  const videoCount = studio?.videos.length ?? 0;

  return (
    <>
      <View
        style={[filmStyles.root, { backgroundColor: colors["ground-site"] }]}
        testID="film-screen"
      >
        <ScrollView
          contentContainerStyle={{
            gap: tokens.space["6"],
            paddingBottom: insets.bottom + 112,
          }}
          showsVerticalScrollIndicator={false}
          style={filmStyles.root}
        >
          <Surface
            radius="none"
            style={{
              gap: tokens.space["5"],
              paddingBottom: tokens.space["6"],
              paddingLeft: insets.left + pad,
              paddingRight: insets.right + pad,
              paddingTop: tokens.space["6"],
            }}
            testID="film-hero"
            variant="night-court"
          >
            <Rise>
              <View style={{ gap: tokens.space["2"] }}>
                <Title style={onSurface}>Record your game</Title>
                <TideText style={onSurfaceMuted} variant="phone-body">
                  Film on this iPhone while your Watch keeps the score and marks
                  moments. Duna uploads when your connection allows.
                </TideText>
              </View>
            </Rise>
            {entitlement?.kind === "complimentary" && (
              <StatusChip size="sm">Complimentary Premium+</StatusChip>
            )}
            {!isIos && (
              <TideText style={onSurfaceMuted} variant="phone-meta">
                Recording starts on iPhone first. Upload a video from this
                device and keep Duna open while it uploads.
              </TideText>
            )}
            <Rise delay={90}>
              <Pressable
                accessibilityHint="Opens the recording setup"
                accessibilityLabel="Record a game"
                accessibilityRole="button"
                accessibilityState={{ disabled: recordDisabled }}
                disabled={recordDisabled}
                onPress={() => {
                  haptics.confirmed(0);
                  recordNew();
                }}
                style={({ pressed }) => [
                  filmStyles.record,
                  {
                    backgroundColor: tokens.brand.salt,
                    borderRadius: tokens.radius.card,
                    gap: tokens.space["4"],
                    padding: tokens.space["4"],
                  },
                  recordDisabled && filmStyles.disabled,
                  pressed && filmStyles.pressed,
                ]}
                testID="film-record"
              >
                <View
                  style={[
                    filmStyles.recordMark,
                    { borderColor: tokens.brand["night-court"] },
                  ]}
                >
                  <View
                    style={[
                      filmStyles.recordCore,
                      { backgroundColor: tokens.brand["night-court"] },
                    ]}
                  />
                </View>
                <View style={filmStyles.flex}>
                  <TideText
                    style={{ color: tokens.brand["night-court"] }}
                    variant="phone-heading"
                  >
                    Record
                  </TideText>
                  <TideText
                    style={{ color: tokens.brand["night-court"] }}
                    variant="phone-meta"
                  >
                    Full quality, private until you share it
                  </TideText>
                </View>
                <Icon
                  color={tokens.brand["night-court"]}
                  name="chevron-right"
                  size="control"
                />
              </Pressable>
            </Rise>
            <Rise delay={180}>
              <View style={{ gap: tokens.space["2"] }}>
                <Pressable
                  accessibilityHint="Choose a video from your library"
                  accessibilityLabel="Upload a video"
                  accessibilityRole="button"
                  accessibilityState={{ disabled: !client }}
                  disabled={!client}
                  onPress={() => {
                    haptics.confirmed(0);
                    void chooseLibrary();
                  }}
                  style={({ pressed }) => [
                    !client && filmStyles.disabled,
                    pressed && filmStyles.pressed,
                  ]}
                  testID="film-upload"
                >
                  <Glass variant="compact">
                    <View style={[filmStyles.row, { gap: tokens.space["3"] }]}>
                      <Icon
                        color={colors["on-sf"]}
                        name="upload"
                        size="control"
                      />
                      <View style={filmStyles.flex}>
                        <TideText
                          style={onSurface}
                          variant="phone-body"
                          weight={600}
                        >
                          Upload a video
                        </TideText>
                        <TideText style={onSurfaceMuted} variant="phone-meta">
                          From your library
                        </TideText>
                      </View>
                      <Icon
                        color={colors["on-sf-muted"]}
                        name="chevron-right"
                        size="inline"
                      />
                    </View>
                  </Glass>
                </Pressable>
                <Pressable
                  accessibilityHint={
                    liveDisabled ? liveReason : "Opens the live stream setup"
                  }
                  accessibilityLabel="Go live"
                  accessibilityRole="button"
                  accessibilityState={{ disabled: liveDisabled }}
                  disabled={liveDisabled}
                  onPress={() => {
                    haptics.confirmed(0);
                    void openLive();
                  }}
                  style={({ pressed }) => [
                    filmStyles.row,
                    filmStyles.quietAction,
                    { gap: tokens.space["3"] },
                    pressed && filmStyles.pressed,
                  ]}
                  testID="film-go-live"
                >
                  <Icon
                    color={
                      liveDisabled ? colors["on-sf-muted"] : colors["on-sf"]
                    }
                    name="signal-angle"
                    size="control"
                  />
                  <View style={filmStyles.flex}>
                    <TideText
                      style={liveDisabled ? onSurfaceMuted : onSurface}
                      variant="phone-body"
                      weight={600}
                    >
                      Go live
                    </TideText>
                    <TideText style={onSurfaceMuted} variant="phone-meta">
                      {liveReason}
                    </TideText>
                  </View>
                  {!liveDisabled && (
                    <Icon
                      color={colors["on-sf-muted"]}
                      name="chevron-right"
                      size="inline"
                    />
                  )}
                </Pressable>
              </View>
            </Rise>
          </Surface>

          <View
            style={{
              gap: tokens.space["6"],
              paddingLeft: insets.left + pad,
              paddingRight: insets.right + pad,
            }}
          >
            {preparedVideo && !detailsMode && (
              <Rise>
                <View
                  style={[
                    filmStyles.card,
                    {
                      backgroundColor: colors.surface,
                      borderColor: colors.line,
                      borderRadius: tokens.radius.card,
                      gap: tokens.space["3"],
                      padding: tokens.space["4"],
                    },
                  ]}
                  testID="film-ready"
                >
                  <View style={[filmStyles.rowTop, { gap: tokens.space["3"] }]}>
                    <View
                      style={[
                        filmStyles.badgeIcon,
                        { backgroundColor: colors["positive-wash"] },
                      ]}
                    >
                      <Icon name="check" size="control" tone="positive" />
                    </View>
                    <View style={[filmStyles.flex, { gap: tokens.space["1"] }]}>
                      <TideText variant="phone-body" weight={600}>
                        {leftOnDevice
                          ? leftOnDevice.recovered
                            ? "Recording recovered"
                            : "Recording waiting to upload"
                          : "Video ready to review"}
                      </TideText>
                      <TideText tone="text-2" variant="phone-meta">
                        {leftOnDevice
                          ? leftOnDevice.recovered
                            ? `Duna closed while you were recording. ${formatClock(leftOnDevice.durationSeconds)} of video was saved on this iPhone. Add its details to upload it.`
                            : `${formatClock(leftOnDevice.durationSeconds)} of video is on this iPhone and has not been uploaded. Add its details to upload it.`
                          : `Add optional court and player hints, then ${
                              isIos
                                ? "Duna uploads in the background."
                                : "keep Duna open while it uploads."
                            }`}
                      </TideText>
                    </View>
                  </View>
                  <View style={[filmStyles.row, { gap: tokens.space["2"] }]}>
                    <Pressable
                      accessibilityLabel={
                        leftOnDevice
                          ? "Upload this recording"
                          : "Review this video"
                      }
                      accessibilityRole="button"
                      onPress={() => {
                        haptics.confirmed(0);
                        setDetailsMode("upload");
                      }}
                      style={({ pressed }) => [
                        filmStyles.button,
                        filmStyles.flex,
                        {
                          backgroundColor: colors.action,
                          borderRadius: tokens.radius.pill,
                        },
                        pressed && filmStyles.pressed,
                      ]}
                    >
                      <TideText
                        style={{ color: colors["on-action"] }}
                        variant="phone-body"
                        weight={600}
                      >
                        {leftOnDevice ? "Upload" : "Review"}
                      </TideText>
                    </Pressable>
                    {leftOnDevice && (
                      <Pressable
                        accessibilityLabel="Delete this recording"
                        accessibilityRole="button"
                        onPress={() => {
                          haptics.selection();
                          discardLeftRecording();
                        }}
                        style={({ pressed }) => [
                          filmStyles.button,
                          {
                            borderColor: colors.line,
                            borderRadius: tokens.radius.pill,
                            borderWidth: StyleSheet.hairlineWidth,
                            paddingHorizontal: tokens.space["5"],
                          },
                          pressed && filmStyles.pressed,
                        ]}
                      >
                        <TideText
                          tone="danger"
                          variant="phone-body"
                          weight={600}
                        >
                          Delete
                        </TideText>
                      </Pressable>
                    )}
                  </View>
                </View>
              </Rise>
            )}

            {(offlineDrafts.length > 0 || offlineNotice) && (
              <Rise>
                <View
                  style={[
                    filmStyles.card,
                    {
                      backgroundColor: colors.surface,
                      borderColor: colors.line,
                      borderRadius: tokens.radius.card,
                      gap: tokens.space["3"],
                      padding: tokens.space["4"],
                    },
                  ]}
                  testID="film-upload-queue"
                >
                  <View style={[filmStyles.rowTop, { gap: tokens.space["3"] }]}>
                    <View
                      style={[
                        filmStyles.badgeIcon,
                        { backgroundColor: colors["surface-sunken"] },
                      ]}
                    >
                      <Icon name="clock" size="control" />
                    </View>
                    <View style={[filmStyles.flex, { gap: tokens.space["1"] }]}>
                      <TideText variant="phone-body" weight={600}>
                        {offlineDrafts.length > 0
                          ? `${offlineDrafts.length} video${offlineDrafts.length === 1 ? "" : "s"} safely on this device`
                          : "Uploads"}
                      </TideText>
                      <TideText tone="text-2" variant="phone-meta">
                        {offlineNotice ??
                          (networkPreferences.allowCellularUploads
                            ? isIos
                              ? "Duna will use Wi‑Fi or cellular data to finish the upload."
                              : "Keep Duna open to use Wi‑Fi or cellular data for this upload."
                            : isIos
                              ? "Duna will start uploading automatically on Wi‑Fi."
                              : "Keep Duna open and connect to Wi‑Fi to continue this upload.")}
                      </TideText>
                    </View>
                  </View>
                  {offlineDrafts.length > 0 && (
                    <View style={[filmStyles.row, { gap: tokens.space["2"] }]}>
                      <Pressable
                        accessibilityLabel="Retry saved video uploads"
                        accessibilityRole="button"
                        onPress={() => {
                          haptics.confirmed(0);
                          void flushOfflineUploads();
                        }}
                        style={({ pressed }) => [
                          filmStyles.button,
                          filmStyles.flex,
                          {
                            backgroundColor: colors["surface-sunken"],
                            borderRadius: tokens.radius.pill,
                          },
                          pressed && filmStyles.pressed,
                        ]}
                      >
                        <Icon name="undo" size="inline" />
                        <TideText variant="phone-body" weight={600}>
                          Sync now
                        </TideText>
                      </Pressable>
                      <Pressable
                        accessibilityLabel="Cancel saved video upload"
                        accessibilityRole="button"
                        onPress={() => {
                          haptics.selection();
                          void cancelOfflineVideoDraft(offlineDrafts[0]!).catch(
                            (reason) => setError(displayError(reason)),
                          );
                        }}
                        style={({ pressed }) => [
                          filmStyles.button,
                          { paddingHorizontal: tokens.space["5"] },
                          pressed && filmStyles.pressed,
                        ]}
                      >
                        <TideText
                          tone="text-2"
                          variant="phone-body"
                          weight={600}
                        >
                          Cancel
                        </TideText>
                      </Pressable>
                    </View>
                  )}
                </View>
              </Rise>
            )}

            {!!error && (
              <ErrorState
                compact
                onRetry={client ? () => void load() : undefined}
                style={[
                  filmStyles.card,
                  {
                    backgroundColor: colors.surface,
                    borderColor: colors.line,
                    borderRadius: tokens.radius.card,
                  },
                ]}
                text={error}
                title="Film could not load"
              />
            )}
            <LoadingState
              label="Loading your film"
              loading={loading}
              skeleton="card"
              count={2}
            />

            <Rise delay={120}>
              <View
                style={[
                  filmStyles.card,
                  {
                    backgroundColor: colors.surface,
                    borderColor: colors.line,
                    borderRadius: tokens.radius.card,
                    gap: tokens.space["4"],
                    padding: tokens.space["4"],
                  },
                ]}
                testID="film-allowance"
              >
                <View
                  style={[filmStyles.rowBetween, { gap: tokens.space["3"] }]}
                >
                  <TideText accessibilityRole="header" variant="phone-heading">
                    This month
                  </TideText>
                  <TideText
                    numberOfLines={1}
                    tone="text-2"
                    variant="phone-meta"
                  >
                    {studio?.quotaScope.label ??
                      entitlement?.label ??
                      "Duna Player"}
                  </TideText>
                </View>
                {[
                  {
                    label: "Recorded and uploaded",
                    used: uploadUsed,
                    limit: uploadLimit,
                    percent: uploadPercent,
                    fill: colors.action,
                  },
                  {
                    label: "Live",
                    used: liveUsed,
                    limit: liveLimit,
                    percent: livePercent,
                    fill: colors.sun,
                  },
                ].map((usage) => (
                  <View
                    accessibilityLabel={`${usage.label}: ${formatDuration(usage.used)} of ${formatDuration(usage.limit)} used`}
                    accessible
                    key={usage.label}
                    style={{ gap: tokens.space["2"] }}
                  >
                    <View
                      style={[
                        filmStyles.rowBetween,
                        { gap: tokens.space["3"] },
                      ]}
                    >
                      <TideText variant="phone-meta" weight={600}>
                        {usage.label}
                      </TideText>
                      <TideText tabular tone="text-2" variant="phone-meta">
                        {`${formatDuration(usage.used)} of ${formatDuration(usage.limit)}`}
                      </TideText>
                    </View>
                    <View
                      style={[
                        filmStyles.track,
                        { backgroundColor: colors["surface-sunken"] },
                      ]}
                    >
                      <View
                        style={[
                          filmStyles.track,
                          {
                            backgroundColor: usage.fill,
                            width: `${usage.percent * 100}%`,
                          },
                        ]}
                      />
                    </View>
                  </View>
                ))}
                <TideText tone="text-2" variant="phone-meta">
                  Allowances reset each month. Videos you already have stay in
                  your library.
                </TideText>
              </View>
            </Rise>

            <Rise delay={200}>
              <View style={{ gap: tokens.space["3"] }} testID="film-archive">
                <View
                  style={[filmStyles.rowBetween, { gap: tokens.space["3"] }]}
                >
                  <TideText accessibilityRole="header" variant="phone-heading">
                    Your videos
                  </TideText>
                  {videoCount > 0 && (
                    <TideText tabular tone="text-2" variant="phone-meta">
                      {String(videoCount)}
                    </TideText>
                  )}
                </View>
                {studio?.videos.map((video) => (
                  <VideoCard
                    key={video.id}
                    metric={metricByVideo.get(video.id)}
                    onPress={() => setSelectedVideo(video)}
                    video={video}
                  />
                ))}
                {!loading && videoCount === 0 && (
                  <EmptyState
                    compact
                    style={[
                      filmStyles.card,
                      {
                        backgroundColor: colors.surface,
                        borderColor: colors.line,
                        borderRadius: tokens.radius.card,
                      },
                    ]}
                    text="Practice recordings start private. You choose later which ones go on your profile."
                    title="No videos yet"
                  />
                )}
              </View>
            </Rise>

            <Rise delay={260}>
              <View style={{ gap: tokens.space["3"] }} testID="film-live-now">
                <View
                  style={[filmStyles.rowBetween, { gap: tokens.space["3"] }]}
                >
                  <TideText accessibilityRole="header" variant="phone-heading">
                    Live around Duna
                  </TideText>
                  {liveCount > 0 && (
                    <StatusChip size="sm" tone="live">
                      {`${liveCount} live`}
                    </StatusChip>
                  )}
                </View>
                {studio?.liveNow.map((video) => (
                  <VideoCard
                    key={video.id}
                    onPress={() => setSelectedVideo(video)}
                    video={video}
                  />
                ))}
                {!loading && liveCount === 0 && (
                  <TideText tone="text-2" variant="phone-meta">
                    No public streams right now. Public event and match streams
                    appear here; link-only streams stay private.
                  </TideText>
                )}
              </View>
            </Rise>

            <View style={[filmStyles.rowTop, { gap: tokens.space["2"] }]}>
              <Icon name="info" size="inline" tone="text-3" />
              <TideText
                style={filmStyles.flex}
                tone="text-2"
                variant="phone-meta"
              >
                Ground position and the analysis quality grade are reliable.
                Height and jump values from one camera are estimates, shown with
                their confidence.
              </TideText>
            </View>
          </View>
        </ScrollView>
      </View>

      <Modal
        animationType={captureMode ? "fade" : "slide"}
        onRequestClose={closeVideoSurface}
        visible={videoSurfaceVisible}
      >
        {captureMode && client && (
          <CaptureExperience
            client={client}
            form={form}
            key={`${captureMode}:${form.orientation}`}
            mode={captureMode}
            networkPreferences={networkPreferences}
            onActiveChange={setCaptureActive}
            onClose={() => {
              if (captureActive) return;
              releaseCamera();
              setCaptureMode(undefined);
              // Closed without a recording: this phone is no longer a camera
              // on the match.
              cameraSession?.leave();
              setCameraNotice(undefined);
            }}
            onRecordingStarted={() => {
              // Filming an event's match puts this phone on the match as a
              // camera. Asked after the recording has started, never before.
              if (
                form.association?.type === "match" &&
                form.association.eventSlug
              ) {
                void cameraSession?.join({
                  matchId: form.association.id,
                  title: form.title.trim() || form.association.title,
                });
              }
            }}
            onFallbackToRecord={() => {
              releaseCamera();
              setCaptureMode("record");
            }}
            onFinished={load}
            onRecorded={(video, calibration, nextVisionSessionId) => {
              releaseCamera();
              setPreparedVideo(video);
              setPreparedCalibration(calibration);
              setVisionSessionId(nextVisionSessionId);
              setCaptureMode(undefined);
              setDetailsMode("upload");
            }}
            onRestartOrientation={(orientation) => {
              if (captureActive) return;
              setForm((current) => ({ ...current, orientation }));
            }}
            preferSrt={studio?.broadcast.activeClientIngest === "srt"}
          />
        )}
        {!captureMode &&
          quickMatchOpen &&
          client &&
          runtime.dashboard?.player && (
            <QuickRecordingMatchSetup
              client={client}
              host={runtime.dashboard.player}
              onCancel={() => setQuickMatchOpen(false)}
              onCreated={(association) => {
                setForm((current) => ({
                  ...current,
                  category: "match",
                  association,
                  title: association.title,
                  venue: association.venue ?? current.venue,
                  courtWidthMeters:
                    association.captureDefaults?.courtWidthMeters ??
                    current.courtWidthMeters,
                  courtLengthMeters:
                    association.captureDefaults?.courtLengthMeters ??
                    current.courtLengthMeters,
                  netHeightMeters:
                    association.captureDefaults?.netHeightMeters ??
                    current.netHeightMeters,
                  orientation:
                    association.captureDefaults?.orientation ??
                    current.orientation,
                }));
                setQuickMatchOpen(false);
                void load();
              }}
              venue={form.venue}
            />
          )}
        {!captureMode &&
          !quickMatchOpen &&
          identifyingImportedPlayers &&
          detailsMode && (
            <PlayerPickerModal
              embedded
              maxSelected={8}
              onChange={(players) =>
                setImportedVision((current) =>
                  current ? { ...current, players } : current,
                )
              }
              onClose={() => setIdentifyingImportedPlayers(false)}
              palette={importedPlayerPalette}
              selected={importedVision?.players ?? []}
              title="Who appears in this video?"
              visible
            />
          )}
        {!captureMode &&
          !quickMatchOpen &&
          editingImportedCourt &&
          importedVision &&
          importedCourtDraft && (
            <View style={styles.importedCalibrationScene}>
              {frameForId(importedVision, importedVision.courtFrameId) && (
                <Image
                  source={{
                    uri:
                      "data:image/jpeg;base64," +
                      frameForId(importedVision, importedVision.courtFrameId)!
                        .jpegBase64,
                  }}
                  style={styles.importedCalibrationImage}
                />
              )}
              <CourtCalibrationEditor
                automaticGeometry={geometryFromGuidance(undefined)}
                geometry={importedCourtDraft}
                onCancel={() => setEditingImportedCourt(false)}
                onChange={setImportedCourtDraft}
                onSave={() => {
                  setImportedVision((current) =>
                    current
                      ? { ...current, geometry: importedCourtDraft }
                      : current,
                  );
                  setEditingImportedCourt(false);
                }}
              />
            </View>
          )}
        {!captureMode &&
          !quickMatchOpen &&
          !identifyingImportedPlayers &&
          !editingImportedCourt &&
          detailsMode && (
            <VideoDetailsForm
              broadcast={studio?.broadcast}
              client={client}
              form={form}
              importedVision={importedVision}
              importedVisionLoading={samplingImportedFrames}
              mode={detailsMode}
              notice={cameraNotice}
              onCreateMatch={openQuickMatch}
              onCancel={() => {
                setDetailsMode(undefined);
                // Backing out of the record setup before filming.
                if (detailsMode === "record") {
                  cameraSession?.leave();
                  setCameraNotice(undefined);
                }
              }}
              onChange={setForm}
              onContinue={() => {
                rememberCaptureDefaults(form);
                if (detailsMode === "live") {
                  setDetailsMode(undefined);
                  setCaptureMode("live");
                } else if (detailsMode === "record") {
                  setDetailsMode(undefined);
                  setCaptureMode("record");
                } else {
                  void upload();
                }
              }}
              onEditImportedCourt={() => {
                if (!importedVision) return;
                setImportedCourtDraft(
                  importedVision.geometry ?? geometryFromGuidance(undefined),
                );
                setEditingImportedCourt(true);
              }}
              onIdentifyImportedPlayers={() =>
                setIdentifyingImportedPlayers(true)
              }
              onImportedVisionChange={setImportedVision}
              onYoutubeConnectionsChanged={load}
              preparedVideo={preparedVideo}
              foregroundOnlyUpload={!isIos}
              theme={theme}
            />
          )}
      </Modal>

      {selectedVideo && client && (
        <VideoPlayerModal
          client={client}
          metric={metricByVideo.get(selectedVideo.id)}
          onClose={() => setSelectedVideo(undefined)}
          video={selectedVideo}
        />
      )}
    </>
  );
}

/**
 * The camera screen always sits on Night court, whatever the app theme, so
 * its chrome reads the dark palette directly. Panes are the system's solid
 * glass, made denser so text stays legible over bright sand.
 */
const night = nativeTokens.color.dark;
const brand = nativeTokens.brand;
const cameraGlass = withAlpha(night["glass-solid"], 0.84);

const captureStyles = StyleSheet.create({
  root: { backgroundColor: night["sf-night-court-base"], flex: 1 },
  flex: { flex: 1, minWidth: 0 },
  row: { alignItems: "center", flexDirection: "row", gap: 12 },
  rowTop: { alignItems: "flex-start", flexDirection: "row", gap: 12 },
  rowBetween: {
    alignItems: "center",
    flexDirection: "row",
    gap: 8,
    justifyContent: "space-between",
  },
  centerFill: {
    alignItems: "center",
    flex: 1,
    gap: 12,
    justifyContent: "center",
  },
  centerText: { maxWidth: 390, textAlign: "center" },
  disabled: { opacity: 0.45 },
  pressed: { opacity: 0.8 },
  wide: { alignSelf: "stretch" },
  pane: {
    backgroundColor: cameraGlass,
    borderColor: night["glass-edge"],
    borderRadius: nativeTokens.radius.card,
    borderWidth: 1,
    padding: 14,
  },
  glassPill: {
    alignItems: "center",
    backgroundColor: cameraGlass,
    borderColor: night["glass-edge"],
    borderRadius: 999,
    borderWidth: 1,
    flexDirection: "row",
    gap: 6,
    justifyContent: "center",
    minHeight: 44,
    paddingHorizontal: 14,
  },
  solidPill: {
    alignItems: "center",
    alignSelf: "flex-start",
    backgroundColor: brand.salt,
    borderRadius: 999,
    flexDirection: "row",
    gap: 6,
    justifyContent: "center",
    minHeight: 44,
    paddingHorizontal: 16,
  },
  roundButton: {
    alignItems: "center",
    backgroundColor: cameraGlass,
    borderColor: night["glass-edge"],
    borderRadius: 24,
    borderWidth: 1,
    height: 48,
    justifyContent: "center",
    width: 48,
  },
  chrome: {
    flex: 1,
    justifyContent: "space-between",
    paddingBottom: 20,
    paddingHorizontal: 16,
    zIndex: 5,
  },
  chromeLandscape: { paddingBottom: 12, paddingHorizontal: 20 },
  top: {
    alignItems: "center",
    flexDirection: "row",
    gap: 8,
    justifyContent: "space-between",
    paddingTop: 8,
  },
  topPill: { minHeight: 48 },
  status: { flexShrink: 1, gap: 8, minHeight: 48, paddingHorizontal: 16 },
  statusDot: { borderRadius: 5, height: 10, width: 10 },
  bottom: { alignItems: "center", gap: 12 },
  bottomLandscape: {
    alignItems: "flex-end",
    flexDirection: "row",
    gap: 16,
  },
  side: { flex: 1, gap: 8, minWidth: 0 },
  sideStart: { alignItems: "flex-start", maxWidth: 420 },
  sideEnd: { alignItems: "flex-end" },
  guidance: { alignSelf: "stretch", gap: 10 },
  score: { alignItems: "center", minWidth: 44 },
  signals: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  signal: {
    alignItems: "center",
    backgroundColor: night["glass-fill"],
    borderRadius: 999,
    flexDirection: "row",
    gap: 4,
    minHeight: 32,
    paddingHorizontal: 10,
  },
  moments: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
    justifyContent: "center",
  },
  momentButton: { minHeight: 52, paddingHorizontal: 16 },
  shutterColumn: { alignItems: "center", gap: 8 },
  shutter: {
    alignItems: "center",
    backgroundColor: night["photo-wash"],
    borderColor: brand.salt,
    borderRadius: 44,
    borderWidth: 4,
    height: 88,
    justifyContent: "center",
    width: 88,
  },
  shutterCore: {
    backgroundColor: brand.salt,
    borderRadius: 33,
    height: 66,
    width: 66,
  },
  shutterCoreStop: { borderRadius: 8, height: 32, width: 32 },
  shutterLabel: { minHeight: 32, paddingHorizontal: 12 },
  noticeHost: {
    alignItems: "center",
    left: 16,
    position: "absolute",
    right: 16,
    zIndex: 15,
  },
  notice: {
    alignItems: "center",
    flexDirection: "row",
    gap: 10,
    maxWidth: 540,
    minHeight: 48,
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  noticeText: { flexShrink: 1, textAlign: "center" },
  dimmed: {
    alignItems: "center",
    backgroundColor: night["sf-night-court-base"],
    bottom: 0,
    gap: 10,
    justifyContent: "center",
    left: 0,
    paddingHorizontal: 30,
    position: "absolute",
    right: 0,
    top: 0,
    zIndex: 4,
  },
  editorLayer: { zIndex: 20 },
  editor: {
    bottom: 0,
    left: 0,
    position: "absolute",
    right: 0,
    top: 0,
    zIndex: 20,
  },
  editorShade: {
    backgroundColor: night["photo-wash-soft"],
    bottom: 0,
    left: 0,
    position: "absolute",
    right: 0,
    top: 0,
  },
  editorUi: {
    flex: 1,
    justifyContent: "space-between",
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  editorBottom: { gap: 10 },
  presets: { gap: 8, paddingRight: 12 },
  anchor: {
    alignItems: "center",
    backgroundColor: night["photo-wash-soft"],
    borderRadius: 27,
    borderWidth: 2,
    height: 54,
    justifyContent: "center",
    position: "absolute",
    width: 54,
    zIndex: 24,
  },
  anchorOffscreen: { borderStyle: "dashed" },
  anchorCore: { borderRadius: 5, height: 10, width: 10 },
  anchorLabel: {
    backgroundColor: cameraGlass,
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 2,
    position: "absolute",
    top: 56,
  },
  netLabel: {
    alignItems: "center",
    backgroundColor: cameraGlass,
    borderColor: night["glass-edge"],
    borderRadius: 999,
    borderWidth: 1,
    minWidth: 50,
    paddingHorizontal: 8,
    paddingVertical: 4,
    position: "absolute",
  },
  remoteBackdrop: {
    alignItems: "center",
    backgroundColor: night.scrim,
    flex: 1,
    justifyContent: "center",
    padding: 20,
  },
  remoteCard: {
    alignItems: "center",
    backgroundColor: night["surface-raised"],
    borderColor: night["glass-edge"],
    borderRadius: nativeTokens.radius.panel,
    borderWidth: 1,
    gap: 16,
    maxWidth: 420,
    padding: 20,
    width: "100%",
  },
  qrFrame: {
    backgroundColor: "#ffffff",
    borderRadius: nativeTokens.radius.card,
    padding: 16,
  },
});

/** The Film screen's own layout (colours come from the theme at render). */
const filmStyles = StyleSheet.create({
  root: { flex: 1 },
  flex: { flex: 1, minWidth: 0 },
  row: { alignItems: "center", flexDirection: "row" },
  rowTop: { alignItems: "flex-start", flexDirection: "row" },
  rowBetween: {
    alignItems: "center",
    flexDirection: "row",
    justifyContent: "space-between",
  },
  disabled: { opacity: 0.45 },
  pressed: { opacity: 0.86, transform: [{ scale: 0.98 }] },
  record: { alignItems: "center", flexDirection: "row", minHeight: 76 },
  recordMark: {
    alignItems: "center",
    borderRadius: 22,
    borderWidth: 2,
    height: 44,
    justifyContent: "center",
    width: 44,
  },
  recordCore: { borderRadius: 13, height: 26, width: 26 },
  quietAction: { minHeight: 52, paddingHorizontal: 4 },
  card: { borderWidth: StyleSheet.hairlineWidth },
  badgeIcon: {
    alignItems: "center",
    borderRadius: 12,
    height: 40,
    justifyContent: "center",
    width: 40,
  },
  button: {
    alignItems: "center",
    flexDirection: "row",
    gap: 6,
    justifyContent: "center",
    minHeight: 48,
    paddingHorizontal: 16,
  },
  track: { borderRadius: 999, height: 8, overflow: "hidden" },
  videoCard: {
    borderWidth: StyleSheet.hairlineWidth,
    flexDirection: "row",
    gap: 12,
    minHeight: 96,
    overflow: "hidden",
    padding: 8,
  },
  videoThumb: {
    alignItems: "center",
    aspectRatio: 16 / 10,
    justifyContent: "center",
    overflow: "hidden",
    width: 128,
  },
  videoPlay: {
    alignItems: "center",
    borderRadius: 18,
    height: 36,
    justifyContent: "center",
    width: 36,
  },
  videoLive: { left: 6, position: "absolute", top: 6 },
  videoDuration: {
    borderRadius: 999,
    bottom: 6,
    paddingHorizontal: 6,
    paddingVertical: 2,
    position: "absolute",
    right: 6,
  },
  videoBody: { flex: 1, gap: 4, justifyContent: "center", minWidth: 0 },
});

const styles = StyleSheet.create({
  flex: { flex: 1 },
  eyebrow: {
    color: palette.aqua,
    fontSize: 12,
    fontWeight: "800",
    letterSpacing: 1.6,
  },
  disabled: { opacity: 0.42 },
  errorCard: {
    alignItems: "center",
    backgroundColor: "#fff1ef",
    borderColor: "#f2c3ba",
    borderRadius: 14,
    borderWidth: 1,
    flexDirection: "row",
    gap: 12,
    padding: 13,
  },
  errorText: { color: palette.danger, flex: 1, fontSize: 12, lineHeight: 17 },
  textAction: { color: palette.aqua, fontSize: 12, fontWeight: "800" },
  sectionTitle: {
    color: palette.ink,
    fontSize: 20,
    fontWeight: "800",
    letterSpacing: -0.45,
    marginTop: 3,
  },
  usagePlan: {
    backgroundColor: palette.aquaSoft,
    borderRadius: 14,
    color: palette.aqua,
    fontSize: 12,
    fontWeight: "800",
    overflow: "hidden",
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  usageLabels: {
    alignItems: "center",
    flexDirection: "row",
    justifyContent: "space-between",
  },
  usageTitle: { color: palette.ink, fontSize: 12, fontWeight: "700" },
  usageValue: { color: palette.muted, fontSize: 12 },
  progressTrack: {
    backgroundColor: "#eef0f3",
    borderRadius: 4,
    height: 7,
    overflow: "hidden",
  },
  progressFill: {
    backgroundColor: palette.aqua,
    borderRadius: 4,
    height: 7,
  },
  progressFillSand: {
    backgroundColor: palette.sand,
    borderRadius: 4,
    height: 7,
  },
  countBadge: {
    backgroundColor: palette.aquaSoft,
    borderRadius: 12,
    color: palette.aqua,
    fontSize: 12,
    fontWeight: "800",
    minWidth: 26,
    overflow: "hidden",
    paddingHorizontal: 8,
    paddingVertical: 5,
    textAlign: "center",
  },
  emptyCard: {
    backgroundColor: "#f2efe8",
    borderRadius: 16,
    gap: 5,
    padding: 16,
  },
  emptyTitle: { color: palette.ink, fontSize: 13, fontWeight: "800" },
  emptyBody: { color: palette.muted, fontSize: 12, lineHeight: 17 },
  modalSafe: { backgroundColor: palette.canvas, flex: 1 },
  quickMatchSafe: { backgroundColor: palette.canvas, flex: 1 },
  quickMatchHeader: {
    alignItems: "center",
    borderBottomColor: palette.line,
    borderBottomWidth: 1,
    flexDirection: "row",
    justifyContent: "space-between",
    minHeight: 62,
    paddingHorizontal: 18,
  },
  quickMatchContent: { gap: 20, padding: 20, paddingBottom: 120 },
  recorderRoleSection: { gap: 10 },
  recorderRoleRow: { flexDirection: "row", gap: 10 },
  recorderRoleChoice: {
    backgroundColor: palette.depth,
    borderColor: palette.line,
    borderRadius: 18,
    borderWidth: 1.5,
    flex: 1,
    gap: 4,
    minHeight: 116,
    padding: 14,
  },
  recorderRoleChoiceSelected: {
    backgroundColor: palette.aquaSoft,
    borderColor: palette.aqua,
  },
  recorderRoleRadio: {
    alignItems: "center",
    borderColor: palette.muted,
    borderRadius: 10,
    borderWidth: 1.5,
    height: 20,
    justifyContent: "center",
    marginBottom: 5,
    width: 20,
  },
  recorderRoleRadioSelected: { borderColor: palette.aqua },
  recorderRoleRadioCore: {
    backgroundColor: palette.aqua,
    borderRadius: 5,
    height: 10,
    width: 10,
  },
  recorderRoleTitle: { color: palette.ink, fontSize: 15, fontWeight: "800" },
  recorderRoleBody: { color: palette.muted, fontSize: 12, lineHeight: 16 },
  quickMatchRoster: { gap: 12 },
  quickMatchHostRow: {
    alignItems: "center",
    backgroundColor: palette.depth,
    borderColor: palette.line,
    borderRadius: 20,
    borderWidth: 1,
    flexDirection: "row",
    gap: 13,
    minHeight: 82,
    padding: 13,
  },
  quickMatchHostName: { color: palette.ink, fontSize: 16, fontWeight: "800" },
  quickMatchHostMeta: { color: palette.muted, fontSize: 13, marginTop: 3 },
  quickMatchYouPill: {
    alignItems: "center",
    backgroundColor: palette.aquaSoft,
    borderRadius: 18,
    justifyContent: "center",
    minHeight: 42,
    minWidth: 70,
    paddingHorizontal: 13,
  },
  quickMatchYouText: { color: palette.aqua, fontSize: 13, fontWeight: "800" },
  quickMatchTeamLabel: {
    color: palette.aqua,
    fontSize: 12,
    fontWeight: "900",
    letterSpacing: 0.9,
  },
  quickMatchConsent: {
    alignItems: "center",
    backgroundColor: "#eef5f4",
    borderRadius: 16,
    flexDirection: "row",
    gap: 14,
    padding: 15,
  },
  quickMatchConsentTitle: {
    color: palette.ink,
    fontSize: 14,
    fontWeight: "800",
  },
  quickMatchConsentBody: {
    color: palette.muted,
    fontSize: 12,
    lineHeight: 17,
    marginTop: 3,
  },
  modalHeader: {
    alignItems: "center",
    borderBottomColor: palette.line,
    borderBottomWidth: 1,
    flexDirection: "row",
    justifyContent: "space-between",
    minHeight: 62,
    paddingHorizontal: 18,
  },
  modalTitle: { color: palette.ink, fontSize: 17, fontWeight: "800" },
  headerAction: { color: palette.aqua, fontSize: 15, fontWeight: "700" },
  headerTap: { justifyContent: "center", minHeight: 44, minWidth: 56 },
  headerSpacer: { width: 56 },
  formContent: { gap: 24, padding: 20, paddingBottom: 126 },
  formHero: { gap: 8, paddingBottom: 4 },
  formStep: {
    color: palette.aqua,
    fontSize: 12,
    fontWeight: "900",
    letterSpacing: 1.4,
  },
  formTitle: {
    color: palette.ink,
    fontSize: 31,
    fontWeight: "800",
    letterSpacing: -1,
    lineHeight: 35,
  },
  formIntro: { color: palette.muted, fontSize: 14, lineHeight: 21 },
  field: { gap: 9 },
  fieldLabel: { color: palette.ink, fontSize: 16, fontWeight: "800" },
  fieldDescription: { color: palette.muted, fontSize: 13, lineHeight: 19 },
  input: {
    backgroundColor: "#ffffff",
    borderColor: "#d7dce3",
    borderRadius: 18,
    borderWidth: 1,
    color: palette.ink,
    fontSize: 16,
    minHeight: 62,
    paddingHorizontal: 16,
  },
  choiceRow: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
  choice: {
    backgroundColor: "#ffffff",
    borderColor: "#d7dce3",
    borderRadius: 17,
    borderWidth: 1,
    flexBasis: "47%",
    flexGrow: 1,
    justifyContent: "center",
    minHeight: 70,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  choiceActive: {
    backgroundColor: palette.aquaSoft,
    borderColor: palette.aqua,
  },
  choiceText: { color: palette.ink, fontSize: 14, fontWeight: "800" },
  choiceTextActive: { color: palette.aqua },
  choiceBody: {
    color: palette.muted,
    fontSize: 12,
    lineHeight: 15,
    marginTop: 4,
  },
  choiceBodyActive: { color: "#526c8e" },
  recommendedLabel: {
    color: palette.positive,
    fontSize: 12,
    fontWeight: "900",
    letterSpacing: 0.8,
    marginTop: 7,
  },
  selectedAssociation: {
    alignItems: "center",
    backgroundColor: "#ffffff",
    borderColor: palette.aqua,
    borderRadius: 18,
    borderWidth: 1,
    flexDirection: "row",
    gap: 10,
    minHeight: 72,
    padding: 15,
  },
  associationTitle: { color: palette.ink, fontSize: 14, fontWeight: "800" },
  associationMeta: {
    color: palette.muted,
    fontSize: 12,
    lineHeight: 17,
    marginTop: 3,
  },
  optionList: { gap: 7 },
  scheduledAssociationSection: {
    backgroundColor: "#edf4f0",
    borderColor: "#c7ded2",
    borderRadius: 16,
    borderWidth: 1,
    gap: 8,
    marginBottom: 12,
    padding: 12,
  },
  scheduledAssociationHeading: {
    alignItems: "center",
    flexDirection: "row",
    gap: 8,
  },
  scheduledAssociationEyebrow: {
    color: palette.positive,
    fontSize: 12,
    fontWeight: "900",
    letterSpacing: 1.1,
  },
  scheduledAssociationTitle: {
    color: palette.navy,
    fontSize: 13,
    fontWeight: "900",
    marginTop: 2,
  },
  scheduledAssociationHint: {
    color: palette.positive,
    fontSize: 12,
    fontWeight: "900",
    letterSpacing: 0.6,
  },
  scheduledAssociationCard: {
    alignItems: "center",
    backgroundColor: "rgba(255,255,255,0.78)",
    borderColor: "rgba(47,107,58,0.16)",
    borderRadius: 12,
    borderWidth: 1,
    flexDirection: "row",
    gap: 8,
    minHeight: 58,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  scheduledAssociationDot: {
    backgroundColor: palette.positive,
    borderRadius: 4,
    height: 8,
    width: 8,
  },
  matchEmptyState: { gap: 9 },
  createMatchInlineButton: {
    alignItems: "center",
    alignSelf: "flex-start",
    borderColor: "rgba(61,102,114,0.35)",
    borderRadius: 11,
    borderWidth: 1,
    justifyContent: "center",
    minHeight: 40,
    paddingHorizontal: 12,
  },
  createMatchInlineText: {
    color: palette.aqua,
    fontSize: 12,
    fontWeight: "900",
  },
  option: {
    alignItems: "center",
    backgroundColor: "#ffffff",
    borderColor: palette.line,
    borderRadius: 16,
    borderWidth: 1,
    flexDirection: "row",
    minHeight: 64,
    padding: 14,
  },
  yoursBadge: {
    backgroundColor: "#e8f5ee",
    borderRadius: 8,
    color: palette.positive,
    fontSize: 12,
    fontWeight: "900",
    overflow: "hidden",
    paddingHorizontal: 6,
    paddingVertical: 4,
  },
  helper: { color: palette.muted, fontSize: 12, lineHeight: 17 },
  importedVideoNote: {
    color: palette.warning,
    fontSize: 12,
    lineHeight: 16,
    marginTop: 6,
  },
  importedVisionCard: {
    backgroundColor: "#eef4f2",
    borderColor: "#bed7cf",
    borderRadius: 20,
    borderWidth: 1,
    gap: 12,
    padding: 15,
  },
  importedVisionHeading: {
    alignItems: "center",
    flexDirection: "row",
    gap: 10,
  },
  importedVisionMark: {
    alignItems: "center",
    backgroundColor: "#d5e7df",
    borderRadius: 17,
    height: 34,
    justifyContent: "center",
    width: 34,
  },
  importedVisionMarkText: {
    color: palette.positive,
    fontSize: 16,
    fontWeight: "900",
  },
  importedVisionEyebrow: {
    color: palette.positive,
    fontSize: 12,
    fontWeight: "900",
    letterSpacing: 1.1,
  },
  importedVisionTitle: {
    color: palette.navy,
    fontSize: 15,
    fontWeight: "900",
    marginTop: 2,
  },
  importedVisionBody: { color: "#526d65", fontSize: 12, lineHeight: 17 },
  importedVisionLoading: {
    alignItems: "center",
    backgroundColor: "rgba(255,255,255,0.65)",
    borderColor: "rgba(47,107,58,0.14)",
    borderRadius: 13,
    borderWidth: 1,
    flexDirection: "row",
    gap: 9,
    minHeight: 58,
    paddingHorizontal: 12,
  },
  importedVisionLoadingText: {
    color: palette.aqua,
    fontSize: 12,
    fontWeight: "800",
  },
  importedVisionLabel: {
    color: palette.navy,
    fontSize: 12,
    fontWeight: "900",
    letterSpacing: 0.9,
    marginTop: 2,
  },
  importedFrameRail: { gap: 9, paddingRight: 3 },
  importedFrame: {
    backgroundColor: "#ffffff",
    borderColor: "#cbdad5",
    borderRadius: 11,
    borderWidth: 1,
    height: 110,
    overflow: "hidden",
    position: "relative",
    width: 115,
  },
  importedFrameSelected: { borderColor: palette.aqua, borderWidth: 2 },
  importedFrameImage: { height: 80, width: "100%" },
  importedFrameTime: {
    color: palette.navy,
    fontSize: 12,
    fontWeight: "800",
    paddingHorizontal: 7,
    paddingTop: 5,
  },
  importedFrameCheck: {
    alignItems: "center",
    backgroundColor: palette.aqua,
    borderRadius: 10,
    height: 20,
    justifyContent: "center",
    position: "absolute",
    right: 5,
    top: 5,
    width: 20,
  },
  importedFrameCheckText: { color: "#ffffff", fontSize: 12, fontWeight: "900" },
  importedVisionAction: {
    alignItems: "center",
    backgroundColor: "rgba(255,255,255,0.72)",
    borderColor: "#c5d8d1",
    borderRadius: 12,
    borderWidth: 1,
    flexDirection: "row",
    justifyContent: "space-between",
    minHeight: 44,
    paddingHorizontal: 12,
  },
  importedVisionActionText: {
    color: palette.aqua,
    fontSize: 12,
    fontWeight: "900",
  },
  importedVisionActionArrow: {
    color: palette.aqua,
    fontSize: 22,
    fontWeight: "500",
  },
  importedVisionUnavailable: {
    color: palette.warning,
    fontSize: 12,
    lineHeight: 17,
  },
  importedVisionPrivacy: { color: "#60716d", fontSize: 12, lineHeight: 15 },
  toggleRow: {
    alignItems: "center",
    backgroundColor: "#ffffff",
    borderColor: palette.line,
    borderRadius: 18,
    borderWidth: 1,
    flexDirection: "row",
    gap: 14,
    minHeight: 82,
    padding: 16,
  },
  toggleTitle: { color: palette.ink, fontSize: 15, fontWeight: "800" },
  toggleBody: {
    color: palette.muted,
    fontSize: 12,
    lineHeight: 17,
    marginTop: 4,
  },
  privatePracticeCard: {
    alignItems: "center",
    backgroundColor: "#eef5f2",
    borderColor: "#b9d9ca",
    borderRadius: 18,
    borderWidth: 1,
    flexDirection: "row",
    gap: 13,
    minHeight: 82,
    padding: 16,
  },
  privateIcon: {
    alignItems: "center",
    backgroundColor: "#d9ede4",
    borderRadius: 19,
    height: 38,
    justifyContent: "center",
    width: 38,
  },
  privateIconText: { color: palette.positive, fontSize: 16, fontWeight: "900" },
  disclosure: { color: palette.warning, fontSize: 12, lineHeight: 18 },
  fileSummary: {
    alignItems: "center",
    backgroundColor: "#eaf4ef",
    borderRadius: 18,
    flexDirection: "row",
    gap: 12,
    padding: 16,
  },
  fileSummaryTitle: {
    color: palette.positive,
    fontSize: 14,
    fontWeight: "800",
  },
  fileSummaryIcon: {
    alignItems: "center",
    backgroundColor: "#d4eadf",
    borderRadius: 18,
    height: 36,
    justifyContent: "center",
    width: 36,
  },
  fileSummaryIconText: {
    color: palette.positive,
    fontSize: 16,
    fontWeight: "900",
  },
  modalFooter: {
    backgroundColor: "rgba(248,247,243,0.96)",
    borderTopColor: palette.line,
    borderTopWidth: 1,
    bottom: 0,
    left: 0,
    padding: 16,
    position: "absolute",
    right: 0,
  },
  primaryButton: {
    alignItems: "center",
    backgroundColor: palette.aqua,
    borderRadius: 18,
    justifyContent: "center",
    minHeight: 58,
    paddingHorizontal: 18,
  },
  primaryButtonText: { color: "#ffffff", fontSize: 16, fontWeight: "800" },
  secondaryButton: {
    alignItems: "center",
    borderColor: palette.aqua,
    borderRadius: 14,
    borderWidth: 1,
    justifyContent: "center",
    minHeight: 48,
  },
  secondaryButtonText: { color: palette.aqua, fontSize: 12, fontWeight: "800" },
  dynamicCourtLine: {
    borderTopWidth: 2,
    height: 2,
    position: "absolute",
  },
  dynamicHorizon: {
    height: 1,
    left: "3%",
    opacity: 0.6,
    position: "absolute",
    right: "3%",
  },
  liveDot: {
    backgroundColor: palette.live,
    borderRadius: 4,
    height: 8,
    width: 8,
  },
  visionScoreboard: {
    backgroundColor: "rgba(5,9,13,0.9)",
    borderColor: "rgba(255,255,255,0.24)",
    borderRadius: 10,
    borderWidth: 1,
    bottom: 12,
    minWidth: 176,
    overflow: "hidden",
    paddingBottom: 6,
    position: "absolute",
    right: 12,
    zIndex: 6,
  },
  visionScoreboardCompact: { bottom: 142, minWidth: 184, right: 16 },
  visionScoreboardLandscape: { bottom: 12, right: 22 },
  visionScoreHeader: {
    alignItems: "center",
    backgroundColor: "rgba(34,52,59,0.92)",
    flexDirection: "row",
    justifyContent: "space-between",
    marginBottom: 3,
    paddingHorizontal: 9,
    paddingVertical: 5,
  },
  visionScoreBrand: {
    color: palette.sand,
    fontSize: 12,
    fontWeight: "900",
    letterSpacing: 1.2,
  },
  visionScoreSet: { color: "#ffffff", fontSize: 12, fontWeight: "800" },
  visionScoreRow: {
    alignItems: "center",
    flexDirection: "row",
    gap: 6,
    minHeight: 25,
    paddingHorizontal: 8,
  },
  visionServeDot: {
    backgroundColor: palette.positive,
    borderRadius: 3,
    height: 6,
    width: 6,
  },
  visionServeDotOff: { opacity: 0 },
  visionTeamName: {
    color: "#ffffff",
    flex: 1,
    fontSize: 12,
    fontWeight: "800",
    maxWidth: 102,
  },
  visionSetCount: {
    color: "rgba(255,255,255,0.62)",
    fontSize: 12,
    fontWeight: "700",
    minWidth: 12,
    textAlign: "center",
  },
  visionPointCount: {
    color: "#ffffff",
    fontSize: 17,
    fontVariant: ["tabular-nums"],
    fontWeight: "900",
    minWidth: 24,
    textAlign: "right",
  },
  healthVideoOverlay: {
    alignItems: "center",
    backgroundColor: "rgba(5,9,13,0.88)",
    borderColor: "rgba(255,255,255,0.22)",
    borderRadius: 11,
    borderWidth: 1,
    bottom: 12,
    flexDirection: "row",
    gap: 8,
    left: 12,
    paddingHorizontal: 11,
    paddingVertical: 8,
    position: "absolute",
    zIndex: 6,
  },
  healthVideoHeart: { color: "#ff6a5f", fontSize: 16 },
  healthVideoValue: {
    color: "#ffffff",
    fontFamily: "Archivo-Table",
    fontSize: 14,
    fontVariant: ["tabular-nums"],
    fontWeight: "900",
  },
  healthVideoLabel: {
    color: "rgba(255,255,255,0.58)",
    fontSize: 12,
    fontWeight: "800",
    letterSpacing: 0.8,
    marginTop: 1,
  },
  reviewContent: {
    alignItems: "stretch",
    gap: 18,
    padding: 22,
    paddingBottom: 120,
  },
  successMark: {
    alignItems: "center",
    alignSelf: "center",
    backgroundColor: "#e8f5ee",
    borderRadius: 34,
    height: 68,
    justifyContent: "center",
    width: 68,
  },
  successMarkText: { color: palette.positive, fontSize: 30, fontWeight: "900" },
  reviewTitle: {
    color: palette.ink,
    fontSize: 24,
    fontWeight: "800",
    textAlign: "center",
  },
  reviewBody: {
    color: palette.muted,
    fontSize: 13,
    lineHeight: 20,
    textAlign: "center",
  },
  profileVideoSection: {
    backgroundColor: "#ffffff",
    borderColor: palette.line,
    borderRadius: 24,
    borderWidth: 1,
    gap: 15,
    padding: 16,
  },
  profileVideoHeading: {
    alignItems: "flex-start",
    flexDirection: "row",
    gap: 12,
  },
  profileVideoTitle: {
    color: palette.ink,
    fontSize: 27,
    fontWeight: "900",
    letterSpacing: -0.6,
  },
  profileVideoBody: { color: palette.muted, fontSize: 12, lineHeight: 17 },
  profileVideoOpen: {
    alignItems: "center",
    backgroundColor: palette.navy,
    borderRadius: 15,
    justifyContent: "center",
    minHeight: 48,
    paddingHorizontal: 14,
  },
  profileVideoOpenText: { color: "#ffffff", fontSize: 12, fontWeight: "800" },
  profileVideoInvitations: { gap: 10 },
  profileVideoInvitationEyebrow: {
    color: palette.positive,
    fontSize: 12,
    fontWeight: "900",
    letterSpacing: 0.9,
  },
  profileVideoInvitation: {
    backgroundColor: "#eef7f4",
    borderColor: "#c8e4db",
    borderRadius: 19,
    borderWidth: 1,
    gap: 11,
    padding: 13,
  },
  profileVideoInvitationMain: {
    alignItems: "center",
    flexDirection: "row",
    gap: 11,
    minHeight: 58,
  },
  profileVideoInvitationThumb: { borderRadius: 12, height: 58, width: 88 },
  profileVideoInvitationThumbFallback: {
    alignItems: "center",
    backgroundColor: "#dceee9",
    borderRadius: 12,
    height: 58,
    justifyContent: "center",
    width: 88,
  },
  profileVideoInvitationTitle: {
    color: palette.ink,
    fontSize: 14,
    fontWeight: "800",
  },
  profileVideoInvitationMeta: {
    color: palette.muted,
    fontSize: 12,
    marginTop: 3,
  },
  profileVideoInvitationBody: {
    color: "#48645a",
    fontSize: 12,
    lineHeight: 17,
  },
  profileVideoDecisionRow: { flexDirection: "row", gap: 9 },
  profileVideoDecisionSecondary: {
    alignItems: "center",
    borderColor: palette.aqua,
    borderRadius: 14,
    borderWidth: 1,
    flex: 1,
    justifyContent: "center",
    minHeight: 48,
    paddingHorizontal: 10,
  },
  profileVideoDecisionSecondaryText: {
    color: palette.aqua,
    fontSize: 12,
    fontWeight: "800",
  },
  profileVideoDecisionPrimary: {
    alignItems: "center",
    backgroundColor: palette.aqua,
    borderRadius: 14,
    flex: 1,
    justifyContent: "center",
    minHeight: 48,
    paddingHorizontal: 10,
  },
  profileVideoDecisionPrimaryText: {
    color: "#ffffff",
    fontSize: 12,
    fontWeight: "800",
  },
  profileVideoUsage: {
    backgroundColor: palette.depth,
    borderRadius: 18,
    gap: 13,
    padding: 14,
  },
  profileVideoUsageTop: {
    alignItems: "center",
    flexDirection: "row",
    justifyContent: "space-between",
  },
  profileVideoUsageTitle: {
    color: palette.ink,
    fontSize: 15,
    fontWeight: "800",
  },
  profileVideoUsageRow: { gap: 6 },
  profileVideoArchiveHeading: {
    alignItems: "center",
    flexDirection: "row",
    justifyContent: "space-between",
  },
  playerModal: { backgroundColor: "#06090b", flex: 1 },
  modalHeaderDark: {
    alignItems: "center",
    borderBottomColor: "rgba(255,255,255,0.1)",
    borderBottomWidth: 1,
    flexDirection: "row",
    justifyContent: "space-between",
    minHeight: 56,
    paddingHorizontal: 18,
  },
  headerActionLight: { color: "#d4b77c", fontSize: 13, fontWeight: "800" },
  playerDone: { justifyContent: "center", minHeight: 44, minWidth: 52 },
  modalTitleLight: {
    color: "#ffffff",
    flex: 1,
    fontSize: 14,
    fontWeight: "800",
    marginHorizontal: 10,
    textAlign: "center",
  },
  playerStage: {
    alignItems: "center",
    aspectRatio: 16 / 9,
    backgroundColor: "#000000",
    justifyContent: "center",
    width: "100%",
  },
  playerStagePortrait: {
    alignSelf: "center",
    aspectRatio: 9 / 16,
    maxHeight: "58%",
    width: "72%",
  },
  playerSurface: { height: "100%", width: "100%" },
  player: { height: "100%", width: "100%" },
  playerLoading: {
    bottom: 0,
    left: 0,
    position: "absolute",
    right: 0,
    top: 0,
  },
  playerFailure: {
    alignItems: "center",
    backgroundColor: "rgba(5,10,12,0.96)",
    bottom: 0,
    gap: 9,
    justifyContent: "center",
    left: 0,
    padding: 24,
    position: "absolute",
    right: 0,
    top: 0,
  },
  playerFailureTitle: { color: "#ffffff", fontSize: 17, fontWeight: "800" },
  playerFailureBody: {
    color: "#b8c0c0",
    fontSize: 13,
    lineHeight: 18,
    textAlign: "center",
  },
  playerRetry: {
    alignItems: "center",
    backgroundColor: palette.aqua,
    borderRadius: 16,
    justifyContent: "center",
    marginTop: 4,
    minHeight: 48,
    minWidth: 128,
    paddingHorizontal: 18,
  },
  playerRetryText: { color: "#ffffff", fontSize: 14, fontWeight: "800" },
  playerError: { color: "#f27878", padding: 20, textAlign: "center" },
  playerDetailsScroll: { flex: 1 },
  playerInfo: { gap: 12, padding: 20 },
  playerKickerRow: { alignItems: "center", flexDirection: "row", gap: 7 },
  playerTitle: {
    color: "#ffffff",
    fontSize: 25,
    fontWeight: "800",
    letterSpacing: -0.6,
  },
  playerMeta: { color: "#aaa79e", fontSize: 13, lineHeight: 18 },
  playerPrivacy: { color: "#d4b77c", fontSize: 12, fontWeight: "800" },
  playerVenue: {
    alignItems: "center",
    backgroundColor: "rgba(255,255,255,0.07)",
    borderRadius: 16,
    flexDirection: "row",
    gap: 11,
    minHeight: 68,
    padding: 13,
  },
  playerVenueIcon: { color: "#d4b77c", fontSize: 22, fontWeight: "900" },
  playerVenueName: { color: "#ffffff", fontSize: 13, fontWeight: "800" },
  playerVenueAddress: {
    color: "#aaaeb6",
    fontSize: 12,
    lineHeight: 15,
    marginTop: 2,
  },
  playerMetricCard: {
    backgroundColor: "rgba(212,183,124,0.09)",
    borderColor: "rgba(212,183,124,0.22)",
    borderRadius: 16,
    borderWidth: 1,
    flexDirection: "row",
    minHeight: 74,
    paddingVertical: 12,
  },
  playerMetricItem: { alignItems: "center", flex: 1, justifyContent: "center" },
  playerMetricValue: {
    color: "#ffffff",
    fontFamily: "Archivo-Table",
    fontSize: 17,
    fontWeight: "800",
  },
  playerMetricLabel: {
    color: "#d4b77c",
    fontSize: 12,
    fontWeight: "900",
    letterSpacing: 0.8,
    marginTop: 4,
  },
  playerMetricDivider: { backgroundColor: "rgba(255,255,255,0.12)", width: 1 },
  videoNoteCard: {
    backgroundColor: "#0e191c",
    borderColor: "rgba(82,215,205,0.25)",
    borderRadius: 20,
    borderWidth: 1,
    gap: 11,
    padding: 16,
  },
  videoNoteHeading: { alignItems: "center", flexDirection: "row", gap: 12 },
  videoNoteEyebrow: {
    color: palette.aqua,
    fontSize: 12,
    fontWeight: "900",
    letterSpacing: 1,
  },
  videoNoteTitle: { color: "#ffffff", fontSize: 18, fontWeight: "800" },
  videoNoteBody: { color: "#aab8b8", fontSize: 12, lineHeight: 17 },
  videoNoteInput: {
    backgroundColor: "rgba(255,255,255,0.07)",
    borderColor: "rgba(255,255,255,0.12)",
    borderRadius: 16,
    borderWidth: 1,
    color: "#ffffff",
    fontSize: 14,
    lineHeight: 20,
    minHeight: 112,
    padding: 14,
  },
  videoNoteFooter: {
    alignItems: "center",
    flexDirection: "row",
    gap: 12,
    justifyContent: "space-between",
  },
  videoNoteStatus: { color: "#8fa3a3", flex: 1, fontSize: 12 },
  videoNoteSave: {
    alignItems: "center",
    backgroundColor: palette.aqua,
    borderRadius: 14,
    justifyContent: "center",
    minHeight: 48,
    minWidth: 112,
    paddingHorizontal: 16,
  },
  videoNoteSaveText: { color: "#ffffff", fontSize: 13, fontWeight: "800" },
  visionAnalysisCard: {
    backgroundColor: "#10191b",
    borderColor: "rgba(212,183,124,0.28)",
    borderRadius: 20,
    borderWidth: 1,
    gap: 12,
    padding: 15,
  },
  visionAnalysisHeader: {
    alignItems: "flex-start",
    flexDirection: "row",
    gap: 10,
  },
  visionAnalysisEyebrow: {
    color: "#d4b77c",
    fontSize: 12,
    fontWeight: "900",
    letterSpacing: 1.1,
  },
  visionAnalysisTitle: { color: "#ffffff", fontSize: 18, fontWeight: "800" },
  visionAnalysisStatus: {
    color: "#a8d9bf",
    fontSize: 12,
    fontWeight: "900",
    letterSpacing: 0.7,
    maxWidth: 88,
    textAlign: "right",
  },
  visionAnalysisBody: { color: "#c7cfcb", fontSize: 12, lineHeight: 16 },
  visionCourt: {
    backgroundColor: "#1b2929",
    borderRadius: 10,
    height: 320,
    overflow: "hidden",
    position: "relative",
  },
  visionCourtNet: {
    backgroundColor: "rgba(255,255,255,0.78)",
    height: 2,
    left: 0,
    position: "absolute",
    right: 0,
    top: "50%",
    zIndex: 3,
  },
  visionCourtLines: {
    borderColor: "rgba(255,255,255,0.78)",
    borderWidth: 2,
    position: "absolute",
  },
  visionLanding: {
    borderRadius: 5,
    borderWidth: 2,
    height: 10,
    marginLeft: -5,
    marginTop: -5,
    position: "absolute",
    width: 10,
    zIndex: 4,
  },
  visionLandingKeys: {
    columnGap: 14,
    flexDirection: "row",
    flexWrap: "wrap",
    rowGap: 6,
  },
  visionLandingKey: { alignItems: "center", flexDirection: "row", gap: 6 },
  visionLandingDot: { borderRadius: 5, borderWidth: 2, height: 10, width: 10 },
  visionLandingKeyText: { color: "#ffffff", fontSize: 12, fontWeight: "600" },
  visionCourtLabels: {
    bottom: 7,
    flexDirection: "row",
    justifyContent: "space-between",
    left: 9,
    position: "absolute",
    right: 9,
  },
  visionCourtLabel: {
    color: "rgba(255,255,255,0.72)",
    fontSize: 12,
    fontWeight: "900",
    letterSpacing: 0.7,
  },
  visionCourtTapHint: {
    alignSelf: "center",
    backgroundColor: "rgba(3,9,12,0.7)",
    borderRadius: 10,
    paddingHorizontal: 8,
    paddingVertical: 5,
    position: "absolute",
    top: "46%",
  },
  visionCourtTapText: {
    color: "#ffffff",
    fontSize: 12,
    fontWeight: "900",
    letterSpacing: 0.55,
  },
  visionMetricsRow: { flexDirection: "row", gap: 7 },
  visionMetric: {
    backgroundColor: "rgba(255,255,255,0.06)",
    borderRadius: 11,
    flex: 1,
    minHeight: 62,
    paddingHorizontal: 7,
    paddingVertical: 9,
  },
  visionMetricValue: {
    color: "#ffffff",
    fontFamily: "Archivo-Table",
    fontSize: 19,
    fontWeight: "800",
  },
  visionMetricLabel: {
    color: "#b8c1be",
    fontSize: 12,
    fontWeight: "900",
    letterSpacing: 0.52,
    lineHeight: 11,
    marginTop: 3,
  },
  visionPerformanceCard: {
    backgroundColor: "rgba(84,197,170,0.07)",
    borderColor: "rgba(84,197,170,0.2)",
    borderRadius: 14,
    borderWidth: 1,
    gap: 10,
    padding: 12,
  },
  visionPerformanceHeader: {
    alignItems: "flex-start",
    flexDirection: "row",
    gap: 10,
  },
  visionPerformanceEyebrow: {
    color: "#a8d9bf",
    fontSize: 12,
    fontWeight: "900",
    letterSpacing: 0.8,
  },
  visionPerformanceTitle: {
    color: "#ffffff",
    fontSize: 15,
    fontWeight: "800",
    marginTop: 2,
  },
  visionPerformanceCoverage: {
    color: "#b8c1be",
    fontFamily: "Archivo-Chip",
    fontSize: 12,
    fontWeight: "800",
    textAlign: "right",
  },
  visionPerformanceSummary: {
    color: "#c7cfcb",
    fontSize: 12,
    lineHeight: 16,
  },
  visionPerformanceMetrics: { flexDirection: "row", gap: 7 },
  visionPerformanceMetric: {
    backgroundColor: "rgba(255,255,255,0.055)",
    borderRadius: 10,
    flex: 1,
    minHeight: 58,
    padding: 8,
  },
  visionPerformanceValue: {
    color: "#ffffff",
    fontFamily: "Archivo-Table",
    fontSize: 17,
    fontWeight: "800",
  },
  visionPerformanceLabel: {
    color: "#aeb8b5",
    fontSize: 12,
    fontWeight: "800",
    lineHeight: 12,
    marginTop: 3,
  },
  visionSideRow: {
    alignItems: "center",
    borderTopColor: "rgba(255,255,255,0.1)",
    borderTopWidth: 1,
    flexDirection: "row",
    gap: 10,
    paddingTop: 9,
  },
  visionSideName: { color: "#ffffff", fontSize: 12, fontWeight: "800" },
  visionSideDetail: {
    color: "#aeb8b5",
    fontSize: 12,
    lineHeight: 14,
    marginTop: 2,
  },
  visionSideEfficiency: { alignItems: "flex-end" },
  visionSideEfficiencyValue: {
    color: "#a8d9bf",
    fontFamily: "Archivo-Table",
    fontSize: 15,
    fontWeight: "800",
  },
  visionSideEfficiencyLabel: {
    color: "#aeb8b5",
    fontSize: 12,
    fontWeight: "800",
  },
  visionPerformanceEmpty: {
    color: "#aeb8b5",
    fontSize: 12,
    lineHeight: 16,
  },
  visionPerformanceReview: {
    color: "#d4b77c",
    fontSize: 12,
    lineHeight: 15,
  },
  visionOwnerReviewCard: {
    backgroundColor: "rgba(212,183,124,0.09)",
    borderColor: "rgba(212,183,124,0.28)",
    borderRadius: 14,
    borderWidth: 1,
    gap: 8,
    padding: 12,
  },
  visionOwnerReviewEyebrow: {
    color: "#d4b77c",
    fontSize: 12,
    fontWeight: "900",
    letterSpacing: 0.8,
  },
  visionOwnerReviewTitle: { color: "#ffffff", fontSize: 15, fontWeight: "800" },
  visionOwnerReviewBody: { color: "#c7cfcb", fontSize: 12, lineHeight: 16 },
  visionOwnerReviewButton: {
    alignItems: "center",
    backgroundColor: "#a8d9bf",
    borderRadius: 10,
    justifyContent: "center",
    minHeight: 48,
    paddingHorizontal: 10,
  },
  visionOwnerReviewButtonText: {
    color: "#111719",
    fontSize: 12,
    fontWeight: "900",
  },
  visionOwnerReviewDrafts: { gap: 7, marginTop: 2 },
  visionOwnerReviewDraft: {
    borderTopColor: "rgba(255,255,255,0.12)",
    borderTopWidth: 1,
    gap: 2,
    paddingTop: 7,
  },
  visionOwnerReviewDraftTitle: {
    color: "#ffffff",
    fontSize: 12,
    fontWeight: "800",
  },
  visionOwnerReviewDraftBody: {
    color: "#c7cfcb",
    fontSize: 12,
    lineHeight: 15,
  },
  visionReviewRail: {
    backgroundColor: "rgba(212,183,124,0.1)",
    borderColor: "rgba(212,183,124,0.22)",
    borderRadius: 12,
    borderWidth: 1,
    gap: 4,
    padding: 10,
  },
  visionReviewTitle: {
    color: "#d4b77c",
    fontSize: 12,
    fontWeight: "900",
    letterSpacing: 0.8,
  },
  visionReviewItem: {
    alignItems: "center",
    borderTopColor: "rgba(212,183,124,0.16)",
    borderTopWidth: 1,
    flexDirection: "row",
    gap: 8,
    paddingTop: 8,
  },
  visionReviewItemTitle: { color: "#f2f5f3", fontSize: 12, lineHeight: 15 },
  visionReviewItemMeta: {
    color: "#aeb8b5",
    fontSize: 12,
    fontWeight: "800",
    marginTop: 2,
  },
  visionReviewActions: { flexDirection: "row", gap: 6 },
  visionReviewReject: {
    alignItems: "center",
    borderColor: "rgba(255,255,255,0.24)",
    borderRadius: 10,
    borderWidth: 1,
    justifyContent: "center",
    minHeight: 44,
    paddingHorizontal: 10,
  },
  visionReviewRejectText: {
    color: "#d2d7d5",
    fontSize: 12,
    fontWeight: "800",
  },
  visionReviewConfirm: {
    alignItems: "center",
    backgroundColor: "#a8d9bf",
    borderRadius: 10,
    justifyContent: "center",
    minHeight: 44,
    paddingHorizontal: 10,
  },
  visionReviewConfirmText: {
    color: "#111719",
    fontSize: 12,
    fontWeight: "900",
  },
  visionEvidenceNote: { color: "#aeb8b5", fontSize: 12, lineHeight: 15 },
  visionAnalysisButton: {
    alignItems: "center",
    backgroundColor: "#d4b77c",
    borderRadius: 13,
    justifyContent: "center",
    minHeight: 48,
    paddingHorizontal: 12,
  },
  visionAnalysisButtonText: {
    color: "#111719",
    fontSize: 12,
    fontWeight: "900",
  },
  visionAnalysisNotice: { color: "#b9d9ca", fontSize: 12, lineHeight: 15 },
  importedCalibrationScene: { backgroundColor: "#07151a", flex: 1 },
  importedCalibrationImage: {
    height: "100%",
    opacity: 0.92,
    resizeMode: "contain",
    width: "100%",
  },
});
