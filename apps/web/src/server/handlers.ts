import { randomUUID } from 'node:crypto';
import {
  createReadStream,
  createWriteStream,
  existsSync,
  mkdirSync,
  rmSync,
  statSync,
} from 'node:fs';
import { extname, join } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { ReadableStream as NodeWebReadableStream } from 'node:stream/web';
import {
  extractYouTubeVideoId,
  parseBilibiliUrl,
  type VideoDetail,
} from '@summarizeit/shared';
import type { JobManager } from './jobs';
import { extractFromBilibili } from './services/bilibiliExtractor';
import { getExtractionErrorCode } from './services/extractionError';
import {
  extractFromLocalFile,
  extractFromUrl,
  type ExtractedMediaResult,
} from './services/summarizeRunner';
import { generateVideoSummaryAndChapters } from './services/summarize';
import { translateSegmentsBatch } from './services/translate';
import type { LibraryStore } from './storage';

const MIME_BY_EXT: Record<string, string> = {
  '.mp4': 'video/mp4',
  '.m4v': 'video/mp4',
  '.webm': 'video/webm',
  '.mov': 'video/quicktime',
  '.mkv': 'video/x-matroska',
  '.mp3': 'audio/mpeg',
  '.m4a': 'audio/mp4',
  '.wav': 'audio/wav',
  '.ogg': 'audio/ogg',
};

export function isHttpUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export function buildMediaRangeResponse(
  filePath: string,
  rangeHeader: string | null,
): Response {
  if (!existsSync(filePath)) {
    return Response.json({ error: '未找到本地媒体文件' }, { status: 404 });
  }

  const stat = statSync(filePath);
  const totalSize = stat.size;
  const ext = extname(filePath).toLowerCase();
  const contentType = MIME_BY_EXT[ext] ?? 'application/octet-stream';

  const baseHeaders = new Headers({
    'Accept-Ranges': 'bytes',
    'Content-Type': contentType,
  });

  if (!rangeHeader) {
    baseHeaders.set('Content-Length', String(totalSize));
    const webStream = Readable.toWeb(createReadStream(filePath)) as ReadableStream;
    return new Response(webStream, { status: 200, headers: baseHeaders });
  }

  const match = /^bytes=(\d*)-(\d*)$/.exec(rangeHeader.trim());
  if (!match) {
    baseHeaders.set('Content-Range', `bytes */${totalSize}`);
    return new Response(null, { status: 416, headers: baseHeaders });
  }

  const start = match[1] ? Number(match[1]) : 0;
  const end = match[2] ? Math.min(Number(match[2]), totalSize - 1) : totalSize - 1;

  if (
    !Number.isInteger(start) ||
    !Number.isInteger(end) ||
    start < 0 ||
    start >= totalSize ||
    end < start
  ) {
    baseHeaders.set('Content-Range', `bytes */${totalSize}`);
    return new Response(null, { status: 416, headers: baseHeaders });
  }

  const chunkSize = end - start + 1;
  baseHeaders.set('Content-Range', `bytes ${start}-${end}/${totalSize}`);
  baseHeaders.set('Content-Length', String(chunkSize));
  const webStream = Readable.toWeb(
    createReadStream(filePath, { start, end }),
  ) as ReadableStream;
  return new Response(webStream, { status: 206, headers: baseHeaders });
}

function formatDetailedError(err: unknown, fallback: string): string {
  if (!(err instanceof Error)) {
    return `${fallback}: ${String(err)}`;
  }
  const cause = (err as Error & { cause?: unknown }).cause;
  if (cause && typeof cause === 'object') {
    const c = cause as { code?: string; message?: string };
    const extra = [c.code, c.message].filter(Boolean).join(' ');
    if (extra && !err.message.includes(extra)) {
      return `${err.message}\ncause: ${extra}`;
    }
  }
  return err.message || fallback;
}

