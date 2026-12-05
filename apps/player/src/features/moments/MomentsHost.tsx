/**
 * MomentsHost and MomentsLayer: the one place the Player asks what there is to mark
 * (`player.moments.pending`), when the app comes to the front and when a
 * result or confirmation screen opens with its subject. It lays the newest
 * unseen moment over the app ONCE and records it as seen, on the device
 * first (so it never replays offline) and then on the server
 * (`markSeen`, retried until it lands).
 *
 * The layer never blocks: the app underneath stays usable, the first touch
 * anywhere closes the layer and still does what it was aimed at, and the
 * layer closes itself after a few seconds. It plays once and never loops.
 * One strong haptic at the bloom, no sound. Reduced motion and Low Power
 * Mode get the still. VoiceOver hears the moment's own label. It waits
 * while a sheet is open (`blocked`), so a celebration is never spent behind
 * one.
 *
 * Everyday puffs (checked in, booked, credits added, a first film) are drawn
 * where they happen with `EverydayPuff`; the host only keeps their
 * once-only record.
 */
import { momentsDemoMoments } from "@duna/core/demo/moments";
import { MotionPreference, useHaptics } from "@duna/ui/native";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  AccessibilityInfo,
  AppState,
  ScrollView,
  StyleSheet,
  useWindowDimensions,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { usePlayerRuntime, type PlayerRuntime } from "../../../runtime";
import { MomentLayer } from "./MomentLayer";
import { MomentShareSheet, type ShareTarget } from "./MomentShareSheet";
import {
  everydayKey,
  momentPlan,
  nextMoment,
  stillFor,
  type EverydayKind,
  type Moment,
  type MomentPlan,
  type MomentSubject,
} from "./moments-model";
import {
  hydrateMoments,
  momentsHydrated,
  rememberMoments,
  seenMoments,
  settleMoments,
  unsentMoments,
} from "./moments-store";
import { useLowPowerMode } from "./use-low-power";

export interface MomentsApi {
  /** Ask what is pending, for the app or for the thing a screen shows. */
  readonly check: (subject?: MomentSubject) => void;
  /**
   * True the first time this device sees an everyday confirmation; it is
   * recorded as seen there and then.
   */
  readonly claimEveryday: (kind: EverydayKind, id: string) => boolean;
  /** Open the share sheet for a moment. */
  readonly share: (target: ShareTarget) => void;
  /** Reduced motion or Low Power Mode: draw the still. */
  readonly still: boolean;
}

const idle: MomentsApi = {
  check: () => undefined,
  claimEveryday: () => false,
  share: () => undefined,
  still: false,
};
const MomentsContext = createContext<MomentsApi>(idle);

/** Quiet outside a host (a screen rendered alone never celebrates). */
export function useMoments(): MomentsApi {
  return useContext(MomentsContext);
}

/** Ask for the moment about what this screen shows, once it is known. */
export function useMomentFor(subject: MomentSubject | undefined) {
  const { check } = useMoments();
  const type = subject?.type;
  const id = subject?.id;
  useEffect(() => {
    if (type && id) check({ type, id });
  }, [check, id, type]);
}

/** How long the layer stays when nobody touches it. */
const STAY_MS = 9_000;
/** The first check waits for the launch sequence to clear. */
const FIRST_CHECK_MS = 2_500;
/** A check for the whole app is not repeated more often than this. */
const APP_CHECK_GAP_MS = 20_000;

const liveClient = (runtime: PlayerRuntime) =>
  runtime.mode === "live" ? runtime.client : undefined;

async function readPending(
  runtime: PlayerRuntime,
  subject: MomentSubject | undefined,
): Promise<readonly Moment[]> {
  const client = liveClient(runtime);
  if (!client) {
    if (runtime.mode !== "preview") return [];
    // A preview build: the demo club's moments, kept seen on the device.
    const demo = momentsDemoMoments(new Date()) as unknown as Moment[];
    return subject
      ? demo.filter(
          (moment) =>
            moment.subject.type === subject.type &&
            moment.subject.id === subject.id,
        )
      : demo;
  }
  const answer = await client.player.moments.pending.query({
    ...(subject ? { subject } : {}),
    surface: "player",
  });
  return answer.moments;
}

