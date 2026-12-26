# Open-Source Self-Hosting (Option A) & Read-Only Public Demo Mode Design

## 1. Intent & Why

SummarizeIt works end-to-end on the author's machine, but two barriers prevent sharing it broadly as an open-source project:

1. **Public try-before-install gap**: Visitors landing on the GitHub repository cannot experience the Editorial Paper Reader (chapters, click-to-seek, bilingual Chinese/English switching, search, export) without first installing Node, pnpm, `ffmpeg`, `yt-dlp`, `whisper-cli`, and downloading a 547 MB model.
2. **Self-hosting friction**: New self-hosters currently lack a root `README.md`, `LICENSE`, environment doctor (`pnpm setup`), in-app dependency status & one-click Whisper model downloader, ASR concurrency protection (to prevent OOM on 8–16 GB machines), Windows binary discovery compatibility, and a Docker Compose deployment option.

This design delivers **both** in one cohesive codebase:
- A **zero-cost, read-only public Demo Mode (`DEMO_MODE=true`)** pre-populated with curated, fully extracted and bilingual-translated YouTube showcase videos (0 server video bandwidth, read-only filesystem compatible for free Vercel deployment).
- A **production-ready Open-Source Self-Hosting stack (Option A)** with in-app environment checks + one-click Whisper model download (proxy & China mirror support), serial ASR queue, cross-platform compatibility, Docker Compose, setup doctor, README, LICENSE, and CI.

---

## 2. Goals, Non-Goals & Anti-Goals

### Goals
- **Read-Only Public Demo Mode (`DEMO_MODE=true`)**:
  - Bundle 3 curated, embeddable YouTube showcase videos directly as static TypeScript/JSON modules under `apps/web/src/server/demo/` so Demo Mode runs cleanly on read-only serverless environments (e.g., Vercel) without touching `./data/`:
    1. `demo-all-code-is-slop` — existing `dP3ntiRf7YI` (`All Code Is Slop (Except Mine) – Lauren Tan`, 17:44, 6 chapters, 79/79 full bilingual paragraphs).
    2. `demo-2` — curated concise English tech/AI YouTube talk (embeddable, real captions + chapters, full Simplified Chinese translation pre-baked).
    3. `demo-3` — curated concise Chinese (or contrasting style) YouTube tech/science talk (embeddable, real captions/chapters) so visitors see both bilingual EN/ZH and native ZH reading flows.
  - Enforce server-side read-only guard on all mutating endpoints (`import-url`, `import-local`, `reextract`, `translate`, `DELETE /api/videos/[id]`, `PUT/DELETE /api/config`, `config/test*`, `asr/models/download`, `videos/seed-demo`) returning HTTP `403` with `code: 'DEMO_MODE_READONLY'`.
  - Store per-visitor reading progress in browser `localStorage` (`summarizeit:demo-progress:<id>`) in Demo Mode while `PATCH /api/videos/[id]/progress` returns a harmless `200` no-op.
  - Adapt UI cleanly in Demo Mode: display a subtle `演示模式` indicator & GitHub self-hosting link in `TopBar`, replace `ImportBar` on `/` with a calm editorial Demo showcase banner explaining how to unlock full local/Bilibili/pure-video ASR via self-hosting, hide destructive delete/settings/reextract controls, and keep 100% of reader features live (playback, click-to-seek, chapters, `原文/双语/中文`, search, font size, split drag, Markdown/SRT/TXT export).
  - In normal local mode (`DEMO_MODE` off), offer a one-click **「加载示例视频体验」** action when the library is empty (`POST /api/videos/seed-demo`) that copies the curated demo entries into `./data/library/`.
- **In-App Local Environment Diagnostics & One-Click Model Downloader**:
  - Extend `LocalAsrStatus` with `ffmpegFound`, `ytDlpFound`, `modelsDir`, and a catalog of 3 recommended Whisper GGML models (`ggml-small.bin` ~466 MB, `ggml-large-v3-turbo-q5_0.bin` ~547 MB recommended, `ggml-large-v3-turbo.bin` ~1.6 GB) with installed flags.
  - Add `POST /api/asr/models/download` (`{ modelId, useMirror?: boolean }`) backed by `JobManager` (`kind: 'model-download'`) streaming to `<modelsDir>/<fileName>.part` with live `%` + MB progress, proxy support (or direct `hf-mirror.com` when `useMirror: true`), cancellation support, atomic rename on completion, and unconditional `.part` cleanup on cancel/error.
  - Upgrade `ModelConfigModal` with a compact 4-dependency status row (`ffmpeg`, `yt-dlp`, `whisper-cli`, `模型`) and a clean in-app model downloader panel.
