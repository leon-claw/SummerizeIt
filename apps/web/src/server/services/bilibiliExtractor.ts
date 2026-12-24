import { spawn } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { extname, join } from 'node:path';
import {
  detectPrimaryLanguage,
  mergeSegmentsIntoParagraphs,
  parseBilibiliUrl,
  parseWebVttOrSrt,
  type TranscriptSegment,
  type VideoChapter,
} from '@summarizeit/shared';
import { ExtractionError } from './extractionError';
import {
  hasCjkCharacters,
  transcribeMediaWithLocalAsr,
  type LocalAsrTranscribeOptions,
} from './localAsr';
import {
  downloadCoverImage,
  extractLocalPosterFrame,
  resolveYtDlpBinary,
} from './mediaMetadata';

export interface BilibiliExtractedResult {
  alreadyExists?: false;
  title: string;
  channel?: string;
  thumbnailUrl?: string;
  chapters?: VideoChapter[];
  sourceType: 'bilibili';
  sourceLabel: 'B站';
  sourceUrl: string;
  bilibiliBvid?: string;
  bilibiliPage?: number;
  mediaUrl: string;
  language: 'zh' | 'en' | 'other';
  timestampSource: 'exact';
  durationSec: number;
  segments: TranscriptSegment[];
  coverTone: 'slate';
}

export interface BilibiliDedupeHit {
  alreadyExists: true;
  existingVideoId: string;
}

interface RawYtDlpBilibiliJson {
  id?: string;
  bvid?: string;
  title?: string;
  fulltitle?: string;
  uploader?: string;
  channel?: string;
  thumbnail?: string;
  duration?: number;
  webpage_url?: string;
  is_live?: boolean;
  live_status?: string;
  playlist_index?: number;
  chapters?: Array<{
    start_time?: number;
    end_time?: number;
    title?: string;
  }>;
  subtitles?: Record<string, unknown>;
  automatic_captions?: Record<string, unknown>;
}

const NETWORK_ERR_RE =
  /(ECONNRESET|ETIMEDOUT|ENOTFOUND|ECONNREFUSED|Connection reset|timed out|Unable to download webpage|Name or service not known|Temporary failure in name resolution)/i;

const UNSUPPORTED_BILI_ERR_RE =
  /(412|Precondition Failed|login|log in|cookies|VIP|大会员|付费|仅限|bangumi|cheese|Unsupported URL|This video is unavailable|HTTP Error 403|HTTP Error 404)/i;

function buildDirectBiliEnv(): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...process.env };
  delete env.HTTP_PROXY;
  delete env.HTTPS_PROXY;
  delete env.ALL_PROXY;
  delete env.http_proxy;
  delete env.https_proxy;
  delete env.all_proxy;
  delete env.NODE_USE_ENV_PROXY;
  return env;
}

function buildProxiedEnv(proxyUrl: string): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...process.env };
  env.HTTP_PROXY = proxyUrl;
  env.HTTPS_PROXY = proxyUrl;
  env.ALL_PROXY = proxyUrl;
  env.NODE_USE_ENV_PROXY = '1';
  return env;
}

function spawnYtDlp(
  args: string[],
  options: {
    env: NodeJS.ProcessEnv;
    timeoutMs: number;
    signal?: AbortSignal;
    onLine?: (line: string) => void;
  },
): Promise<{ stdout: string; stderr: string }> {
  return new Promise((resolvePromise, reject) => {
    const child = spawn(resolveYtDlpBinary(), args, {
      env: options.env,
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    let stdout = '';
    let stderr = '';
    let settled = false;

    const cleanup = () => {
      clearTimeout(timer);
      options.signal?.removeEventListener('abort', onAbort);
    };

    const onAbort = () => {
      if (settled) return;
      settled = true;
      child.kill('SIGTERM');
      cleanup();
      reject(new Error('操作已取消'));
    };

    if (options.signal) {
      if (options.signal.aborted) {
        onAbort();
        return;
      }
      options.signal.addEventListener('abort', onAbort);
    }

    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      child.kill('SIGTERM');
      cleanup();
      reject(new Error('B 站视频获取超时，请稍后重试'));
    }, options.timeoutMs);

    const handleChunk = (chunk: Buffer, isErr: boolean) => {
      const text = chunk.toString('utf8');
      if (isErr) stderr += text;
      else stdout += text;
      if (options.onLine) {
        for (const line of text.split(/[\r\n]+/)) {
          if (line.trim()) options.onLine(line);
        }
      }
    };

    child.stdout.on('data', (c: Buffer) => handleChunk(c, false));
    child.stderr.on('data', (c: Buffer) => handleChunk(c, true));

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
        resolvePromise({ stdout, stderr });
      } else {
        const detail = stderr.trim().slice(-800) || stdout.trim().slice(-500);
        reject(new Error(`yt-dlp 执行失败 (exit=${code})${detail ? `\n${detail}` : ''}`));
      }
    });
  });
}