interface Held {
  readonly moment: Moment;
  readonly plan: MomentPlan;
}

/** What the host hands its own layer. */
interface HostState {
  readonly held: Held | undefined;
  readonly close: () => void;
  readonly sharing: ShareTarget | null;
  readonly setSharing: (target: ShareTarget | null) => void;
  readonly flush: () => void;
  readonly lowPower: boolean;
  /** The layer says whether it is on screen (so a touch can close it). */
  readonly shown: { current: boolean };
}
const HostContext = createContext<HostState | null>(null);

/**
 * The host: asks, keeps the once-only record and holds the moment. It goes
 * round the whole app; `MomentsLayer` (inside the shell) draws what it
 * holds.
 */
export function MomentsHost({ children }: { readonly children: ReactNode }) {
  const runtime = usePlayerRuntime();
  const lowPower = useLowPowerMode();
  const [reduceMotion, setReduceMotion] = useState(false);
  const [held, setHeld] = useState<Held>();
  const [sharing, setSharing] = useState<ShareTarget | null>(null);
  const runtimeRef = useRef(runtime);
  runtimeRef.current = runtime;
  const heldRef = useRef(held);
  heldRef.current = held;
  const lastAppCheck = useRef(0);
  const shown = useRef(false);

  useEffect(() => {
    void hydrateMoments();
    void AccessibilityInfo.isReduceMotionEnabled().then(setReduceMotion);
    const subscription = AccessibilityInfo.addEventListener(
      "reduceMotionChanged",
      setReduceMotion,
    );
    return () => subscription.remove();
  }, []);

  /** Tell the server what this device has shown; kept until it lands. */
  const flush = useCallback(() => {
    const client = liveClient(runtimeRef.current);
    const keys = [...unsentMoments()];
    if (keys.length === 0) return;
    if (!client) {
      settleMoments(keys);
      return;
    }
    void client.player.moments.markSeen
      .mutate({ keys, surface: "player" })
      .then(() => settleMoments(keys))
      .catch(() => undefined);
  }, []);

  const check = useCallback(
    (subject?: MomentSubject) => {
      if (!subject) {
        const now = Date.now();
        if (now - lastAppCheck.current < APP_CHECK_GAP_MS) return;
        lastAppCheck.current = now;
      }
      void (async () => {
        // Nothing is shown when the device's own record cannot be read.
        if (!(await hydrateMoments())) return;
        flush();
        let pending: readonly Moment[];
        try {
          pending = await readPending(runtimeRef.current, subject);
        } catch {
          return;
        }
        if (heldRef.current) return;
        const moment = nextMoment(pending, seenMoments());
        const plan = moment ? momentPlan(moment) : null;
        if (!moment || !plan) return;
        heldRef.current = { moment, plan };
        setHeld({ moment, plan });
      })();
    },
    [flush],
  );

  // On the way in and every time the app comes back to the front.
  const signedIn = runtime.mode === "preview" || Boolean(runtime.client);
  useEffect(() => {
    if (!signedIn) return;
    // After the launch sequence: a moment is never spent behind it.
    const first = setTimeout(() => check(), FIRST_CHECK_MS);
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") check();
    });
    return () => {
      clearTimeout(first);
      subscription.remove();
    };
  }, [check, signedIn]);

  const close = useCallback(() => {
    heldRef.current = undefined;
    setHeld(undefined);
  }, []);

  const still = stillFor({ reduceMotion, lowPower });
  const api = useMemo<MomentsApi>(
    () => ({
      check,
      claimEveryday: (kind, id) => {
        const key = everydayKey(kind, id);
        // Unread record: say "seen" rather than risk a second puff.
        if (!momentsHydrated() || seenMoments().has(key)) return false;
        rememberMoments([key]);
        flush();
        return true;
      },
      share: (target) => {
        if (target.share !== "none") setSharing(target);
      },
      still,
    }),
    [check, flush, still],
  );
  const host = useMemo<HostState>(
    () => ({ held, close, sharing, setSharing, flush, lowPower, shown }),
    [close, flush, held, lowPower, sharing],
  );

  return (
    <MomentsContext.Provider value={api}>
      <HostContext.Provider value={host}>
        <View
          // Any touch on the app closes the layer and still lands where it
          // was aimed: the layer never takes it.
          onStartShouldSetResponderCapture={() => {
            if (shown.current) close();
            return false;
          }}
          style={styles.fill}
        >
          {children}
        </View>
      </HostContext.Provider>
    </MomentsContext.Provider>
  );
}

