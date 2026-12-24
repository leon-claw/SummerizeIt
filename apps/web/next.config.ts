import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  serverExternalPackages: ['@steipete/summarize'],
  transpilePackages: ['@summarizeit/shared'],
};

export default nextConfig;
