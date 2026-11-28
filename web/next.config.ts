import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // One static page: the experimental cacheComponents / partialPrefetching scaffold defaults add client runtime it
  // does not use (removed in M4b for mobile performance).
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