/**
 * The layer itself, inside the shell (over the tabs, under the sheets):
 * the moment the host holds, and the share sheet.
 */
export function MomentsLayer({
  blocked,
  onOpenPath,
}: {
  /** A sheet or a whole-window screen is up: hold the moment until it goes. */
  readonly blocked: boolean;
  readonly onOpenPath: (href: string) => void;
}) {
  const host = useContext(HostContext);
  const { still } = useMoments();
  const runtime = usePlayerRuntime();
  const haptics = useHaptics();
  const insets = useSafeAreaInsets();
  const window = useWindowDimensions();
  const bloomed = useRef(false);
  const held = host?.held;
  const sharing = host?.sharing ?? null;
  const showing = held && !blocked && !sharing ? held : undefined;
  const showingKey = showing?.moment.key;
  const close = host?.close;
  const flush = host?.flush;
  const shown = host?.shown;

  useEffect(() => {
    if (!showing || !close || !shown) return;
    shown.current = true;
    bloomed.current = false;
    // Seen from the first frame it is on screen: it can never come back.
    rememberMoments([showing.moment.key]);
    flush?.();
    AccessibilityInfo.announceForAccessibility(
      showing.moment.accessibilityLabel,
    );
    let timer: ReturnType<typeof setTimeout> | undefined;
    let live = true;
    // Someone listening with VoiceOver closes it themselves.
    void AccessibilityInfo.isScreenReaderEnabled().then((reader) => {
      if (live && !reader) timer = setTimeout(close, STAY_MS);
    });
    return () => {
      live = false;
      shown.current = false;
      if (timer) clearTimeout(timer);
    };
    // Keyed on the moment, not the object: one announcement, one timer.
  }, [close, flush, shown, showingKey]);

  if (!host) return null;
  return (
    <>
      {showing ? (
        <View
          pointerEvents="box-none"
          style={[
            styles.layer,
            {
              paddingTop: insets.top + 8,
              paddingLeft: insets.left + 12,
              paddingRight: insets.right + 12,
            },
          ]}
        >
          {/* Scrolls when large type makes the card taller than the window. */}
          <ScrollView
            bounces={false}
            showsVerticalScrollIndicator={false}
            style={[
              styles.card,
              { maxHeight: window.height - insets.top - 96 },
            ]}
          >
            <MotionPreference reduceMotion={still ? true : null}>
              <MomentLayer
                key={showing.moment.key}
                memberName={runtime.dashboard?.player.displayName ?? "Member"}
                moment={showing.moment}
                onBloom={() => {
                  // One strong haptic at the bloom, never twice, and not
                  // while the phone is saving power.
                  if (bloomed.current || !showing.plan.haptic || host.lowPower)
                    return;
                  bloomed.current = true;
                  haptics.confirmed(2);
                }}
                onClose={host.close}
                onNext={() => {
                  const href = showing.plan.next?.href;
                  host.close();
                  if (href) onOpenPath(href);
                }}
                onShare={() => {
                  const { moment, plan } = showing;
                  host.close();
                  host.setSharing({
                    keys: [moment.key],
                    kind: moment.kind,
                    title: moment.title,
                    share: plan.share,
                    animation: plan.powder !== null,
                  });
                }}
                plan={showing.plan}
              />
            </MotionPreference>
          </ScrollView>
        </View>
      ) : null}
      <MomentShareSheet
        onClose={() => host.setSharing(null)}
        target={sharing}
      />
    </>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  layer: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    alignItems: "center",
  },
  card: { width: "100%", maxWidth: 440, flexGrow: 0 },
});
