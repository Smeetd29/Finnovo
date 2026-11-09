import type { NextConfig } from "next";

const django = (process.env.DJANGO_URL ?? "http://127.0.0.1:8000").replace(/\/$/, "");

const config: NextConfig = {
  // The browser only ever talks to this app; Django stays behind it, so the
  // session cookie is first-party and no CORS setup is needed.
  async rewrites() {
    return [{ source: "/api/:path*", destination: `${django}/api/:path*` }];
  },
  async headers() {
    return [{
      source: "/:path*",
      headers: [
        { key: "X-Content-Type-Options", value: "nosniff" },
        { key: "X-Frame-Options", value: "DENY" },
        { key: "Referrer-Policy", value: "same-origin" },
      ],
    }];
  },
  devIndicators: false,
  // Assistant replies can think for a while between chunks.
  experimental: { proxyTimeout: 10 * 60 * 1000 },
};

export default config;
