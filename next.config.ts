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
  /** The builder became a section of the home page (D-039): old links land on it. */
  async redirects() {
    return [{ source: "/arma-tu-helado", destination: "/#arma-tu-helado", permanent: true }];
  },
  /** X-Robots-Tag: noindex on every response (D-031). */
  async headers() {
    return xRobotsTagRules();
  },
};

export default nextConfig;
