import type {
  AsrModelCatalogId,
  JobSnapshot,
  LlmConfigInput,
  LlmConfigPublic,
  SummarizeVideoRequest,
  VideoDetail,
  VideoSummary,
} from '@summarizeit/shared';

const BASE_PATH = (process.env.NEXT_PUBLIC_BASE_PATH ?? '').replace(/\/+$/, '');

export function withBasePath(path: string): string {
  if (!BASE_PATH || !path.startsWith('/')) return path;
  if (path === BASE_PATH || path.startsWith(`${BASE_PATH}/`)) return path;
  return `${BASE_PATH}${path}`;
}

export class ApiError extends Error {
  status: number;
  code?: string;

  constructor(message: string, status: number, code?: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

async function requestJson<T>(input: string, init?: RequestInit): Promise<T> {
  const res = await fetch(withBasePath(input), init);
  const text = await res.text();
  let data: Record<string, unknown> = {};
  if (text) {
    try {
      data = JSON.parse(text) as Record<string, unknown>;
    } catch {
      data = { error: text };
    }
  }

  if (!res.ok) {
    const msg =
      typeof data.error === 'string'
        ? data.error
        : typeof data.message === 'string'
          ? data.message
          : `请求失败 (${res.status})`;
    const code = typeof data.code === 'string' ? data.code : undefined;
    throw new ApiError(msg, res.status, code);
  }

  return data as T;
}

export async function fetchVideos(): Promise<VideoSummary[]> {
  const res = await requestJson<{ videos: VideoSummary[] }>('/api/videos');
  return res.videos;
}

export async function fetchVideoDetail(id: string): Promise<VideoDetail> {
  const res = await requestJson<{ video: VideoDetail }>(
    `/api/videos/${encodeURIComponent(id)}`,
  );
  return res.video;
}

export async function updateVideoProgress(
  id: string,
  lastPositionSec: number,
): Promise<VideoSummary> {
  const res = await requestJson<{ video: VideoSummary }>(
    `/api/videos/${encodeURIComponent(id)}/progress`,
    {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ lastPositionSec }),
    },
  );
  return res.video;
}