- **Local ASR Stability & Cross-Platform Compatibility**:
  - Add a FIFO serial execution queue (`ASR_CONCURRENCY`, default `1`) around local `whisper-cli` execution so concurrent local/Bilibili imports wait safely in order (displaying `排队等待语音识别（前方 N 个任务）`) and cancel cleanly even while queued.
  - Support optional `ASR_THREADS` env var (forwarding `-t <N>` to `whisper-cli` when configured).
  - Make binary discovery (`resolveBinaryOnSystem`) and process termination cross-platform (using `path.delimiter`, checking `.exe` on Windows, avoiding POSIX-only assumptions).
- **Open-Source Packaging & Deployment**:
  - Add `scripts/setup.mjs` (`pnpm setup`) checking Node, pnpm, `ffmpeg`, `ffprobe`, `yt-dlp`, `whisper-cli`, and Whisper models with OS-specific install guidance.
  - Add `NEXT_STANDALONE=1` toggle in `apps/web/next.config.ts`, multi-stage `Dockerfile` (compiling `whisper-cli` + installing `ffmpeg`/`yt-dlp` + Next.js standalone), and `docker-compose.yml` with persistent `/app/data` and model cache volume mounts.
  - Add root `README.md`, `LICENSE` (MIT), updated `.env.example`, and `.github/workflows/ci.yml` (`typecheck`, `test`, `build`).

### Non-Goals
- No multi-user accounts, authentication database, or public SaaS billing/quota system.
- No committing Bilibili or copyrighted MP4 binary files into Git or serving hosted MP4s in the public Demo.
- No cloud Whisper API provider integration in this milestone (Option A remains 100% local ASR).
- No Electron / Tauri native installer packaging in this milestone.

### Anti-Goals
- Failing to boot on Vercel / read-only filesystems when `DEMO_MODE=true` because `LibraryStore` called `mkdirSync` at construction time.
- Exposing host environment variables, local paths, proxy URLs, or SSRF-capable test endpoints when `DEMO_MODE=true`.
- Leaving partial `.part` model files or zombie download streams after cancel/failure.
- Cluttering `ModelConfigModal` or the Reader UI with noisy marketing banners or unnecessary secondary descriptions (must respect `DESIGN.md` `纸感精读风` and `AGENTS.md`).

---

## 3. Approaches Considered & Decisions Made

### 3.1 Demo Video Storage & Hosting
- **Option 1 (Chosen): Static YouTube-only Demo Seed Bundled as Code Modules (`DEMO_MODE=true`)**
  - *Tradeoffs*: 0 server video bandwidth, 0 copyright MP4 distribution risk, tiny (~100 KB total JSON) repo footprint, works out of the box on Vercel free tier with read-only filesystem. Cannot play a Bilibili MP4 live in the online Demo (communicated clearly in the Demo banner pointing to self-hosting).
- **Option 2 (Rejected): Committing 20+ MB Bilibili MP4 into Git / Serving from Demo Server**
  - *Tradeoffs*: Bloats Git history, incurs public bandwidth costs, and creates copyright redistribution issues.

### 3.2 Scope & Phasing
- **Option 1 (Chosen): Full Open-Source Release + Public Demo in One Pass**
  - Delivers both the live Demo showcase and every core self-hosting primitive (in-app model downloader, env diagnostics, ASR serial queue, Windows compat, Docker Compose, README/LICENSE/CI) so visitors coming from the Demo immediately have a polished self-hosting experience.
- **Option 2 (Rejected): Demo-Only First, Self-Hosting Later**
  - Visitors intrigued by the Demo would immediately hit raw manual setup friction on GitHub.

---

## 4. Technical Design

### 4.1 Shared Contracts (`packages/shared/src/types.ts`)
- Extend `JobKind`: `'extract' | 'translate' | 'model-download'`.
- Add `AsrModelCatalogItem`:
  ```ts
  export interface AsrModelCatalogItem {
    id: 'small' | 'large-v3-turbo-q5_0' | 'large-v3-turbo';
    name: string;
    fileName: string;
    sizeMb: number;
    recommended?: boolean;
    installed: boolean;
    installedPath?: string;
  }
  ```
- Extend `LocalAsrStatus`:
  - Add `ffmpegFound: boolean`, `ytDlpFound: boolean`, `modelsDir: string`, `recommendedModels: AsrModelCatalogItem[]`.
- Extend `LlmConfigPublic`:
  - Add `demoMode?: boolean`.
- Add optional `JobSnapshot` fields for model download feedback:
  - `downloadedMb?: number`, `totalMb?: number`.

