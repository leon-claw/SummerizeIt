import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { POST as downloadModelRoute } from '../src/app/api/asr/models/download/route';
import { PUT as putConfigRoute } from '../src/app/api/config/route';
import { POST as summarizeRoute } from '../src/app/api/videos/[id]/summarize/route';
import { POST as importUrlRoute } from '../src/app/api/videos/import-url/route';
import {
  buildMediaRangeResponse,
  startSummarizeJob,
  startTranslateJob,
  startUrlImportJob,
} from '../src/server/handlers';
import { JobManager } from '../src/server/jobs';
import { guardDemoModeWrite } from '../src/server/runtime';
import {
  extractCanonicalBilibiliIdentity,
  parseYtDlpDownloadPercent,
} from '../src/server/services/bilibiliExtractor';
import { ExtractionError } from '../src/server/services/extractionError';
import {
  AsrExecutionQueue,
  parseWhisperProgressPercent,
  resolveBinaryOnSystem,
  resolveWhisperModelPath,
  scanAvailableAsrModels,
} from '../src/server/services/localAsr';
import {
  getCatalogModelSpec,
  resolveModelDownloadUrl,
  startModelDownloadJob,
} from '../src/server/services/modelDownloader';
import {
  buildSegmentsFromSummarizeJson,
  buildSummarizeEnv,
  extractFromLocalFile,
  parseSummarizeJsonPayload,
  pickBestYouTubeSubtitleLang,
  resolveBuiltInSummarizeCliPath,
} from '../src/server/services/summarizeRunner';
import {
  extractJsonObjectFromLlm,
  generateVideoSummaryAndChapters,
  normalizeAiSummaryResult,
  resolveGroundedStartSec,
  splitTranscriptWindows,
} from '../src/server/services/summarize';
import {
  extractTranslationJson,
  translateSegmentsBatch,
} from '../src/server/services/translate';
import { LibraryStore } from '../src/server/storage';

const tempDirs: string[] = [];

function createTestEnv() {
  const dir = mkdtempSync(join(tmpdir(), 'summarizeit-next-test-'));
  tempDirs.push(dir);
  const store = new LibraryStore(dir);
  const jobManager = new JobManager();
  return { dir, store, jobManager };
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const d = tempDirs.pop();
    if (d) rmSync(d, { recursive: true, force: true });
  }
});

