import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // native canvas binding must not be bundled
  serverExternalPackages: ["@napi-rs/canvas"],
  // fonts are read from disk at runtime by the print engine, so make sure they ship with these routes
  outputFileTracingIncludes: {
    "/api/proofs/*": ["./assets/fonts/**/*"],
    "/api/admin/**": ["./assets/fonts/**/*"],
  },
  // baseline security headers on every response (HTTPS itself is terminated by the host)
  async headers() {
    return [{
      source: "/:path*",
      headers: [
        { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" },
        { key: "X-Content-Type-Options", value: "nosniff" },
        { key: "X-Frame-Options", value: "DENY" },
        { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
        { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
      ],
    }];
  },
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
