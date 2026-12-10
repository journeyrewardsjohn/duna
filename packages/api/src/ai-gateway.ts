import { OpenAIProvider, Runner } from "@openai/agents";
import {
  AI_GATEWAY_BASE_URL,
  aiGatewayOptions,
  resolveAiGatewayCredential,
} from "@duna/core/ai-gateway";

export interface AiGatewayRunnerInput {
  /** Short name of the product feature, used as the gateway's `feature:` tag. */
  readonly feature: string;
  /** The model the agents on this runner use; picks its fallback models. */
  readonly model?: string;
  /** Route only to providers that keep nothing (a minor may be present). */
  readonly zeroDataRetention?: boolean;
  /** The request's own Vercel OIDC token, when the caller has one. */
  readonly requestOidcToken?: string;
}

/** The provider every agent uses. A bare model name resolves through it. */
export function createAiGatewayProvider(credential: string): OpenAIProvider {
  return new OpenAIProvider({
    apiKey: credential,
    baseURL: AI_GATEWAY_BASE_URL,
    useResponses: true,
    cacheResponsesWebSocketModels: false,
  });
}

/**
 * The only way to run an agent. The provider is bound to the Runner: the
 * agents library ignores a provider passed to a single `run()` call and
 * then looks for an OpenAI key, which Duna's environments do not hold.
 * Answers undefined when Duna's AI is not configured here.
 */
export function createAiGatewayRunner(
  input: AiGatewayRunnerInput,
): Runner | undefined {
  const credential = resolveAiGatewayCredential(input.requestOidcToken);
  return credential ? aiGatewayRunnerFor(credential, input) : undefined;
}

/** The same Runner for a caller that already resolved its credential. */
export function aiGatewayRunnerFor(
  credential: string,
  input: Pick<AiGatewayRunnerInput, "feature" | "model" | "zeroDataRetention">,
): Runner {
  const gateway = aiGatewayOptions(input.feature, {
    model: input.model,
    zeroDataRetention: input.zeroDataRetention,
  });
  return new Runner({
    modelProvider: createAiGatewayProvider(credential),
    ...(Object.keys(gateway).length > 0
      ? { modelSettings: { providerData: { providerOptions: { gateway } } } }
      : {}),
    tracingDisabled: true,
    traceIncludeSensitiveData: false,
  });
}
