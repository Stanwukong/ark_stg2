import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // cacheComponents is left off: every page is per-user, so there is little to cache.
  // Vercel refuses request bodies above 4.5 MB, so uploads stop below that.
  experimental: { serverActions: { bodySizeLimit: "4mb" } },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
