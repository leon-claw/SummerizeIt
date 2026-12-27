import { resolve } from 'node:path';
import type { NextConfig } from 'next';

// 公网挂载在 https://web.jianghong.site/app/summarize/（nginx 前缀透传）。
// 构建期与运行期都必须设同一个 NEXT_BASE_PATH，否则首页/资源 404。
// 内网或本地直连时留空，行为不变。
const basePath = process.env.NEXT_BASE_PATH?.trim() || '';

// monorepo 根（commands 都在 apps/web 下执行）；否则 Next 会误把 ~ 里的
// package-lock.json 当 workspace 根，导致 build trace 生成错位置。
const repoRoot = resolve(process.cwd(), '../..');

// 内网版用独立产物目录，避免覆盖公网版的 .next（两套 basePath/env 不能共用）。
const distDir = process.env.NEXT_DIST_DIR?.trim() || '.next';

const nextConfig: NextConfig = {
  basePath,
  distDir,
  env: {
    NEXT_PUBLIC_BASE_PATH: basePath,
  },
  outputFileTracingRoot: repoRoot,
  ...(process.env.NEXT_STANDALONE === '1' ? { output: 'standalone' } : {}),
  serverExternalPackages: ['@steipete/summarize'],
  transpilePackages: ['@summarizeit/shared'],
};

export default nextConfig;
