import type { NextConfig } from 'next';
import { existsSync } from 'node:fs';

/*
 * SITE_ONLY=1 builds only the public website and docs. The application's route files are named page.app.tsx,
 * route.app.ts, layout.app.tsx, middleware.app.ts, instrumentation.app.ts: they are routes only when "app.tsx" /
 * "app.ts" is a page extension, so with SITE_ONLY they are never compiled. The site's own "/" (page.site.tsx) is a
 * route only in that mode.
 */
const SITE_ONLY = ['1', 'true'].includes(process.env.SITE_ONLY ?? '');
// STATIC=1 (with SITE_ONLY) exports plain files for static hosting such as GitHub Pages; BASE_PATH serves it under a
// sub-path (e.g. /deskAuto).
const STATIC = SITE_ONLY && ['1', 'true'].includes(process.env.STATIC ?? '');
// A static export does its work in .next even with distDir set, so on a server it would overwrite the deployed
// application. It runs in CI (the GitHub Pages workflow); locally only after removing .next on purpose.
if (STATIC && !process.env.CI && existsSync('.next/BUILD_ID')) {
  throw new Error('STATIC=1 would overwrite the application build in .next. Run it in CI, or delete .next first if this machine serves no app.');
}

const nextConfig: NextConfig = {
  // Server-only packages with native or dynamic requires: load them from node_modules, don't bundle them.
  serverExternalPackages: ['dockerode', 'ssh2', 'cpu-features', 'playwright-core', '@mastra/core', '@mastra/memory', '@mastra/libsql', '@mastra/mcp'],
  distDir: SITE_ONLY ? '.next-site' : '.next', // the site build never overwrites the app's
  typescript: { tsconfigPath: SITE_ONLY ? 'tsconfig.site.json' : 'tsconfig.json' }, // each build checks its own route types
  pageExtensions: SITE_ONLY ? ['site.tsx', 'tsx', 'ts'] : ['app.tsx', 'app.ts', 'tsx', 'ts'],
  ...(STATIC && { output: 'export' as const, trailingSlash: true, basePath: process.env.BASE_PATH || undefined, images: { unoptimized: true } }),
  // For the site: plain <img> paths need the base path; the static copy has no app to sign in to.
  env: { NEXT_PUBLIC_BASE_PATH: STATIC ? process.env.BASE_PATH ?? '' : '', NEXT_PUBLIC_SITE_STATIC: STATIC ? '1' : '' },
};

export default nextConfig;