export async function startUrlImportJob(options: {
  url: string;
  forceReextract?: boolean;
  replaceVideoId?: string;
  store: LibraryStore;
  jobManager: JobManager;
  extractFn?: typeof extractFromUrl;
  bilibiliExtractFn?: typeof extractFromBilibili;
}): Promise<Response> {
  const {
    url,
    forceReextract = false,
    replaceVideoId,
    store,
    jobManager,
    extractFn = extractFromUrl,
    bilibiliExtractFn = extractFromBilibili,
  } = options;
  const rawUrl = url.trim();
  if (!rawUrl || !isHttpUrl(rawUrl)) {
    return Response.json(
      { error: `链接格式无效：${rawUrl || '(空)'}（请输入以 http:// 或 https:// 开头的视频链接）` },
      { status: 400 },
    );
  }

  const parsedBili = parseBilibiliUrl(rawUrl);

  // Deduplicate existing YouTube, Bilibili (BV + page), or identical URL unless user explicitly asks to re-extract
  if (!forceReextract && !replaceVideoId) {
    const ytId = extractYouTubeVideoId(rawUrl);
    const existing =
      (ytId ? store.findVideoByYoutubeId(ytId) : null) ??
      (parsedBili.isBilibiliVideo && parsedBili.bvid
        ? store.findVideoByBilibili(parsedBili.bvid, parsedBili.page)
        : null) ??
      store.findVideoBySourceUrl(rawUrl);
    if (existing) {
      return Response.json(
        { alreadyExists: true, video: existing },
        { status: 200 },
      );
    }
  }

  const existingRecord = replaceVideoId ? store.getVideo(replaceVideoId) : null;

  const { job, signal } = jobManager.createJob(
    'extract',
    rawUrl,
    parsedBili.isBilibiliVideo ? '解析 B 站视频信息与章节' : '解析视频来源与章节信息',
  );
  const llmConfig = store.getResolvedLlmConfig();
  const { proxyUrl } = store.getResolvedProxyUrl();
  const asrModelPath = store.getResolvedAsrModelPath();

  const videoId = replaceVideoId ?? `vid-${randomUUID().slice(0, 10)}`;
  const isNewVideoDir = !replaceVideoId;

  void (async () => {
    try {
      let extracted: ExtractedMediaResult;

      if (parsedBili.isBilibiliVideo) {
        const mediaDir = store.getMediaDir(videoId);
        const biliRes = await bilibiliExtractFn({
          url: rawUrl,
          videoId,
          mediaDir,
          isReextract: Boolean(forceReextract || replaceVideoId),
          proxyUrl,
          asrModelPath,
          signal,
          onResolvedIdentity: ({ bvid, page }) =>
            store.findVideoByBilibili(bvid, page)?.id ?? null,
          onStage: (stageIndex, stageLabel, progress) => {
            jobManager.updateJob(job.id, { stageIndex, stageLabel, progress });
          },
        });

        if (jobManager.isCancelled(job.id)) {
          if (isNewVideoDir) store.deleteVideo(videoId);
          return;
        }

        if (biliRes.alreadyExists) {
          if (isNewVideoDir) store.deleteVideo(videoId);
          jobManager.completeJob(job.id, biliRes.existingVideoId, {
            alreadyExists: true,
          });
          return;
        }

        extracted = biliRes;
      } else {
        extracted = await extractFn({
          url: rawUrl,
          llmConfig,
          proxyUrl,
          asrModelPath,
          signal,
          onStage: (stageIndex, stageLabel, progress) => {
            jobManager.updateJob(job.id, { stageIndex, stageLabel, progress });
          },
        });
      }

      if (jobManager.isCancelled(job.id)) {
        if (parsedBili.isBilibiliVideo && isNewVideoDir) {
          store.deleteVideo(videoId);
        }
        return;
      }

      const now = new Date().toISOString();
      const detail: VideoDetail = {
        id: videoId,
        title: extracted.title,
        channel: extracted.channel,
        thumbnailUrl: extracted.thumbnailUrl,
        chapters: extracted.chapters,
        chaptersSource:
          extracted.chapters && extracted.chapters.length > 0 ? 'native' : undefined,
        sourceType: extracted.sourceType,
        sourceLabel: extracted.sourceLabel,
        sourceUrl: extracted.sourceUrl,
        youtubeVideoId: extracted.youtubeVideoId,
        bilibiliBvid: extracted.bilibiliBvid,
        bilibiliPage: extracted.bilibiliPage,
        mediaUrl: extracted.mediaUrl,
        language: extracted.language,
        isTranslated: false,
        translatedCount: 0,
        isSummarized: false,
        timestampSource: extracted.timestampSource,
        durationSec: extracted.durationSec,
        lastPositionSec: existingRecord?.lastPositionSec ?? 0,
        segmentCount: extracted.segments.length,
        createdAt: existingRecord?.createdAt ?? now,
        updatedAt: now,
        coverTone: extracted.coverTone,
        segments: extracted.segments,
      };

      store.saveVideo(detail);
      jobManager.completeJob(job.id, videoId);
    } catch (err) {
      if (parsedBili.isBilibiliVideo && isNewVideoDir) {
        store.deleteVideo(videoId);
      }
      if (!jobManager.isCancelled(job.id)) {
        jobManager.failJob(
          job.id,
          formatDetailedError(err, '视频提取失败'),
          getExtractionErrorCode(err),
        );
      }
    }
  })();

  return Response.json({ job }, { status: 202 });
}

