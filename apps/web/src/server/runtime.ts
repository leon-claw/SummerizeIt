import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { JobManager } from './jobs';
import { LibraryStore } from './storage';

const globalForSummarizeIt = globalThis as unknown as {
  __summarizeitEnvLoaded?: boolean;
  __summarizeitStore?: LibraryStore;
  __summarizeitStoreDataDir?: string;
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

export function resolveDataDir(): string {
  ensureEnvLoaded();
  const repoRoot = findRepoRoot();
  return process.env.DATA_DIR
    ? resolve(repoRoot, process.env.DATA_DIR)
    : resolve(repoRoot, 'data');
}

export function getLibraryStore(): LibraryStore {
  const dataDir = resolveDataDir();
  if (
    !globalForSummarizeIt.__summarizeitStore ||
    globalForSummarizeIt.__summarizeitStoreDataDir !== dataDir
  ) {
    globalForSummarizeIt.__summarizeitStore = new LibraryStore(dataDir);
    globalForSummarizeIt.__summarizeitStoreDataDir = dataDir;
  }
  return globalForSummarizeIt.__summarizeitStore;
}

export function getJobManager(): JobManager {
  if (!globalForSummarizeIt.__summarizeitJobManager) {
    globalForSummarizeIt.__summarizeitJobManager = new JobManager();
  }
  return globalForSummarizeIt.__summarizeitJobManager;
}
