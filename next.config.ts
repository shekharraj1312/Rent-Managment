import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  cacheComponents: true,
  // pdfkit reads its font metrics from disk; keep it out of the bundle.
  serverExternalPackages: ["pdfkit"],
  // Receipt fonts are read at runtime (src/server/pdf/receipt.ts).
  outputFileTracingIncludes: { "/api/receipts/[receiptId]/pdf": ["./src/server/pdf/fonts/**"] },
  partialPrefetching: true,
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
