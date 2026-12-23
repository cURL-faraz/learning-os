import type { NextConfig } from "next";
import { runnerFrame } from "./scripts/runner-frame";
import { sandboxPolicy, staticFilePolicy } from "./src/security";

const config: NextConfig = {
  poweredByHeader: false,
  reactStrictMode: true,
  // CLAUDE.md is the one file of instructions for agents.
  agentRules: false,
  experimental: { agentUpgrade: false },
  serverExternalPackages: ["@electric-sql/pglite"],
  // Production uses Postgres, so leave the in-process database out of the deployment.
  outputFileTracingExcludes: { "/*": ["node_modules/@electric-sql/**"] },
  headers: () =>
    Promise.resolve([
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=()" },
          { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" },
          { key: "X-Robots-Tag", value: "noindex, nofollow" },
        ],
      },
      {
        source: "/_next/static/:path*",
        headers: [{ key: "Content-Security-Policy", value: staticFilePolicy }],
      },
      {
        source: "/runner/:path*",
        headers: [
          { key: "Content-Security-Policy", value: sandboxPolicy(runnerFrame().scriptHash) },
          { key: "X-Frame-Options", value: "SAMEORIGIN" },
        ],
      },
      {
        // The version is in the address, so these never change.
        source: "/runner/:folder(pyodide-.*)/:file",
        headers: [{ key: "Cache-Control", value: "public, max-age=31536000, immutable" }],
      },
    ]),
};

export default config;