async function runYtDlpDirectFirst(
  args: string[],
  options: {
    proxyUrl?: string;
    timeoutMs: number;
    signal?: AbortSignal;
    onLine?: (line: string) => void;
  },
): Promise<{ stdout: string; stderr: string; usedProxy: boolean }> {
  try {
    const res = await spawnYtDlp(args, {
      env: buildDirectBiliEnv(),
      timeoutMs: options.timeoutMs,
      signal: options.signal,
      onLine: options.onLine,
    });
    return { ...res, usedProxy: false };
  } catch (err) {
    if (options.signal?.aborted) throw err;
    const msg = err instanceof Error ? err.message : String(err);
    const proxy = options.proxyUrl?.trim();
    if (proxy && NETWORK_ERR_RE.test(msg)) {
      const res = await spawnYtDlp(args, {
        env: buildProxiedEnv(proxy),
        timeoutMs: options.timeoutMs,
        signal: options.signal,
        onLine: options.onLine,
      });
      return { ...res, usedProxy: true };
    }
    throw err;
  }
}

export function extractCanonicalBilibiliIdentity(
  raw: RawYtDlpBilibiliJson,
  inputUrl: string,
): { bvid: string | null; page: number; canonicalUrl: string } {
  const fromInput = parseBilibiliUrl(inputUrl);
  const fromWebpage = raw.webpage_url ? parseBilibiliUrl(raw.webpage_url) : null;

  const idMatch =
    (raw.bvid && /^(BV[0-9A-Za-z]{10,})$/.exec(raw.bvid)?.[1]) ??
    (raw.id && /^(BV[0-9A-Za-z]{10,})/.exec(raw.id)?.[1]) ??
    fromWebpage?.bvid ??
    fromInput.bvid ??
    null;

  const pageFromId =
    raw.id && /_p(\d+)$/i.exec(raw.id) ? Number(/_p(\d+)$/i.exec(raw.id)![1]) : null;
  const page =
    (pageFromId && pageFromId >= 1 ? pageFromId : null) ??
    (fromWebpage && fromWebpage.page > 1 ? fromWebpage.page : null) ??
    fromInput.page ??
    1;

  const canonicalUrl = idMatch
    ? page > 1
      ? `https://www.bilibili.com/video/${idMatch}/?p=${page}`
      : `https://www.bilibili.com/video/${idMatch}/`
    : raw.webpage_url?.trim() || inputUrl;

  return { bvid: idMatch, page, canonicalUrl };
}

function pickRealSubtitleLanguage(raw: RawYtDlpBilibiliJson): string | null {
  const allKeys = [
    ...Object.keys(raw.subtitles ?? {}),
    ...Object.keys(raw.automatic_captions ?? {}),
  ].filter((lang) => lang.toLowerCase() !== 'danmaku');

  if (allKeys.length === 0) return null;

  const preferred = ['zh-CN', 'zh-Hans', 'zh', 'ai-zh', 'zh-Hant', 'en', 'en-US'];
  for (const cand of preferred) {
    const matched = allKeys.find((k) => k.toLowerCase() === cand.toLowerCase());
    if (matched) return matched;
  }
  return allKeys[0] ?? null;
}

function parseBilibiliChapters(raw: RawYtDlpBilibiliJson): VideoChapter[] {
  if (!Array.isArray(raw.chapters)) return [];
  return raw.chapters
    .filter(
      (c) =>
        typeof c.start_time === 'number' &&
        typeof c.title === 'string' &&
        c.title.trim().length > 0,
    )
    .map((c) => ({
      startSec: Math.max(0, Math.round(c.start_time!)),
      endSec:
        typeof c.end_time === 'number' && c.end_time > c.start_time!
          ? Math.round(c.end_time)
          : Math.round(c.start_time!) + 60,
      title: c.title!.trim(),
    }));
}

export function parseYtDlpDownloadPercent(line: string): number | null {
  const m = /\[download\]\s+(\d{1,3}(?:\.\d+)?)%/.exec(line);
  if (!m) return null;
  const n = Number(m[1]);
  return Number.isFinite(n) ? Math.max(0, Math.min(100, n)) : null;
}

