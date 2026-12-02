import type { NextConfig } from "next";
import { buildAppSecurityHeaders } from "./src/server/http/security-headers";

const nextConfig: NextConfig = {
  output: "standalone",
  poweredByHeader: false,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: buildAppSecurityHeaders(),
      },
    ];
  },
};

export default nextConfig;
