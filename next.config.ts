import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  //cacheComponents: true,
  async redirects() {
    return [
      {
        source: "/editais",
        destination: "/oportunidades",
        permanent: true,
      },
      {
        source: "/editais/:path*",
        destination: "/oportunidades/:path*",
        permanent: true,
      },
    ];
  },
  turbopack: {
    rules: {
      // Tailwind is imported by this entry. Let Next.js handle CSS Modules.
      "globals.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
