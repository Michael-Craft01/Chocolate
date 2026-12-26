import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Prevent Prisma client from being bundled by webpack (it uses native binaries)
  serverExternalPackages: ["@prisma/client", "prisma"],
  // Explicit root silences multiple-lockfile warnings in monorepo setups
  turbopack: {
    root: process.cwd(),
  },

  async headers() {
    return [
      {
        source: "/sw.js",
        headers: [
          {
            key: "Cache-Control",
            value: "public, max-age=0, must-revalidate",
          },
          {
            key: "Service-Worker-Allowed",
            value: "/",
          },
        ],
      },
      {
        source: "/manifest.webmanifest",
        headers: [
          {
            key: "Content-Type",
            value: "application/manifest+json",
          },
          {
            key: "Cache-Control",
            value: "public, max-age=3600, must-revalidate",
          },
        ],
      },
    ];
  },
};

export default nextConfig;
