/**
 * The one way Duna reaches a language model: Vercel AI Gateway.
 *
 * Every model call (agents and plain requests, in the API and in the apps)
 * resolves its credential, address, model id and gateway options here, so a
 * call can never fall back to a provider key the environment does not hold.
 * Pure: reads the environment it is given, makes no request.
 */

export const AI_GATEWAY_BASE_URL = "https://ai-gateway.vercel.sh/v1";
export const AI_GATEWAY_RESPONSES_URL = `${AI_GATEWAY_BASE_URL}/responses`;
export const AI_GATEWAY_TRANSCRIPTIONS_URL = `${AI_GATEWAY_BASE_URL}/audio/transcriptions`;

type Env = Readonly<Record<string, string | undefined>>;

export type AiGatewayCredentialSource = "api-key" | "oidc";

const read = (env: Env, name: string) => env[name]?.trim() || undefined;

/**
 * A scoped Gateway key is the durable production credential. The Vercel OIDC
 * token (the request's own, or the deployment's) is the zero-config fallback,
 * so a missing runtime header never disables a new deployment.
 */
export function resolveAiGatewayCredentialSource(
  requestOidcToken?: string,
  env: Env = process.env,
): AiGatewayCredentialSource | undefined {
  if (
    read(env, "VERCEL_AI_GATEWAY_API_KEY") ||
    read(env, "AI_GATEWAY_API_KEY")
  ) {
    return "api-key";
  }
  if (requestOidcToken?.trim() || read(env, "VERCEL_OIDC_TOKEN")) return "oidc";
  return undefined;
}

export function resolveAiGatewayCredential(
  requestOidcToken?: string,
  env: Env = process.env,
): string | undefined {
  return (
    read(env, "VERCEL_AI_GATEWAY_API_KEY") ||
    read(env, "AI_GATEWAY_API_KEY") ||
    requestOidcToken?.trim() ||
    read(env, "VERCEL_OIDC_TOKEN")
  );
}

/** Gateway model ids carry their creator: a bare id is an OpenAI model. */
export function aiGatewayModelId(value: string): string {
  const id = value.trim();
  return id.includes("/") ? id : `openai/${id}`;
}

/**
 * Sibling models the gateway may try, in order, when the first one fails or
 * is unavailable. Only ids confirmed in the gateway catalog are listed; a
 * model outside a family gets no automatic fallback.
 */
const FALLBACK_FAMILIES: readonly (readonly string[])[] = [
  ["openai/gpt-6.1-sol", "openai/gpt-6-sol", "openai/gpt-5.6-sol"],
];

/**
 * `AI_GATEWAY_FALLBACK_MODELS` (comma-separated ids, or `off`) replaces the
 * built-in list for every call.
 */
export function aiGatewayFallbackModels(
  model: string,
  env: Env = process.env,
): string[] {
  const primary = aiGatewayModelId(model);
  const configured = read(env, "AI_GATEWAY_FALLBACK_MODELS");
  if (configured?.toLowerCase() === "off") return [];
  const candidates = configured
    ? configured.split(",").map((id) => id.trim())
    : (FALLBACK_FAMILIES.find((family) => family.includes(primary)) ?? []);
  return [
    ...new Set(
      candidates
        .filter(Boolean)
        .map(aiGatewayModelId)
        .filter((id) => id !== primary),
    ),
  ].slice(0, 3);
}

export interface AiGatewayOptions {
  readonly models?: readonly string[];
  readonly tags?: readonly string[];
  readonly zeroDataRetention?: true;
}

export interface AiGatewayCall {
  /** The model in use; picks its fallback models. */
  readonly model?: string;
  /**
   * Route only to providers that keep nothing. Used where a minor's words
   * may be in the request; the gateway refuses rather than route elsewhere.
   */
  readonly zeroDataRetention?: boolean;
}

/**
 * What rides in `providerOptions.gateway`: fallback models, and one
 * `feature:` tag so spend and failures can be read per feature in the
 * gateway's reporting. No person is ever identified to the gateway.
 * `AI_GATEWAY_TAGS=off` drops the tag.
 */
export function aiGatewayOptions(
  feature: string,
  call: AiGatewayCall = {},
  env: Env = process.env,
): AiGatewayOptions {
  const models = call.model ? aiGatewayFallbackModels(call.model, env) : [];
  const tagged = read(env, "AI_GATEWAY_TAGS")?.toLowerCase() !== "off";
  return {
    ...(models.length > 0 ? { models } : {}),
    ...(tagged ? { tags: [`feature:${feature}`] } : {}),
    ...(call.zeroDataRetention ? { zeroDataRetention: true as const } : {}),
  };
}

/** A Responses request body, made ready for the gateway. */
export function aiGatewayBody<T extends { readonly model: string }>(
  feature: string,
  body: T,
  env: Env = process.env,
): T & { readonly providerOptions?: { readonly gateway: AiGatewayOptions } } {
  const model = aiGatewayModelId(body.model);
  const gateway = aiGatewayOptions(feature, { model }, env);
  return {
    ...body,
    model,
    ...(Object.keys(gateway).length > 0
      ? { providerOptions: { gateway } }
      : {}),
  };
}
