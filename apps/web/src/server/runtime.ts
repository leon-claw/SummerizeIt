import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { JobManager } from './jobs';
import { LibraryStore } from './storage';

const globalForSummarizeIt = globalThis as unknown as {
  __summarizeitEnvLoaded?: boolean;
  __summarizeitStore?: LibraryStore;
  __summarizeitStoreKey?: string;
  __summarizeitJobManager?: JobManager;
};

export function findRepoRoot(startDir = process.cwd()): string {
  let cursor = resolve(startDir);
  while (cursor !== dirname(cursor)) {
    if (existsSync(join(cursor, 'pnpm-workspace.yaml'))) {
      return cursor;
    }
    cursor = dirname(cursor);
  }
  return resolve(startDir);
}

function ensureEnvLoaded(): void {
  if (globalForSummarizeIt.__summarizeitEnvLoaded) return;
  globalForSummarizeIt.__summarizeitEnvLoaded = true;

  const repoRoot = findRepoRoot();
  const rootEnvPath = resolve(repoRoot, '.env');
  if (existsSync(rootEnvPath) && typeof process.loadEnvFile === 'function') {
    process.loadEnvFile(rootEnvPath);
  }
}

export function isDemoMode(): boolean {
  ensureEnvLoaded();
  const flag = (process.env.DEMO_MODE ?? '').trim().toLowerCase();
  return flag === 'true' || flag === '1';
}

export function guardDemoModeWrite(): Response | null {
  if (!isDemoMode()) return null;
  return Response.json(
    {
      error: '当前为只读演示模式，请在本地部署后使用该功能',
      code: 'DEMO_MODE_READONLY',
    },
    { status: 403 },
  );
}

export function resolveDataDir(): string {
  ensureEnvLoaded();
  const repoRoot = findRepoRoot();
  return process.env.DATA_DIR
    ? resolve(repoRoot, process.env.DATA_DIR)
    : resolve(repoRoot, 'data');
}

export function getLibraryStore(): LibraryStore {
  const demoMode = isDemoMode();
  const dataDir = resolveDataDir();
  const cacheKey = `${dataDir}::${demoMode ? 'demo' : 'local'}`;
  if (
    !globalForSummarizeIt.__summarizeitStore ||
    globalForSummarizeIt.__summarizeitStoreKey !== cacheKey
  ) {
    globalForSummarizeIt.__summarizeitStore = new LibraryStore(dataDir, { demoMode });
    globalForSummarizeIt.__summarizeitStoreKey = cacheKey;
  }
  return globalForSummarizeIt.__summarizeitStore;
}

export function getJobManager(): JobManager {
  if (!globalForSummarizeIt.__summarizeitJobManager) {
    globalForSummarizeIt.__summarizeitJobManager = new JobManager();
  }
  return globalForSummarizeIt.__summarizeitJobManager;
}
