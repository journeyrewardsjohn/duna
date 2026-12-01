/**
 * Health's data and actions (M-HEALTH), in one place for the screen and its
 * detail screens: the dashboard, the age / consent / region policy, a
 * guardian's overview, the Apple Health sync (first import, sync now,
 * resume, foreground refresh) and every write (check-in, share, stop
 * sharing, disconnect, opt in, a guardian's approvals).
 *
 * The server decides who may read what; nothing here widens it. Failures
 * are reported with an event name and a reference only: no reading, answer
 * or note ever reaches a log or an error report.
 *
 * Preview builds get sample data and act on it locally, saying so.
 */
import type {
  HealthCategory,
  HealthCheckInInput,
  HealthDashboard,
  HealthGuardianOverview,
  HealthPolicyEligibility,
  HealthSharingScope,
} from "@duna/api";
import { report } from "@duna/observability";
import * as Crypto from "expo-crypto";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AppState } from "react-native";
import {
  clearAppleHealthCursor,
  getAppleHealthSyncState,
  isAppleHealthAvailable,
  isAppleHealthSyncActive,
  readAppleStorefrontCountry,
  requestAppleHealthAccess,
  startAppleHealthMonitoring,
  syncAppleHealth,
} from "../../../health-kit";
import {
  healthSyncErrorMessage,
  type AppleHealthSyncState,
} from "../../../health-sync-utils";
import { usePlayerRuntime } from "../../../runtime";
import {
  dayIn,
  todaysPlan,
  type ImportStatus,
  type PlanBooking,
  type TodaysPlan,
} from "./health-model";
import {
  previewHealth,
  previewPlan,
  previewVariant,
  type PreviewHealth,
} from "./preview-health";

export type Eligibility = HealthPolicyEligibility & {
  readonly hasConnection: boolean;
};

export interface Failure {
  readonly title: string;
  readonly text: string;
  readonly reference: string;
}

export type Outcome =
  { readonly ok: true } | { readonly ok: false; readonly failure: Failure };

const DONE: Outcome = { ok: true };
const SAMPLE_NOTE = "Sample data: nothing was saved.";
const RESUME_MS = 60_000;
const SHARE_DAYS = 90;

/** Words a person can act on; never the raw transport error. */
function plainText(error: unknown, fallback: string): string {
  const message = error instanceof Error ? error.message : "";
  if (
    /network request failed|failed to fetch|fetch failed|timed? out/i.test(
      message,
    )
  )
    return "Duna could not reach the Health service. Check your connection and try again.";
  if (/unauthorized|\b401\b/i.test(message))
    return "Your Duna session needs to be refreshed. Sign in again, then retry.";
  // A refusal the server wrote for the player (age, region, consent).
  const code = (error as { data?: { code?: string } } | null)?.data?.code;
  if (
    message &&
    code &&
    ["FORBIDDEN", "BAD_REQUEST", "CONFLICT", "NOT_FOUND"].includes(code)
  )
    return message;
  return fallback;
}

function failed(
  error: unknown,
  event: string,
  title: string,
  fallback: string,
): Outcome {
  return {
    ok: false,
    failure: {
      title,
      text: plainText(error, fallback),
      reference: report(error, { event }),
    },
  };
}

export interface ShareInput {
  readonly candidateId: string;
  readonly categories: readonly HealthCategory[];
  readonly scopes: readonly HealthSharingScope[];
}

