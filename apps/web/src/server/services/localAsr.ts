import { spawn } from 'node:child_process';
import {
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
} from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import {
  parseWebVttOrSrt,
  type AsrModelInfo,
  type LocalAsrStatus,
  type TranscriptSegment,
} from '@summarizeit/shared';
import { ExtractionError } from './extractionError';

const PREFERRED_MODEL_ORDER = [
  'ggml-large-v3-turbo-q5_0.bin',
  'ggml-large-v3-turbo.bin',
  'ggml-large-v3-q5_0.bin',
  'ggml-large-v3.bin',
  'ggml-medium.bin',
  'ggml-small.bin',
  'ggml-base.bin',
  'ggml-tiny.bin',
];

const SIMPLIFIED_ZH_PROMPT =
  '以下是普通话简体中文与英文技术术语混合的字幕，包含正常标点符号。';

export function hasCjkCharacters(text: string): boolean {
  return /[\u4e00-\u9fff]/.test(text);
}

export function resolveBinaryOnSystem(
  binaryName: string,
  extraCandidates: string[] = [],
  env: Record<string, string | undefined> = process.env,
): string | null {
  const pathDirs = (env.PATH ?? '')
    .split(':')
    .map((d) => d.trim())
    .filter(Boolean);

  const candidates = [
    ...extraCandidates,
    join(homedir(), '.local', 'bin', binaryName),
    `/opt/homebrew/bin/${binaryName}`,
    `/usr/local/bin/${binaryName}`,
    ...pathDirs.map((dir) => join(dir, binaryName)),
  ];

  const seen = new Set<string>();
  for (const candidate of candidates) {
    const trimmed = candidate.trim();
    if (!trimmed || seen.has(trimmed)) continue;
    seen.add(trimmed);
    try {
      if (existsSync(trimmed) && statSync(trimmed).isFile()) {
        return trimmed;
      }
    } catch {
      // ignore unreadable paths
    }
  }
  return null;
}

export function resolveWhisperBinary(
  env: Record<string, string | undefined> = process.env,
): string | null {
  const override = env.SUMMARIZE_WHISPER_CPP_BINARY?.trim();
  const extra = override ? [override] : [];
  return resolveBinaryOnSystem('whisper-cli', extra, env);
}

export function getDefaultAsrModelDirs(): string[] {
  return [
    join(homedir(), '.summarize', 'cache', 'whisper-cpp', 'models'),
    join(process.cwd(), 'data', 'models'),
  ];
}

function modelRank(fileName: string): number {
  const idx = PREFERRED_MODEL_ORDER.indexOf(fileName);
  return idx === -1 ? PREFERRED_MODEL_ORDER.length : idx;
}

export function scanAvailableAsrModels(
  dirs: string[] = getDefaultAsrModelDirs(),
  minSizeBytes = 1024 * 1024,
): AsrModelInfo[] {
  const found: AsrModelInfo[] = [];
  const seenPaths = new Set<string>();

  for (const dir of dirs) {
    if (!existsSync(dir)) continue;
    let entries: string[];
    try {
      entries = readdirSync(dir);
    } catch {
      continue;
    }
    for (const name of entries) {
      if (!name.endsWith('.bin') || name.endsWith('.part') || name.endsWith('.tmp')) {
        continue;
      }
      const fullPath = join(dir, name);
      if (seenPaths.has(fullPath)) continue;
      try {
        const st = statSync(fullPath);
        if (!st.isFile() || st.size < minSizeBytes) continue;
        seenPaths.add(fullPath);
        found.push({
          name,
          path: fullPath,
          sizeMb: Math.max(1, Math.round(st.size / (1024 * 1024))),
        });
      } catch {
        // skip unreadable files
      }
    }
  }

  found.sort((a, b) => {
    const rankDiff = modelRank(a.name) - modelRank(b.name);
    if (rankDiff !== 0) return rankDiff;
    return a.name.localeCompare(b.name);
  });

  return found;
}

