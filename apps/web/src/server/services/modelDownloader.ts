import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, renameSync, rmSync, statSync } from 'node:fs';
import { join } from 'node:path';
import type { AsrModelCatalogId } from '@summarizeit/shared';
import type { JobManager } from '../jobs';
import type { LibraryStore } from '../storage';
import {
  ASR_MODEL_CATALOG,
  getPrimaryAsrModelsDir,
  killChildProcess,
  type AsrCatalogSpec,
} from './localAsr';
import { buildSummarizeEnv } from './summarizeRunner';

export function getCatalogModelSpec(modelId: string): AsrCatalogSpec | null {
  return ASR_MODEL_CATALOG.find((item) => item.id === modelId) ?? null;
}

export function resolveModelDownloadUrl(
  spec: AsrCatalogSpec,
  useMirror: boolean,
): string {
  return useMirror ? spec.mirrorUrl : spec.url;
}

export interface ModelStreamDownloadOptions {
  url: string;
  destPartPath: string;
  proxyUrl?: string;
  signal?: AbortSignal;
  onProgress?: (downloadedBytes: number, totalBytes: number) => void;
}

const STREAM_DOWNLOAD_SCRIPT = `
const { createWriteStream } = require('node:fs');
const { Readable } = require('node:stream');
const url = process.env.MODEL_DL_URL;
const dest = process.env.MODEL_DL_DEST;

(async () => {
  try {
    const res = await fetch(url, { redirect: 'follow' });
    if (!res.ok || !res.body) {
      console.error('HTTP ' + res.status + ' ' + res.statusText);
      process.exit(1);
    }
    const totalBytes = Number(res.headers.get('content-length') || '0');
    let downloadedBytes = 0;
    let lastEmit = 0;
    const out = createWriteStream(dest);
    const reader = res.body.getReader();

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      downloadedBytes += value.byteLength;
      if (!out.write(Buffer.from(value))) {
        await new Promise((r) => out.once('drain', r));
      }
      const now = Date.now();
      if (now - lastEmit >= 350) {
        lastEmit = now;
        console.log(JSON.stringify({ downloadedBytes, totalBytes }));
      }
    }
    await new Promise((resolve, reject) => {
      out.end((err) => (err ? reject(err) : resolve()));
    });
    console.log(JSON.stringify({ downloadedBytes, totalBytes, done: true }));
  } catch (err) {
    const c = err && typeof err === 'object' && 'cause' in err ? err.cause : null;
    const detail = c && typeof c === 'object' ? [c.code, c.message].filter(Boolean).join(' ') : '';
    console.error((err && err.message ? err.message : String(err)) + (detail ? ' (' + detail + ')' : ''));
    process.exit(1);
  }
})();
`;