export async function startLocalImportJob(options: {
  videoFile: File;
  subtitleFile?: File | null;
  store: LibraryStore;
  jobManager: JobManager;
  extractFn?: typeof extractFromLocalFile;
}): Promise<Response> {
  const {
    videoFile,
    subtitleFile,
    store,
    jobManager,
    extractFn = extractFromLocalFile,
  } = options;

  const originalName = videoFile.name || 'local-video.mp4';
  const videoId = `vid-${randomUUID().slice(0, 10)}`;
  const mediaDir = store.getMediaDir(videoId);
  const destMediaPath = join(mediaDir, store.buildMediaFilename(originalName));

  // Stream uploaded file straight to disk to avoid buffering large videos in memory
  await pipeline(
    Readable.fromWeb(videoFile.stream() as unknown as NodeWebReadableStream),
    createWriteStream(destMediaPath),
  );

  let tempSubtitlePath: string | undefined;
  if (subtitleFile && subtitleFile.size > 0) {
    const tmpDir = join(store.dataDir, 'tmp-uploads');
    mkdirSync(tmpDir, { recursive: true });
    tempSubtitlePath = join(
      tmpDir,
      `${videoId}-${randomUUID().slice(0, 6)}${extname(subtitleFile.name) || '.vtt'}`,
    );
    await pipeline(
      Readable.fromWeb(subtitleFile.stream() as unknown as NodeWebReadableStream),
      createWriteStream(tempSubtitlePath),
    );
  }

  const { job, signal } = jobManager.createJob(
    'extract',
    originalName,
    '读取本地视频元信息',
  );
  const llmConfig = store.getResolvedLlmConfig();
  const { proxyUrl } = store.getResolvedProxyUrl();
  const asrModelPath = store.getResolvedAsrModelPath();

  void (async () => {
    try {
      const extracted = await extractFn({
        videoId,
        filePath: destMediaPath,
        originalName,
        subtitlePath: tempSubtitlePath,
        llmConfig,
        proxyUrl,
        asrModelPath,
        signal,
        onStage: (stageIndex, stageLabel, progress) => {
          jobManager.updateJob(job.id, { stageIndex, stageLabel, progress });
        },
      });

      if (jobManager.isCancelled(job.id)) {
        store.deleteVideo(videoId);
        return;
      }

      const now = new Date().toISOString();
      const detail: VideoDetail = {
        id: videoId,
        title: extracted.title,
        thumbnailUrl: extracted.thumbnailUrl,
        sourceType: 'local',
        sourceLabel: '本地视频',
        mediaUrl: `/api/videos/${videoId}/media`,
        language: extracted.language,
        isTranslated: false,
        translatedCount: 0,
        timestampSource: extracted.timestampSource,
        durationSec: extracted.durationSec,
        lastPositionSec: 0,
        segmentCount: extracted.segments.length,
        createdAt: now,
        updatedAt: now,
        coverTone: 'sage',
        segments: extracted.segments,
      };

      store.saveVideo(detail);
      jobManager.completeJob(job.id, videoId);
    } catch (err) {
      store.deleteVideo(videoId);
      if (!jobManager.isCancelled(job.id)) {
        jobManager.failJob(
          job.id,
          formatDetailedError(err, '本地视频处理失败'),
          getExtractionErrorCode(err),
        );
      }
    } finally {
      if (tempSubtitlePath && existsSync(tempSubtitlePath)) {
        rmSync(tempSubtitlePath, { force: true });
      }
    }
  })();

  return Response.json({ job }, { status: 202 });
}

