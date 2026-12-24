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
    label: "API key",
    description:
      "The API key copied from the Higgsfield console, pasted as-is (card backgrounds, logo improvement, player media, offer covers).",
    required: true,
    sensitive: true,
    serverSetting: "HF_CREDENTIALS",
    // Printable, no spaces: the console's key-id:secret pair fits as copied.
    pattern: /^[\x21-\x7e]{16,512}$/,
  },
  "videoService.model": {
    integration: "videoService",
    label: "video model",
    description:
      "The video model for card backgrounds (optional): one of the supported endpoints.",
    required: false,
    sensitive: false,
    serverSetting: "HIGGSFIELD_CARD_VIDEO_MODEL",
    pattern: /^[a-z0-9][a-z0-9.-]*(\/[a-z0-9][a-z0-9.-]*){1,3}$/,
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
