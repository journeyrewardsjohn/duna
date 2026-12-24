import { withSentryConfig } from "@sentry/nextjs/config";
import { withEve } from "eve/next";
import { imageLibraryFiles } from "../../scripts/image-library-files.mjs";

/** @type {import('next').NextConfig} */
const nextConfig = {
  allowedDevOrigins: ["127.0.0.1"],
  // The dev server would otherwise print every server action's arguments
  // to the terminal. HQ's actions carry message bodies, personal details
  // and (Duna Admin › Video service) pasted credentials: never log them.
  logging: { serverFunctions: false },
  poweredByHeader: false,
  reactStrictMode: true,
  transpilePackages: [
    "@duna/api",
    "@duna/core",
    "@duna/db",
    "@duna/league-engine",
    "@duna/pricing",
    "@duna/rating",
    "@duna/scheduling",
    "@duna/tideline-core",
    "@duna/ui",
  ],
  // Club setup and the brand job draw logos and photos.
  outputFileTracingIncludes: {
    "/**": imageLibraryFiles(import.meta.dirname),
  },
  experimental: {
    optimizePackageImports: ["lucide-react"],
    // HQ has two root layouts, app/(legacy) and app/(next)
    // (docs/design/hq-shell.md), so an unmatched address is answered by
    // app/global-not-found.tsx.
    globalNotFound: true,
  },
};

/**
 * Sentry build integration. Source maps are uploaded only when the owner has
 * set SENTRY_AUTH_TOKEN, SENTRY_ORG and SENTRY_PROJECT; otherwise the build is
 * unchanged apart from the SDK. Sentry's build telemetry is off, and its
 * build-time auto-instrumentation is off because Duna reports through
 * instrumentation.ts (one path, one redaction layer).
 */
const sentryUpload = Boolean(
  process.env.SENTRY_AUTH_TOKEN &&
  process.env.SENTRY_ORG &&
  process.env.SENTRY_PROJECT,
);

const sentryBuildOptions = {
  org: process.env.SENTRY_ORG,
  project: process.env.SENTRY_PROJECT,
  authToken: process.env.SENTRY_AUTH_TOKEN,
  silent: !process.env.CI,
  telemetry: false,
  sourcemaps: {
    disable: !sentryUpload,
    deleteSourcemapsAfterUpload: true,
  },
  release: { create: sentryUpload, finalize: sentryUpload },
  widenClientFileUpload: sentryUpload,
  webpack: {
    autoInstrumentServerFunctions: false,
    autoInstrumentMiddleware: false,
    autoInstrumentAppDirectory: false,
  },
};

export default withSentryConfig(withEve(nextConfig), sentryBuildOptions);
