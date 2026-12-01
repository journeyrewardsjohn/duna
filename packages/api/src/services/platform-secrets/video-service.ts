/**
 * The one place the video generation service's settings are resolved
 * (VAULT). Every reader goes through here: the provider client
 * (../../higgsfield.ts), card backgrounds and logo improvement
 * (../brand/**), Player intelligence (../../player-intelligence.ts) and the
 * Duna Admin page.
 *
 * Order: the values a Super Admin saved in Duna Admin › Video service, then
 * the server settings (`HIGGSFIELD_API_TOKEN`, `HIGGSFIELD_WORKSPACE_ID`,
 * optional `HIGGSFIELD_CARD_VIDEO_MODEL`), so a deployment that already has
 * the settings keeps working and the owner moves over when he likes.
 *
 * Saved values that cannot be read fail closed: the service counts as not
 * connected, and the server settings are NOT used in their place.
 *
 * The service's address comes only from the server (`HIGGSFIELD_API_URL` or
 * the default): it is never taken from a form.
 *
 * Demo mode (no database) resolves from the server settings only; values
 * saved on the demo page are held for the page and never used for a call.
 */
import { usesDemoData } from "../data-source";
import {
  platformSecretKeyProblem,
  PLATFORM_SECRETS_KEY_SETTING,
} from "./crypto";
import {
  describePlatformIntegration,
  markPlatformIntegrationVerified,
  readPlatformIntegration,
  type PlatformSecretUnreadableReason,
} from "./store";

export const DEFAULT_VIDEO_SERVICE_API_URL =
  "https://fnf-api-gw.higgsfield.ai/fnf";
export const DEFAULT_VIDEO_SERVICE_MODEL = "seedance1_5";
const MODEL_PATTERN = /^[a-z0-9_]{2,48}$/;

export type VideoServiceSource = "saved" | "server-setting";

/** Server-side only: holds credentials. Never return or log it. */
export interface VideoServiceSettings {
  readonly apiUrl: string;
  readonly token: string;
  readonly workspaceId: string;
  /** Always a well-formed model name. */
  readonly model: string;
  readonly source: VideoServiceSource;
}

type Environment = Readonly<Record<string, string | undefined>>;

function apiUrl(environment: Environment): string {
  return (
    environment.HIGGSFIELD_API_URL?.trim() || DEFAULT_VIDEO_SERVICE_API_URL
  ).replace(/\/+$/, "");
}

function modelOf(...candidates: (string | undefined)[]): string {
  for (const candidate of candidates) {
    const name = candidate?.trim() ?? "";
    if (MODEL_PATTERN.test(name)) return name;
  }
  return DEFAULT_VIDEO_SERVICE_MODEL;
}

function fromServerSettings(
  environment: Environment,
): VideoServiceSettings | undefined {
  const token = environment.HIGGSFIELD_API_TOKEN?.trim();
  const workspaceId = environment.HIGGSFIELD_WORKSPACE_ID?.trim();
  if (!token || !workspaceId) return undefined;
  return {
    apiUrl: apiUrl(environment),
    token,
    workspaceId,
    model: modelOf(environment.HIGGSFIELD_CARD_VIDEO_MODEL),
    source: "server-setting",
  };
}

/** True when the two server settings both hold a value. */
export function hasVideoServiceServerSettings(
  environment: Environment = process.env,
): boolean {
  return Boolean(fromServerSettings(environment));
}

async function resolve(
  environment: Environment,
  /**
   * The page's own connection test: reads what is saved right now (no
   * memory cache) and, in demo mode, what was saved on the demo page.
   */
  forTest: boolean,
): Promise<VideoServiceSettings | undefined> {
  if (usesDemoData() && !forTest) return fromServerSettings(environment);
  const read = await readPlatformIntegration("videoService", {
    fresh: forTest,
  });
  if (read.state === "none") return fromServerSettings(environment);
  if (read.state === "unreadable") return undefined;
  const token = read.values["videoService.apiToken"];
  const workspaceId = read.values["videoService.workspaceId"];
  if (!token || !workspaceId) return undefined;
  return {
    apiUrl: apiUrl(environment),
    token,
    workspaceId,
    model: modelOf(
      read.values["videoService.model"],
      environment.HIGGSFIELD_CARD_VIDEO_MODEL,
    ),
    source: "saved",
  };
}

/**
 * The settings in use, or undefined when the service is not connected.
 * Saved values first, then the server settings; unreadable saved values
 * mean not connected.
 */
export function resolveVideoServiceSettings(
  environment: Environment = process.env,
): Promise<VideoServiceSettings | undefined> {
  return resolve(environment, false);
}

/** Is the video generation service connected here, from either source? */
export async function isVideoServiceConfigured(): Promise<boolean> {
  return Boolean(await resolveVideoServiceSettings());
}

/** The video model for card backgrounds: a name, not a secret. */
export async function videoServiceModel(): Promise<string> {
  return (
    (await resolveVideoServiceSettings())?.model ??
    modelOf(process.env.HIGGSFIELD_CARD_VIDEO_MODEL)
  );
}

// ------------------------------------------------------- the admin's view

export interface VideoServiceFieldStatus {
  readonly saved: boolean;
  /** Last four characters of a long saved value. */
  readonly endingIn: string | null;
}

