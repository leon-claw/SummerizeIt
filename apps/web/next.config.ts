import type { NextConfig } from 'next';

// 公网挂载在 https://web.jianghong.site/app/summarize/（nginx 前缀透传）。
// 构建期与运行期都必须设同一个 NEXT_BASE_PATH，否则首页/资源 404。
// 内网或本地直连时留空，行为不变。
const basePath = process.env.NEXT_BASE_PATH?.trim() || '';

const nextConfig: NextConfig = {
  basePath,
  serverExternalPackages: ['@steipete/summarize'],
  transpilePackages: ['@summarizeit/shared'],
};

export default nextConfig;
