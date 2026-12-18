
import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  // Local verification builds use NEXT_DIST_DIR so they never collide with a running `next dev`
  // (which rewrites .next manifests/types). App Hosting leaves it unset, so it stays `.next`.
  distDir: process.env.NEXT_DIST_DIR || '.next',
  env: {
    NEXT_PUBLIC_BUILD_TIME: new Date().toISOString(),
  },
  webpack: (config, { isServer, dev }) => {
    // Workaround for a server chunk resolution issue on some Windows/Node setups where
    // the emitted server runtime tries to require chunks from the server root.
    // Ensure server chunk filenames include the `chunks/` prefix so runtime resolves correctly.
    // Only apply in production builds; in dev this can interfere with Next's vendor-chunk layout.
    if (isServer && !dev && config?.output) {
      config.output.chunkFilename = 'chunks/[id].js';
    }
    return config;
  },
  images: {
    remotePatterns: [
      {
        protocol: 'https',
        hostname: 'placehold.co',
        port: '',
        pathname: '/**',
      },
      {
        protocol: 'https',
        hostname: 'images.unsplash.com',
        port: '',
        pathname: '/**',
      },
      {
        protocol: 'https',
        hostname: 'images.squarespace-cdn.com',
      },
      {
        protocol: 'https',
        hostname: 'upload.wikimedia.org',
        port: '',
        pathname: '/**',
      },
      {
        protocol: 'https',
        hostname: 'www.suncatcherstudio.com',
        port: '',
        pathname: '/**',
      }
    ]
  },
  // App Hosting runs `next build`; keep TypeScript strict, but do not fail the
  // whole deploy on ESLint (unused vars / prefer-const). Run `npm run lint -- --quiet`
  // locally (or in CI) to catch Errors before push.
  eslint: {
    ignoreDuringBuilds: true,
  },
  typescript: {
    ignoreBuildErrors: false,
  },
  // Production logs can carry member PHI; keep only warnings and errors.
  compiler: {
    removeConsole: process.env.NODE_ENV === 'production' ? { exclude: ['error', 'warn'] } : false,
  },
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          { key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains' },
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'X-Frame-Options', value: 'SAMEORIGIN' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          {
            key: 'Permissions-Policy',
            value: 'geolocation=(self), camera=(self), microphone=(), payment=(), usb=(), interest-cohort=()',
          },
          { key: 'Content-Security-Policy', value: "frame-ancestors 'self'; base-uri 'self'" },
        ],
      },
    ];
  },
};

export default nextConfig;