### 4.2 Static Demo Seed & Read-Only Store (`apps/web/src/server/demo/` & `storage.ts` & `runtime.ts`)
- `apps/web/src/server/demo/`:
  - Store curated `VideoDetail` JSON files (`all-code-is-slop.json`, plus 2 additional curated embeddable YouTube talks with verified captions, chapters, and high-quality Simplified Chinese translations) and an `index.ts` exporting `DEMO_VIDEOS: VideoDetail[]` and `getDemoVideoSummaries()` / `getDemoVideoById(id)`.
- `isDemoMode()` in `runtime.ts`: returns `process.env.DEMO_MODE === 'true' || process.env.DEMO_MODE === '1'`.
- `LibraryStore` read-only demo support:
  - Add `new LibraryStore(dataDir, { demoMode?: boolean })`.
  - When `demoMode === true`:
    - Constructor skips `mkdirSync(this.libraryDir)`.
    - `listVideos()` returns summaries from `DEMO_VIDEOS` (with `lastPositionSec: 0`).
    - `getVideo(id)` returns deep-cloned entry from `DEMO_VIDEOS` or `null`.
    - `getPublicLlmConfig()` returns sanitized `{ isConfigured: false, source: 'none', preset: 'deepseek', baseUrl: '', model: '', hasApiKey: false, apiKeyMasked: '', proxyUrl: '', proxySource: 'none', demoMode: true }` (never probes host binaries/models or exposes host env vars).
    - `getResolvedLlmConfig()` / `getResolvedProxyUrl()` return `null` / empty.
- Demo write-guard helper `guardDemoModeWrite(): Response | null` in `runtime.ts`:
  - Called at the top of every mutating Route Handler (`import-url`, `import-local`, `reextract`, `translate`, `DELETE /api/videos/[id]`, `PUT/DELETE /api/config`, `POST /api/config/test`, `POST /api/config/test-proxy`, `POST /api/asr/models/download`, `POST /api/videos/seed-demo`).
  - Returns HTTP `403` JSON `{ error: '当前为只读演示模式，请在本地部署后使用该功能', code: 'DEMO_MODE_READONLY' }` when `isDemoMode()` is true.
  - `PATCH /api/videos/[id]/progress`: when `isDemoMode()`, validates `id` exists in `DEMO_VIDEOS` and returns `200` `{ video: { ...summary, lastPositionSec: clamped } }` without writing disk.
- Local empty-library seeder:
  - `POST /api/videos/seed-demo` (local mode only): writes `DEMO_VIDEOS` into `LibraryStore` (skipping any whose `youtubeVideoId` already exists) and returns `200 { videos }`.

### 4.3 Local Environment Diagnostics, Serial ASR Queue & Model Downloader
- **`apps/web/src/server/services/localAsr.ts`**:
  - Cross-platform `resolveBinaryOnSystem`: uses `delimiter` from `node:path`, probes `<binaryName>.exe` on `process.platform === 'win32'`, keeps POSIX paths (`~/.local/bin`, `/opt/homebrew/bin`, `/usr/local/bin`) on macOS/Linux.
  - Safe `killChildProcess(child)`: sends `SIGTERM` on non-Windows and `child.kill()` on Windows.
  - Export `ASR_MODEL_CATALOG` with exact Hugging Face URLs & `hf-mirror.com` mirror URLs for:
    - `small` -> `ggml-small.bin` (466 MB)
    - `large-v3-turbo-q5_0` -> `ggml-large-v3-turbo-q5_0.bin` (547 MB, `recommended: true`)
    - `large-v3-turbo` -> `ggml-large-v3-turbo.bin` (1624 MB)
  - Extend `getLocalAsrStatus()` to populate `ffmpegFound`, `ytDlpFound`, `modelsDir` (primary dir `~/.summarize/cache/whisper-cpp/models` or `SUMMARIZE_WHISPER_MODELS_DIR`), and `recommendedModels`.
  - Add **Serial ASR Queue (`AsrExecutionQueue`)**:
    - Default `maxConcurrent = Math.max(1, Number(process.env.ASR_CONCURRENCY || '1') || 1)`.
    - `enqueue(signal, onQueueUpdate, task)`: tracks waiting callers in FIFO order; if `signal` aborts while queued, removes caller immediately and rejects with `Error('操作已取消')`; updates waiting callers with `onQueueUpdate(position)` (`排队等待本地语音识别（前方 N 个任务）`).
    - Optional `ASR_THREADS`: if `process.env.ASR_THREADS` is a positive integer, passes `-t <N>` to `whisper-cli`.