export interface HealthState {
  readonly preview: boolean;
  readonly now: number;
  readonly timeZone: string;
  readonly today: string;
  /** Apple Health exists on this device (not the simulator's web, not Android). */
  readonly available: boolean;
  readonly dashboard?: HealthDashboard;
  readonly eligibility?: Eligibility;
  readonly guardianOverview?: HealthGuardianOverview;
  readonly loading: boolean;
  /** A fresh answer is on its way; the last one stays readable. */
  readonly refreshing: boolean;
  readonly loadFailure?: Failure;
  /** A sync is running (started by the player or in the background). */
  readonly syncing: boolean;
  /** A write is running. */
  readonly busy: boolean;
  /** The import the player started, phase by phase. */
  readonly importStatus?: ImportStatus;
  /** Why the last sync stopped, in plain words. */
  readonly paused?: string;
  readonly pausedReference?: string;
  readonly records: number;
  readonly historyComplete?: boolean;
  readonly remainingMetrics: number;
  readonly notice?: string;
  readonly plan: TodaysPlan | null;
  /** Share lengths are capped by policy (a junior's is shorter). */
  readonly shareDays: number;
  readonly reload: () => Promise<void>;
  readonly sync: () => Promise<void>;
  readonly connect: (categories: readonly HealthCategory[]) => Promise<Outcome>;
  readonly saveCheckIn: (checkIn: HealthCheckInInput) => Promise<Outcome>;
  readonly share: (input: ShareInput) => Promise<Outcome>;
  readonly revoke: (grantId: string) => Promise<Outcome>;
  readonly disconnect: () => Promise<Outcome>;
  readonly optIn: () => Promise<Outcome>;
  readonly guardianApprove: (minorId: string) => Promise<Outcome>;
  readonly guardianDecide: (
    minorId: string,
    grantId: string,
    decision: "approve" | "deny" | "revoke",
  ) => Promise<Outcome>;
  readonly guardianWithdraw: (minorId: string) => Promise<Outcome>;
  readonly dismissNotice: () => void;
}

/**
 * The last answer, in memory only (never on disk), so a detail pushed over
 * Health opens at once and Health is as it was on the way back. It belongs
 * to one signed-in person and is dropped when that changes.
 */
const memory: {
  owner?: string;
  dashboard?: HealthDashboard;
  eligibility?: Eligibility;
  overview?: HealthGuardianOverview;
  sample?: { readonly variant: string; readonly value: PreviewHealth };
} = {};