export function resolveWhisperModelPath(
  configuredOverride?: string,
  env: Record<string, string | undefined> = process.env,
  dirs: string[] = getDefaultAsrModelDirs(),
  minSizeBytes = 1024 * 1024,
): string | null {
  const override = configuredOverride?.trim();
  if (override && existsSync(override)) {
    try {
      if (statSync(override).isFile()) return override;
    } catch {
      // fall through
    }
  }

  const envModel = env.SUMMARIZE_WHISPER_CPP_MODEL_PATH?.trim();
  if (envModel && existsSync(envModel)) {
    try {
      if (statSync(envModel).isFile()) return envModel;
    } catch {
      // fall through
    }
  }

  const models = scanAvailableAsrModels(dirs, minSizeBytes);
  return models[0]?.path ?? null;
}

export function getLocalAsrStatus(
  configuredOverride?: string,
  env: Record<string, string | undefined> = process.env,
  dirs: string[] = getDefaultAsrModelDirs(),
  minSizeBytes = 1024 * 1024,
): LocalAsrStatus {
  const binaryPath = resolveWhisperBinary(env) ?? '';
  const availableModels = scanAvailableAsrModels(dirs, minSizeBytes);
  const modelPath =
    resolveWhisperModelPath(configuredOverride, env, dirs, minSizeBytes) ?? '';

  if (
    modelPath &&
    !availableModels.some((m) => m.path === modelPath) &&
    existsSync(modelPath)
  ) {
    try {
      const st = statSync(modelPath);
      if (st.isFile()) {
        availableModels.unshift({
          name: basename(modelPath),
          path: modelPath,
          sizeMb: Math.max(1, Math.round(st.size / (1024 * 1024))),
        });
      }
    } catch {
      // ignore
    }
  }

  const binaryFound = Boolean(binaryPath);
  const modelFound = Boolean(modelPath);

  return {
    ready: binaryFound && modelFound,
    binaryFound,
    binaryPath,
    modelFound,
    modelPath,
    modelName: modelPath ? basename(modelPath) : '',
    availableModels,
  };
}

export function parseWhisperProgressPercent(chunk: string): number | null {
  const matches = [...chunk.matchAll(/progress\s*=\s*(\d{1,3})\s*%/gi)];
  if (matches.length === 0) return null;
  const last = Number(matches[matches.length - 1][1]);
  if (!Number.isFinite(last)) return null;
  return Math.max(0, Math.min(100, last));
}

function runSubprocess(
  cmd: string,
  args: string[],
  options: {
    signal?: AbortSignal;
    timeoutMs: number;
    onStderrChunk?: (chunk: string) => void;
  },
): Promise<{ stdout: string; stderr: string }> {
  return new Promise((resolvePromise, reject) => {
    const child = spawn(cmd, args, {
      env: process.env,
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
      reject(
        new Error(
          `本地语音识别超时（超过 ${Math.round(options.timeoutMs / 60_000)} 分钟），请尝试较短的视频或检查本机资源`,
        ),
      );
    }, options.timeoutMs);

    child.stdout.on('data', (chunk: Buffer) => {
      stdout += chunk.toString('utf8');
    });
    child.stderr.on('data', (chunk: Buffer) => {
      const text = chunk.toString('utf8');
      stderr += text;
      options.onStderrChunk?.(text);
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
        const detail = stderr.trim().slice(-800) || stdout.trim().slice(-500);
        reject(new Error(`${basename(cmd)} 执行失败 (exit=${code})${detail ? `\n${detail}` : ''}`));
      }
    });
  });
}

export interface LocalAsrTranscribeOptions {
  mediaPath: string;
  languageHint?: 'zh' | 'auto';
  modelPathOverride?: string;
  signal?: AbortSignal;
  onProgress?: (percent: number, stageLabel: string) => void;
}

