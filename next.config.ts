import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone", // Creates .next/standalone/server.js for Tauri sidecar
  images: {
    unoptimized: true,  // Avoids Sharp dependency in standalone bundle
  },
  // bcrypt uses native Node.js addons — exclude from webpack bundling
  serverExternalPackages: ["bcrypt"],
  // OAuth discovery addresses that AI clients look up before connecting to /api/mcp
  async rewrites() {
    return [
      { source: "/.well-known/oauth-authorization-server", destination: "/api/oauth/metadata" },
      { source: "/.well-known/oauth-authorization-server/:path*", destination: "/api/oauth/metadata" },
      { source: "/.well-known/oauth-protected-resource", destination: "/api/oauth/resource" },
      { source: "/.well-known/oauth-protected-resource/:path*", destination: "/api/oauth/resource" },
    ];
  },
};

export default nextConfig;
