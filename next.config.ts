import type { NextConfig } from "next";
import { xRobotsTagRules } from "./src/shared/seo";

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  /** X-Robots-Tag: noindex on every response (D-031). */
  async headers() {
    return xRobotsTagRules();
  },
};

export default nextConfig;
