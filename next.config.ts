import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Every page is per-member and dynamic, so the classic dynamic model is used (no cacheComponents).
  experimental: {
    serverActions: { bodySizeLimit: "26mb" }, // uploads are capped at 25 MB in the action itself
    proxyClientMaxBodySize: "26mb",
  },
  turbopack: {
    root: __dirname, // a stray lockfile higher up made Next guess the wrong workspace root
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