- **`apps/web/src/server/services/modelDownloader.ts`** & **`POST /api/asr/models/download`**:
  - Streams model download via Node `fetch` (routing through `proxyUrl` via `undici`/`ProxyAgent` OR spawning a lightweight Node helper / direct `NODE_USE_ENV_PROXY=1` subprocess — wait: using Node's built-in `spawn(process.execPath, ...)` or `fetch` with `NODE_USE_ENV_PROXY=1`? Note: inside the main Next.js process, `fetch` only uses `NODE_USE_ENV_PROXY=1` if set at startup, whereas setting proxy dynamically from `data/config.json` works cleanly using a small `curl` or child Node script with `NODE_USE_ENV_PROXY=1` + `HTTPS_PROXY`! Using a tiny child Node stream script with `buildSummarizeEnv(null, useMirror ? '' : proxyUrl)` is 100% cross-platform including Windows, requires zero external deps, supports proxy dynamically, emits exact byte-count JSON progress lines to stdout, supports `AbortSignal` kill, writes to `.part`, validates non-empty downloaded size >= 10 MB, and atomically renames to `.bin`!).
  - Single-flight guard: if the same `modelId` is already downloading, returns the existing active job instead of starting duplicate downloads.
  - On completion, auto-selects the newly downloaded model if no model was previously configured, or refreshes `/api/config` cleanly on the client.

### 4.4 Frontend Updates
- **`TopBar.tsx`**:
  - Accept `demoMode?: boolean`.
  - In Demo Mode: show compact `演示模式` pill + external link button `GitHub 自部署` (`https://github.com/leon-claw/SummerizeIt`), omit `重新提取`, `导入视频`, and `设置` buttons.
- **`LibraryShell.tsx` & `LibraryView.tsx`**:
  - In Demo Mode:
    - Replace `ImportBar` with a warm editorial Demo Banner (single crisp paragraph + GitHub link; no noisy badges or multi-paragraph marketing).
    - Read visitor's local demo progress (`localStorage` key `summarizeit:demo-progress:<id>`) to render accurate progress bars on library cards.
    - Hide per-card delete button.
  - In Local Mode when `videos.length === 0`:
    - Inside the empty state, add a clean **「加载内置示例视频体验」** button calling `POST /api/videos/seed-demo`.
- **`ReaderShell.tsx` & `ReaderView.tsx`**:
  - In Demo Mode: read initial seek position from `localStorage` (`summarizeit:demo-progress:<id>`) when `?t=` is not provided, and persist progress to `localStorage` instead of calling `PATCH /api/videos/[id]/progress`.
- **`ModelConfigModal.tsx`**:
  - Upgrade the `本地语音识别 (whisper.cpp)` section:
    - Compact 4-chip dependency check (`ffmpeg`, `yt-dlp`, `whisper-cli`, `模型`) with green/amber dot and concise missing hint.
    - Collapsible/inline **「下载离线模型」** selector (`small` / `q5_0 推荐` / `large-v3-turbo`) + `国内镜像 (hf-mirror)` checkbox + Download/Cancel button + live progress bar (`XX% · 120 / 547 MB`).
    - When download completes, automatically calls `fetchLlmConfig()` to refresh installed models & select the newly installed model immediately.

### 4.5 Open-Source Self-Hosting Files
- `apps/web/next.config.ts`: enable `output: 'standalone'` when `process.env.NEXT_STANDALONE === '1'`.
- `Dockerfile`: multi-stage Debian Bookworm slim + Node 22/24 image building static `whisper-cli` (CPU/OpenBLAS) and Next.js standalone, installing `ffmpeg` and `yt-dlp`, exposing port `3000`, `DATA_DIR=/app/data`.
- `docker-compose.yml`: single-service compose mounting `./data:/app/data` and `./models:/root/.summarize/cache/whisper-cpp/models`, reading `.env`, healthchecking `/api/health`.
- `scripts/setup.mjs` & root `package.json` `"setup": "node scripts/setup.mjs"`: cross-platform environment doctor printing status of Node, pnpm, `ffmpeg`, `ffprobe`, `yt-dlp`, `whisper-cli`, and models with exact OS-specific install commands.
- `README.md`, `LICENSE` (MIT), `.env.example`, `.github/workflows/ci.yml`.

---

## 5. Left to the Builder
- Exact selection of the 2 additional embeddable YouTube demo videos (must be verified live via `yt-dlp` for `availability: public`, real captions, embeddability, and reasonable length ~4–12 min, with accurate, natural Simplified Chinese translations curated cleanly).
- Exact Tailwind spacing/colors adhering to `DESIGN.md`.
- Complete unit tests covering Demo Mode read-only guards, static demo seed integrity, ASR serial FIFO queue + queued cancellation, model download URL/mirror selection, and Windows path resolution.