export function useHealth(step?: string): HealthState {
  const runtime = usePlayerRuntime();
  const { client, mode } = runtime;
  const preview = mode === "preview";
  const timeZone = useMemo(
    () => Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC",
    [],
  );
  const [now, setNow] = useState(() => Date.now());
  const today = dayIn(now, timeZone);
  const owner = runtime.dashboard?.player.id ?? "signed-in";
  if (memory.owner !== owner) {
    memory.owner = owner;
    memory.dashboard = undefined;
    memory.eligibility = undefined;
    memory.overview = undefined;
  }
  const variant = previewVariant(step);

  const [sample, setSampleState] = useState<PreviewHealth | undefined>(() =>
    preview
      ? memory.sample?.variant === variant
        ? memory.sample.value
        : previewHealth(variant, Date.now(), timeZone)
      : undefined,
  );
  const setSample = useCallback(
    (
      next:
        | PreviewHealth
        | undefined
        | ((current: PreviewHealth | undefined) => PreviewHealth | undefined),
    ) =>
      setSampleState((current) => {
        const value = typeof next === "function" ? next(current) : next;
        memory.sample = value ? { variant, value } : undefined;
        return value;
      }),
    [variant],
  );
  const [dashboard, setDashboardState] = useState(memory.dashboard);
  const [eligibility, setEligibilityState] = useState(memory.eligibility);
  const [guardianOverview, setGuardianOverviewState] = useState(
    memory.overview,
  );
  const setDashboard = useCallback((value: HealthDashboard | undefined) => {
    memory.dashboard = value;
    setDashboardState(value);
  }, []);
  const setEligibility = useCallback((value: Eligibility | undefined) => {
    memory.eligibility = value;
    setEligibilityState(value);
  }, []);
  const setGuardianOverview = useCallback(
    (value: HealthGuardianOverview | undefined) => {
      memory.overview = value;
      setGuardianOverviewState(value);
    },
    [],
  );
  const [storefront, setStorefront] = useState<string>();
  const [loading, setLoading] = useState(!preview && !memory.dashboard);
  const [refreshing, setRefreshing] = useState(false);
  const [loadFailure, setLoadFailure] = useState<Failure>();
  const [syncing, setSyncing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [importStatus, setImportStatus] = useState<ImportStatus | undefined>(
    sample?.importStatus,
  );
  const [paused, setPaused] = useState<string | undefined>(sample?.paused);
  const [pausedReference, setPausedReference] = useState<string>();
  const [syncState, setSyncState] = useState<AppleHealthSyncState>();
  const [resumeQueued, setResumeQueued] = useState(false);
  const [notice, setNotice] = useState<string>();
  const syncInFlight = useRef(false);
  const alive = useRef(true);
  useEffect(
    () => () => {
      alive.current = false;
    },
    [],
  );

  useEffect(() => {
    if (preview) return;
    void getAppleHealthSyncState().then((state) => {
      if (!alive.current) return;
      setSyncState(state);
      if (state && !state.complete) setResumeQueued(true);
    });
  }, [preview]);

  const reload = useCallback(async () => {
    setNow(Date.now());
    if (preview || !client) return;
    // With an answer already on screen this is a refresh, not a first load.
    if (!memory.dashboard) setLoading(true);
    else setRefreshing(true);
    try {
      const country = await readAppleStorefrontCountry();
      const [policy, overview] = await Promise.all([
        client.player.health.eligibility
          .query({ storefrontCountry: country })
          .catch(() => undefined),
        client.player.health.guardianOverview.query().catch(() => undefined),
      ]);
      if (!alive.current) return;
      setStorefront(country);
      setEligibility(policy);
      setGuardianOverview(overview);
      if (policy && !policy.actions["view-own"].allowed) {
        setDashboard(undefined);
        setLoadFailure(undefined);
        return;
      }
      const next = await client.player.healthDashboard.query();
      if (!alive.current) return;
      setDashboard(next);
      setLoadFailure(undefined);
    } catch (error) {
      if (!alive.current) return;
      setLoadFailure({
        title: "Health did not load",
        text: plainText(
          error,
          "Nothing was changed. Your readings are safe; try again in a moment.",
        ),
        reference: report(error, { event: "player.health.load_failed" }),
      });
    } finally {
      if (alive.current) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, [client, preview, setDashboard, setEligibility, setGuardianOverview]);

  useEffect(() => {
    void reload();
  }, [reload]);

  const shown = preview ? sample?.dashboard : dashboard;
  const policy = preview ? sample?.eligibility : eligibility;
  const overview = preview ? sample?.guardianOverview : guardianOverview;
  const enabledCategories = shown?.connection?.enabledCategories;
  // A player under 18 gets the server's short metric list; Apple Health is
  // then asked only for those types.
  const minorMetrics = policy?.minor ? policy.allowedMetrics : undefined;

  useEffect(() => {
    if (!enabledCategories?.length || preview) return;
    let stop: (() => void) | undefined;
    let cancelled = false;
    void startAppleHealthMonitoring(enabledCategories, minorMetrics).then(
      (cleanup) => {
        if (cancelled) cleanup?.();
        else stop = cleanup;
      },
    );
    return () => {
      cancelled = true;
      stop?.();
    };
  }, [enabledCategories, minorMetrics, preview]);

  const performSync = useCallback(
    async (categories: readonly HealthCategory[], announce: boolean) => {
      if (preview || !client) return false;
      if (syncInFlight.current) return false;
      if (isAppleHealthSyncActive()) {
        if (announce)
          setNotice("Your Apple Health history is already coming in.");
        return false;
      }
      syncInFlight.current = true;
      setSyncing(true);
      if (announce) {
        setPaused(undefined);
        setPausedReference(undefined);
        setNotice(undefined);
        setImportStatus({
          phase: "reading",
          imported: 0,
          deleted: 0,
          recordsFound: 0,
        });
      }
      try {
        const result = await syncAppleHealth({
          client,
          categories,
          metrics: minorMetrics,
          maxPages: announce ? undefined : 15,
          onProgress: announce
            ? (progress) =>
                setImportStatus({
                  phase:
                    progress.phase === "reading" && progress.recordsFound === 0
                      ? "reading"
                      : "protecting",
                  imported: progress.imported,
                  deleted: progress.deleted,
                  recordsFound: progress.recordsFound,
                  pages: progress.pages,
                  totalRecordsProcessed: progress.totalRecordsProcessed,
                  remainingMetrics: progress.remainingMetrics,
                })
            : undefined,
        });
        if (!alive.current) return true;
        const done: ImportStatus = {
          phase: "processing",
          imported: result.imported,
          deleted: result.deleted,
          recordsFound: result.recordsFound,
          pages: result.pages,
          totalRecordsProcessed: result.state.recordsProcessed,
          remainingMetrics: result.state.remainingMetrics,
          complete: result.complete,
        };
        if (announce) setImportStatus(done);
        setSyncState(result.state);
        if (!result.complete) setResumeQueued(true);
        await reload();
        if (!alive.current) return true;
        const records = result.state.recordsProcessed.toLocaleString("en-US");
        if (announce) {
          setNotice(
            result.imported > 0 || result.deleted > 0
              ? result.complete
                ? `Apple Health is up to date: ${records} records in.`
                : `${records} records in. Older history keeps coming in by itself.`
              : "Apple Health is connected. No new records came through.",
          );
          setImportStatus({ ...done, phase: "complete" });
          await new Promise((resolve) => setTimeout(resolve, 800));
          if (alive.current) setImportStatus(undefined);
        } else if (result.complete && result.imported > 0) {
          setNotice(`Apple Health is up to date: ${records} records in.`);
        }
        return true;
      } catch (error) {
        if (!alive.current) return false;
        if (announce) {
          setImportStatus(undefined);
          setPaused(healthSyncErrorMessage(error));
          setPausedReference(
            report(error, { event: "player.health.sync_failed" }),
          );
        } else {
          setResumeQueued(true);
        }
        return false;
      } finally {
        syncInFlight.current = false;
        if (alive.current) setSyncing(false);
      }
    },
    [client, minorMetrics, preview, reload],
  );

  // Older history resumes a minute later while the screen is open.
  useEffect(() => {
    if (!resumeQueued || syncing || !enabledCategories?.length || preview)
      return;
    const timer = setTimeout(() => {
      setResumeQueued(false);
      void performSync(enabledCategories, false);
    }, RESUME_MS);
    return () => clearTimeout(timer);
  }, [enabledCategories, performSync, preview, resumeQueued, syncing]);

  // Coming back to Duna picks up what the watch wrote meanwhile.
  useEffect(() => {
    const subscription = AppState.addEventListener("change", (state) => {
      if (state !== "active") return;
      setNow(Date.now());
      if (enabledCategories?.length && !preview)
        void performSync(enabledCategories, false);
    });
    return () => subscription.remove();
  }, [enabledCategories, performSync, preview]);

  /** Sample data only: change it locally and say nothing was saved. */
  const actOnSample = useCallback(
    (change: (current: PreviewHealth) => PreviewHealth): Outcome => {
      setSample((current) => (current ? change(current) : current));
      setNotice(SAMPLE_NOTE);
      return DONE;
    },
    [],
  );

  const write = useCallback(
    async (
      action: () => Promise<unknown>,
      event: string,
      title: string,
      fallback: string,
      done?: string,
    ): Promise<Outcome> => {
      setBusy(true);
      try {
        await action();
        if (!alive.current) return DONE;
        if (done) setNotice(done);
        await reload();
        return DONE;
      } catch (error) {
        return failed(error, event, title, fallback);
      } finally {
        if (alive.current) setBusy(false);
      }
    },
    [reload],
  );

  const sync = useCallback(async () => {
    if (preview) {
      setSyncing(true);
      setPaused(undefined);
      await new Promise((resolve) => setTimeout(resolve, 1_200));
      if (!alive.current) return;
      setSyncing(false);
      setNow(Date.now());
      setSample((current) =>
        current?.dashboard.connection
          ? {
              ...current,
              paused: undefined,
              dashboard: {
                ...current.dashboard,
                connection: {
                  ...current.dashboard.connection,
                  lastSyncedAt: new Date().toISOString(),
                },
              },
            }
          : current,
      );
      return;
    }
    await performSync(
      enabledCategories?.length ? enabledCategories : ["heart", "recovery"],
      true,
    );
  }, [enabledCategories, performSync, preview]);

  const connect = useCallback(
    async (chosen: readonly HealthCategory[]): Promise<Outcome> => {
      const categories = policy
        ? chosen.filter((category) =>
            policy.allowedCategories.includes(category),
          )
        : chosen;
      const refused = policy && !policy.actions.sync.allowed;
      if (refused)
        return {
          ok: false,
          failure: {
            title: "Duna Health is not available yet",
            text:
              policy.actions.sync.message ?? "Duna Health is not available.",
            reference: "",
          },
        };
      if (preview) {
        const start: ImportStatus = {
          phase: "permission",
          imported: 0,
          deleted: 0,
          recordsFound: 0,
        };
        setImportStatus(start);
        const steps: readonly ImportStatus[] = [
          { ...start, phase: "reading", recordsFound: 400, pages: 0 },
          {
            ...start,
            phase: "protecting",
            imported: 1_200,
            recordsFound: 1_600,
            totalRecordsProcessed: 1_600,
            pages: 3,
          },
          {
            ...start,
            phase: "processing",
            imported: 2_800,
            recordsFound: 2_800,
            totalRecordsProcessed: 2_800,
          },
        ];
        for (const status of steps) {
          await new Promise((resolve) => setTimeout(resolve, 1_100));
          if (!alive.current) return DONE;
          setImportStatus(status);
        }
        await new Promise((resolve) => setTimeout(resolve, 900));
        if (!alive.current) return DONE;
        setImportStatus(undefined);
        setSample(previewHealth("fresh", Date.now(), timeZone));
        setNotice(
          "Sample data: Apple's permission sheet opens on an installed iPhone build.",
        );
        return DONE;
      }
      setBusy(true);
      setPaused(undefined);
      setNotice(undefined);
      setImportStatus({
        phase: "permission",
        imported: 0,
        deleted: 0,
        recordsFound: 0,
      });
      try {
        await requestAppleHealthAccess(categories, minorMetrics);
        await performSync(categories, true);
        return DONE;
      } catch (error) {
        if (alive.current) setImportStatus(undefined);
        return failed(
          error,
          "player.health.connect_failed",
          "Apple Health did not connect",
          "Apple Health access could not be requested. Nothing was changed.",
        );
      } finally {
        if (alive.current) setBusy(false);
      }
    },
    [minorMetrics, performSync, policy, preview, timeZone],
  );

  const saveCheckIn = useCallback(
    async (checkIn: HealthCheckInInput): Promise<Outcome> => {
      if (preview || !client)
        return actOnSample((current) => ({
          ...current,
          dashboard: {
            ...current.dashboard,
            latestCheckIn: { ...checkIn, updatedAt: new Date().toISOString() },
          },
        }));
      return write(
        () =>
          client.player.saveHealthCheckIn.mutate({
            checkIn,
            storefrontCountry: storefront,
            idempotencyKey: Crypto.randomUUID(),
          }),
        "player.health.check_in_failed",
        "Your check-in was not saved",
        "Nothing was changed. Try again in a moment.",
      );
    },
    [actOnSample, client, preview, storefront, write],
  );

  const shareDays = Math.min(SHARE_DAYS, policy?.maxGrantDays ?? SHARE_DAYS);

  const share = useCallback(
    async (input: ShareInput): Promise<Outcome> => {
      const candidate = shown?.candidates.find(
        (item) => item.id === input.candidateId,
      );
      if (!candidate)
        return {
          ok: false,
          failure: {
            title: "Choose who to share with",
            text: "That person is no longer on your list.",
            reference: "",
          },
        };
      const expiresAt = new Date(
        Date.now() + shareDays * 86_400_000,
      ).toISOString();
      if (preview || !client)
        return actOnSample((current) => ({
          ...current,
          dashboard: {
            ...current.dashboard,
            grants: [
              ...current.dashboard.grants.filter(
                (grant) => grant.audience.id !== candidate.id,
              ),
              {
                id: Crypto.randomUUID(),
                audience: candidate,
                categories: [...input.categories],
                scopes: [...input.scopes],
                expiresAt,
                createdAt: new Date().toISOString(),
              },
            ],
          },
        }));
      setBusy(true);
      try {
        const created = await client.player.createHealthSharingGrant.mutate({
          kind: candidate.kind,
          personId: candidate.personId,
          organizationId: candidate.organizationId,
          categories: [...input.categories],
          scopes: [...input.scopes],
          expiresAt,
          storefrontCountry: storefront,
          idempotencyKey: Crypto.randomUUID(),
        });
        if (!alive.current) return DONE;
        setNotice(
          created.approvalStatus === "pending"
            ? `Request sent. ${candidate.label} sees nothing until your parent or guardian approves.`
            : `Shared with ${candidate.label} for ${shareDays} days.`,
        );
        await reload();
        return DONE;
      } catch (error) {
        return failed(
          error,
          "player.health.share_failed",
          "Nothing was shared",
          "Sharing did not go through. Nobody new can see your Health.",
        );
      } finally {
        if (alive.current) setBusy(false);
      }
    },
    [actOnSample, client, preview, reload, shareDays, shown, storefront],
  );

  const revoke = useCallback(
    async (grantId: string): Promise<Outcome> => {
      if (preview || !client)
        return actOnSample((current) => ({
          ...current,
          dashboard: {
            ...current.dashboard,
            grants: current.dashboard.grants.filter(
              (grant) => grant.id !== grantId,
            ),
          },
        }));
      return write(
        () =>
          client.player.revokeHealthSharingGrant.mutate({
            grantId,
            idempotencyKey: Crypto.randomUUID(),
          }),
        "player.health.revoke_failed",
        "Sharing was not stopped",
        "They can still see what you shared. Try again.",
        "Sharing stopped. They can no longer see your Health.",
      );
    },
    [actOnSample, client, preview, write],
  );

  const disconnect = useCallback(async (): Promise<Outcome> => {
    if (preview || !client) {
      setSample(previewHealth("not-connected", Date.now(), timeZone));
      setNotice(SAMPLE_NOTE);
      return DONE;
    }
    return write(
      async () => {
        await client.player.disconnectHealth.mutate({
          idempotencyKey: Crypto.randomUUID(),
        });
        await clearAppleHealthCursor();
        if (alive.current) setSyncState(undefined);
      },
      "player.health.disconnect_failed",
      "Apple Health is still connected",
      "Nothing was deleted. Try again.",
      "Disconnected. Duna deleted what it imported and ended all sharing.",
    );
  }, [client, preview, timeZone, write]);

  const optIn = useCallback(async (): Promise<Outcome> => {
    if (!policy) return DONE;
    if (preview || !client)
      return actOnSample((current) =>
        current.eligibility
          ? {
              ...current,
              eligibility: {
                ...current.eligibility,
                consent: { ...current.eligibility.consent, teenOptedIn: true },
              },
            }
          : current,
      );
    return write(
      () =>
        client.player.health.optIn.mutate({
          policyVersion: policy.policyVersion,
          idempotencyKey: Crypto.randomUUID(),
        }),
      "player.health.opt_in_failed",
      "Duna Health was not turned on",
      "Your choice was not saved. Try again.",
      policy.consent.guardianApproved
        ? "Duna Health is on. Choose your Apple Health data next."
        : "Thanks. Your parent or guardian now approves in their own Duna account.",
    );
  }, [actOnSample, client, policy, preview, write]);

  const guardianApprove = useCallback(
    async (minorId: string): Promise<Outcome> => {
      if (!overview) return DONE;
      if (preview || !client) return actOnSample((current) => current);
      return write(
        () =>
          client.player.health.guardianApprove.mutate({
            minorId,
            policyVersion: overview.policyVersion,
            idempotencyKey: Crypto.randomUUID(),
          }),
        "player.health.guardian_approve_failed",
        "Your approval was not saved",
        "Nothing changed for your junior. Try again.",
        "Approved. You will see sharing requests here; you never see their Health values.",
      );
    },
    [actOnSample, client, overview, preview, write],
  );

  const guardianDecide = useCallback(
    async (
      minorId: string,
      grantId: string,
      decision: "approve" | "deny" | "revoke",
    ): Promise<Outcome> => {
      if (!overview) return DONE;
      if (preview || !client)
        return actOnSample((current) =>
          current.guardianOverview
            ? {
                ...current,
                guardianOverview: {
                  ...current.guardianOverview,
                  minors: current.guardianOverview.minors.map((minor) =>
                    minor.personId !== minorId
                      ? minor
                      : {
                          ...minor,
                          grants:
                            decision === "approve"
                              ? minor.grants.map((grant) =>
                                  grant.id === grantId
                                    ? {
                                        ...grant,
                                        approvalStatus: "approved" as const,
                                      }
                                    : grant,
                                )
                              : minor.grants.filter(
                                  (grant) => grant.id !== grantId,
                                ),
                        },
                  ),
                },
              }
            : current,
        );
      return write(
        () =>
          client.player.health.guardianDecideGrant.mutate({
            minorId,
            grantId,
            decision,
            policyVersion: overview.policyVersion,
            idempotencyKey: Crypto.randomUUID(),
          }),
        "player.health.guardian_decision_failed",
        "Your answer was not saved",
        "Nothing changed. Try again.",
        decision === "approve"
          ? "Approved until the date shown."
          : decision === "deny"
            ? "Declined. Nothing is shared."
            : "Sharing stopped.",
      );
    },
    [actOnSample, client, overview, preview, write],
  );

  const guardianWithdraw = useCallback(
    async (minorId: string): Promise<Outcome> => {
      if (preview || !client)
        return actOnSample((current) =>
          current.guardianOverview
            ? {
                ...current,
                guardianOverview: {
                  ...current.guardianOverview,
                  minors: current.guardianOverview.minors.filter(
                    (minor) => minor.personId !== minorId,
                  ),
                },
              }
            : current,
        );
      return write(
        () =>
          client.player.health.guardianWithdraw.mutate({
            minorId,
            idempotencyKey: Crypto.randomUUID(),
          }),
        "player.health.guardian_withdraw_failed",
        "Duna Health is still on",
        "Nothing was turned off or deleted. Try again.",
        "Duna Health is off and deletion is scheduled.",
      );
    },
    [actOnSample, client, preview, write],
  );

  const bookings: readonly PlanBooking[] = preview
    ? previewPlan(now)
    : (runtime.dashboard?.bookings ?? []);
  const plan = useMemo(
    () => todaysPlan(bookings, now, timeZone),
    // The list is rebuilt on every runtime refresh; its length and the
    // minute are what can change the answer.
    [bookings.length, now, timeZone],
  );

  const records = preview
    ? (sample?.records ?? 0)
    : Math.max(
        shown?.connection?.importedSampleCount ?? 0,
        syncState?.recordsProcessed ?? 0,
      );

  return {
    preview,
    now,
    timeZone,
    today,
    available: preview || isAppleHealthAvailable(),
    dashboard: shown,
    eligibility: policy,
    guardianOverview: overview,
    loading,
    refreshing,
    loadFailure,
    syncing,
    busy,
    importStatus,
    paused: preview ? (sample?.paused ?? paused) : paused,
    pausedReference,
    records,
    historyComplete: preview ? sample?.historyComplete : syncState?.complete,
    remainingMetrics: preview
      ? (sample?.importStatus?.remainingMetrics?.length ?? 0)
      : (syncState?.remainingMetrics.length ?? 0),
    notice,
    plan,
    shareDays,
    reload,
    sync,
    connect,
    saveCheckIn,
    share,
    revoke,
    disconnect,
    optIn,
    guardianApprove,
    guardianDecide,
    guardianWithdraw,
    dismissNotice: () => setNotice(undefined),
  };
}
