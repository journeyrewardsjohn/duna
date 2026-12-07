/**
 * The Duna Rating onboarding's state for the whole shell: the answers
 * (`player.ratingOnboarding.state`), whether the flow is open, and the
 * launch gate. `DunaApp` owns one controller; the profile reads it through
 * `useRatingOnboarding()` to show the answers and to open the flow.
 *
 * The gate: once per launch, when the signed-in player's own answers are
 * `not-started` (and this device has not seen them saved or skipped), the
 * flow opens by itself once the launch sequence has played and nothing else
 * is over the app. Preview
 * builds have no client, so it never opens there. While the answers are
 * loading, or the flow is waiting to open, `holding` asks section intros
 * and moments to wait, so they never race it for the screen.
 */
import type { RatingOnboardingSubject } from "@duna/api";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { report } from "@duna/observability";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { DunaApiClient } from "../../../mobile-api";
import { shouldOpenOnLaunch } from "./onboarding-model";

const SETTLED_KEY = "duna.rating-onboarding.settled.v1";
/** The first-open sequence plays for about 3.5 s over the first screen. */
const LAUNCH_SETTLE_MS = 3_800;

async function loadSettled(): Promise<Set<string>> {
  try {
    const stored = await AsyncStorage.getItem(SETTLED_KEY);
    const parsed: unknown = stored ? JSON.parse(stored) : [];
    return new Set(
      Array.isArray(parsed)
        ? parsed.filter((id): id is string => typeof id === "string")
        : [],
    );
  } catch {
    return new Set();
  }
}

export interface RatingOnboardingController {
  /** The player first, then juniors they answer for; undefined until loaded. */
  readonly subjects: readonly RatingOnboardingSubject[] | undefined;
  readonly status: "off" | "loading" | "ready" | "failed";
  readonly visible: boolean;
  /** Intros and moments wait while the gate decides or is about to open. */
  readonly holding: boolean;
  readonly open: () => void;
  readonly close: () => void;
  /** Saved or skipped for this person: the gate never opens for them again. */
  readonly settle: (personId: string) => void;
  readonly reload: () => Promise<void>;
  /** The client the flow uses; absent in preview builds. */
  readonly client?: DunaApiClient;
}

export function useRatingOnboardingController({
  client,
  live,
  personKey,
  blocked,
}: {
  readonly client?: DunaApiClient;
  readonly live: boolean;
  /** The signed-in person: a different account loads its own answers. */
  readonly personKey?: string;
  /** A sheet, modal or whole-window route is in front. */
  readonly blocked: boolean;
}): RatingOnboardingController {
  const available = live && Boolean(client);
  const [subjects, setSubjects] = useState<
    readonly RatingOnboardingSubject[] | undefined
  >();
  const [status, setStatus] = useState<RatingOnboardingController["status"]>(
    available ? "loading" : "off",
  );
  const [settled, setSettled] = useState<Set<string> | null>(null);
  const [visible, setVisible] = useState(false);
  // The launch gate opens the flow at most once per person per launch.
  const [gatedFor, setGatedFor] = useState<string | null>(null);

  // Only the latest load lands (an account switch starts a new one).
  const sequence = useRef(0);
  const reload = useCallback(async () => {
    const mine = ++sequence.current;
    if (!available || !client) {
      setStatus("off");
      return;
    }
    try {
      const state = await client.player.ratingOnboarding.state.query();
      if (mine !== sequence.current) return;
      setSubjects(state.subjects);
      setStatus("ready");
    } catch (error) {
      if (mine !== sequence.current) return;
      report(error, { event: "player.rating_onboarding.state_failed" });
      setStatus((current) => (current === "ready" ? current : "failed"));
    }
  }, [available, client]);

  useEffect(() => {
    let live = true;
    setSubjects(undefined);
    setStatus(available ? "loading" : "off");
    void loadSettled().then((stored) => {
      if (live) setSettled(stored);
    });
    void reload();
    return () => {
      live = false;
    };
  }, [available, personKey, reload]);

  const self = subjects?.find((subject) => subject.self);
  const pending = Boolean(
    status === "ready" &&
    settled &&
    self &&
    gatedFor !== self.personId &&
    shouldOpenOnLaunch(subjects, settled),
  );

  // Never over the first-open sequence (about 3.5 s from launch).
  const mountedAt = useRef(Date.now());
  const selfId = self?.personId;
  useEffect(() => {
    if (!pending || blocked || !selfId) return;
    const wait = Math.max(0, mountedAt.current + LAUNCH_SETTLE_MS - Date.now());
    const timer = setTimeout(() => {
      setGatedFor(selfId);
      setVisible(true);
    }, wait);
    return () => clearTimeout(timer);
  }, [blocked, pending, selfId]);

  const settle = useCallback((personId: string) => {
    setSettled((current) => {
      const next = new Set(current ?? []);
      next.add(personId);
      void AsyncStorage.setItem(SETTLED_KEY, JSON.stringify([...next])).catch(
        () => undefined,
      );
      return next;
    });
  }, []);

  const open = useCallback(() => {
    if (available) setVisible(true);
  }, [available]);
  const close = useCallback(() => {
    setVisible(false);
    void reload();
  }, [reload]);

  const holding =
    available && (status === "loading" || settled === null || pending);

  return useMemo(
    () => ({
      subjects,
      status,
      visible,
      holding,
      open,
      close,
      settle,
      reload,
      client,
    }),
    [client, close, holding, open, reload, settle, status, subjects, visible],
  );
}

export const RatingOnboardingContext =
  createContext<RatingOnboardingController | null>(null);

/** The shell's onboarding controller; null outside the shell (tests). */
export function useRatingOnboarding(): RatingOnboardingController | null {
  return useContext(RatingOnboardingContext);
}
