import { readFileSync } from "node:fs";
import { withSentryConfig } from "@sentry/nextjs/config";
import { imageLibraryFiles } from "../../scripts/image-library-files.mjs";

/**
 * Each legal document has its own address at the root of the site (`/terms`,
 * `/eula`). The pages are built at `/legal/<slug>` from the same index.
 */
const legalSlugs = JSON.parse(
  readFileSync(new URL("./content/legal/index.json", import.meta.url), "utf8"),
).documents.map((document) => document.slug);
const legalSlugPattern = `:slug(${legalSlugs.join("|")})`;

/** @type {import('next').NextConfig} */
const nextConfig = {
  allowedDevOrigins: ["127.0.0.1"],
  poweredByHeader: false,
  reactStrictMode: true,
  transpilePackages: [
    "@duna/api",
    "@duna/core",
    "@duna/pricing",
    "@duna/tideline-core",
    "@duna/ui",
    "@duna/rating",
    "@duna/league-engine",
    "@duna/scheduling",
  ],
  // The video encoder for a shared moment's link preview is a program, not
  // a module: it is left outside the bundle and shipped with the one route
  // that runs it (app/(next)/s/[token]/video.mp4), never with the others.
  serverExternalPackages: ["ffmpeg-static"],
  outputFileTracingIncludes: {
    // Shared pictures and club logos are drawn on the server.
    "/**": imageLibraryFiles(import.meta.dirname),
    "/s/\\[token\\]/video.mp4": ["./node_modules/ffmpeg-static/ffmpeg"],
  },
  experimental: {
    optimizePackageImports: ["lucide-react"],
    // The web app's root layout lives in a route group, app/(next)
    // (docs/design/web-shell.md), so an unmatched address is answered by
    // app/global-not-found.tsx.
    globalNotFound: true,
  },
  images: {
    // AVIF first, WebP for browsers without it (docs/design/website.md §6).
    formats: ["image/avif", "image/webp"],
  },
  async redirects() {
    return [
      // The addresses the documents had before, and the short form for refunds.
      {
        source: `/legal/${legalSlugPattern}/draft`,
        destination: "/:slug",
        permanent: true,
      },
      {
        source: `/legal/${legalSlugPattern}`,
        destination: "/:slug",
        permanent: true,
      },
      {
        source: "/refunds",
        destination: "/booking-and-refunds",
        permanent: true,
      },
    ];
  },
  async rewrites() {
    return [
      {
        source: `/${legalSlugPattern}`,
        destination: "/legal/:slug",
      },
      {
        // Duna's presentation for clubs: a self-contained page in public/,
        // shared by link (see the noindex header below).
        source: "/pres/clubs-overview",
        destination: "/pres/clubs-overview/index.html",
      },
    ];
  },
  async headers() {
    return [
      {
        // Presentations are shared by link and stay out of search. They are
        // not disallowed in robots.ts, because a crawler has to be able to
        // fetch the page to see this header.
        source: "/pres/:path*",
        headers: [{ key: "X-Robots-Tag", value: "noindex, nofollow" }],
      },
      {
        // The public site's loops and photographs are served by name, not by
        // content hash, so they cannot be immutable. A day in the browser and
        // a week of stale-while-revalidate instead of `max-age=0`, which made
        // every visit re-check every loop (docs/design/website-performance.md).
        source: "/site/:file*",
        headers: [
          {
            key: "Cache-Control",
            value: "public, max-age=86400, stale-while-revalidate=604800",
          },
        ],
      },
    ];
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

export default withSentryConfig(nextConfig, sentryBuildOptions);
