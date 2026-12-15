import type { NextConfig } from "next";

/** Plain files in out/: any static host can serve the site. */
const nextConfig: NextConfig = { output: "export", reactStrictMode: true };

export default nextConfig;
