import { spawn } from 'node:child_process';
import { existsSync, writeFileSync } from 'node:fs';
import type { VideoChapter } from '@summarizeit/shared';
import { resolveBinaryOnSystem } from './localAsr';

export interface YouTubeRichMetadata {
  title?: string;
  channel?: string;
  thumbnailUrl?: string;
  durationSec?: number;
  language?: string;
  chapters?: VideoChapter[];
  subtitleLangs?: string[];
  autoCaptionLangs?: string[];
}

export function resolveYtDlpBinary(
  env: Record<string, string | undefined> = process.env,
): string {
  const override = env.YT_DLP_PATH?.trim();
  const extra = override ? [override] : [];
  return resolveBinaryOnSystem('yt-dlp', extra, env) ?? 'yt-dlp';
}

export function resolveFfmpegBinary(
  env: Record<string, string | undefined> = process.env,
): string {
  return resolveBinaryOnSystem('ffmpeg', [], env) ?? 'ffmpeg';
}

export function resolveFfprobeBinary(
  env: Record<string, string | undefined> = process.env,
): string {
  return resolveBinaryOnSystem('ffprobe', [], env) ?? 'ffprobe';
}

export async function downloadCoverImage(
  imageUrl: string,
  outputPath: string,
  options: { referer?: string; signal?: AbortSignal } = {},
): Promise<boolean> {
  const normalizedUrl = imageUrl.trim().replace(/^http:\/\//i, 'https://');
  if (!normalizedUrl) return false;

  try {
    const headers: Record<string, string> = {
      'User-Agent':
        'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
    };
    if (options.referer) {
      headers.Referer = options.referer;
    }
    const timeoutSignal = AbortSignal.timeout(12_000);
    const signal =
      options.signal && typeof AbortSignal.any === 'function'
        ? AbortSignal.any([options.signal, timeoutSignal])
        : timeoutSignal;

    const res = await fetch(normalizedUrl, { headers, signal });
    if (!res.ok) return false;
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length < 512) return false;
    writeFileSync(outputPath, buf);
    return existsSync(outputPath);
  } catch {
    return false;
  }
}

function buildProxyEnv(proxyUrl?: string): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...process.env };
  const trimmed = (proxyUrl ?? '').trim();
  if (trimmed) {
    env.HTTPS_PROXY = trimmed;
    env.HTTP_PROXY = trimmed;
    env.ALL_PROXY = trimmed;
    env.https_proxy = trimmed;
    env.http_proxy = trimmed;
    env.all_proxy = trimmed;
    env.NODE_USE_ENV_PROXY = '1';
  } else if (
    env.HTTPS_PROXY ||
    env.https_proxy ||
    env.HTTP_PROXY ||
    env.http_proxy ||
    env.ALL_PROXY ||
    env.all_proxy
  ) {
    env.NODE_USE_ENV_PROXY = '1';
  }
  return env;
}

function spawnText(
  cmd: string,
  args: string[],
  options: { timeoutMs: number; env?: NodeJS.ProcessEnv; signal?: AbortSignal },
): Promise<{ code: number | null; stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, {
      env: options.env ?? process.env,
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
      reject(new Error(`命令超时 (${Math.round(options.timeoutMs / 1000)}s): ${cmd}`));
    }, options.timeoutMs);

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
      resolve({ code, stdout, stderr });
    });
  });
}

