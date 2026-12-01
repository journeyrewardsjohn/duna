/**
 * Provider readiness for the owner, mounted as `admin.readiness`.
 *
 * `admin.readiness.providers` is Super Admin only and returns provider names,
 * statuses and the NAMES of missing environment variables, never values. A
 * later package renders it as a "Production readiness" page.
 */
import { router, superAdminProcedure } from "../auth";
import {
  loadProviderReadiness,
  providerReadinessSchema,
  type ProviderReadiness,
} from "../provider-readiness";
import { isVideoServiceConfigured } from "../services/platform-secrets/video-service";

/**
 * The video generation service can also be connected in Duna Admin (Video
 * service), which no server setting shows: count that as configured.
 */
async function withSavedConnections(
  readiness: ProviderReadiness,
): Promise<ProviderReadiness> {
  if (!(await isVideoServiceConfigured())) return readiness;
  return {
    providers: readiness.providers.map((provider) =>
      provider.key === "imageGeneration"
        ? { ...provider, status: "configured" as const, missing: [] }
        : provider,
    ),
  };
}

export const readinessAdminRouter = router({
  providers: superAdminProcedure
    .output(providerReadinessSchema)
    .query(() => withSavedConnections(loadProviderReadiness())),
});