export async function startTranslateJob(options: {
  videoId: string;
  store: LibraryStore;
  jobManager: JobManager;
  translateFn?: typeof translateSegmentsBatch;
}): Promise<Response> {
  const {
    videoId,
    store,
    jobManager,
    translateFn = translateSegmentsBatch,
  } = options;

  const video = store.getVideo(videoId);
  if (!video) {
    return Response.json({ error: '未找到该视频记录' }, { status: 404 });
  }

  if (video.isTranslated) {
    return Response.json(
      { alreadyTranslated: true, video },
      { status: 200 },
    );
  }

  const llmConfig = store.getResolvedLlmConfig();
  const publicConfig = store.getPublicLlmConfig();
  if (!llmConfig || !publicConfig.isConfigured) {
    return Response.json(
      {
        error: '请先在顶栏“设置”中配置可用的大模型接口',
        code: 'LLM_NOT_CONFIGURED',
      },
      { status: 400 },
    );
  }

  const initialTranslated = video.segments.filter((s) =>
    Boolean(s.translatedText?.trim()),
  ).length;
  const totalCount = video.segments.length;

  const { job, signal } = jobManager.createJob(
    'translate',
    video.title,
    '正在批量翻译字幕',
  );
  jobManager.updateJob(job.id, {
    videoId,
    translatedCount: initialTranslated,
    totalCount,
    progress: Math.round((initialTranslated / Math.max(1, totalCount)) * 100),
  });

  void (async () => {
    try {
      const translations = await translateFn({
        segments: video.segments,
        config: llmConfig,
        signal,
        onBatchComplete: (progressPct, batchMap, translatedCount, total) => {
          store.updateTranslations(videoId, batchMap, false);
          jobManager.updateJob(job.id, {
            stageIndex: 1,
            stageLabel: `正在翻译 ${translatedCount} / ${total} 段`,
            progress: progressPct,
            translatedCount,
            totalCount: total,
          });
        },
      });

      if (jobManager.isCancelled(job.id)) return;

      store.updateTranslations(videoId, translations, true);
      jobManager.completeJob(job.id, videoId);
    } catch (err) {
      if (!jobManager.isCancelled(job.id)) {
        jobManager.failJob(
          job.id,
          formatDetailedError(err, '字幕翻译失败'),
        );
      }
    }
  })();

  return Response.json({ job }, { status: 202 });
}

export async function startSummarizeJob(options: {
  videoId: string;
  force?: boolean;
  regenerateChapters?: boolean;
  store: LibraryStore;
  jobManager: JobManager;
  summarizeFn?: typeof generateVideoSummaryAndChapters;
}): Promise<Response> {
  const {
    videoId,
    force = false,
    regenerateChapters = false,
    store,
    jobManager,
    summarizeFn = generateVideoSummaryAndChapters,
  } = options;

  const video = store.getVideo(videoId);
  if (!video) {
    return Response.json({ error: '未找到该视频记录' }, { status: 404 });
  }

  if (!force && !regenerateChapters && video.aiSummary) {
    return Response.json(
      { alreadySummarized: true, video },
      { status: 200 },
    );
  }

  const llmConfig = store.getResolvedLlmConfig();
  const publicConfig = store.getPublicLlmConfig();
  if (!llmConfig || !publicConfig.isConfigured) {
    return Response.json(
      {
        error: '请先在顶栏“设置”中配置可用的大模型接口',
        code: 'LLM_NOT_CONFIGURED',
      },
      { status: 400 },
    );
  }

  const nativeChapters =
    video.nativeChapters && video.nativeChapters.length > 0
      ? video.nativeChapters
      : video.chapters &&
          video.chapters.length > 0 &&
          video.chaptersSource !== 'ai'
        ? video.chapters
        : undefined;

  const willGenerateChapters =
    regenerateChapters || !nativeChapters || nativeChapters.length === 0;

  const { job, signal } = jobManager.createJob(
    'summarize',
    video.title,
    willGenerateChapters
      ? '正在分析逐字稿与自动分章…'
      : '正在生成 AI 精读总结…',
  );
  jobManager.updateJob(job.id, {
    videoId,
    progress: 12,
  });

  void (async () => {
    try {
      const result = await summarizeFn({
        title: video.title,
        channel: video.channel,
        durationSec: video.durationSec,
        segments: video.segments,
        nativeChapters,
        regenerateChapters,
        config: llmConfig,
        signal,
        onProgress: (stageIndex, stageLabel, progress) => {
          jobManager.updateJob(job.id, { stageIndex, stageLabel, progress });
        },
      });

      if (jobManager.isCancelled(job.id)) return;

      store.updateAiSummary(videoId, result);
      jobManager.completeJob(job.id, videoId);
    } catch (err) {
      if (!jobManager.isCancelled(job.id)) {
        jobManager.failJob(
          job.id,
          formatDetailedError(err, 'AI 精读总结生成失败'),
        );
      }
    }
  })();

  return Response.json({ job }, { status: 202 });
}
