import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  serverExternalPackages: ["node:sqlite"],
  outputFileTracingIncludes: {
    "/": ["./data/service-usage.json"],
    "/api/**/*": ["./data/service-usage.json"],
  },
};

export default nextConfig;