export async function transcribeMediaWithLocalAsr(
  options: LocalAsrTranscribeOptions,
): Promise<TranscriptSegment[]> {
  const {
    mediaPath,
    languageHint = 'auto',
    modelPathOverride,
    signal,
    onProgress,
  } = options;

  const status = getLocalAsrStatus(modelPathOverride);
  if (!status.ready) {
    const missingParts: string[] = [];
    if (!status.binaryFound) missingParts.push('whisper-cli 程序未安装');
    if (!status.modelFound) {
      missingParts.push(
        `未找到本地模型文件（默认路径 ~/.summarize/cache/whisper-cpp/models/ggml-large-v3-turbo-q5_0.bin）`,
      );
    }
    throw new ExtractionError(
      'ASR_NOT_READY',
      `本地语音识别（whisper.cpp）尚未就绪：${missingParts.join('；')}\n请在顶栏“设置”查看本地语音识别状态与模型路径。`,
    );
  }

  const ffmpegBin = resolveBinaryOnSystem('ffmpeg') ?? 'ffmpeg';
  const tempDir = mkdtempSync(join(tmpdir(), 'summarizeit-asr-'));
  const wavPath = join(tempDir, 'audio.wav');
  const outPrefix = join(tempDir, 'transcript');
  const vttPath = `${outPrefix}.vtt`;

  try {
    onProgress?.(2, '正在提取音频轨');
    try {
      await runSubprocess(
        ffmpegBin,
        [
          '-y',
          '-i',
          mediaPath,
          '-vn',
          '-ar',
          '16000',
          '-ac',
          '1',
          '-c:a',
          'pcm_s16le',
          wavPath,
        ],
        {
          signal,
          timeoutMs: 5 * 60_000,
        },
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (/does not contain any stream|no audio/i.test(msg)) {
        throw new ExtractionError(
          'GENERIC',
          '该视频文件不包含音轨，无法通过语音识别提取台词',
        );
      }
      throw err;
    }

    onProgress?.(8, '本地语音识别中 0%');

    const whisperArgs = [
      '-m',
      status.modelPath,
      '-f',
      wavPath,
      '-ovtt',
      '-of',
      outPrefix,
      '-pp',
      '-sns',
      '-l',
      languageHint === 'zh' ? 'zh' : 'auto',
    ];
    if (languageHint === 'zh') {
      whisperArgs.push('--prompt', SIMPLIFIED_ZH_PROMPT);
    }

    let highestPct = 0;
    await runSubprocess(status.binaryPath, whisperArgs, {
      signal,
      timeoutMs: 30 * 60_000,
      onStderrChunk: (chunk) => {
        const pct = parseWhisperProgressPercent(chunk);
        if (pct !== null && pct >= highestPct) {
          highestPct = pct;
          const mapped = Math.min(99, 8 + Math.round(pct * 0.9));
          onProgress?.(mapped, `本地语音识别中 ${pct}%`);
        }
      },
    });

    if (!existsSync(vttPath)) {
      throw new ExtractionError(
        'GENERIC',
        '本地语音识别未生成字幕输出文件，请检查音频内容或模型状态',
      );
    }

    const rawVtt = readFileSync(vttPath, 'utf8');
    const cues = parseWebVttOrSrt(rawVtt)
      .map((seg) => ({
        ...seg,
        text: seg.text
          .replace(/([\u4e00-\u9fff]),(?=[\u4e00-\u9fffA-Za-z0-9])/g, '$1，')
          .replace(/([\u4e00-\u9fff])\?(?=[\u4e00-\u9fff\s]|$)/g, '$1？')
          .replace(/([\u4e00-\u9fff])!(?=[\u4e00-\u9fff\s]|$)/g, '$1！'),
      }))
      .filter((seg) => {
        const cleaned = seg.text
          .replace(/^\[(BLANK_AUDIO|MUSIC|SILENCE|APPLAUSE|LAUGHTER)\]$/i, '')
          .trim();
        return cleaned.length > 0;
      });

    if (cues.length === 0) {
      throw new ExtractionError(
        'GENERIC',
        '本地语音识别完成，但未在音轨中检测到有效人声台词',
      );
    }

    onProgress?.(100, '本地语音识别完成');
    return cues;
  } finally {
    rmSync(tempDir, { recursive: true, force: true });
  }
}
