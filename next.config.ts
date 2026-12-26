import type { NextConfig } from "next";

const config: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  // CLAUDE.md is maintained by hand.
  agentRules: false,
  experimental: { agentUpgrade: false },
  // Next.js would print action arguments in development, including buyer emails.
  logging: { serverFunctions: false },
  // Bundling pg breaks its optional native import.
  serverExternalPackages: ["pg"],
};

export default config;