describe('@summarizeit/web server handlers & services', () => {
  it('resolves built-in @steipete/summarize CLI inside workspace node_modules', () => {
    const cliPath = resolveBuiltInSummarizeCliPath();
    expect(cliPath).toContain('@steipete');
    expect(cliPath).toMatch(/dist\/cli\.js$/);
  });

  it('parses summarize JSON output across merged exact segments, timed text, and plain fallback', () => {
    const withSegments = parseSummarizeJsonPayload(
      `log line\n${JSON.stringify({
        extracted: {
          title: 'Demo Talk',
          mediaDurationSeconds: 120,
          transcriptSegments: [
            { startMs: 0, endMs: 4000, text: 'First line' },
            { startMs: 4000, endMs: 9000, text: 'Second line.' },
            { startMs: 30000, endMs: 36000, text: 'Next chapter line.' },
          ],
        },
      })}`,
    );
    const parsedExact = buildSegmentsFromSummarizeJson(withSegments, 0, {}, [
      { title: 'Intro', startSec: 0, endSec: 30 },
      { title: 'Deep Dive', startSec: 30, endSec: 120 },
    ]);
    expect(parsedExact.timestampSource).toBe('exact');
    expect(parsedExact.segments).toHaveLength(2);
    expect(parsedExact.segments[0].text).toBe('First line Second line.');
    expect(parsedExact.segments[0].cues).toHaveLength(2);
    expect(parsedExact.segments[1].startSec).toBe(30);

    const parsedTimed = buildSegmentsFromSummarizeJson(
      { extracted: { transcriptTimedText: '[00:00] Intro\n[00:30] Core idea' } },
      0,
    );
    expect(parsedTimed.timestampSource).toBe('exact');
    expect(parsedTimed.segments).toHaveLength(2);
    expect(parsedTimed.segments[1].startSec).toBe(30);

    const parsedPlain = buildSegmentsFromSummarizeJson(
      { extracted: { content: 'Sentence one. Sentence two.' } },
      40,
    );
    expect(parsedPlain.timestampSource).toBe('estimated');
    expect(parsedPlain.durationSec).toBe(40);
  });

  it('rejects false-positive HTML metadata fallback with UNSUPPORTED_URL error code', () => {
    let caught: unknown = null;
    try {
      buildSegmentsFromSummarizeJson(
        {
          extracted: {
            title: 'Douyin Demo',
            siteName: 'Douyin',
            content: '简介：一段很短的视频简介，而不是字幕逐字稿。',
            transcriptSource: null,
            transcriptMetadata: {
              provider: 'generic',
              reason: 'not_implemented',
            },
            diagnostics: {
              strategy: 'html',
              transcript: { attemptedProviders: ['generic'] },
            },
          },
        },
        0,
        { inputLabel: 'https://www.douyin.com/video/123', proxyUrl: '' },
      );
    } catch (err) {
      caught = err;
    }
    expect(caught).toBeInstanceOf(ExtractionError);
    expect((caught as ExtractionError).code).toBe('UNSUPPORTED_URL');
    expect((caught as ExtractionError).message).toContain('该平台暂不支持直接通过链接提取字幕');
  });

  it('surfaces real multi-line network diagnostics with NETWORK_ERROR code', () => {
    let caught = '';
    let code = '';
    try {
      buildSegmentsFromSummarizeJson(
        {
          extracted: {
            content: '',
            diagnostics: {
              strategy: 'html',
              transcript: { attemptedProviders: [] },
              markdown: {
                notes: 'skipped (url fallback: fetch failed: read ECONNRESET)',
              },
            },
          },
        },
        0,
        { inputLabel: 'https://www.youtube.com/watch?v=demo', proxyUrl: '' },
      );
    } catch (err) {
      caught = err instanceof Error ? err.message : String(err);
      code = err instanceof ExtractionError ? err.code : '';
    }
    expect(code).toBe('NETWORK_ERROR');
    expect(caught).toContain('read ECONNRESET');
    expect(caught).toContain('strategy=html');
    expect(caught).toContain('attemptedProviders=[]');
    expect(caught).toContain('代理：未配置');
  });

  it('enables NODE_USE_ENV_PROXY for explicit settings proxy and env proxy vars', () => {
    const withExplicit = buildSummarizeEnv(null, 'http://127.0.0.1:7897', {});
    expect(withExplicit.HTTPS_PROXY).toBe('http://127.0.0.1:7897');
    expect(withExplicit.HTTP_PROXY).toBe('http://127.0.0.1:7897');
    expect(withExplicit.ALL_PROXY).toBe('http://127.0.0.1:7897');
    expect(withExplicit.NODE_USE_ENV_PROXY).toBe('1');

    const withProxy = buildSummarizeEnv(null, undefined, {
      HTTPS_PROXY: 'http://127.0.0.1:7890',
    });
    expect(withProxy.NODE_USE_ENV_PROXY).toBe('1');

    const withAllProxy = buildSummarizeEnv(null, undefined, {
      ALL_PROXY: 'http://127.0.0.1:7890',
    });
    expect(withAllProxy.NODE_USE_ENV_PROXY).toBe('1');
    expect(withAllProxy.HTTPS_PROXY).toBe('http://127.0.0.1:7890');

    const withoutProxy = buildSummarizeEnv(null, undefined, {});
    expect(withoutProxy.NODE_USE_ENV_PROXY).toBeUndefined();

    // Translation OpenAI key must NEVER leak into summarize env (strictly local ASR boundary)
    const withOpenAiTranslation = buildSummarizeEnv(
      {
        source: 'file',
        preset: 'openai',
        baseUrl: 'https://api.openai.com/v1',
        apiKey: 'sk-should-not-leak',
        model: 'gpt-4o-mini',
      },
      undefined,
      {},
    );
    expect(withOpenAiTranslation.OPENAI_API_KEY).toBeUndefined();
  });

  it('ranks local whisper.cpp models preferring q5_0, parses progress, and ignores partial files', () => {
    const modelDir = mkdtempSync(join(tmpdir(), 'summarizeit-models-'));
    tempDirs.push(modelDir);

    writeFileSync(join(modelDir, 'ggml-base.bin'), 'base');
    writeFileSync(join(modelDir, 'ggml-small.bin'), 'small');
    writeFileSync(join(modelDir, 'ggml-large-v3-turbo-q5_0.bin'), 'q5_0');
    writeFileSync(join(modelDir, 'ggml-large-v3-turbo-q5_0.bin.part'), 'partial');

    const scanned = scanAvailableAsrModels([modelDir], 0);
    expect(scanned.map((m) => m.name)).toEqual([
      'ggml-large-v3-turbo-q5_0.bin',
      'ggml-small.bin',
      'ggml-base.bin',
    ]);
    expect(resolveWhisperModelPath(undefined, {}, [modelDir], 0)).toBe(
      join(modelDir, 'ggml-large-v3-turbo-q5_0.bin'),
    );
    expect(
      resolveWhisperModelPath(join(modelDir, 'ggml-small.bin'), {}, [modelDir], 0),
    ).toBe(join(modelDir, 'ggml-small.bin'));

    expect(
      parseWhisperProgressPercent(
        'whisper_print_progress_callback: progress =  15%\nwhisper_print_progress_callback: progress =  64%\n',
      ),
    ).toBe(64);
    expect(parseWhisperProgressPercent('no progress here')).toBeNull();
    expect(parseYtDlpDownloadPercent('[download]  47.8% of   12.30MiB at 3.2MiB/s')).toBe(47.8);
  });

  it('handles Bilibili multi-part (bvid, page) dedupe, async b23.tv short-circuit dedupe, and UNSUPPORTED_URL job error codes', async () => {
    const { store, jobManager } = createTestEnv();

    expect(
      extractCanonicalBilibiliIdentity(
        { id: 'BV17rUhzxEo2_p2', webpage_url: 'https://www.bilibili.com/video/BV17rUhzxEo2?p=2' },
        'https://b23.tv/demo123',
      ),
    ).toEqual({
      bvid: 'BV17rUhzxEo2',
      page: 2,
      canonicalUrl: 'https://www.bilibili.com/video/BV17rUhzxEo2/?p=2',
    });

    const importBili = async (url: string, page: number) => {
      const res = await startUrlImportJob({
        url,
        store,
        jobManager,
        bilibiliExtractFn: async ({ videoId, onResolvedIdentity }) => {
          const hit = onResolvedIdentity?.({ bvid: 'BV17rUhzxEo2', page });
          if (hit) return { alreadyExists: true, existingVideoId: hit };
          return {
            title: page > 1 ? `JEPA Demo (P${page})` : 'JEPA Demo',
            channel: '嘎嘎博仕',
            sourceType: 'bilibili',
            sourceLabel: 'B站',
            sourceUrl:
              page > 1
                ? `https://www.bilibili.com/video/BV17rUhzxEo2/?p=${page}`
                : 'https://www.bilibili.com/video/BV17rUhzxEo2/',
            bilibiliBvid: 'BV17rUhzxEo2',
            bilibiliPage: page,
            mediaUrl: `/api/videos/${videoId}/media`,
            language: 'zh',
            timestampSource: 'exact',
            durationSec: 600,
            coverTone: 'slate',
            segments: [
              { id: 'seg-1', startSec: 0, endSec: 20, text: `第 ${page} 集内容。` },
            ],
          };
        },
      });
      return res;
    };

    // Import P1
    const p1Res = await importBili('https://www.bilibili.com/video/BV17rUhzxEo2/', 1);
    expect(p1Res.status).toBe(202);
    const { job: p1Job } = (await p1Res.json()) as { job: { id: string } };
    for (let i = 0; i < 20 && jobManager.getJob(p1Job.id)?.status !== 'completed'; i += 1) {
      await new Promise((r) => setTimeout(r, 10));
    }
    const p1VideoId = jobManager.getJob(p1Job.id)?.videoId ?? '';
    expect(p1VideoId).toBeTruthy();

    // Import P2 -> distinct entry, must NOT collide with P1
    const p2Res = await importBili('https://www.bilibili.com/video/BV17rUhzxEo2/?p=2', 2);
    expect(p2Res.status).toBe(202);
    const { job: p2Job } = (await p2Res.json()) as { job: { id: string } };
    for (let i = 0; i < 20 && jobManager.getJob(p2Job.id)?.status !== 'completed'; i += 1) {
      await new Promise((r) => setTimeout(r, 10));
    }
    const p2VideoId = jobManager.getJob(p2Job.id)?.videoId ?? '';
    expect(p2VideoId).toBeTruthy();
    expect(p2VideoId).not.toBe(p1VideoId);

    // Re-importing P1 with tracking query params -> synchronous 200 dedupe
    const dupP1 = await importBili(
      'https://www.bilibili.com/video/BV17rUhzxEo2/?share_source=copy_web',
      1,
    );
    expect(dupP1.status).toBe(200);
    expect(((await dupP1.json()) as { video?: { id: string } }).video?.id).toBe(p1VideoId);

    // Importing b23.tv resolving to P1 -> async Stage 0 short-circuit dedupe
    const b23Res = await importBili('https://b23.tv/shortDemo1', 1);
    expect(b23Res.status).toBe(202);
    const { job: b23Job } = (await b23Res.json()) as { job: { id: string } };
    for (let i = 0; i < 20 && jobManager.getJob(b23Job.id)?.status !== 'completed'; i += 1) {
      await new Promise((r) => setTimeout(r, 10));
    }
    expect(jobManager.getJob(b23Job.id)?.alreadyExists).toBe(true);
    expect(jobManager.getJob(b23Job.id)?.videoId).toBe(p1VideoId);

    // Unsupported URL propagates UNSUPPORTED_URL errorCode to job snapshot
    const unsupportedRes = await startUrlImportJob({
      url: 'https://www.douyin.com/video/123456',
      store,
      jobManager,
      extractFn: async () => {
        throw new ExtractionError('UNSUPPORTED_URL', '该平台暂不支持直接通过链接提取字幕');
      },
    });
    const { job: unsupJob } = (await unsupportedRes.json()) as { job: { id: string } };
    for (let i = 0; i < 20 && jobManager.getJob(unsupJob.id)?.status !== 'failed'; i += 1) {
      await new Promise((r) => setTimeout(r, 10));
    }
    expect(jobManager.getJob(unsupJob.id)?.errorCode).toBe('UNSUPPORTED_URL');
  });

  it('routes pure local video without subtitles directly to local ASR transcriber', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'summarizeit-local-asr-'));
    tempDirs.push(dir);
    const fakeMedia = join(dir, '会议录屏.mp4');
    writeFileSync(fakeMedia, 'placeholder');

    let receivedHint: string | undefined;
    const result = await extractFromLocalFile({
      videoId: 'vid-local-asr',
      filePath: fakeMedia,
      originalName: '会议录屏.mp4',
      transcribeFn: async ({ languageHint, onProgress }) => {
        receivedHint = languageHint;
        onProgress?.(50, '本地语音识别中 50%');
        return [
          { id: 'c1', startSec: 0, endSec: 5, text: '大家好，今天演示纯视频语音提取。' },
          { id: 'c2', startSec: 5, endSec: 12, text: '无需字幕轨也能生成精读页面。' },
        ];
      },
    });

    expect(receivedHint).toBe('zh');
    expect(result.sourceType).toBe('local');
    expect(result.timestampSource).toBe('exact');
    expect(result.segments).toHaveLength(1);
    expect(result.segments[0].text).toContain('纯视频语音提取');
    expect(result.segments[0].text).toContain('无需字幕轨');
  });

  it('allows saving proxy-only config without LLM credentials', () => {
    const { store } = createTestEnv();
    const saved = store.saveLlmConfig({ proxyUrl: 'http://127.0.0.1:7890' });
    expect(saved.proxyUrl).toBe('http://127.0.0.1:7890');
    expect(saved.proxySource).toBe('file');
    expect(saved.isConfigured).toBe(false);
    expect(store.getResolvedProxyUrl()).toEqual({
      proxyUrl: 'http://127.0.0.1:7890',
      source: 'file',
    });
  });

  it('handles storage CRUD, config key masking/preservation, and HTTP 206/416 range responses', async () => {
    const { store, jobManager } = createTestEnv();

    let translateCalls = 0;
    const importRes = await startUrlImportJob({
      url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
      store,
      jobManager,
      extractFn: async ({ url, onStage }) => {
        onStage?.(1, '提取字幕与时间戳', 60);
        return {
          title: 'English Local-First Talk',
          sourceType: 'youtube',
          sourceLabel: 'YouTube',
          sourceUrl: url,
          youtubeVideoId: 'dQw4w9WgXcQ',
          language: 'en',
          timestampSource: 'exact',
          durationSec: 120,
          coverTone: 'ochre',
          segments: [
            { id: 'seg-1', startSec: 0, endSec: 60, text: 'Local-first software keeps files on disk.' },
            { id: 'seg-2', startSec: 60, endSec: 120, text: 'Plain JSON ages gracefully.' },
          ],
        };
      },
    });
    expect(importRes.status).toBe(202);
    const { job: importJob } = (await importRes.json()) as { job: { id: string } };

    let videoId = '';
    for (let i = 0; i < 20; i += 1) {
      const current = jobManager.getJob(importJob.id);
      if (current?.status === 'completed' && current.videoId) {
        videoId = current.videoId;
        break;
      }
      await new Promise((r) => setTimeout(r, 15));
    }
    expect(videoId).toBeTruthy();

    // Unconfigured translation rejected cleanly with 400
    const unconfiguredRes = await startTranslateJob({
      videoId,
      store,
      jobManager,
    });
    expect(unconfiguredRes.status).toBe(400);

    // Save config, verify key masking & preservation on model update
    const savedCfg = store.saveLlmConfig({
      preset: 'deepseek',
      baseUrl: 'https://api.deepseek.com/v1',
      apiKey: 'sk-secret-1234567890',
      model: 'deepseek-chat',
    });
    expect(savedCfg.isConfigured).toBe(true);
    expect(savedCfg.apiKeyMasked).not.toContain('123456');

    store.saveLlmConfig({
      preset: 'deepseek',
      baseUrl: 'https://api.deepseek.com/v1',
      apiKey: savedCfg.apiKeyMasked,
      model: 'deepseek-reasoner',
    });
    expect(store.getResolvedLlmConfig()?.apiKey).toBe('sk-secret-1234567890');

    // Run translation and confirm local caching
    const trRes = await startTranslateJob({
      videoId,
      store,
      jobManager,
      translateFn: async ({ segments, onBatchComplete }) => {
        translateCalls += 1;
        const result: Record<string, string> = {};
        segments.forEach((s, idx) => {
          result[s.id] = `中文译文 ${idx + 1}`;
        });
        onBatchComplete?.(100, result, segments.length, segments.length);
        return result;
      },
    });
    expect(trRes.status).toBe(202);
    const { job: trJob } = (await trRes.json()) as { job: { id: string } };
    for (let i = 0; i < 20; i += 1) {
      if (jobManager.getJob(trJob.id)?.status === 'completed') break;
      await new Promise((r) => setTimeout(r, 15));
    }
    expect(translateCalls).toBe(1);

    const secondTrRes = await startTranslateJob({
      videoId,
      store,
      jobManager,
    });
    const secondJson = (await secondTrRes.json()) as { alreadyTranslated?: boolean };
    expect(secondTrRes.status).toBe(200);
    expect(secondJson.alreadyTranslated).toBe(true);
    expect(translateCalls).toBe(1);

    // Progress update & URL deduplication
    const updated = store.updateProgress(videoId, 75);
    expect(updated?.lastPositionSec).toBe(75);

    const dupRes = await startUrlImportJob({
      url: 'https://youtu.be/dQw4w9WgXcQ?t=10',
      store,
      jobManager,
    });
    expect(dupRes.status).toBe(200);
    const dupBody = (await dupRes.json()) as {
      alreadyExists?: boolean;
      video?: { id: string };
    };
    expect(dupBody.alreadyExists).toBe(true);
    expect(dupBody.video?.id).toBe(videoId);

    // In-place re-extract preserves videoId, createdAt & lastPositionSec while refreshing metadata
    const reextractRes = await startUrlImportJob({
      url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
      replaceVideoId: videoId,
      store,
      jobManager,
      extractFn: async ({ url }) => ({
        title: 'Refreshed Title With Chapters',
        channel: 'Demo Channel',
        thumbnailUrl: 'https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg',
        chapters: [{ title: 'Intro', startSec: 0, endSec: 120 }],
        sourceType: 'youtube',
        sourceLabel: 'YouTube',
        sourceUrl: url,
        youtubeVideoId: 'dQw4w9WgXcQ',
        language: 'en',
        timestampSource: 'exact',
        durationSec: 120,
        coverTone: 'ochre',
        segments: [
          { id: 'seg-1', startSec: 0, endSec: 120, text: 'Refreshed complete paragraph.' },
        ],
      }),
    });
    expect(reextractRes.status).toBe(202);
    const { job: reJob } = (await reextractRes.json()) as { job: { id: string } };
    for (let i = 0; i < 20; i += 1) {
      if (jobManager.getJob(reJob.id)?.status === 'completed') break;
      await new Promise((r) => setTimeout(r, 15));
    }
    const refreshed = store.getVideo(videoId);
    expect(refreshed?.title).toBe('Refreshed Title With Chapters');
    expect(refreshed?.channel).toBe('Demo Channel');
    expect(refreshed?.chapters).toHaveLength(1);
    expect(refreshed?.lastPositionSec).toBe(75);
    expect(refreshed?.segments).toHaveLength(1);

    // HTTP 206 Partial Content & 416 Invalid Range
    const mediaPath = join(store.getMediaDir(videoId), 'media.mp4');
    writeFileSync(mediaPath, '0123456789ABCDEFGHIJ');

    const rangeRes = buildMediaRangeResponse(mediaPath, 'bytes=0-9');
    expect(rangeRes.status).toBe(206);
    expect(rangeRes.headers.get('content-range')).toBe('bytes 0-9/20');
    expect(await rangeRes.text()).toBe('0123456789');

    const invalidRangeRes = buildMediaRangeResponse(mediaPath, 'bytes=999-1200');
    expect(invalidRangeRes.status).toBe(416);

    expect(store.deleteVideo(videoId)).toBe(true);
    expect(store.listVideos()).toEqual([]);
  });

  it('strips reasoning tags, retries 503 Loading model, and backfills skipped segment IDs', async () => {
    expect(
      extractTranslationJson(
        '<think>internal reasoning</think>\n```json\n{"translations":[{"id":"seg-1","zh":"第一段"}]}\n```',
      ),
    ).toEqual([{ id: 'seg-1', zh: '第一段' }]);

    let callIndex = 0;
    const progressEvents: Array<{ pct: number; done: number; total: number }> = [];
    const mockFetch: typeof fetch = async (_url, init) => {
      callIndex += 1;
      // 1st call: transient 503 cold-start
      if (callIndex === 1) {
        return new Response('{"error":{"message":"Loading model"}}', {
          status: 503,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      // 2nd call: model returns seg-1 & seg-3 inside <think> block, skipping seg-2
      if (callIndex === 2) {
        return Response.json({
          choices: [
            {
              message: {
                content:
                  '<think>translating...</think>{"translations":[{"id":"seg-1","zh":"段落一"},{"id":"seg-3","zh":"段落三"}]}',
              },
            },
          ],
        });
      }
      // 3rd call: backfill request must ask specifically for seg-2
      const bodyStr = String(init?.body ?? '');
      expect(bodyStr).toContain('seg-2');
      return Response.json({
        choices: [
          {
            message: {
              content: '{"translations":[{"id":"seg-2","zh":"段落二"}]}',
            },
          },
        ],
      });
    };

    const result = await translateSegmentsBatch({
      segments: [
        { id: 'seg-1', startSec: 0, endSec: 10, text: 'First paragraph.' },
        { id: 'seg-2', startSec: 10, endSec: 20, text: 'Second paragraph.' },
        { id: 'seg-3', startSec: 20, endSec: 30, text: 'Third paragraph.' },
      ],
      config: {
        preset: 'custom',
        baseUrl: 'http://localhost:9999/v1',
        apiKey: 'sk-test',
        model: 'test-model',
        source: 'file',
      },
      fetchImpl: mockFetch,
      retryDelayBaseMs: 5,
      onBatchComplete: (pct, _partial, done, total) => {
        progressEvents.push({ pct, done, total });
      },
    });

    expect(callIndex).toBe(3);
    expect(result).toEqual({
      'seg-1': '段落一',
      'seg-2': '段落二',
      'seg-3': '段落三',
    });
    expect(progressEvents).toEqual([{ pct: 100, done: 3, total: 3 }]);
  });

  it('serves bundled read-only Demo videos without touching disk and blocks writes with HTTP 403', async () => {
    const nonexistentPath = join(
      tmpdir(),
      `summarizeit-readonly-never-created-${Date.now()}`,
    );
    const demoStore = new LibraryStore(nonexistentPath, { demoMode: true });
    expect(existsSync(nonexistentPath)).toBe(false);

    const summaries = demoStore.listVideos();
    expect(summaries).toHaveLength(3);
    for (const s of summaries) {
      const detail = demoStore.getVideo(s.id);
      expect(detail).not.toBeNull();
      expect(detail!.segments.length).toBeGreaterThan(10);
      expect(detail!.isTranslated).toBe(true);
      expect(detail!.chapters?.length ?? 0).toBeGreaterThan(0);
    }

    const demoCfg = demoStore.getPublicLlmConfig();
    expect(demoCfg.demoMode).toBe(true);
    expect(demoCfg.isConfigured).toBe(false);
    expect(demoCfg.asrStatus).toBeUndefined();

    // Local mode seedDemoVideos populates and deduplicates cleanly
    const { store: localStore } = createTestEnv();
    expect(localStore.seedDemoVideos()).toHaveLength(3);
    expect(localStore.seedDemoVideos()).toHaveLength(3);

    // Demo write guard returns HTTP 403 DEMO_MODE_READONLY across mutating route handlers
    const prevDemoEnv = process.env.DEMO_MODE;
    try {
      process.env.DEMO_MODE = 'true';
      const blocked = guardDemoModeWrite();
      expect(blocked?.status).toBe(403);
      const body = (await blocked?.json()) as { code?: string };
      expect(body.code).toBe('DEMO_MODE_READONLY');

      const urlRes = await importUrlRoute(
        new Request('http://localhost/api/videos/import-url', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ url: 'https://example.com' }),
        }),
      );
      expect(urlRes.status).toBe(403);
      expect(((await urlRes.json()) as { code?: string }).code).toBe('DEMO_MODE_READONLY');

      const cfgRes = await putConfigRoute(
        new Request('http://localhost/api/config', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ proxyUrl: 'http://127.0.0.1:9999' }),
        }),
      );
      expect(cfgRes.status).toBe(403);

      const dlRes = await downloadModelRoute(
        new Request('http://localhost/api/asr/models/download', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ modelId: 'small' }),
        }),
      );
      expect(dlRes.status).toBe(403);
    } finally {
      if (prevDemoEnv === undefined) delete process.env.DEMO_MODE;
      else process.env.DEMO_MODE = prevDemoEnv;
    }
  });

  it('enforces serial FIFO ASR queue with immediate queued-job cancellation and Windows .exe binary lookup', async () => {
    const queue = new AsrExecutionQueue(1);
    const events: string[] = [];
    let releaseFirst!: () => void;

    const first = queue.run({}, async () => {
      events.push('first:start');
      await new Promise<void>((r) => {
        releaseFirst = r;
      });
      events.push('first:end');
      return 'one';
    });

    const cancelSecond = new AbortController();
    const queuePositions: number[] = [];
    const second = queue.run(
      {
        signal: cancelSecond.signal,
        onQueuePosition: (pos) => queuePositions.push(pos),
      },
      async () => {
        events.push('second:start');
        return 'two';
      },
    );

    const third = queue.run({}, async () => {
      events.push('third:start');
      return 'three';
    });

    expect(queuePositions).toEqual([1]);

    // Cancelling queued second task must reject immediately while first is still running
    cancelSecond.abort();
    await expect(second).rejects.toThrow('操作已取消');

    releaseFirst();
    expect(await first).toBe('one');
    expect(await third).toBe('three');
    expect(events).toEqual(['first:start', 'first:end', 'third:start']);

    // Windows PATH delimiter & .exe discovery
    const winBinDir = mkdtempSync(join(tmpdir(), 'summarizeit-winbin-'));
    tempDirs.push(winBinDir);
    const fakeExe = join(winBinDir, 'whisper-cli.exe');
    writeFileSync(fakeExe, 'MZ');
    expect(
      resolveBinaryOnSystem(
        'whisper-cli',
        [],
        { PATH: `C:\\missing;${winBinDir}` },
        'win32',
      ),
    ).toBe(fakeExe);
  });

  it('downloads Whisper model atomically via .part -> .bin, supports mirror URLs, single-flight reuse, and cleans .part on cancel', async () => {
    const { store, jobManager } = createTestEnv();
    const modelsDir = mkdtempSync(join(tmpdir(), 'summarizeit-dl-models-'));
    tempDirs.push(modelsDir);

    const spec = getCatalogModelSpec('large-v3-turbo-q5_0')!;
    expect(resolveModelDownloadUrl(spec, false)).toContain('huggingface.co');
    expect(resolveModelDownloadUrl(spec, true)).toContain('hf-mirror.com');

    let finishDownload!: () => void;
    let downloadCalls = 0;
    const downloadFn = async ({
      destPartPath,
      onProgress,
      signal,
    }: {
      url: string;
      destPartPath: string;
      proxyUrl?: string;
      signal?: AbortSignal;
      onProgress?: (d: number, t: number) => void;
    }) => {
      downloadCalls += 1;
      writeFileSync(destPartPath, 'partial-model-bytes');
      onProgress?.(50, 100);
      await new Promise<void>((resolvePromise, reject) => {
        if (signal?.aborted) {
          reject(new Error('模型下载已取消'));
          return;
        }
        signal?.addEventListener('abort', () => reject(new Error('模型下载已取消')), {
          once: true,
        });
        finishDownload = resolvePromise;
      });
    };

    const res1 = await startModelDownloadJob({
      modelId: 'small',
      useMirror: true,
      store,
      jobManager,
      modelsDir,
      minValidBytes: 5,
      downloadFn,
    });
    expect(res1.status).toBe(202);
    const { job: job1 } = (await res1.json()) as { job: { id: string } };

    // Single-flight: duplicate request for same modelId reuses job1
    const resDup = await startModelDownloadJob({
      modelId: 'small',
      useMirror: true,
      store,
      jobManager,
      modelsDir,
      minValidBytes: 5,
      downloadFn,
    });
    const { job: jobDup } = (await resDup.json()) as { job: { id: string } };
    expect(jobDup.id).toBe(job1.id);
    expect(downloadCalls).toBe(1);

    finishDownload();
    for (let i = 0; i < 20 && jobManager.getJob(job1.id)?.status !== 'completed'; i += 1) {
      await new Promise((r) => setTimeout(r, 15));
    }
    expect(jobManager.getJob(job1.id)?.status).toBe('completed');
    const finalModelPath = join(modelsDir, 'ggml-small.bin');
    expect(existsSync(finalModelPath)).toBe(true);
    expect(existsSync(`${finalModelPath}.part`)).toBe(false);
    expect(store.getResolvedAsrModelPath()).toBe(finalModelPath);

    // Cancelling an in-flight download removes .part cleanly
    const resCancel = await startModelDownloadJob({
      modelId: 'large-v3-turbo',
      useMirror: false,
      store,
      jobManager,
      modelsDir,
      minValidBytes: 5,
      downloadFn,
    });
    const { job: cancelJobSnap } = (await resCancel.json()) as { job: { id: string } };
    await new Promise((r) => setTimeout(r, 20));
    jobManager.cancelJob(cancelJobSnap.id);
    await new Promise((r) => setTimeout(r, 30));
    expect(existsSync(join(modelsDir, 'ggml-large-v3-turbo.bin.part'))).toBe(false);
  });

  it('extracts JSON from reasoning models, grounds timestamps onto real segments, and normalizes AI vs native chapters', () => {
    const parsed = extractJsonObjectFromLlm<{ tldr: string; count: number }>(
      `<think>analyzing transcript...</think>\n\`\`\`json\n{"tldr": "核心结论", "count": 3,}\n\`\`\``,
    );
    expect(parsed).toEqual({ tldr: '核心结论', count: 3 });

    const segments = [
      { id: 's0', startSec: 2, endSec: 45, text: '开场介绍背景与动机。' },
      { id: 's1', startSec: 45, endSec: 130, text: '拆解方法原理。' },
      { id: 's2', startSec: 130, endSec: 240, text: '实验对比与结论。' },
    ];

    expect(resolveGroundedStartSec({ segmentIndex: 1 }, segments, 240)).toBe(45);
    expect(resolveGroundedStartSec({ startSec: 50 }, segments, 240)).toBe(45);
    expect(resolveGroundedStartSec({ timestamp: '02:12' }, segments, 240)).toBe(130);

    // AI auto-chaptering anchors chapter 0 to 00:00, deduplicates near-identical timestamps, and computes contiguous endSec
    const aiResult = normalizeAiSummaryResult({
      payload: {
        tldr: '一句话导读',
        overview: '完整概要内容',
        keywords: ['世界模型', 'JEPA', 'JEPA'],
        highlights: [
          { segmentIndex: 2, title: '结论验证', detail: '实验表现优异' },
          { segmentIndex: 1, title: '方法机制', detail: '核心模块讲解' },
        ],
        chapters: [
          { segmentIndex: 0, title: '背景引入', summary: '交代问题' },
          { startSec: 8, title: '距离过近重复章', summary: '应去重' },
          { segmentIndex: 1, title: '核心机制', summary: '拆解核心架构' },
          { segmentIndex: 2, title: '实验与总结', summary: '给出实验结论' },
        ],
        takeaways: ['结论一', '结论二'],
      },
      segments,
      durationSec: 240,
      shouldGenerateChapters: true,
      model: 'deepseek-chat',
      generatedAt: '2026-12-26T12:00:00.000Z',
    });

    expect(aiResult.chaptersSource).toBe('ai');
    expect(aiResult.chapters).toEqual([
      { startSec: 0, endSec: 45, title: '背景引入' },
      { startSec: 45, endSec: 130, title: '核心机制' },
      { startSec: 130, endSec: 240, title: '实验与总结' },
    ]);
    // Highlights are sorted chronologically
    expect(aiResult.aiSummary.highlights.map((h) => h.startSec)).toEqual([45, 130]);
    expect(aiResult.aiSummary.keywords).toEqual(['世界模型', 'JEPA']);

    // Native chapter preservation keeps original titles & times untouched while attaching Chinese digests
    const nativeResult = normalizeAiSummaryResult({
      payload: {
        tldr: '原生章节精读',
        overview: '概要',
        highlights: [{ segmentIndex: 1, title: '要点', detail: '说明' }],
        chapters: [
          { startSec: 0, title: 'ignored', summary: '第一章中文摘要' },
          { startSec: 130, title: 'ignored', summary: '第二章中文摘要' },
        ],
        takeaways: ['启发'],
      },
      segments,
      durationSec: 240,
      nativeChapters: [
        { startSec: 0, endSec: 130, title: 'Intro & Motivation' },
        { startSec: 130, endSec: 240, title: 'Results' },
      ],
      shouldGenerateChapters: false,
      model: 'deepseek-chat',
    });
    expect(nativeResult.chaptersSource).toBe('native');
    expect(nativeResult.chapters.map((c) => c.title)).toEqual([
      'Intro & Motivation',
      'Results',
    ]);
    expect(nativeResult.aiSummary.chapterDigests.map((d) => d.summary)).toEqual([
      '第一章中文摘要',
      '第二章中文摘要',
    ]);
  });

  it('supports single-pass & long-video map-reduce summarization, persists summary.json, backs up & restores native chapters, and enforces DEMO_MODE guard', async () => {
    const { dir, store, jobManager } = createTestEnv();

    // Verify map-reduce windowing triggers cleanly on long transcripts
    const longSegments = Array.from({ length: 40 }, (_, i) => ({
      id: `seg-${i}`,
      startSec: i * 45,
      endSec: (i + 1) * 45,
      text: `第 ${i} 段详细技术内容讲解：${'核心论证与架构细节说明。'.repeat(70)}`,
    }));
    const windows = splitTranscriptWindows(longSegments, 16_000);
    expect(windows.length).toBeGreaterThanOrEqual(2);

    let llmCallCount = 0;
    const mockLongFetch = (async () => {
      llmCallCount += 1;
      const isReduce = llmCallCount > windows.length;
      const content = isReduce
        ? JSON.stringify({
            tldr: '长视频全局导读',
            overview: '多段汇总后的整体精读概要',
            keywords: ['长视频', 'MapReduce'],
            highlights: [
              { segmentIndex: 2, title: '前半段核心', detail: '要点一' },
              { segmentIndex: 30, title: '后半段结论', detail: '要点二' },
            ],
            chapters: [
              { segmentIndex: 0, title: '第一部分', summary: '铺垫背景' },
              { segmentIndex: 20, title: '第二部分', summary: '深入剖析' },
            ],
            takeaways: ['长视频自动分块汇总有效。'],
          })
        : JSON.stringify({
            sections: [{ segmentIndex: (llmCallCount - 1) * 10, title: '片段小节', summary: '片段摘要' }],
            keyPoints: [{ segmentIndex: (llmCallCount - 1) * 10 + 1, title: '片段要点', detail: '细节' }],
          });
      return new Response(
        JSON.stringify({ choices: [{ message: { content } }] }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }) as typeof fetch;

    const mapReduceRes = await generateVideoSummaryAndChapters({
      title: '超长架构课',
      durationSec: 1800,
      segments: longSegments,
      config: {
        source: 'file',
        preset: 'deepseek',
        baseUrl: 'https://api.example.com/v1',
        apiKey: 'sk-test',
        model: 'deepseek-chat',
      },
      fetchImpl: mockLongFetch,
      retryDelayBaseMs: 5,
    });
    expect(llmCallCount).toBe(windows.length + 1);
    expect(mapReduceRes.chaptersSource).toBe('ai');
    expect(mapReduceRes.chapters).toHaveLength(2);
    expect(mapReduceRes.aiSummary.tldr).toBe('长视频全局导读');

    // End-to-end job handler + storage persistence + native chapter backup/restore
    store.saveVideo({
      id: 'vid-sum-test',
      title: '测试原生章节视频',
      sourceType: 'youtube',
      sourceLabel: 'YouTube',
      chapters: [
        { startSec: 0, endSec: 60, title: 'Original Part 1' },
        { startSec: 60, endSec: 120, title: 'Original Part 2' },
      ],
      chaptersSource: 'native',
      language: 'en',
      isTranslated: false,
      timestampSource: 'exact',
      durationSec: 120,
      lastPositionSec: 0,
      segmentCount: 2,
      createdAt: '2026-12-26T00:00:00.000Z',
      updatedAt: '2026-12-26T00:00:00.000Z',
      coverTone: 'ochre',
      segments: [
        { id: 's1', startSec: 0, endSec: 60, text: 'Opening argument about engineering.' },
        { id: 's2', startSec: 60, endSec: 120, text: 'Closing verification practices.' },
      ],
    });

    // Without LLM configured -> 400 LLM_NOT_CONFIGURED
    const unconfiguredRes = await startSummarizeJob({
      videoId: 'vid-sum-test',
      store,
      jobManager,
    });
    expect(unconfiguredRes.status).toBe(400);
    const unconfiguredBody = (await unconfiguredRes.json()) as { code?: string };
    expect(unconfiguredBody.code).toBe('LLM_NOT_CONFIGURED');

    store.saveLlmConfig({
      preset: 'deepseek',
      baseUrl: 'https://api.deepseek.com/v1',
      apiKey: 'sk-test-key-1234',
      model: 'deepseek-chat',
    });

    // Run job with regenerateChapters=true so native chapters get backed up and replaced by AI chapters
    const jobRes = await startSummarizeJob({
      videoId: 'vid-sum-test',
      regenerateChapters: true,
      store,
      jobManager,
      summarizeFn: async () => ({
        chaptersSource: 'ai',
        chapters: [
          { startSec: 0, endSec: 60, title: '工程论点引入' },
          { startSec: 60, endSec: 120, title: '自动化验证实践' },
        ],
        aiSummary: {
          tldr: '以工程约束与自动化验证守住代码质量。',
          overview: '概要',
          highlights: [{ startSec: 60, title: '验证闭环', detail: '投入验证以建立信任' }],
          chapterDigests: [
            { startSec: 0, endSec: 60, title: '工程论点引入', summary: '提出核心论点' },
            { startSec: 60, endSec: 120, title: '自动化验证实践', summary: '展示验证方案' },
          ],
          takeaways: ['先建约束再扩自动化'],
          chaptersSource: 'ai',
          model: 'deepseek-chat',
          generatedAt: '2026-12-26T12:00:00.000Z',
        },
      }),
    });
    expect(jobRes.status).toBe(202);
    const { job } = (await jobRes.json()) as { job: { id: string } };
    for (let i = 0; i < 20 && jobManager.getJob(job.id)?.status !== 'completed'; i += 1) {
      await new Promise((r) => setTimeout(r, 10));
    }
    expect(jobManager.getJob(job.id)?.status).toBe('completed');

    // Summary persisted in summary.json while index.json stays lean
    expect(existsSync(join(dir, 'library', 'vid-sum-test', 'summary.json'))).toBe(true);
    expect(existsSync(join(dir, 'library', 'vid-sum-test', 'native-chapters.json'))).toBe(true);
    const loaded = store.getVideo('vid-sum-test')!;
    expect(loaded.isSummarized).toBe(true);
    expect(loaded.chaptersSource).toBe('ai');
    expect(loaded.chapters?.map((c) => c.title)).toEqual(['工程论点引入', '自动化验证实践']);
    expect(loaded.nativeChapters?.map((c) => c.title)).toEqual(['Original Part 1', 'Original Part 2']);
    expect(store.listVideos()[0].isSummarized).toBe(true);
    expect((store.listVideos()[0] as unknown as Record<string, unknown>).aiSummary).toBeUndefined();

    // Repeat call without force returns instant cached 200
    const cachedRes = await startSummarizeJob({
      videoId: 'vid-sum-test',
      store,
      jobManager,
    });
    expect(cachedRes.status).toBe(200);
    const cachedBody = (await cachedRes.json()) as { alreadySummarized?: boolean };
    expect(cachedBody.alreadySummarized).toBe(true);

    // Restore native chapters cleanly
    const restored = store.restoreNativeChapters('vid-sum-test')!;
    expect(restored.chaptersSource).toBe('native');
    expect(restored.chapters?.map((c) => c.title)).toEqual(['Original Part 1', 'Original Part 2']);
    expect(existsSync(join(dir, 'library', 'vid-sum-test', 'native-chapters.json'))).toBe(false);

    // DEMO_MODE write guard blocks POST /api/videos/[id]/summarize with 403 DEMO_MODE_READONLY
    const prevDemo = process.env.DEMO_MODE;
    process.env.DEMO_MODE = 'true';
    try {
      const demoBlocked = await summarizeRoute(
        new Request('http://localhost/api/videos/demo-llm-explained/summarize', {
          method: 'POST',
          body: JSON.stringify({ force: true }),
        }),
        { params: Promise.resolve({ id: 'demo-llm-explained' }) },
      );
      expect(demoBlocked.status).toBe(403);
      const blockedJson = (await demoBlocked.json()) as { code?: string };
      expect(blockedJson.code).toBe('DEMO_MODE_READONLY');

      // Bundled Demo videos all expose curated aiSummary in read-only mode
      const demoStore = new LibraryStore(join(dir, 'nonexistent-demo'), { demoMode: true });
      const demoList = demoStore.listVideos();
      expect(demoList).toHaveLength(3);
      for (const item of demoList) {
        expect(item.isSummarized).toBe(true);
        const detail = demoStore.getVideo(item.id);
        expect(detail?.aiSummary?.tldr.length).toBeGreaterThan(10);
        expect(detail?.aiSummary?.highlights.length).toBeGreaterThanOrEqual(4);
        expect(detail?.aiSummary?.chapterDigests.length).toBe(detail?.chapters?.length);
      }
    } finally {
      if (prevDemo === undefined) {
        delete process.env.DEMO_MODE;
      } else {
        process.env.DEMO_MODE = prevDemo;
      }
    }
  });

  it('extracts accurate ECONNRESET diagnostics headline, syncs lowercase proxy env vars, and picks best YouTube subtitle track', () => {
    let caught: unknown = null;
    try {
      buildSegmentsFromSummarizeJson(
        {
          extracted: {
            url: 'https://www.youtube.com/watch?v=IW2y0X79nng',
            content: '',
            diagnostics: {
              strategy: 'html',
              markdown: {
                notes: 'skipped (url fallback: fetch failed: read ECONNRESET)',
              },
              firecrawl: {
                notes: 'skipped (url-only fallback: fetch failed: read ECONNRESET)',
              },
            },
          },
        },
        0,
        {
          inputLabel: 'https://www.youtube.com/watch?v=IW2y0X79nng',
          proxyUrl: 'http://127.0.0.1:7890',
        },
      );
    } catch (err) {
      caught = err;
    }

    expect(caught).toBeInstanceOf(ExtractionError);
    expect((caught as ExtractionError).code).toBe('NETWORK_ERROR');
    expect((caught as Error).message).toContain(
      '提取失败：无法访问视频链接（fetch failed: read ECONNRESET）',
    );
    expect((caught as Error).message).not.toContain('（ed）');

    const proxyEnv = buildSummarizeEnv(null, 'http://127.0.0.1:7890', {
      https_proxy: 'http://stale:9999',
    });
    expect(proxyEnv.HTTPS_PROXY).toBe('http://127.0.0.1:7890');
    expect(proxyEnv.https_proxy).toBe('http://127.0.0.1:7890');
    expect(proxyEnv.HTTP_PROXY).toBe('http://127.0.0.1:7890');
    expect(proxyEnv.http_proxy).toBe('http://127.0.0.1:7890');
    expect(proxyEnv.NODE_USE_ENV_PROXY).toBe('1');

    expect(
      pickBestYouTubeSubtitleLang(
        [],
        ['ab', 'ar-orig', 'en-orig', 'zh-Hans'],
        '央视财经专访埃隆·马斯克完整回顾',
        'en-US',
      ),
    ).toEqual({ lang: 'en-orig', isAuto: true });

    expect(
      pickBestYouTubeSubtitleLang(
        [],
        ['ab', 'ar-orig', 'en-orig', 'zh-Hans'],
        '央视财经专访埃隆·马斯克完整回顾',
      ),
    ).toEqual({ lang: 'en-orig', isAuto: true });

    expect(
      pickBestYouTubeSubtitleLang(
        ['live_chat', 'en', 'zh-Hans'],
        ['en-orig'],
        '央视财经专访埃隆·马斯克',
      ),
    ).toEqual({ lang: 'zh-Hans', isAuto: false });
  });
});