export async function fetchYouTubeMetadata(
  url: string,
  videoId: string,
  proxyUrl?: string,
  signal?: AbortSignal,
): Promise<YouTubeRichMetadata> {
  const fallbackThumb = `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;
  try {
    const args = ['--no-warnings', '--no-playlist', '--dump-single-json', '--skip-download'];
    if (proxyUrl?.trim()) {
      args.push('--proxy', proxyUrl.trim());
    }
    args.push(url);
    const res = await spawnText(
      resolveYtDlpBinary(),
      args,
      {
        timeoutMs: 25_000,
        env: buildProxyEnv(proxyUrl),
        signal,
      },
    );

    if (res.code !== 0 || !res.stdout.trim()) {
      return { thumbnailUrl: fallbackThumb };
    }

    const raw = JSON.parse(res.stdout) as {
      title?: string;
      channel?: string;
      uploader?: string;
      thumbnail?: string;
      duration?: number;
      language?: string;
      chapters?: Array<{
        start_time?: number;
        end_time?: number;
        title?: string;
      }>;
      subtitles?: Record<string, unknown>;
      automatic_captions?: Record<string, unknown>;
    };

    const chapters: VideoChapter[] = Array.isArray(raw.chapters)
      ? raw.chapters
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
          }))
      : [];

    const subtitleLangs =
      raw.subtitles && typeof raw.subtitles === 'object'
        ? Object.keys(raw.subtitles).filter((k) => k !== 'live_chat')
        : [];
    const autoCaptionLangs =
      raw.automatic_captions && typeof raw.automatic_captions === 'object'
        ? Object.keys(raw.automatic_captions).filter((k) => k !== 'live_chat')
        : [];

    return {
      title: raw.title?.trim() || undefined,
      channel: (raw.channel || raw.uploader || '').trim() || undefined,
      thumbnailUrl: raw.thumbnail?.trim() || fallbackThumb,
      durationSec:
        typeof raw.duration === 'number' && raw.duration > 0
          ? Math.round(raw.duration)
          : undefined,
      language: raw.language?.trim() || undefined,
      chapters: chapters.length > 0 ? chapters : undefined,
      ...(subtitleLangs.length > 0 ? { subtitleLangs } : {}),
      ...(autoCaptionLangs.length > 0 ? { autoCaptionLangs } : {}),
    };
  } catch {
    return { thumbnailUrl: fallbackThumb };
  }
}

export async function extractLocalPosterFrame(
  videoPath: string,
  outputPath: string,
  signal?: AbortSignal,
): Promise<boolean> {
  for (const seekSec of ['2', '0']) {
    try {
      const res = await spawnText(
        resolveFfmpegBinary(),
        [
          '-y',
          '-ss',
          seekSec,
          '-i',
          videoPath,
          '-vframes',
          '1',
          '-vf',
          'scale=640:-1',
          '-q:v',
          '4',
          outputPath,
        ],
        { timeoutMs: 12_000, signal },
      );
      if (res.code === 0 && existsSync(outputPath)) {
        return true;
      }
    } catch {
      // try next seek point
    }
  }
  return existsSync(outputPath);
}

export async function testProxyConnection(proxyUrl: string): Promise<{
  ok: boolean;
  latencyMs?: number;
  message: string;
}> {
  const trimmed = proxyUrl.trim();
  if (!trimmed) {
    return { ok: false, message: '请先填写代理地址（例如 http://127.0.0.1:7890）' };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, message: `代理地址格式无效：${trimmed}` };
  }

  if (!['http:', 'https:', 'socks5:', 'socks5h:'].includes(parsed.protocol)) {
    return {
      ok: false,
      message: `不支持的代理协议 ${parsed.protocol}，请使用 http:// 或 https://`,
    };
  }

  const probeScript = `
    const t0 = Date.now();
    try {
      const res = await fetch('https://www.youtube.com/generate_204', {
        signal: AbortSignal.timeout(9000),
      });
      console.log(JSON.stringify({ ok: res.ok || res.status === 204, status: res.status, latencyMs: Date.now() - t0 }));
    } catch (err) {
      const c = err && typeof err === 'object' && 'cause' in err ? err.cause : null;
      const detail = c && typeof c === 'object' ? [c.code, c.message].filter(Boolean).join(' ') : '';
      console.log(JSON.stringify({ ok: false, error: (err?.message || String(err)) + (detail ? ' (' + detail + ')' : ''), latencyMs: Date.now() - t0 }));
    }
  `;

  try {
    const res = await spawnText(process.execPath, ['-e', probeScript], {
      timeoutMs: 12_000,
      env: buildProxyEnv(trimmed),
    });

    const line = res.stdout.trim().split('\n').pop() ?? '';
    const json = JSON.parse(line) as {
      ok?: boolean;
      status?: number;
      error?: string;
      latencyMs?: number;
    };

    if (json.ok) {
      return {
        ok: true,
        latencyMs: json.latencyMs,
        message: `代理连通正常（YouTube HTTP ${json.status} · ${json.latencyMs ?? 0}ms）`,
      };
    }

    const socksHint = /^socks/i.test(parsed.protocol)
      ? '\n提示：Node.js fetch 仅原生支持 http:// / https:// 代理端口，请改填代理客户端的 HTTP 端口。'
      : '';
    return {
      ok: false,
      latencyMs: json.latencyMs,
      message: `通过代理访问 YouTube 失败：${json.error || `HTTP ${json.status}`}${socksHint}`,
    };
  } catch (err) {
    return {
      ok: false,
      message: `代理探测执行失败：${err instanceof Error ? err.message : String(err)}`,
    };
  }
}
