import { spawn } from 'node:child_process';
import {
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  detectPrimaryLanguage,
  estimateSegmentsFromPlainText,
  extractYouTubeVideoId,
  mergeSegmentsIntoParagraphs,
  parseTimedTranscriptText,
  parseWebVttOrSrt,
  type CoverTone,
  type TimestampSource,
  type TranscriptSegment,
  type VideoChapter,
  type VideoSourceType,
} from '@summarizeit/shared';
import type { ResolvedLlmConfig } from '../storage';
import { ExtractionError } from './extractionError';
import {
  hasCjkCharacters,
  transcribeMediaWithLocalAsr,
  type LocalAsrTranscribeOptions,
} from './localAsr';
import {
  extractLocalPosterFrame,
  fetchYouTubeMetadata,
  resolveFfmpegBinary,
  resolveFfprobeBinary,
  resolveYtDlpBinary,
} from './mediaMetadata';

export interface ExtractedMediaResult {
  title: string;
  channel?: string;
  thumbnailUrl?: string;
  chapters?: VideoChapter[];
  sourceType: VideoSourceType;
  sourceLabel: string;
  sourceUrl?: string;
  youtubeVideoId?: string;
  bilibiliBvid?: string;
  bilibiliPage?: number;
  mediaUrl?: string;
  language: 'zh' | 'en' | 'other';
  timestampSource: TimestampSource;
  durationSec: number;
  segments: TranscriptSegment[];
  coverTone: CoverTone;
}

interface RawSummarizeJson {
  extracted?: {
    title?: string | null;
    content?: string | null;
    url?: string | null;
    siteName?: string | null;
    mediaDurationSeconds?: number | null;
    transcriptSource?: string | null;
    transcriptionProvider?: string | null;
    transcriptMetadata?: {
      provider?: string | null;
      reason?: string | null;
    } | null;
    transcriptSegments?: Array<{
      startMs?: number;
      endMs?: number | null;
      text?: string;
    }> | null;
    transcriptTimedText?: string | null;
    video?: {
      kind?: string;
      url?: string;
    } | null;
    diagnostics?: {
      strategy?: string | null;
      firecrawl?: { notes?: string | null; attempted?: boolean; used?: boolean } | null;
      markdown?: { notes?: string | null; requested?: boolean; used?: boolean; provider?: string | null } | null;
      transcript?: {
        provider?: string | null;
        attemptedProviders?: string[] | null;
        textProvided?: boolean | null;
        cacheStatus?: string | null;
        notes?: string | null;
      } | null;
    } | null;
  };
}

export interface DiagnosticsContext {
  inputLabel?: string;
  proxyUrl?: string;
}

function extractDiagnosticsError(
  extracted: NonNullable<RawSummarizeJson['extracted']>,
  context: DiagnosticsContext = {},
  customHeadline?: string,
): string {
  const transcriptNotes = extracted.diagnostics?.transcript?.notes?.trim();
  const markdownNotes = extracted.diagnostics?.markdown?.notes?.trim();
  const firecrawlNotes = extracted.diagnostics?.firecrawl?.notes?.trim();
  const notes = [
    transcriptNotes ? `transcript.notes: ${transcriptNotes}` : null,
    markdownNotes ? `markdown.notes: ${markdownNotes}` : null,
    firecrawlNotes ? `firecrawl.notes: ${firecrawlNotes}` : null,
  ].filter((n): n is string => Boolean(n));

  const networkRe =
    /(ECONNRESET|ETIMEDOUT|ENOTFOUND|ECONNREFUSED|EHOSTUNREACH|fetch failed|network|socket hang up)/i;
  const rawCombined = [transcriptNotes, markdownNotes, firecrawlNotes]
    .filter(Boolean)
    .join(' | ');
  const isNetworkFailure = networkRe.test(rawCombined);

  const reasonMatch =
    rawCombined.match(/fetch failed:\s*[^)|]+/i) ??
    rawCombined.match(
      /\bE(?:CONNRESET|TIMEDOUT|NOTFOUND|CONNREFUSED|HOSTUNREACH|PIPE|AI_AGAIN)\b/,
    );
  const headline =
    customHeadline ??
    (isNetworkFailure
      ? `提取失败：无法访问视频链接（${reasonMatch?.[0]?.trim() ?? '网络请求失败'}）`
      : '提取失败：未获取到可用字幕或可提取文本');

  const lines: string[] = [headline];

  const sourceLabel = context.inputLabel || extracted.url || '';
  if (sourceLabel) {
    lines.push(`来源：${sourceLabel}`);
  }

  const proxyDisplay = context.proxyUrl?.trim()
    ? context.proxyUrl.trim()
    : '未配置（若访问 YouTube 等海外站点失败，请在右上角“设置”填写 HTTP 代理地址，如 http://127.0.0.1:7890）';
  lines.push(`代理：${proxyDisplay}`);

  if (context.proxyUrl && /^socks/i.test(context.proxyUrl.trim())) {
    lines.push(
      '提示：Node.js fetch 仅原生支持 http:// / https:// 代理端口，如仍失败请改用代理工具的 HTTP 端口。',
    );
  }

  const diag = extracted.diagnostics;
  const metaParts: string[] = [];
  if (diag?.strategy) metaParts.push(`strategy=${diag.strategy}`);
  if (extracted.siteName) metaParts.push(`siteName=${extracted.siteName}`);
  if (extracted.transcriptSource) {
    metaParts.push(`transcriptSource=${extracted.transcriptSource}`);
  }
  if (extracted.transcriptMetadata?.reason) {
    metaParts.push(
      `transcriptMetadata=${extracted.transcriptMetadata.provider ?? 'generic'}:${extracted.transcriptMetadata.reason}`,
    );
  }
  if (diag?.transcript?.cacheStatus) {
    metaParts.push(`cacheStatus=${diag.transcript.cacheStatus}`);
  }
  if (Array.isArray(diag?.transcript?.attemptedProviders)) {
    metaParts.push(
      `attemptedProviders=[${diag.transcript.attemptedProviders.join(', ')}]`,
    );
  }
  if (metaParts.length > 0) {
    lines.push(`诊断信息：${metaParts.join(', ')}`);
  }

  for (const note of notes) {
    lines.push(note);
  }

  return lines.join('\n');
}

