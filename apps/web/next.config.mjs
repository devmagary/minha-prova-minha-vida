/** @type {import('next').NextConfig} */
const nextConfig = {
  transpilePackages: ["@mpmv/core"],
  experimental: {
    serverComponentsExternalPackages: ["pg"],
  },
};

export default nextConfig;
