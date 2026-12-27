import { randomUUID } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { extname, join, resolve } from 'node:path';
import type {
  ChapterSource,
  LlmConfigInput,
  LlmConfigPublic,
  LlmPreset,
  TranscriptSegment,
  VideoAiSummary,
  VideoChapter,
  VideoDetail,
  VideoSummary,
} from '@summarizeit/shared';
import {
  DEMO_VIDEOS,
  getDemoVideoById,
  getDemoVideoSummaries,
} from './demo';
import { getLocalAsrStatus } from './services/localAsr';

interface StoredConfigFile {
  preset?: LlmPreset;
  baseUrl?: string;
  apiKey?: string;
  model?: string;
  proxyUrl?: string;
  asrModelPath?: string;
}

export interface ResolvedLlmConfig {
  source: 'file' | 'env';
  preset: LlmPreset;
  baseUrl: string;
  apiKey: string;
  model: string;
}

const SAFE_ID_RE = /^[A-Za-z0-9_-]{4,64}$/;

function atomicWriteJson(filePath: string, data: unknown): void {
  mkdirSync(resolve(filePath, '..'), { recursive: true });
  const tmpPath = `${filePath}.${randomUUID()}.tmp`;
  writeFileSync(tmpPath, JSON.stringify(data, null, 2), 'utf8');
  renameSync(tmpPath, filePath);
}