/** Everything a Super Admin may see. Holds no credential. */
export interface VideoServiceDetail {
  readonly connected: boolean;
  readonly source: VideoServiceSource | null;
  /** Saved values exist but cannot be read here (fails closed). */
  readonly problem: PlatformSecretUnreadableReason | null;
  /** Both server settings hold a value (the fallback exists). */
  readonly serverSettingPresent: boolean;
  /** Whether values can be saved here, and if not, why. */
  readonly saving:
    | { readonly available: true }
    | {
        readonly available: false;
        readonly reason: "key-not-configured" | "key-invalid";
        /** The NAME of the server setting the owner sets once. */
        readonly setting: string;
      };
  readonly connectedSince: string | null;
  readonly changedByName: string | null;
  readonly changedAt: string | null;
  readonly lastVerifiedAt: string | null;
  readonly apiToken: VideoServiceFieldStatus;
  readonly workspaceId: VideoServiceFieldStatus;
  /** The saved model name (not a secret), if one was saved. */
  readonly savedModel: string | null;
  /** The model in use. */
  readonly model: string;
}

const iso = (value: Date | null | undefined) =>
  value ? value.toISOString() : null;

export async function describeVideoService(
  environment: Environment = process.env,
): Promise<VideoServiceDetail> {
  const { saved, problem } = await describePlatformIntegration("videoService");
  const row = (name: string) => saved.find((entry) => entry.name === name);
  const token = row("videoService.apiToken");
  const workspace = row("videoService.workspaceId");
  const model = row("videoService.model");
  const server = fromServerSettings(environment);
  const usesSaved = saved.length > 0;
  const source: VideoServiceSource | null = usesSaved
    ? problem
      ? null
      : "saved"
    : server
      ? "server-setting"
      : null;
  const keyProblem = usesDemoData()
    ? null
    : platformSecretKeyProblem(environment);
  const required = [token, workspace].filter((entry) => entry !== undefined);
  const latest = [...saved].sort(
    (a, b) => b.setAt.getTime() - a.setAt.getTime(),
  )[0];
  const verified =
    required.length === 2 &&
    required.every((entry) => entry.lastVerifiedAt !== null)
      ? new Date(
          Math.min(...required.map((entry) => entry.lastVerifiedAt!.getTime())),
        )
      : null;
  return {
    connected: source !== null,
    source,
    problem,
    serverSettingPresent: Boolean(server),
    saving: keyProblem
      ? {
          available: false,
          reason:
            keyProblem === "KEY_NOT_CONFIGURED"
              ? "key-not-configured"
              : "key-invalid",
          setting: PLATFORM_SECRETS_KEY_SETTING,
        }
      : { available: true },
    connectedSince: usesSaved
      ? iso(
          new Date(
            Math.min(...required.map((entry) => entry.createdAt.getTime())),
          ),
        )
      : null,
    changedByName: latest?.setByName ?? null,
    changedAt: iso(latest?.setAt),
    lastVerifiedAt: source === "saved" ? iso(verified) : null,
    apiToken: { saved: Boolean(token), endingIn: token?.endingIn ?? null },
    workspaceId: {
      saved: Boolean(workspace),
      endingIn: workspace?.endingIn ?? null,
    },
    savedModel: model?.value ?? null,
    model: modelOf(
      source === "saved" ? (model?.value ?? undefined) : undefined,
      environment.HIGGSFIELD_CARD_VIDEO_MODEL,
    ),
  };
}

// --------------------------------------------------- testing a connection

/**
 * What one read-only call to the service said:
 * - `accepted`: it answered and did not refuse the credentials.
 * - `rejected`: it refused them (not signed in or not allowed).
 * - `unreachable`: no usable answer (network, time-out, the service's fault).
 */
export type VideoServiceCheckOutcome = "accepted" | "rejected" | "unreachable";

/** The seam: the real check calls the service; tests and demo use a fake. */
export type VideoServiceChecker = (credentials: {
  readonly apiUrl: string;
  readonly token: string;
  readonly workspaceId: string;
}) => Promise<VideoServiceCheckOutcome>;

/**
 * The fake check: no network. A token that starts with `fake-rejected` is
 * refused and one that starts with `fake-unreachable` gets no answer;
 * anything else is accepted.
 */
export const fakeVideoServiceChecker: VideoServiceChecker = async ({
  token,
}) =>
  token.startsWith("fake-rejected")
    ? "rejected"
    : token.startsWith("fake-unreachable")
      ? "unreachable"
      : "accepted";

export interface VideoServiceTestResult {
  readonly outcome: VideoServiceCheckOutcome | "nothing-to-test";
  /** Which values were tried. */
  readonly tested: "pasted" | "saved" | "server-setting" | null;
}

/**
 * Tries credentials with one read-only call. Pasted values are tried as
 * given (a missing one is filled from what is in use); with nothing pasted
 * the values in use are tried, and a pass on saved values is recorded as
 * the last successful check. Returns the outcome only.
 */
export async function testVideoServiceConnection(input: {
  readonly pasted?: {
    readonly apiToken?: string;
    readonly workspaceId?: string;
  };
  readonly checker: VideoServiceChecker;
  readonly now: Date;
}): Promise<VideoServiceTestResult> {
  const pastedToken = input.pasted?.apiToken?.trim() || undefined;
  const pastedWorkspace = input.pasted?.workspaceId?.trim() || undefined;
  const current = await resolve(process.env, true);
  const token = pastedToken ?? current?.token;
  const workspaceId = pastedWorkspace ?? current?.workspaceId;
  if (!token || !workspaceId)
    return { outcome: "nothing-to-test", tested: null };
  const pasted = Boolean(pastedToken || pastedWorkspace);
  let outcome: VideoServiceCheckOutcome;
  try {
    outcome = await input.checker({
      apiUrl: current?.apiUrl ?? apiUrl(process.env),
      token,
      workspaceId,
    });
  } catch {
    outcome = "unreachable";
  }
  if (outcome === "accepted" && !pasted && current?.source === "saved") {
    await markPlatformIntegrationVerified("videoService", input.now);
  }
  return {
    outcome,
    tested: pasted ? "pasted" : (current?.source ?? null),
  };
}