export async function extractFromBilibili(options: {
  url: string;
  videoId: string;
  mediaDir: string;
  isReextract?: boolean;
  proxyUrl?: string;
  asrModelPath?: string;
  signal?: AbortSignal;
  onResolvedIdentity?: (identity: { bvid: string; page: number }) => string | null;
  onStage?: (stageIndex: number, stageLabel: string, progress: number) => void;
  transcribeFn?: (opts: LocalAsrTranscribeOptions) => Promise<TranscriptSegment[]>;
}): Promise<BilibiliExtractedResult | BilibiliDedupeHit> {
  const {
    url,
    videoId,
    mediaDir,
    isReextract = false,
    proxyUrl,
    asrModelPath,
    signal,
    onResolvedIdentity,
    onStage,
    transcribeFn = transcribeMediaWithLocalAsr,
  } = options;

  onStage?.(0, '解析 B 站视频信息与章节', 8);

  let metaStdout = '';
  let usedProxy = false;
  try {
    const res = await runYtDlpDirectFirst(
      ['--no-warnings', '--no-playlist', '--dump-single-json', '--skip-download', url],
      { proxyUrl, timeoutMs: 30_000, signal },
    );
    metaStdout = res.stdout;
    usedProxy = res.usedProxy;
  } catch (err) {
    if (signal?.aborted) throw err;
    const msg = err instanceof Error ? err.message : String(err);
    if (UNSUPPORTED_BILI_ERR_RE.test(msg)) {
      throw new ExtractionError(
        'UNSUPPORTED_URL',
        `该 B 站链接暂不支持免登录直接提取（可能为大会员、付费课程、番剧或受风控限制）\n来源：${url}\n${msg}`,
      );
    }
    throw err;
  }

  let raw: RawYtDlpBilibiliJson;
  try {
    const start = metaStdout.indexOf('{');
    const end = metaStdout.lastIndexOf('}');
    raw = JSON.parse(metaStdout.slice(start, end + 1)) as RawYtDlpBilibiliJson;
  } catch {
    throw new ExtractionError(
      'UNSUPPORTED_URL',
      `未能解析该 B 站链接的视频元信息\n来源：${url}`,
    );
  }

  if (raw.is_live || raw.live_status === 'is_live') {
    throw new ExtractionError(
      'UNSUPPORTED_URL',
      `暂不支持直播链接直接提取，可录制保存本地后通过语音识别提取台词\n来源：${url}`,
    );
  }

  const resolvedWebUrl = raw.webpage_url?.trim() || url;
  if (
    /\/(bangumi|cheese|read)\//i.test(resolvedWebUrl) ||
    /live\.bilibili\.com/i.test(resolvedWebUrl)
  ) {
    throw new ExtractionError(
      'UNSUPPORTED_URL',
      `该 B 站页面不属于普通投稿视频（番剧 / 课堂 / 直播 / 专栏），暂不支持直接通过链接提取\n来源：${resolvedWebUrl}`,
    );
  }

  const identity = extractCanonicalBilibiliIdentity(raw, url);
  if (identity.bvid && !isReextract && onResolvedIdentity) {
    const existingId = onResolvedIdentity({
      bvid: identity.bvid,
      page: identity.page,
    });
    if (existingId) {
      return { alreadyExists: true, existingVideoId: existingId };
    }
  }

  const chapters = parseBilibiliChapters(raw);
  const rawTitle = (raw.title || raw.fulltitle || identity.bvid || 'B站视频').trim();
  const title =
    identity.page > 1 && !rawTitle.includes(`P${identity.page}`)
      ? `${rawTitle} (P${identity.page})`
      : rawTitle;
  const channel = (raw.uploader || raw.channel || '').trim() || undefined;
  const reportedDuration =
    typeof raw.duration === 'number' && raw.duration > 0
      ? Math.round(raw.duration)
      : 0;

  const tempWorkDir = mkdtempSync(join(tmpdir(), 'summarizeit-bili-'));
  const envForDownload = usedProxy && proxyUrl?.trim()
    ? buildProxiedEnv(proxyUrl.trim())
    : buildDirectBiliEnv();

  try {
    mkdirSync(mediaDir, { recursive: true });
    onStage?.(1, '下载 B 站 720p 视频', 15);

    const tempVideoTemplate = join(tempWorkDir, 'media.%(ext)s');
    let lastPct = 0;
    try {
      await spawnYtDlp(
        [
          '--no-warnings',
          '--no-playlist',
          '-f',
          'bv[height<=720][vcodec^=avc1]+ba[ext=m4a]/bv[height<=720]+ba/best[height<=720]/best',
          '--merge-output-format',
          'mp4',
          '--newline',
          '-o',
          tempVideoTemplate,
          identity.canonicalUrl,
        ],
        {
          env: envForDownload,
          timeoutMs: 10 * 60_000,
          signal,
          onLine: (line) => {
            const pct = parseYtDlpDownloadPercent(line);
            if (pct !== null && pct >= lastPct) {
              lastPct = pct;
              const mapped = Math.min(54, 15 + Math.round(pct * 0.39));
              onStage?.(1, `下载 B 站视频 ${Math.round(pct)}%`, mapped);
            }
          },
        },
      );
    } catch (err) {
      if (signal?.aborted) throw err;
      const msg = err instanceof Error ? err.message : String(err);
      if (UNSUPPORTED_BILI_ERR_RE.test(msg)) {
        throw new ExtractionError(
          'UNSUPPORTED_URL',
          `该 B 站视频流受权限限制无法直接下载\n来源：${identity.canonicalUrl}\n${msg}`,
        );
      }
      throw err;
    }

    const downloadedMediaName = readdirSync(tempWorkDir).find(
      (f) => f.startsWith('media.') && !f.endsWith('.part') && !f.endsWith('.ytdl'),
    );
    if (!downloadedMediaName) {
      throw new Error('B 站视频下载完成但未找到媒体文件');
    }

    const downloadedMediaPath = join(tempWorkDir, downloadedMediaName);
    const mediaExt = extname(downloadedMediaName).toLowerCase() || '.mp4';
    const finalMediaPath = join(mediaDir, `media${mediaExt}`);

    // Extract or download cover poster locally to bypass Bilibili Referer hotlink 403
    const tempPosterPath = join(tempWorkDir, 'poster.jpg');
    let hasPoster = false;
    if (raw.thumbnail) {
      hasPoster = await downloadCoverImage(raw.thumbnail, tempPosterPath, {
        referer: 'https://www.bilibili.com/',
        signal,
      });
    }
    if (!hasPoster) {
      hasPoster = await extractLocalPosterFrame(
        downloadedMediaPath,
        tempPosterPath,
        signal,
      );
    }

    // Attempt real CC subtitles first (excluding danmaku); otherwise run local whisper.cpp ASR
    let rawCues: TranscriptSegment[] = [];
    const subLang = pickRealSubtitleLanguage(raw);
    if (subLang) {
      onStage?.(2, '提取 B 站内嵌字幕', 60);
      try {
        const subDir = join(tempWorkDir, 'subs');
        mkdirSync(subDir, { recursive: true });
        await spawnYtDlp(
          [
            '--no-warnings',
            '--no-playlist',
            '--skip-download',
            '--write-subs',
            '--write-auto-subs',
            '--sub-format',
            'vtt/srt',
            '--sub-langs',
            subLang,
            '-o',
            join(subDir, 'sub.%(ext)s'),
            identity.canonicalUrl,
          ],
          { env: envForDownload, timeoutMs: 25_000, signal },
        );
        const subFile = readdirSync(subDir).find((f) => /\.(vtt|srt)$/i.test(f));
        if (subFile) {
          rawCues = parseWebVttOrSrt(readFileSync(join(subDir, subFile), 'utf8'));
        }
      } catch {
        // Fall through seamlessly to local ASR
      }
    }

    if (rawCues.length === 0) {
      onStage?.(2, '本地语音识别中 0%', 56);
      rawCues = await transcribeFn({
        mediaPath: downloadedMediaPath,
        languageHint: hasCjkCharacters(title) ? 'zh' : 'auto',
        modelPathOverride: asrModelPath,
        signal,
        onProgress: (pct, label) => {
          const mapped = Math.min(95, 56 + Math.round(pct * 0.39));
          onStage?.(2, label, mapped);
        },
      });
    }

    onStage?.(2, '整理阅读段落与章节', 96);
    const segments = mergeSegmentsIntoParagraphs(rawCues, chapters);
    if (segments.length === 0) {
      throw new Error('未能从该 B 站视频中提取到有效台词段落');
    }

    // Atomically place media & poster into library dir only after extraction succeeds
    for (const existing of readdirSync(mediaDir)) {
      if (existing.startsWith('media.')) {
        rmSync(join(mediaDir, existing), { force: true });
      }
    }
    renameSync(downloadedMediaPath, finalMediaPath);

    const finalPosterPath = join(mediaDir, 'poster.jpg');
    if (hasPoster && existsSync(tempPosterPath)) {
      renameSync(tempPosterPath, finalPosterPath);
    }

    const durationSec =
      reportedDuration > 0
        ? reportedDuration
        : Math.ceil(segments[segments.length - 1].endSec);

    return {
      title,
      channel,
      thumbnailUrl: hasPoster ? `/api/videos/${videoId}/poster` : undefined,
      chapters: chapters.length > 0 ? chapters : undefined,
      sourceType: 'bilibili',
      sourceLabel: 'B站',
      sourceUrl: identity.canonicalUrl,
      bilibiliBvid: identity.bvid ?? undefined,
      bilibiliPage: identity.page,
      mediaUrl: `/api/videos/${videoId}/media`,
      language: detectPrimaryLanguage(segments),
      timestampSource: 'exact',
      durationSec,
      segments,
      coverTone: 'slate',
    };
  } finally {
    rmSync(tempWorkDir, { recursive: true, force: true });
  }
}