export async function deleteVideo(id: string): Promise<void> {
  await requestJson<{ ok: boolean }>(`/api/videos/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
}

export async function importVideoUrl(
  url: string,
  forceReextract = false,
): Promise<
  | { alreadyExists: true; video: VideoSummary }
  | { alreadyExists: false; job: JobSnapshot }
> {
  const res = await requestJson<{
    alreadyExists?: boolean;
    video?: VideoSummary;
    job?: JobSnapshot;
  }>('/api/videos/import-url', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ url, forceReextract }),
  });

  if (res.alreadyExists && res.video) {
    return { alreadyExists: true, video: res.video };
  }
  if (!res.job) {
    throw new ApiError('创建提取任务失败', 500);
  }
  return { alreadyExists: false, job: res.job };
}

export async function reextractVideo(id: string): Promise<JobSnapshot> {
  const res = await requestJson<{ job: JobSnapshot }>(
    `/api/videos/${encodeURIComponent(id)}/reextract`,
    { method: 'POST' },
  );
  return res.job;
}

export async function importLocalVideo(
  videoFile: File,
  subtitleFile?: File | null,
): Promise<JobSnapshot> {
  const form = new FormData();
  form.append('video', videoFile);
  if (subtitleFile) {
    form.append('subtitle', subtitleFile);
  }
  const res = await requestJson<{ job: JobSnapshot }>('/api/videos/import-local', {
    method: 'POST',
    body: form,
  });
  return res.job;
}

export async function triggerTranslation(
  id: string,
): Promise<
  | { alreadyTranslated: true; video: VideoDetail }
  | { alreadyTranslated: false; job: JobSnapshot }
> {
  const res = await requestJson<{
    alreadyTranslated?: boolean;
    video?: VideoDetail;
    job?: JobSnapshot;
  }>(`/api/videos/${encodeURIComponent(id)}/translate`, {
    method: 'POST',
  });

  if (res.alreadyTranslated && res.video) {
    return { alreadyTranslated: true, video: res.video };
  }
  if (!res.job) {
    throw new ApiError('翻译任务创建失败', 500);
  }
  return { alreadyTranslated: false, job: res.job };
}

export async function fetchJob(jobId: string): Promise<JobSnapshot> {
  const res = await requestJson<{ job: JobSnapshot }>(
    `/api/jobs/${encodeURIComponent(jobId)}`,
  );
  return res.job;
}

export async function cancelJob(jobId: string): Promise<JobSnapshot> {
  const res = await requestJson<{ job: JobSnapshot }>(
    `/api/jobs/${encodeURIComponent(jobId)}/cancel`,
    { method: 'POST' },
  );
  return res.job;
}

export async function fetchLlmConfig(): Promise<LlmConfigPublic> {
  const res = await requestJson<{ config: LlmConfigPublic }>('/api/config');
  return res.config;
}

export async function saveLlmConfig(input: LlmConfigInput): Promise<LlmConfigPublic> {
  const res = await requestJson<{ config: LlmConfigPublic }>('/api/config', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  return res.config;
}

export async function clearLlmConfig(): Promise<LlmConfigPublic> {
  const res = await requestJson<{ config: LlmConfigPublic }>('/api/config', {
    method: 'DELETE',
  });
  return res.config;
}

export async function testLlmConfig(
  input: LlmConfigInput,
): Promise<{ ok: boolean; message: string }> {
  const res = await fetch(withBasePath('/api/config/test'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  return (await res.json()) as { ok: boolean; message: string };
}

export async function testProxyConfig(
  proxyUrl: string,
): Promise<{ ok: boolean; latencyMs?: number; message: string }> {
  const res = await fetch(withBasePath('/api/config/test-proxy'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ proxyUrl }),
  });
  return (await res.json()) as { ok: boolean; latencyMs?: number; message: string };
}

export async function downloadAsrModel(
  modelId: AsrModelCatalogId,
  useMirror: boolean,
): Promise<
  | { alreadyInstalled: true; modelPath: string; config: LlmConfigPublic }
  | { alreadyInstalled: false; job: JobSnapshot }
> {
  const res = await requestJson<{
    alreadyInstalled?: boolean;
    modelPath?: string;
    config?: LlmConfigPublic;
    job?: JobSnapshot;
  }>('/api/asr/models/download', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ modelId, useMirror }),
  });
  if (res.alreadyInstalled && res.config && res.modelPath) {
    return {
      alreadyInstalled: true,
      modelPath: res.modelPath,
      config: res.config,
    };
  }
  if (!res.job) {
    throw new ApiError('创建模型下载任务失败', 500);
  }
  return { alreadyInstalled: false, job: res.job };
}

export async function triggerSummarize(
  id: string,
  options: SummarizeVideoRequest = {},
): Promise<
  | { alreadySummarized: true; video: VideoDetail }
  | { alreadySummarized: false; job: JobSnapshot }
> {
  const res = await requestJson<{
    alreadySummarized?: boolean;
    video?: VideoDetail;
    job?: JobSnapshot;
  }>(`/api/videos/${encodeURIComponent(id)}/summarize`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(options),
  });

  if (res.alreadySummarized && res.video) {
    return { alreadySummarized: true, video: res.video };
  }
  if (!res.job) {
    throw new ApiError('AI 精读任务创建失败', 500);
  }
  return { alreadySummarized: false, job: res.job };
}

export async function restoreNativeChapters(id: string): Promise<VideoDetail> {
  const res = await requestJson<{ video: VideoDetail }>(
    `/api/videos/${encodeURIComponent(id)}/summarize`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'restore-native-chapters' }),
    },
  );
  return res.video;
}

export async function seedDemoVideos(): Promise<VideoSummary[]> {
  const res = await requestJson<{ videos: VideoSummary[] }>(
    '/api/videos/seed-demo',
    { method: 'POST' },
  );
  return res.videos;
}
