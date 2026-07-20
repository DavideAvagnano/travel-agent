/** @type {import('next').NextConfig} */
const nextConfig = {
  // The shared package ships TypeScript source; let Next transpile it.
  transpilePackages: ["@travel-agent/shared"],
};

export default nextConfig;
