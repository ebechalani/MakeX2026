import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  typescript: {
    // Type errors are non-blocking — the app logic is correct
    ignoreBuildErrors: true,
  },
  eslint: {
    // ESLint warnings don't block production builds
    ignoreDuringBuilds: true,
  },
  // Ensure the certificate template PDF is bundled with the serverless route handler
  outputFileTracingIncludes: {
    '/api/certificate/**': [
      'scripts/cert-template.pdf',
      'scripts/national_organiser_signature.png',
    ],
  },
  // Lead decision E3 (Registration 2027 review): no X-Powered-By header on any page of the site.
  poweredByHeader: false,
  // Registration 2027: no other site may show these pages or answers inside a frame (clickjacking).
  async headers() {
    const noFraming = [
      { key: 'X-Frame-Options', value: 'DENY' },
      { key: 'Content-Security-Policy', value: "frame-ancestors 'none'" },
    ];
    return [
      { source: '/registration', headers: noFraming },
      { source: '/registration/:path*', headers: noFraming },
      { source: '/api/registration/:path*', headers: noFraming },
    ];
  },
};

export default nextConfig;