function readJsonSafe<T>(filePath: string): T | null {
  try {
    if (!existsSync(filePath)) return null;
    const raw = readFileSync(filePath, 'utf8');
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

export function maskApiKey(key: string): string {
  const trimmed = key.trim();
  if (!trimmed) return '';
  if (trimmed.length <= 8) return '••••••••';
  return `${trimmed.slice(0, 4)}••••${trimmed.slice(-4)}`;
}

export class LibraryStore {
  readonly dataDir: string;
  readonly libraryDir: string;
  readonly indexFilePath: string;
  readonly configFilePath: string;
  readonly demoMode: boolean;

  constructor(dataDir: string, options: { demoMode?: boolean } = {}) {
    this.dataDir = resolve(dataDir);
    this.libraryDir = join(this.dataDir, 'library');
    this.indexFilePath = join(this.libraryDir, 'index.json');
    this.configFilePath = join(this.dataDir, 'config.json');
    this.demoMode = Boolean(options.demoMode);
    if (!this.demoMode) {
      mkdirSync(this.libraryDir, { recursive: true });
    }
  }

  private assertSafeId(id: string): void {
    if (!SAFE_ID_RE.test(id)) {
      throw new Error('Invalid video id');
    }
  }

  private videoDir(id: string): string {
    this.assertSafeId(id);
    return join(this.libraryDir, id);
  }

  private readIndex(): VideoSummary[] {
    const indexed = readJsonSafe<VideoSummary[]>(this.indexFilePath);
    if (Array.isArray(indexed)) {
      return indexed;
    }

    const entries = readdirSync(this.libraryDir, { withFileTypes: true });
    const summaries: VideoSummary[] = [];
    for (const entry of entries) {
      if (!entry.isDirectory() || !SAFE_ID_RE.test(entry.name)) continue;
      const meta = readJsonSafe<VideoSummary>(
        join(this.libraryDir, entry.name, 'meta.json'),
      );
      if (meta) summaries.push(meta);
    }
    summaries.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    atomicWriteJson(this.indexFilePath, summaries);
    return summaries;
  }

  private writeIndex(summaries: VideoSummary[]): void {
    const sorted = [...summaries].sort((a, b) =>
      b.updatedAt.localeCompare(a.updatedAt),
    );
    atomicWriteJson(this.indexFilePath, sorted);
  }

  listVideos(): VideoSummary[] {
    if (this.demoMode) {
      return getDemoVideoSummaries();
    }
    return this.readIndex();
  }

  findVideoByYoutubeId(youtubeVideoId: string): VideoSummary | null {
    return (
      this.readIndex().find((item) => item.youtubeVideoId === youtubeVideoId) ??
      null
    );
  }

  findVideoByBilibili(bvid: string, page = 1): VideoSummary | null {
    const normalizedPage = page >= 1 ? page : 1;
    return (
      this.readIndex().find(
        (item) =>
          item.bilibiliBvid === bvid &&
          (item.bilibiliPage ?? 1) === normalizedPage,
      ) ?? null
    );
  }

  findVideoBySourceUrl(sourceUrl: string): VideoSummary | null {
    const normalized = sourceUrl.trim();
    return (
      this.readIndex().find((item) => item.sourceUrl?.trim() === normalized) ??
      null
    );
  }

  getPosterFilePath(id: string): string | null {
    if (!SAFE_ID_RE.test(id)) return null;
    const posterPath = join(this.videoDir(id), 'poster.jpg');
    return existsSync(posterPath) ? posterPath : null;
  }

  getVideo(id: string): VideoDetail | null {
    if (!SAFE_ID_RE.test(id)) return null;
    if (this.demoMode) {
      return getDemoVideoById(id);
    }
    const dir = this.videoDir(id);
    const meta = readJsonSafe<VideoSummary>(join(dir, 'meta.json'));
    const transcript = readJsonSafe<{ segments: TranscriptSegment[] }>(
      join(dir, 'transcript.json'),
    );
    if (!meta || !transcript) return null;
    const aiSummary = readJsonSafe<VideoAiSummary>(join(dir, 'summary.json'));
    const nativeChapters = readJsonSafe<VideoChapter[]>(
      join(dir, 'native-chapters.json'),
    );
    return {
      ...meta,
      isSummarized: Boolean(aiSummary ?? meta.isSummarized),
      segments: transcript.segments,
      ...(Array.isArray(nativeChapters) && nativeChapters.length > 0
        ? { nativeChapters }
        : {}),
      ...(aiSummary ? { aiSummary } : {}),
    };
  }

  seedDemoVideos(): VideoSummary[] {
    if (this.demoMode) {
      return getDemoVideoSummaries();
    }
    const now = new Date().toISOString();
    for (const demo of DEMO_VIDEOS) {
      const existing =
        (demo.youtubeVideoId
          ? this.findVideoByYoutubeId(demo.youtubeVideoId)
          : null) ?? this.getVideo(demo.id);
      if (existing) continue;
      this.saveVideo({
        ...demo,
        lastPositionSec: 0,
        createdAt: demo.createdAt || now,
        updatedAt: demo.updatedAt || now,
        segments: demo.segments.map((s) => ({ ...s })),
        ...(demo.aiSummary ? { aiSummary: { ...demo.aiSummary } } : {}),
      });
    }
    return this.listVideos();
  }

  saveVideo(detail: VideoDetail): VideoDetail {
    this.assertSafeId(detail.id);
    const dir = this.videoDir(detail.id);
    mkdirSync(dir, { recursive: true });

    const translatedCount = detail.segments.filter((s) =>
      Boolean(s.translatedText?.trim()),
    ).length;
    const { segments, aiSummary, nativeChapters, ...rawSummary } = detail;
    const summary: VideoSummary = {
      ...rawSummary,
      segmentCount: segments.length,
      translatedCount,
      isTranslated:
        rawSummary.isTranslated ||
        (segments.length > 0 && translatedCount === segments.length),
      isSummarized: Boolean(aiSummary),
    };
    atomicWriteJson(join(dir, 'meta.json'), summary);
    atomicWriteJson(join(dir, 'transcript.json'), { segments });

    const summaryPath = join(dir, 'summary.json');
    if (aiSummary) {
      atomicWriteJson(summaryPath, aiSummary);
    } else if (existsSync(summaryPath)) {
      rmSync(summaryPath, { force: true });
    }

    const nativeChaptersPath = join(dir, 'native-chapters.json');
    if (nativeChapters && nativeChapters.length > 0) {
      atomicWriteJson(nativeChaptersPath, nativeChapters);
    } else if (existsSync(nativeChaptersPath)) {
      rmSync(nativeChaptersPath, { force: true });
    }

    const index = this.readIndex().filter((item) => item.id !== summary.id);
    index.unshift(summary);
    this.writeIndex(index);
    return {
      ...summary,
      segments,
      ...(nativeChapters && nativeChapters.length > 0 ? { nativeChapters } : {}),
      ...(aiSummary ? { aiSummary } : {}),
    };
  }

  updateProgress(id: string, positionSec: number): VideoSummary | null {
    const dir = this.videoDir(id);
    const meta = readJsonSafe<VideoSummary>(join(dir, 'meta.json'));
    if (!meta) return null;

    const clamped = Math.max(
      0,
      meta.durationSec > 0 ? Math.min(meta.durationSec, positionSec) : positionSec,
    );
    const updated: VideoSummary = {
      ...meta,
      lastPositionSec: Math.round(clamped),
      updatedAt: new Date().toISOString(),
    };
    atomicWriteJson(join(dir, 'meta.json'), updated);

    const index = this.readIndex().map((item) =>
      item.id === id ? updated : item,
    );
    this.writeIndex(index);
    return updated;
  }

  updateTranslations(
    id: string,
    translations: Record<string, string>,
    markCompleted: boolean,
  ): VideoDetail | null {
    const detail = this.getVideo(id);
    if (!detail) return null;

    const updatedSegments = detail.segments.map((seg) => ({
      ...seg,
      translatedText: translations[seg.id] ?? seg.translatedText,
    }));

    const translatedCount = updatedSegments.filter((seg) =>
      Boolean(seg.translatedText?.trim()),
    ).length;
    const isTranslated =
      markCompleted ||
      (updatedSegments.length > 0 && translatedCount === updatedSegments.length);

    const updatedDetail: VideoDetail = {
      ...detail,
      isTranslated,
      translatedCount,
      updatedAt: new Date().toISOString(),
      segments: updatedSegments,
    };

    return this.saveVideo(updatedDetail);
  }

  updateAiSummary(
    id: string,
    payload: {
      aiSummary: VideoAiSummary;
      chapters: VideoChapter[];
      chaptersSource: ChapterSource;
    },
  ): VideoDetail | null {
    const detail = this.getVideo(id);
    if (!detail) return null;

    let preservedNative = detail.nativeChapters;
    if (
      payload.chaptersSource === 'ai' &&
      (!preservedNative || preservedNative.length === 0) &&
      detail.chapters &&
      detail.chapters.length > 0 &&
      detail.chaptersSource !== 'ai'
    ) {
      preservedNative = detail.chapters.map((c) => ({ ...c }));
    }

    const updatedDetail: VideoDetail = {
      ...detail,
      chapters: payload.chapters.length > 0 ? payload.chapters : detail.chapters,
      chaptersSource:
        payload.chapters.length > 0 ? payload.chaptersSource : detail.chaptersSource,
      nativeChapters: preservedNative,
      aiSummary: payload.aiSummary,
      isSummarized: true,
      updatedAt: new Date().toISOString(),
    };

    return this.saveVideo(updatedDetail);
  }

  restoreNativeChapters(id: string): VideoDetail | null {
    const detail = this.getVideo(id);
    if (!detail || !detail.nativeChapters || detail.nativeChapters.length === 0) {
      return null;
    }

    const restored = detail.nativeChapters.map((c) => ({ ...c }));
    const updatedDetail: VideoDetail = {
      ...detail,
      chapters: restored,
      chaptersSource: 'native',
      nativeChapters: undefined,
      aiSummary: detail.aiSummary
        ? {
            ...detail.aiSummary,
            chaptersSource: 'native',
          }
        : undefined,
      updatedAt: new Date().toISOString(),
    };

    return this.saveVideo(updatedDetail);
  }

  deleteVideo(id: string): boolean {
    if (!SAFE_ID_RE.test(id)) return false;
    const dir = this.videoDir(id);
    const existed = existsSync(dir);
    if (existed) {
      rmSync(dir, { recursive: true, force: true });
    }
    const index = this.readIndex();
    const filtered = index.filter((item) => item.id !== id);
    if (filtered.length !== index.length) {
      this.writeIndex(filtered);
    }
    return existed;
  }

  getMediaDir(id: string): string {
    const dir = this.videoDir(id);
    mkdirSync(dir, { recursive: true });
    return dir;
  }

  getMediaFilePath(id: string): string | null {
    if (!SAFE_ID_RE.test(id)) return null;
    const dir = this.videoDir(id);
    if (!existsSync(dir)) return null;
    const files = readdirSync(dir);
    const mediaFile = files.find((f) => f.startsWith('media.'));
    return mediaFile ? join(dir, mediaFile) : null;
  }

  buildMediaFilename(originalName: string): string {
    const ext = extname(originalName).toLowerCase();
    const safeExt = /^\.[a-z0-9]{1,8}$/.test(ext) ? ext : '.mp4';
    return `media${safeExt}`;
  }

  getResolvedLlmConfig(): ResolvedLlmConfig | null {
    if (this.demoMode) return null;
    const fileCfg = readJsonSafe<StoredConfigFile>(this.configFilePath);
    if (fileCfg && fileCfg.baseUrl?.trim() && fileCfg.model?.trim()) {
      return {
        source: 'file',
        preset: fileCfg.preset ?? 'custom',
        baseUrl: fileCfg.baseUrl.trim(),
        apiKey: (fileCfg.apiKey ?? '').trim(),
        model: fileCfg.model.trim(),
      };
    }

    const envUrl = (process.env.LLM_BASE_URL ?? '').trim();
    const envModel = (process.env.LLM_MODEL ?? '').trim();
    const envKey = (process.env.LLM_API_KEY ?? '').trim();
    if (envUrl && envModel) {
      return {
        source: 'env',
        preset: 'custom',
        baseUrl: envUrl,
        apiKey: envKey,
        model: envModel,
      };
    }

    return null;
  }

  getResolvedProxyUrl(): { proxyUrl: string; source: 'file' | 'env' | 'none' } {
    if (this.demoMode) return { proxyUrl: '', source: 'none' };
    const fileCfg = readJsonSafe<StoredConfigFile>(this.configFilePath);
    if (fileCfg?.proxyUrl?.trim()) {
      return { proxyUrl: fileCfg.proxyUrl.trim(), source: 'file' };
    }

    const envProxy = (
      process.env.HTTPS_PROXY ||
      process.env.https_proxy ||
      process.env.HTTP_PROXY ||
      process.env.http_proxy ||
      process.env.ALL_PROXY ||
      process.env.all_proxy ||
      ''
    ).trim();
    if (envProxy) {
      return { proxyUrl: envProxy, source: 'env' };
    }

    return { proxyUrl: '', source: 'none' };
  }

  getResolvedAsrModelPath(): string {
    const fileCfg = readJsonSafe<StoredConfigFile>(this.configFilePath);
    return fileCfg?.asrModelPath?.trim() ?? '';
  }

  getPublicLlmConfig(): LlmConfigPublic {
    if (this.demoMode) {
      return {
        isConfigured: false,
        source: 'none',
        preset: 'deepseek',
        baseUrl: '',
        model: '',
        hasApiKey: false,
        apiKeyMasked: '',
        proxyUrl: '',
        proxySource: 'none',
        demoMode: true,
      };
    }

    const resolved = this.getResolvedLlmConfig();
    const proxy = this.getResolvedProxyUrl();
    const asrModelPath = this.getResolvedAsrModelPath();
    const asrStatus = getLocalAsrStatus(asrModelPath);

    if (!resolved) {
      return {
        isConfigured: false,
        source: 'none',
        preset: 'deepseek',
        baseUrl: '',
        model: '',
        hasApiKey: false,
        apiKeyMasked: '',
        proxyUrl: proxy.proxyUrl,
        proxySource: proxy.source,
        asrModelPath,
        asrStatus,
      };
    }

    const requiresKey = resolved.preset !== 'ollama';
    const isConfigured =
      Boolean(resolved.baseUrl && resolved.model) &&
      (!requiresKey || Boolean(resolved.apiKey));

    return {
      isConfigured,
      source: resolved.source,
      preset: resolved.preset,
      baseUrl: resolved.baseUrl,
      model: resolved.model,
      hasApiKey: Boolean(resolved.apiKey),
      apiKeyMasked: maskApiKey(resolved.apiKey),
      proxyUrl: proxy.proxyUrl,
      proxySource: proxy.source,
      asrModelPath,
      asrStatus,
    };
  }

  saveLlmConfig(input: LlmConfigInput): LlmConfigPublic {
    const existingFile = readJsonSafe<StoredConfigFile>(this.configFilePath);
    const existing = this.getResolvedLlmConfig();

    const nextBaseUrl =
      input.baseUrl !== undefined
        ? input.baseUrl.trim()
        : existingFile?.baseUrl?.trim() ?? '';
    const nextModel =
      input.model !== undefined
        ? input.model.trim()
        : existingFile?.model?.trim() ?? '';
    const nextPreset = input.preset ?? existingFile?.preset ?? 'custom';
    const nextProxyUrl =
      input.proxyUrl !== undefined
        ? input.proxyUrl.trim()
        : existingFile?.proxyUrl?.trim() ?? '';
    const nextAsrModelPath =
      input.asrModelPath !== undefined
        ? input.asrModelPath.trim()
        : existingFile?.asrModelPath?.trim() ?? '';

    const incomingKey = input.apiKey !== undefined ? input.apiKey.trim() : undefined;
    let resolvedKey = existingFile?.apiKey ?? existing?.apiKey ?? '';
    if (incomingKey !== undefined) {
      if (incomingKey && !incomingKey.includes('••••')) {
        resolvedKey = incomingKey;
      } else if (nextPreset === 'ollama' && incomingKey === '') {
        resolvedKey = '';
      } else if (!nextBaseUrl && !nextModel) {
        resolvedKey = '';
      }
    }

    const toStore: StoredConfigFile = {
      preset: nextPreset,
      baseUrl: nextBaseUrl,
      apiKey: resolvedKey,
      model: nextModel,
      proxyUrl: nextProxyUrl,
      ...(nextAsrModelPath ? { asrModelPath: nextAsrModelPath } : {}),
    };
    atomicWriteJson(this.configFilePath, toStore);
    return this.getPublicLlmConfig();
  }

  clearLlmConfig(): LlmConfigPublic {
    if (existsSync(this.configFilePath)) {
      rmSync(this.configFilePath, { force: true });
    }
    return this.getPublicLlmConfig();
  }
}
