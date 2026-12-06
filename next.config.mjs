/** @type {import('next').NextConfig} */
const nextConfig = {
  experimental: { serverActions: { bodySizeLimit: "10mb" } }, // upload da imagem de referência do personagem
  webpack: (config, { isServer }) => {
    if (isServer) {
      const prev = config.externals ?? [];
      config.externals = [...(Array.isArray(prev) ? prev : [prev]), { "node:sqlite": "commonjs node:sqlite" }];
    }
    return config;
  },
};
export default nextConfig;
