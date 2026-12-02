/**
 * The platform secrets Duna knows by name (VAULT). A secret that is not in
 * this registry cannot be saved or read. To hold another integration's
 * credential later, add its entries here and build its page; nothing else in
 * the store changes.
 *
 * `sensitive: false` marks a value that is a name, not a credential (a model
 * name): it is sealed like the rest but may be shown back to a Super Admin.
 */
export interface PlatformSecretDefinition {
  /** The integration this value belongs to; saved and removed together. */
  readonly integration: string;
  /** Its short name in a sentence: "the token". */
  readonly label: string;
  /** What it is, for staff. */
  readonly description: string;
  /** Without it the integration is not connected. */
  readonly required: boolean;
  readonly sensitive: boolean;
  /** The server setting used when nothing is saved here. */
  readonly serverSetting: string;
  /** The shape a pasted value must have. Never echoed in an error. */
  readonly pattern: RegExp;
}

export const platformSecretRegistry = {
  "videoService.apiToken": {
    integration: "videoService",
    label: "token",
    description:
      "The API token of the video generation service account (card backgrounds, logo improvement, player media).",
    required: true,
    sensitive: true,
    serverSetting: "HIGGSFIELD_API_TOKEN",
    // Printable, no spaces: tokens, UUIDs and key-id:secret pairs all fit.
    pattern: /^[\x21-\x7e]{16,512}$/,
  },
  "videoService.workspaceId": {
    integration: "videoService",
    label: "workspace id",
    description:
      "The workspace the video generation service bills and runs in.",
    required: true,
    sensitive: true,
    serverSetting: "HIGGSFIELD_WORKSPACE_ID",
    pattern: /^[A-Za-z0-9_-]{6,128}$/,
  },
  "videoService.model": {
    integration: "videoService",
    label: "model name",
    description: "The video model's name for card backgrounds (optional).",
    required: false,
    sensitive: false,
    serverSetting: "HIGGSFIELD_CARD_VIDEO_MODEL",
    pattern: /^[a-z0-9_]{2,48}$/,
  },
} as const satisfies Readonly<Record<string, PlatformSecretDefinition>>;

export type PlatformSecretName = keyof typeof platformSecretRegistry;
export type PlatformIntegration =
  (typeof platformSecretRegistry)[PlatformSecretName]["integration"];

export const platformSecretNames = Object.freeze(
  Object.keys(platformSecretRegistry) as PlatformSecretName[],
);

export function isPlatformSecretName(
  value: string,
): value is PlatformSecretName {
  return Object.hasOwn(platformSecretRegistry, value);
}

export function secretNamesOf(
  integration: PlatformIntegration,
): PlatformSecretName[] {
  return platformSecretNames.filter(
    (name) => platformSecretRegistry[name].integration === integration,
  );
}