let cachedCliPath: string | null = null;

function readCliFromPkgRoot(pkgRoot: string): string | null {
  const pkgPath = join(pkgRoot, 'package.json');
  if (!existsSync(pkgPath)) return null;
  const pkg = JSON.parse(readFileSync(pkgPath, 'utf8')) as {
    name?: string;
    bin?: string | Record<string, string>;
  };
  if (pkg.name !== '@steipete/summarize') return null;
  const relBin =
    typeof pkg.bin === 'string'
      ? pkg.bin
      : pkg.bin?.summarize ?? Object.values(pkg.bin ?? {})[0];
  if (!relBin) return null;
  const resolved = resolve(pkgRoot, relBin);
  return existsSync(resolved) ? resolved : null;
}

function searchUpwardsForSummarize(startDir: string): string | null {
  let dir = resolve(startDir);
  while (dir !== dirname(dir)) {
    const direct = readCliFromPkgRoot(join(dir, 'node_modules', '@steipete', 'summarize'));
    if (direct) return direct;
    const inWeb = readCliFromPkgRoot(
      join(dir, 'apps', 'web', 'node_modules', '@steipete', 'summarize'),
    );
    if (inWeb) return inWeb;
    dir = dirname(dir);
  }
  return null;
}

export function resolveBuiltInSummarizeCliPath(): string {
  if (cachedCliPath && existsSync(cachedCliPath)) return cachedCliPath;

  const metaResolve = (import.meta as ImportMeta & {
    resolve?: (specifier: string) => string;
  }).resolve;

  if (typeof metaResolve === 'function') {
    try {
      let cursor = dirname(fileURLToPath(metaResolve('@steipete/summarize')));
      while (cursor !== dirname(cursor)) {
        const cli = readCliFromPkgRoot(cursor);
        if (cli) {
          cachedCliPath = cli;
          return cli;
        }
        cursor = dirname(cursor);
      }
    } catch {
      // Fall through to filesystem walk
    }
  }

  const fromCwd = searchUpwardsForSummarize(process.cwd());
  if (fromCwd) {
    cachedCliPath = fromCwd;
    return fromCwd;
  }

  try {
    const fromModule = searchUpwardsForSummarize(dirname(fileURLToPath(import.meta.url)));
    if (fromModule) {
      cachedCliPath = fromModule;
      return fromModule;
    }
  } catch {
    // ignore
  }

  throw new Error('Could not locate built-in @steipete/summarize CLI binary');
}

