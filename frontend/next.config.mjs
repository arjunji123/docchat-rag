/** @type {import('next').NextConfig} */
const backend = process.env.BACKEND_URL || "http://localhost:4000";

const nextConfig = {
  poweredByHeader: false,
  devIndicators: false,
  // The browser only ever talks to this origin; /api is proxied to the Express server.
  // That keeps session cookies first-party and avoids CORS entirely.
  async rewrites() {
    return [{ source: "/api/:path*", destination: `${backend}/api/:path*` }];
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Referrer-Policy", value: "no-referrer" },
          // No remote images, scripts or frames: nothing in a document or an answer can phone home.
          {
            key: "Content-Security-Policy",
            value:
              "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self' 'unsafe-inline'" +
              (process.env.NODE_ENV === "production" ? "" : " 'unsafe-eval'") +
              "; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'",
          },
        ],
      },
    ];
  },
};

export default nextConfig;
