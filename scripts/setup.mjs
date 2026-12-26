#!/usr/bin/env node
import { existsSync, readdirSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { delimiter, join } from 'node:path';

const isWin = process.platform === 'win32';
const isMac = process.platform === 'darwin';

function findBinary(name, extra = []) {
  const pathSep = isWin ? ';' : delimiter;
  const rawPath = process.env.PATH || process.env.Path || '';
  const dirs = [
    ...extra,
    join(homedir(), '.local', 'bin'),
    ...(isWin ? [] : ['/opt/homebrew/bin', '/usr/local/bin']),
    ...rawPath.split(pathSep).filter(Boolean),
  ];

  const names = isWin ? [`${name}.exe`, `${name}.cmd`, name] : [name];
  const seen = new Set();

  for (const dir of dirs) {
    for (const candidateName of names) {
      const full = dir.endsWith(candidateName) ? dir : join(dir, candidateName);
      if (seen.has(full)) continue;
      seen.add(full);
      try {
        if (existsSync(full) && statSync(full).isFile()) {
          return full;
        }
      } catch {
        // ignore
      }
    }
  }
  return null;
}

function findWhisperModels() {
  const dirs = [
    process.env.SUMMARIZE_WHISPER_MODELS_DIR ||
      join(homedir(), '.summarize', 'cache', 'whisper-cpp', 'models'),
    join(process.cwd(), 'data', 'models'),
  ];
  const found = [];
  for (const dir of dirs) {
    if (!existsSync(dir)) continue;
    let names = [];
    try {
      names = readdirSync(dir);
    } catch {
      continue;
    }
    for (const name of names) {
      if (!name.endsWith('.bin') || name.endsWith('.part')) continue;
      const full = join(dir, name);
      try {
        const st = statSync(full);
        if (st.isFile() && st.size >= 1024 * 1024) {
          found.push({
            name,
            path: full,
            sizeMb: Math.round(st.size / (1024 * 1024)),
          });
        }
      } catch {
        // ignore
      }
    }
  }
  return found;
}

const nodeMajor = Number(process.versions.node.split('.')[0]);
const checks = [
  {
    name: 'Node.js (>= 20)',
    ok: nodeMajor >= 20,
    detail: `v${process.versions.node}`,
    hint: '请升级 Node.js 至 20+ (https://nodejs.org)',
  },
  {
    name: 'ffmpeg',
    ok: Boolean(findBinary('ffmpeg')),
    detail: findBinary('ffmpeg') || '未检测到',
    hint: isMac
      ? 'brew install ffmpeg'
      : isWin
        ? 'winget install Gyan.FFmpeg'
        : 'sudo apt install -y ffmpeg',
  },
  {
    name: 'ffprobe',
    ok: Boolean(findBinary('ffprobe')),
    detail: findBinary('ffprobe') || '未检测到',
    hint: '通常随 ffmpeg 一同安装',
  },
  {
    name: 'yt-dlp',
    ok: Boolean(findBinary('yt-dlp', process.env.YT_DLP_PATH ? [process.env.YT_DLP_PATH] : [])),
    detail:
      findBinary('yt-dlp', process.env.YT_DLP_PATH ? [process.env.YT_DLP_PATH] : []) ||
      '未检测到',
    hint: isMac
      ? 'brew install yt-dlp  或  pipx install yt-dlp'
      : isWin
        ? 'winget install yt-dlp.yt-dlp'
        : 'curl -L https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp -o ~/.local/bin/yt-dlp && chmod +x ~/.local/bin/yt-dlp',
  },
  {
    name: 'whisper-cli (whisper.cpp)',
    ok: Boolean(
      findBinary(
        'whisper-cli',
        process.env.SUMMARIZE_WHISPER_CPP_BINARY
          ? [process.env.SUMMARIZE_WHISPER_CPP_BINARY]
          : [],
      ),
    ),
    detail:
      findBinary(
        'whisper-cli',
        process.env.SUMMARIZE_WHISPER_CPP_BINARY
          ? [process.env.SUMMARIZE_WHISPER_CPP_BINARY]
          : [],
      ) || '未检测到（仅纯视频与 B 站离线识别需要）',
    hint: isMac
      ? '推荐源码编译开启 Apple Silicon Metal 加速（详见 README.md），或 brew install whisper-cpp'
      : isWin
        ? '从 https://github.com/ggml-org/whisper.cpp/releases 下载预编译 whisper-cli.exe 并放入 PATH'
        : '使用 Docker Compose 自动内置，或按 README.md 编译 whisper.cpp',
  },
];

const models = findWhisperModels();
checks.push({
  name: 'Whisper 离线模型 (.bin)',
  ok: models.length > 0,
  detail:
    models.length > 0
      ? models.map((m) => `${m.name} (${m.sizeMb} MB)`).join(', ')
      : '未检测到（启动后可在顶栏“设置 -> 下载模型”一键下载）',
  hint: '运行 pnpm dev 后打开 http://localhost:3000 -> 顶栏「设置」-> 一键下载模型（支持国内镜像）',
});

console.log('\nSummarizeIt 本地环境自检\n' + '─'.repeat(56));
let allReady = true;
for (const c of checks) {
  const icon = c.ok ? '✓' : '✗';
  if (!c.ok) allReady = false;
  console.log(`  ${icon} ${c.name.padEnd(28)} ${c.detail}`);
  if (!c.ok && c.hint) {
    console.log(`      → ${c.hint}`);
  }
}

console.log('─'.repeat(56));
if (allReady) {
  console.log('✓ 全部依赖已就绪！运行 pnpm dev 即可启动 http://localhost:3000\n');
} else {
  console.log(
    'ℹ 部分可选项未就绪：有字幕的 YouTube / 本地字幕视频可直接运行；补齐上方缺失项即可启用 B 站与纯本地视频离线语音识别。\n',
  );
}
