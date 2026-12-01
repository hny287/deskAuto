import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Server-only packages with native or dynamic requires: load them from node_modules, don't bundle them.
  serverExternalPackages: ["dockerode", "ssh2", "cpu-features", "playwright-core", "@mastra/core", "@mastra/memory", "@mastra/libsql", "@mastra/mcp"],
};

export default nextConfig;