export function streamDownloadModelFile(
  options: ModelStreamDownloadOptions,
): Promise<void> {
  const { url, destPartPath, proxyUrl, signal, onProgress } = options;

  return new Promise((resolvePromise, reject) => {
    const env = buildSummarizeEnv(null, proxyUrl);
    env.MODEL_DL_URL = url;
    env.MODEL_DL_DEST = destPartPath;

    const child = spawn(process.execPath, ['-e', STREAM_DOWNLOAD_SCRIPT], {
      env,
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    let stderr = '';
    let settled = false;

    const cleanup = () => {
      signal?.removeEventListener('abort', onAbort);
    };

    const onAbort = () => {
      if (settled) return;
      settled = true;
      killChildProcess(child);
      cleanup();
      reject(new Error('模型下载已取消'));
    };

    if (signal) {
      if (signal.aborted) {
        onAbort();
        return;
      }
      signal.addEventListener('abort', onAbort);
    }

    child.stdout.on('data', (chunk: Buffer) => {
      for (const line of chunk.toString('utf8').split(/\r?\n/)) {
        if (!line.trim().startsWith('{')) continue;
        try {
          const parsed = JSON.parse(line) as {
            downloadedBytes?: number;
            totalBytes?: number;
          };
          if (typeof parsed.downloadedBytes === 'number') {
            onProgress?.(parsed.downloadedBytes, parsed.totalBytes ?? 0);
          }
        } catch {
          // ignore malformed progress line
        }
      }
    });

    child.stderr.on('data', (chunk: Buffer) => {
      stderr += chunk.toString('utf8');
    });

    child.on('error', (err) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(err);
    });

    child.on('close', (code) => {
      if (settled) return;
      settled = true;
      cleanup();
      if (code === 0) {
        resolvePromise();
      } else {
        reject(
          new Error(
            `下载离线模型失败${stderr.trim() ? `：${stderr.trim().slice(0, 400)}` : ` (exit=${code})`}`,
          ),
        );
      }
    });
  });
}

const activeDownloadsByModel = new Map<string, string>();

export async function startModelDownloadJob(options: {
  modelId: AsrModelCatalogId | string;
  useMirror?: boolean;
  store: LibraryStore;
  jobManager: JobManager;
  modelsDir?: string;
  minValidBytes?: number;
  downloadFn?: typeof streamDownloadModelFile;
}): Promise<Response> {
  const {
    modelId,
    useMirror = false,
    store,
    jobManager,
    modelsDir = getPrimaryAsrModelsDir(),
    minValidBytes = 10 * 1024 * 1024,
    downloadFn = streamDownloadModelFile,
  } = options;

  const spec = getCatalogModelSpec(modelId);
  if (!spec) {
    return Response.json(
      { error: `不支持的模型选项：${modelId}` },
      { status: 400 },
    );
  }

  mkdirSync(modelsDir, { recursive: true });
  const finalPath = join(modelsDir, spec.fileName);
  if (existsSync(finalPath)) {
    try {
      if (statSync(finalPath).size >= minValidBytes) {
        const config = store.saveLlmConfig({ asrModelPath: finalPath });
        return Response.json(
          { alreadyInstalled: true, modelPath: finalPath, config },
          { status: 200 },
        );
      }
    } catch {
      // re-download if unreadable
    }
  }

  // Single-flight: reuse active job for the same modelId
  const existingJobId = activeDownloadsByModel.get(spec.id);
  if (existingJobId) {
    const existing = jobManager.getJob(existingJobId);
    if (existing && (existing.status === 'running' || existing.status === 'queued')) {
      return Response.json({ job: existing }, { status: 202 });
    }
    activeDownloadsByModel.delete(spec.id);
  }

  const downloadUrl = resolveModelDownloadUrl(spec, useMirror);
  const { proxyUrl } = store.getResolvedProxyUrl();
  const effectiveProxy = useMirror ? '' : proxyUrl;

  const { job, signal } = jobManager.createJob(
    'model-download',
    spec.fileName,
    `正在连接 ${useMirror ? 'hf-mirror 镜像' : 'Hugging Face'}…`,
  );
  jobManager.updateJob(job.id, {
    progress: 1,
    downloadedMb: 0,
    totalMb: spec.sizeMb,
  });
  activeDownloadsByModel.set(spec.id, job.id);

  const partPath = `${finalPath}.part`;

  void (async () => {
    try {
      if (existsSync(partPath)) {
        rmSync(partPath, { force: true });
      }

      await downloadFn({
        url: downloadUrl,
        destPartPath: partPath,
        proxyUrl: effectiveProxy,
        signal,
        onProgress: (downloadedBytes, totalBytes) => {
          const effectiveTotal =
            totalBytes > 0 ? totalBytes : spec.sizeMb * 1024 * 1024;
          const pct = Math.min(
            99,
            Math.max(1, Math.round((downloadedBytes / effectiveTotal) * 100)),
          );
          const downloadedMb = Math.round((downloadedBytes / (1024 * 1024)) * 10) / 10;
          const totalMb = Math.round(effectiveTotal / (1024 * 1024));
          jobManager.updateJob(job.id, {
            stageIndex: 1,
            stageLabel: `下载 ${spec.fileName} (${downloadedMb} / ${totalMb} MB)`,
            progress: pct,
            downloadedMb,
            totalMb,
          });
        },
      });

      if (jobManager.isCancelled(job.id)) {
        rmSync(partPath, { force: true });
        return;
      }

      if (!existsSync(partPath) || statSync(partPath).size < minValidBytes) {
        rmSync(partPath, { force: true });
        throw new Error('下载的模型文件不完整，请检查网络或代理设置后重试');
      }

      renameSync(partPath, finalPath);
      store.saveLlmConfig({ asrModelPath: finalPath });
      jobManager.updateJob(job.id, {
        stageIndex: 2,
        stageLabel: '模型安装完成',
        progress: 100,
        downloadedMb: spec.sizeMb,
        totalMb: spec.sizeMb,
      });
      jobManager.completeJob(job.id);
    } catch (err) {
      rmSync(partPath, { force: true });
      if (!jobManager.isCancelled(job.id)) {
        jobManager.failJob(
          job.id,
          err instanceof Error ? err.message : '下载模型失败',
          'NETWORK_ERROR',
        );
      }
    } finally {
      if (activeDownloadsByModel.get(spec.id) === job.id) {
        activeDownloadsByModel.delete(spec.id);
      }
    }
  })();

  return Response.json({ job }, { status: 202 });
}