function runCommand(
  cmd: string,
  args: string[],
  options: {
    signal?: AbortSignal;
    timeoutMs?: number;
    env?: NodeJS.ProcessEnv;
  } = {},
): Promise<{ stdout: string; stderr: string }> {
  return new Promise((resolvePromise, reject) => {
    const child = spawn(cmd, args, {
      env: options.env ?? process.env,
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    let stdout = '';
    let stderr = '';
    let settled = false;

    const cleanup = () => {
      if (timer) clearTimeout(timer);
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

    const timer = options.timeoutMs
      ? setTimeout(() => {
          if (settled) return;
          settled = true;
          child.kill('SIGTERM');
          cleanup();
          reject(new Error('提取超时，请稍后重试'));
        }, options.timeoutMs)
      : null;

    child.stdout.on('data', (chunk: Buffer) => {
      stdout += chunk.toString('utf8');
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
        resolvePromise({ stdout, stderr });
      } else {
        const stderrTail = stderr.trim().slice(0, 800);
        const stdoutTail = stdout.trim().slice(-500);
        const details = [
          `命令执行失败：${cmd} (exit=${code})`,
          stderrTail ? `stderr: ${stderrTail}` : null,
          !stderrTail && stdoutTail ? `stdout: ${stdoutTail}` : null,
        ].filter(Boolean);
        reject(new Error(details.join('\n')));
      }
    });
  });
}

export function parseSummarizeJsonPayload(
  rawStdout: string,
  rawStderr = '',
): RawSummarizeJson {
  const trimmed = rawStdout.trim();
  const jsonStart = trimmed.indexOf('{');
  const jsonEnd = trimmed.lastIndexOf('}');
  if (jsonStart === -1 || jsonEnd <= jsonStart) {
    const details = [
      '提取器未返回有效 JSON 输出',
      rawStderr.trim() ? `stderr: ${rawStderr.trim().slice(0, 500)}` : null,
      trimmed ? `stdout: ${trimmed.slice(0, 500)}` : 'stdout: (empty)',
    ].filter(Boolean);
    throw new Error(details.join('\n'));
  }
  return JSON.parse(trimmed.slice(jsonStart, jsonEnd + 1)) as RawSummarizeJson;
}

export function buildSegmentsFromSummarizeJson(
  payload: RawSummarizeJson,
  fallbackDurationSec: number,
  context: DiagnosticsContext = {},
  chapters?: VideoChapter[],
): {
  segments: TranscriptSegment[];
  timestampSource: TimestampSource;
  durationSec: number;
  title?: string;
} {
  const extracted = payload.extracted;
  if (!extracted) {
    throw new Error(
      `提取结果缺少 extracted 字段\n来源：${context.inputLabel || '(未知)'}`,
    );
  }

  const reportedDuration =
    typeof extracted.mediaDurationSeconds === 'number' &&
    extracted.mediaDurationSeconds > 0
      ? Math.round(extracted.mediaDurationSeconds)
      : fallbackDurationSec;

  const rawSegments = extracted.transcriptSegments;
  if (Array.isArray(rawSegments) && rawSegments.length > 0) {
    const rawList: TranscriptSegment[] = rawSegments
      .filter((s) => typeof s.text === 'string' && s.text.trim().length > 0)
      .map((s, idx, arr) => {
        const startSec = Number(((s.startMs ?? 0) / 1000).toFixed(2));
        const rawEnd =
          typeof s.endMs === 'number' && s.endMs > (s.startMs ?? 0)
            ? s.endMs / 1000
            : arr[idx + 1]?.startMs !== undefined
              ? Math.max(startSec + 1, arr[idx + 1].startMs! / 1000)
              : startSec + 5;
        return {
          id: `seg-${idx + 1}`,
          startSec,
          endSec: Number(rawEnd.toFixed(2)),
          text: s.text!.trim(),
        };
      });

    if (rawList.length > 0) {
      const merged = mergeSegmentsIntoParagraphs(rawList, chapters);
      const maxEnd = Math.ceil(merged[merged.length - 1].endSec);
      return {
        segments: merged,
        timestampSource: 'exact',
        durationSec: reportedDuration > 0 ? reportedDuration : maxEnd,
        title: extracted.title ?? undefined,
      };
    }
  }

  if (extracted.transcriptTimedText) {
    const timed = parseTimedTranscriptText(extracted.transcriptTimedText);
    if (timed.length > 0) {
      const merged = mergeSegmentsIntoParagraphs(timed, chapters);
      const maxEnd = Math.ceil(merged[merged.length - 1].endSec);
      return {
        segments: merged,
        timestampSource: 'exact',
        durationSec: reportedDuration > 0 ? reportedDuration : maxEnd,
        title: extracted.title ?? undefined,
      };
    }
  }

  // Guard against false-positive extraction where summarize fell back to scraping a video page's short HTML description
  const unsupportedVideoSite =
    !extracted.transcriptSource &&
    extracted.transcriptMetadata?.reason === 'not_implemented';
  if (unsupportedVideoSite) {
    throw new ExtractionError(
      'UNSUPPORTED_URL',
      extractDiagnosticsError(
        extracted,
        context,
        `提取失败：该平台暂不支持直接通过链接提取字幕（仅抓取到网页简介，未获取到逐字稿）`,
      ),
    );
  }

  const plainContent = extracted.content?.trim() ?? '';
  if (!plainContent) {
    const rawDiagText = [
      extracted.diagnostics?.transcript?.notes,
      extracted.diagnostics?.markdown?.notes,
      extracted.diagnostics?.firecrawl?.notes,
    ]
      .filter(Boolean)
      .join(' | ');
    const isNetErr =
      /(ECONNRESET|ETIMEDOUT|ENOTFOUND|ECONNREFUSED|EHOSTUNREACH|fetch failed|network|socket hang up)/i.test(
        rawDiagText,
      );
    throw new ExtractionError(
      isNetErr ? 'NETWORK_ERROR' : 'UNSUPPORTED_URL',
      extractDiagnosticsError(extracted, context),
    );
  }

  const estimated = estimateSegmentsFromPlainText(plainContent, reportedDuration);
  const finalDuration =
    reportedDuration > 0
      ? reportedDuration
      : Math.ceil(estimated[estimated.length - 1]?.endSec ?? 60);

  return {
    segments: estimated,
    timestampSource: 'estimated',
    durationSec: finalDuration,
    title: extracted.title ?? undefined,
  };
}

function pickCoverTone(sourceType: VideoSourceType): CoverTone {
  switch (sourceType) {
    case 'youtube':
      return 'ochre';
    case 'local':
      return 'sage';
    case 'podcast':
      return 'plum';
    default:
      return 'slate';
  }
}

function detectDirectMediaUrl(url: string): boolean {
  try {
    const pathname = new URL(url).pathname.toLowerCase();
    return /\.(mp4|webm|mov|m4v|mp3|m4a|wav|ogg)$/i.test(pathname);
  } catch {
    return false;
  }
}

function classifyUrlSource(url: string): {
  sourceType: VideoSourceType;
  sourceLabel: string;
  youtubeVideoId?: string;
  mediaUrl?: string;
} {
  const ytId = extractYouTubeVideoId(url);
  if (ytId) {
    return {
      sourceType: 'youtube',
      sourceLabel: 'YouTube',
      youtubeVideoId: ytId,
    };
  }

  const lower = url.toLowerCase();
  if (lower.includes('podcast') || lower.includes('.rss') || lower.endsWith('.xml')) {
    return {
      sourceType: 'podcast',
      sourceLabel: '播客',
    };
  }

  return {
    sourceType: 'url',
    sourceLabel: '在线视频',
    mediaUrl: detectDirectMediaUrl(url) ? url : undefined,
  };
}

export function buildSummarizeEnv(
  _llmConfig?: ResolvedLlmConfig | null,
  proxyUrl?: string,
  baseEnv: Record<string, string | undefined> = process.env,
): NodeJS.ProcessEnv {
  const env = { ...baseEnv } as NodeJS.ProcessEnv;
  // Never forward translation LLM OpenAI credentials into @steipete/summarize
  // so speech-to-text stays strictly local (no unintended paid cloud Whisper calls).

  const explicitProxy = (proxyUrl ?? '').trim();
  if (explicitProxy) {
    env.HTTPS_PROXY = explicitProxy;
    env.HTTP_PROXY = explicitProxy;
    env.ALL_PROXY = explicitProxy;
    env.https_proxy = explicitProxy;
    env.http_proxy = explicitProxy;
    env.all_proxy = explicitProxy;
    env.NODE_USE_ENV_PROXY = '1';
    return env;
  }

  const allProxy = (env.ALL_PROXY || env.all_proxy || '').trim();
  const hasHttpProxy = Boolean(
    (env.HTTPS_PROXY || env.https_proxy || env.HTTP_PROXY || env.http_proxy || '').trim(),
  );

  if (!hasHttpProxy && /^https?:\/\//i.test(allProxy)) {
    env.HTTPS_PROXY = allProxy;
    env.HTTP_PROXY = allProxy;
    env.https_proxy = allProxy;
    env.http_proxy = allProxy;
  }

  if (hasHttpProxy || allProxy) {
    env.NODE_USE_ENV_PROXY = '1';
  }

  return env;
}

export interface PickedYouTubeSubtitleTrack {
  lang: string;
  isAuto: boolean;
}

export function pickBestYouTubeSubtitleLang(
  manualLangs?: string[],
  autoLangs?: string[],
  titleHint = '',
  videoLanguage?: string,
): PickedYouTubeSubtitleTrack | null {
  const cleanManual = (manualLangs ?? []).filter(
    (l) => Boolean(l) && l !== 'live_chat',
  );
  const cleanAuto = (autoLangs ?? []).filter(
    (l) => Boolean(l) && l !== 'live_chat',
  );

  const preferCjk = hasCjkCharacters(titleHint);
  const normVideoLang = (videoLanguage ?? '').trim().toLowerCase();
  const videoLangBase = normVideoLang.split(/[-_]/)[0] || '';

  const matchByVideoLang = (langs: string[], preferOrig: boolean): string | null => {
    if (!normVideoLang) return null;
    if (preferOrig) {
      const exactOrig = langs.find(
        (l) => l.toLowerCase() === `${normVideoLang}-orig`,
      );
      if (exactOrig) return exactOrig;
      const baseOrig = langs.find(
        (l) =>
          l.toLowerCase() === `${videoLangBase}-orig` ||
          new RegExp(`^${videoLangBase}[-_].*-orig$`, 'i').test(l),
      );
      if (baseOrig) return baseOrig;
    }
    const exact = langs.find((l) => l.toLowerCase() === normVideoLang);
    if (exact) return exact;
    const baseExact = langs.find((l) => l.toLowerCase() === videoLangBase);
    if (baseExact) return baseExact;
    const basePrefix = langs.find((l) =>
      l.toLowerCase().startsWith(`${videoLangBase}-`),
    );
    return basePrefix ?? null;
  };

  if (cleanManual.length > 0) {
    const priorities = preferCjk
      ? [
          /^zh-hans$/i,
          /^zh-cn$/i,
          /^zh$/i,
          /^zh-hant$/i,
          /^zh/i,
          /^en-orig$/i,
          /^en$/i,
          /^en-/i,
        ]
      : [
          /^en-orig$/i,
          /^en$/i,
          /^en-(us|gb)$/i,
          /^en/i,
          /^zh-hans$/i,
          /^zh/i,
        ];
    for (const pattern of priorities) {
      const hit = cleanManual.find((l) => pattern.test(l));
      if (hit) return { lang: hit, isAuto: false };
    }
    const langMatch = matchByVideoLang(cleanManual, false);
    if (langMatch) return { lang: langMatch, isAuto: false };
    return { lang: cleanManual[0], isAuto: false };
  }

  if (cleanAuto.length > 0) {
    // 1. Match the video's reported original audio language (prefers *-orig to avoid 429 on translated tracks)
    const langMatch = matchByVideoLang(cleanAuto, true);
    if (langMatch) return { lang: langMatch, isAuto: true };

    // 2. If there is only a single *-orig track, it is unambiguously the original spoken track
    const origTracks = cleanAuto.filter((l) => /-orig$/i.test(l));
    if (origTracks.length === 1) {
      return { lang: origTracks[0], isAuto: true };
    }

    // 3. Otherwise prefer zh/en *-orig before generic zh/en tracks
    const origPriorities = preferCjk
      ? [/^zh.*-orig$/i, /^en.*-orig$/i]
      : [/^en.*-orig$/i, /^zh.*-orig$/i];
    for (const pattern of origPriorities) {
      const hit = origTracks.find((l) => pattern.test(l));
      if (hit) return { lang: hit, isAuto: true };
    }

    const priorities = preferCjk
      ? [/^zh-hans$/i, /^zh-cn$/i, /^zh$/i, /^zh/i, /^en$/i, /^en-/i]
      : [/^en$/i, /^en-(us|gb)$/i, /^en/i, /^zh-hans$/i, /^zh/i];
    for (const pattern of priorities) {
      const hit = cleanAuto.find((l) => pattern.test(l));
      if (hit) return { lang: hit, isAuto: true };
    }
    return { lang: cleanAuto[0], isAuto: true };
  }

  return null;
}

export async function fetchYouTubeSubtitlesWithYtDlp(options: {
  url: string;
  lang: string;
  isAuto: boolean;
  chapters?: VideoChapter[];
  proxyUrl?: string;
  signal?: AbortSignal;
}): Promise<TranscriptSegment[]> {
  const { url, lang, isAuto, chapters, proxyUrl, signal } = options;
  const tempDir = mkdtempSync(join(tmpdir(), 'summarizeit-yt-sub-'));
  try {
    const args = [
      '--no-warnings',
      '--no-playlist',
      '--skip-download',
      isAuto ? '--write-auto-subs' : '--write-subs',
      '--sub-format',
      'vtt/srt',
      '--sub-langs',
      lang,
      '-o',
      join(tempDir, 'sub.%(ext)s'),
    ];
    if (proxyUrl?.trim()) {
      args.push('--proxy', proxyUrl.trim());
    }
    args.push(url);

    await runCommand(resolveYtDlpBinary(), args, {
      signal,
      timeoutMs: 40_000,
      env: buildSummarizeEnv(null, proxyUrl),
    });

    const subFile = readdirSync(tempDir).find((f) => /\.(vtt|srt)$/i.test(f));
    if (!subFile) return [];

    const rawContent = readFileSync(join(tempDir, subFile), 'utf8');
    const cues = parseWebVttOrSrt(rawContent);
    if (cues.length === 0) return [];
    return mergeSegmentsIntoParagraphs(cues, chapters);
  } finally {
    rmSync(tempDir, { recursive: true, force: true });
  }
}

async function transcribeYouTubeAudioFallback(options: {
  url: string;
  titleHint: string;
  chapters?: VideoChapter[];
  proxyUrl?: string;
  asrModelPath?: string;
  signal?: AbortSignal;
  onStage?: (stageIndex: number, stageLabel: string, progress: number) => void;
  transcribeFn: (opts: LocalAsrTranscribeOptions) => Promise<TranscriptSegment[]>;
}): Promise<TranscriptSegment[]> {
  const {
    url,
    titleHint,
    chapters,
    proxyUrl,
    asrModelPath,
    signal,
    onStage,
    transcribeFn,
  } = options;
  const tempDir = mkdtempSync(join(tmpdir(), 'summarizeit-yt-asr-'));
  try {
    onStage?.(1, '该视频无字幕，正在下载音轨用于本地识别', 42);
    const ytDlpAudioArgs = [
      '--no-warnings',
      '--no-playlist',
      '-f',
      'bestaudio[ext=m4a]/bestaudio',
      '-o',
      join(tempDir, 'audio.%(ext)s'),
    ];
    if (proxyUrl?.trim()) {
      ytDlpAudioArgs.push('--proxy', proxyUrl.trim());
    }
    ytDlpAudioArgs.push(url);
    await runCommand(
      resolveYtDlpBinary(),
      ytDlpAudioArgs,
      {
        signal,
        timeoutMs: 5 * 60_000,
        env: buildSummarizeEnv(null, proxyUrl),
      },
    );
    const audioFile = readdirSync(tempDir).find(
      (f) => f.startsWith('audio.') && !f.endsWith('.part'),
    );
    if (!audioFile) {
      throw new Error('未能下载到 YouTube 音轨用于本地语音识别');
    }
    const rawCues = await transcribeFn({
      mediaPath: join(tempDir, audioFile),
      languageHint: hasCjkCharacters(titleHint) ? 'zh' : 'auto',
      modelPathOverride: asrModelPath,
      signal,
      onProgress: (pct, label) => {
        const mapped = Math.min(92, 50 + Math.round(pct * 0.42));
        onStage?.(1, label, mapped);
      },
    });
    return mergeSegmentsIntoParagraphs(rawCues, chapters);
  } finally {
    rmSync(tempDir, { recursive: true, force: true });
  }
}

export async function extractFromUrl(options: {
  url: string;
  llmConfig?: ResolvedLlmConfig | null;
  proxyUrl?: string;
  asrModelPath?: string;
  signal?: AbortSignal;
  onStage?: (stageIndex: number, stageLabel: string, progress: number) => void;
  transcribeFn?: (opts: LocalAsrTranscribeOptions) => Promise<TranscriptSegment[]>;
  ytDlpSubtitlesFn?: typeof fetchYouTubeSubtitlesWithYtDlp;
}): Promise<ExtractedMediaResult> {
  const {
    url,
    llmConfig,
    proxyUrl,
    asrModelPath,
    signal,
    onStage,
    transcribeFn = transcribeMediaWithLocalAsr,
    ytDlpSubtitlesFn = fetchYouTubeSubtitlesWithYtDlp,
  } = options;
  const sourceInfo = classifyUrlSource(url);

  onStage?.(0, '解析视频来源与章节信息', 18);
  const cliPath = resolveBuiltInSummarizeCliPath();

  const ytMetaPromise = sourceInfo.youtubeVideoId
    ? fetchYouTubeMetadata(url, sourceInfo.youtubeVideoId, proxyUrl, signal)
    : Promise.resolve(null);

  const cliArgs = [
    cliPath,
    url,
    '--extract',
    '--timestamps',
    '--json',
    '--plain',
    '--metrics',
    'off',
  ];
  if (sourceInfo.youtubeVideoId) {
    cliArgs.push('--youtube', 'web');
  }

  onStage?.(1, '提取字幕与时间戳', 45);
  let cliOutput: { stdout: string; stderr: string } | null = null;
  let cliError: unknown = null;
  const [cliSettled, ytMeta] = await Promise.all([
    runCommand(process.execPath, cliArgs, {
      signal,
      timeoutMs: 180_000,
      env: buildSummarizeEnv(llmConfig, proxyUrl),
    })
      .then((res) => ({ ok: true as const, res }))
      .catch((err: unknown) => ({ ok: false as const, err })),
    ytMetaPromise,
  ]);

  if (cliSettled.ok) {
    cliOutput = cliSettled.res;
  } else {
    cliError = cliSettled.err;
  }

  const fallbackTitle = new URL(url).hostname + new URL(url).pathname.slice(0, 32);

  const tryYouTubeYtDlpSubtitleFallback = async (
    titleHint: string,
  ): Promise<{ result: ExtractedMediaResult | null; error?: string }> => {
    if (!sourceInfo.youtubeVideoId || !ytMeta?.title) {
      return { result: null };
    }
    const picked = pickBestYouTubeSubtitleLang(
      ytMeta.subtitleLangs,
      ytMeta.autoCaptionLangs,
      titleHint,
      ytMeta.language,
    );
    if (!picked) return { result: null };

    onStage?.(1, '正在通过 yt-dlp 提取 YouTube 字幕', 64);
    try {
      const subSegments = await ytDlpSubtitlesFn({
        url,
        lang: picked.lang,
        isAuto: picked.isAuto,
        chapters: ytMeta.chapters,
        proxyUrl,
        signal,
      });
      if (subSegments.length === 0) {
        return { result: null, error: `yt-dlp 未解析到有效字幕段落 (${picked.lang})` };
      }

      return {
        result: {
          title: titleHint,
          channel: ytMeta.channel,
          thumbnailUrl: ytMeta.thumbnailUrl,
          chapters: ytMeta.chapters,
          sourceType: sourceInfo.sourceType,
          sourceLabel: sourceInfo.sourceLabel,
          sourceUrl: url,
          youtubeVideoId: sourceInfo.youtubeVideoId,
          language: detectPrimaryLanguage(subSegments),
          timestampSource: 'exact',
          durationSec:
            ytMeta.durationSec ||
            Math.ceil(subSegments[subSegments.length - 1]?.endSec ?? 60),
          segments: subSegments,
          coverTone: pickCoverTone(sourceInfo.sourceType),
        },
      };
    } catch (err) {
      return {
        result: null,
        error: err instanceof Error ? err.message : String(err),
      };
    }
  };

  if (cliError) {
    if (signal?.aborted) throw cliError;
    // If YouTube metadata succeeded via yt-dlp, try yt-dlp subtitles first before local Whisper ASR
    if (sourceInfo.youtubeVideoId && ytMeta?.title) {
      const subFallback = await tryYouTubeYtDlpSubtitleFallback(ytMeta.title);
      if (subFallback.result) return subFallback.result;

      const asrSegments = await transcribeYouTubeAudioFallback({
        url,
        titleHint: ytMeta.title,
        chapters: ytMeta.chapters,
        proxyUrl,
        asrModelPath,
        signal,
        onStage,
        transcribeFn,
      });
      return {
        title: ytMeta.title || fallbackTitle,
        channel: ytMeta.channel,
        thumbnailUrl: ytMeta.thumbnailUrl,
        chapters: ytMeta.chapters,
        sourceType: sourceInfo.sourceType,
        sourceLabel: sourceInfo.sourceLabel,
        sourceUrl: url,
        youtubeVideoId: sourceInfo.youtubeVideoId,
        language: detectPrimaryLanguage(asrSegments),
        timestampSource: 'exact',
        durationSec:
          ytMeta.durationSec ||
          Math.ceil(asrSegments[asrSegments.length - 1]?.endSec ?? 60),
        segments: asrSegments,
        coverTone: pickCoverTone(sourceInfo.sourceType),
      };
    }
    const msg = cliError instanceof Error ? cliError.message : String(cliError);
    if (!sourceInfo.youtubeVideoId) {
      throw new ExtractionError(
        'UNSUPPORTED_URL',
        `该链接暂不支持直接提取字幕\n来源：${url}\n${msg}`,
      );
    }
    throw cliError;
  }

  onStage?.(2, '整理阅读段落与章节', 85);
  const payload = parseSummarizeJsonPayload(cliOutput!.stdout, cliOutput!.stderr);
  let parsed: ReturnType<typeof buildSegmentsFromSummarizeJson>;
  try {
    parsed = buildSegmentsFromSummarizeJson(
      payload,
      ytMeta?.durationSec ?? 0,
      { inputLabel: url, proxyUrl },
      ytMeta?.chapters,
    );
  } catch (err) {
    // When YouTube web fetch fails (e.g. Node ECONNRESET through proxy) OR has no captions,
    // first try yt-dlp subtitle download (no Whisper needed), then fall back to local ASR.
    if (sourceInfo.youtubeVideoId && ytMeta?.title) {
      const titleHint = ytMeta.title || payload.extracted?.title?.trim() || fallbackTitle;
      const subFallback = await tryYouTubeYtDlpSubtitleFallback(titleHint);
      if (subFallback.result) return subFallback.result;

      if (err instanceof ExtractionError && err.code === 'UNSUPPORTED_URL') {
        const asrSegments = await transcribeYouTubeAudioFallback({
          url,
          titleHint,
          chapters: ytMeta.chapters,
          proxyUrl,
          asrModelPath,
          signal,
          onStage,
          transcribeFn,
        });
        return {
          title: titleHint,
          channel: ytMeta.channel,
          thumbnailUrl: ytMeta.thumbnailUrl,
          chapters: ytMeta.chapters,
          sourceType: sourceInfo.sourceType,
          sourceLabel: sourceInfo.sourceLabel,
          sourceUrl: url,
          youtubeVideoId: sourceInfo.youtubeVideoId,
          language: detectPrimaryLanguage(asrSegments),
          timestampSource: 'exact',
          durationSec:
            ytMeta.durationSec ||
            Math.ceil(asrSegments[asrSegments.length - 1]?.endSec ?? 60),
          segments: asrSegments,
          coverTone: pickCoverTone(sourceInfo.sourceType),
        };
      }

      if (subFallback.error && err instanceof ExtractionError) {
        throw new ExtractionError(
          err.code,
          `${err.message}\nyt-dlp 字幕回退失败：${subFallback.error}`,
        );
      }
    }
    throw err;
  }

  const language = detectPrimaryLanguage(parsed.segments);
  const title = ytMeta?.title || parsed.title?.trim() || fallbackTitle;
  const durationSec = ytMeta?.durationSec || parsed.durationSec;

  const resolvedMediaUrl =
    sourceInfo.mediaUrl ??
    (payload.extracted?.video?.url && detectDirectMediaUrl(payload.extracted.video.url)
      ? payload.extracted.video.url
      : undefined);

  return {
    title,
    channel: ytMeta?.channel,
    thumbnailUrl: ytMeta?.thumbnailUrl,
    chapters: ytMeta?.chapters,
    sourceType: sourceInfo.sourceType,
    sourceLabel: sourceInfo.sourceLabel,
    sourceUrl: url,
    youtubeVideoId: sourceInfo.youtubeVideoId,
    mediaUrl: resolvedMediaUrl,
    language,
    timestampSource: parsed.timestampSource,
    durationSec,
    segments: parsed.segments,
    coverTone: pickCoverTone(sourceInfo.sourceType),
  };
}

async function probeMediaMetadata(
  filePath: string,
  signal?: AbortSignal,
): Promise<{ durationSec: number; hasSubtitleStream: boolean; hasVideoStream: boolean }> {
  try {
    const { stdout } = await runCommand(
      resolveFfprobeBinary(),
      [
        '-v',
        'quiet',
        '-print_format',
        'json',
        '-show_format',
        '-show_streams',
        filePath,
      ],
      { signal, timeoutMs: 20_000 },
    );

    const parsed = JSON.parse(stdout) as {
      format?: { duration?: string };
      streams?: Array<{ codec_type?: string; codec_name?: string }>;
    };
    const durationRaw = Number(parsed.format?.duration ?? 0);
    const durationSec = Number.isFinite(durationRaw) ? Math.round(durationRaw) : 0;
    const textSubtitleCodecs = new Set(['subrip', 'srt', 'ass', 'ssa', 'webvtt', 'mov_text']);
    const hasSubtitleStream = Boolean(
      parsed.streams?.some(
        (s) =>
          s.codec_type === 'subtitle' &&
          (!s.codec_name || textSubtitleCodecs.has(s.codec_name)),
      ),
    );
    const hasVideoStream = Boolean(
      parsed.streams?.some((s) => s.codec_type === 'video'),
    );
    return { durationSec, hasSubtitleStream, hasVideoStream };
  } catch {
    return { durationSec: 0, hasSubtitleStream: false, hasVideoStream: true };
  }
}

async function extractEmbeddedSubtitleWebVtt(
  filePath: string,
  signal?: AbortSignal,
): Promise<string | null> {
  try {
    const { stdout } = await runCommand(
      resolveFfmpegBinary(),
      ['-i', filePath, '-map', '0:s:0', '-f', 'webvtt', 'pipe:1'],
      { signal, timeoutMs: 30_000 },
    );
    return stdout.trim() ? stdout : null;
  } catch {
    return null;
  }
}

function isAudioOnlyFilename(name: string): boolean {
  return /\.(mp3|m4a|wav|ogg|flac|aac)$/i.test(name);
}

export async function extractFromLocalFile(options: {
  videoId: string;
  filePath: string;
  originalName: string;
  subtitlePath?: string;
  llmConfig?: ResolvedLlmConfig | null;
  proxyUrl?: string;
  asrModelPath?: string;
  signal?: AbortSignal;
  onStage?: (stageIndex: number, stageLabel: string, progress: number) => void;
  transcribeFn?: (opts: LocalAsrTranscribeOptions) => Promise<TranscriptSegment[]>;
}): Promise<ExtractedMediaResult> {
  const {
    videoId,
    filePath,
    originalName,
    subtitlePath,
    asrModelPath,
    signal,
    onStage,
    transcribeFn = transcribeMediaWithLocalAsr,
  } = options;

  onStage?.(0, '读取本地媒体元信息', 12);
  const posterPath = join(dirname(filePath), 'poster.jpg');
  const skipPoster = isAudioOnlyFilename(originalName);
  const [probe, hasPoster] = await Promise.all([
    probeMediaMetadata(filePath, signal),
    skipPoster
      ? Promise.resolve(false)
      : extractLocalPosterFrame(filePath, posterPath, signal),
  ]);

  const title = originalName.trim() || basename(filePath);
  const mediaUrl = `/api/videos/${videoId}/media`;
  const thumbnailUrl = hasPoster ? `/api/videos/${videoId}/poster` : undefined;

  if (subtitlePath) {
    onStage?.(1, '解析随附字幕文件', 60);
    const rawSub = readFileSync(subtitlePath, 'utf8');
    const parsedSegments = mergeSegmentsIntoParagraphs(parseWebVttOrSrt(rawSub));
    if (parsedSegments.length > 0) {
      const durationSec =
        probe.durationSec > 0
          ? probe.durationSec
          : Math.ceil(parsedSegments[parsedSegments.length - 1].endSec);
      onStage?.(2, '生成阅读页', 92);
      return {
        title,
        thumbnailUrl,
        sourceType: 'local',
        sourceLabel: '本地视频',
        mediaUrl,
        language: detectPrimaryLanguage(parsedSegments),
        timestampSource: 'exact',
        durationSec,
        segments: parsedSegments,
        coverTone: 'sage',
      };
    }
  }

  if (probe.hasSubtitleStream) {
    onStage?.(1, '提取内嵌字幕轨', 55);
    const embeddedVtt = await extractEmbeddedSubtitleWebVtt(filePath, signal);
    if (embeddedVtt) {
      const parsedSegments = mergeSegmentsIntoParagraphs(
        parseWebVttOrSrt(embeddedVtt),
      );
      if (parsedSegments.length > 0) {
        const durationSec =
          probe.durationSec > 0
            ? probe.durationSec
            : Math.ceil(parsedSegments[parsedSegments.length - 1].endSec);
        onStage?.(2, '生成阅读页', 92);
        return {
          title,
          thumbnailUrl,
          sourceType: 'local',
          sourceLabel: '本地视频',
          mediaUrl,
          language: detectPrimaryLanguage(parsedSegments),
          timestampSource: 'exact',
          durationSec,
          segments: parsedSegments,
          coverTone: 'sage',
        };
      }
    }
  }

  // Pure video / audio without subtitle track -> 100% local whisper.cpp ASR
  onStage?.(1, '本地语音识别中 0%', 20);
  const rawCues = await transcribeFn({
    mediaPath: filePath,
    languageHint: hasCjkCharacters(title) ? 'zh' : 'auto',
    modelPathOverride: asrModelPath,
    signal,
    onProgress: (pct, label) => {
      const mapped = Math.min(92, 20 + Math.round(pct * 0.72));
      onStage?.(1, label, mapped);
    },
  });

  onStage?.(2, '整理阅读段落', 95);
  const mergedSegments = mergeSegmentsIntoParagraphs(rawCues);
  const durationSec =
    probe.durationSec > 0
      ? probe.durationSec
      : Math.ceil(mergedSegments[mergedSegments.length - 1]?.endSec ?? 60);

  return {
    title,
    thumbnailUrl,
    sourceType: 'local',
    sourceLabel: '本地视频',
    mediaUrl,
    language: detectPrimaryLanguage(mergedSegments),
    timestampSource: 'exact',
    durationSec,
    segments: mergedSegments,
    coverTone: 'sage',
  };
}
