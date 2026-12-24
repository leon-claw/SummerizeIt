# Local Pure-Video ASR, Bilibili Native Support & Unsupported-URL Fallback Design

## 1. Intent & Why

SummarizeIt currently supports YouTube videos with captions and local videos with attached or embedded subtitles. Two high-frequency gaps limit everyday use:

1. **Pure local videos / recordings without subtitles** fail because no local speech-to-text (ASR) engine is installed or integrated with progress feedback.
2. **Bilibili links** fail because `@steipete/summarize` does not implement Bilibili extraction, and unauthenticated Bilibili videos rarely expose CC subtitle tracks (only danmaku).
3. **Other unsupported platforms** (e.g., Douyin, Xiaohongshu, WeChat Video, login-walled courses) only surface raw extraction errors instead of guiding the user to the working "download video locally -> pure-video ASR" path.

This design unifies all three around a **100% local `whisper.cpp` ASR pipeline** on Apple Silicon, native **Bilibili 720p local-cached playback + ASR**, and **actionable fallback guidance** for unsupported URLs.

---

## 2. Goals, Non-Goals & Anti-Goals

### Goals
- **Pure Local ASR (`whisper.cpp`)**:
  - Install `whisper-cpp` (`whisper-cli`) via Homebrew and download `ggml-large-v3-turbo-q5_0.bin` (~574 MB) into `~/.summarize/cache/whisper-cpp/models/`.
  - Provide a modular local ASR service that converts any video/audio to temporary 16 kHz mono WAV via `ffmpeg`, runs `whisper-cli` with real-time stderr progress parsing, converts timestamped VTT output into merged editorial paragraphs, and cleans up all temporary files on completion, failure, or cancellation.
  - Enable seamless pure-video/pure-audio import for local files without subtitles (`.mp4`, `.mov`, `.mkv`, `.webm`, `.mp3`, `.m4a`, `.wav`, `.ogg`) as well as YouTube videos that lack captions (temporary audio-only download -> local ASR -> keep YouTube IFrame playback).
- **Native Bilibili Support**:
  - Support UGC video URLs (`bilibili.com/video/BV...`, `bilibili.com/video/av...`, `m.bilibili.com/video/...`) and `b23.tv/...` short links, preserving multi-part `?p=N` selection (`--no-playlist` always enabled so multi-part courses import only the target part and deduplicate by `(bvid, page)`).
  - Connect directly to Bilibili by default (bypassing foreign proxy settings to avoid CDN slowdown/geo-blocks, with fallback to proxy only if direct connection fails).
  - Fetch title, uploader/channel, duration, cover image, real Bilibili chapters, and any real CC subtitles (excluding `danmaku`) via `yt-dlp`.
  - Cache a 720p H.264 MP4 (`media.mp4`) and local cover (`poster.jpg`, avoiding Bilibili hotlink 403) inside `data/library/<id>/`, stream via existing HTTP 206 Range endpoint, and run local ASR automatically when no CC subtitles are present.
  - Classify non-UGC / live / login-walled / VIP-gated Bilibili URLs (e.g., `/bangumi/`, `/cheese/`, `live.bilibili.com`, HTTP 412) as `UNSUPPORTED_URL` so they funnel cleanly into the "download locally + local ASR" guidance card.
  - Add a `B站` filter tab alongside `全部`, `YouTube`, `本地` in the library view.
- **Unsupported URL Fallback Guidance**:
  - Classify extraction failures with structured error codes (`UNSUPPORTED_URL`, `ASR_NOT_READY`, `NETWORK_ERROR`, `GENERIC`).
  - For unsupported online links, show a calm editorial guidance card explicitly recommending "download video locally + local ASR", with a one-click **「选择本地视频并语音提取」** button (directly opening the local file picker) and collapsible raw diagnostics.
- **Minimal Local ASR Status in Settings**:
  - Display local `whisper.cpp` readiness (`whisper-cli` binary + detected model name/size) in the Settings modal, and allow selecting among any `.bin` models placed in the models directory (or entering an override path) for easy future upgrades (e.g., to `ggml-large-v3-turbo.bin`).

### Non-Goals
- No cloud ASR providers (Groq / OpenAI Whisper / Deepgram) or cloud ASR settings UI in this milestone; keep `localAsr` cleanly isolated behind a service interface so cloud providers can be added later without changing callers.
- No Bilibili login / browser cookie extraction.
- No speaker diarization or AI summarization (separate milestone).
- No local video download for YouTube videos when captions + IFrame playback already succeed.

### Anti-Goals
- Leaving orphaned temporary `.wav`, `.vtt`, or `.part` files after cancellation or errors.
- Freezing the UI without progress feedback during multi-second Bilibili downloads or ASR runs.
- Routing Bilibili through an overseas proxy by default and hitting region blocks or throttling.
- Overwhelming the editorial paper UI with walls of uncollapsed error logs.
- Regressing existing YouTube, local subtitle, translation, or click-only transcript sync behavior.

---

## 3. Approaches Considered & Decisions Made

### 3.1 Speech-to-Text (ASR) Engine
- **Option 1 (Chosen): 100% Local `whisper.cpp` (`ggml-large-v3-turbo-q5_0.bin`, ~574 MB)**
  - *Tradeoffs*: Free, fully offline, fast on 32 GB Apple Silicon via Metal GPU, real-time progress via `whisper-cli -pp`, zero API keys. Requires one-time ~574 MB model download. Keeps UI clean with a modular boundary for optional future cloud/larger-model extensions.
- **Option 2 (Rejected for now): Hybrid Local + Cloud Whisper API UI**
  - *Tradeoffs*: Adds extra API key / provider configuration complexity the user explicitly opted out of for now.
- **Option 3 (Rejected): Cloud-only Whisper API**
  - *Tradeoffs*: Ongoing cost, requires network/API key, fails offline.

### 3.2 Bilibili Video Playback & Storage
- **Option A (Chosen): Local 720p H.264 MP4 Cache + Native HTML5 `<video>`**
  - *Tradeoffs*: Crisp 720p quality without login, millisecond-accurate click-to-seek and chapter sync, offline replay, unified with existing HTTP 206 Range streaming, automatic cleanup on record deletion. Uses ~20 MB per 10-minute video on disk.
- **Option B (Rejected): Audio-only ASR + Bilibili `<iframe>` Embed**
  - *Tradeoffs*: Unauthenticated Bilibili iframe is capped at 360p and exposes no cross-origin playback time or programmatic seek API, breaking the core playback-follow & click-sync reader experience.

### 3.3 Unsupported URL Error Presentation
- **Chosen**: Structured editorial guidance banner with explicit "download video -> local ASR" explanation, one-click local file picker button, optional Settings shortcut when ASR is missing, and collapsible `<details>` raw diagnostics.

---

## 4. Technical Design

### 4.1 Shared Contracts (`packages/shared`)
- `VideoSourceType`: `'youtube' | 'bilibili' | 'local' | 'url' | 'podcast'`.
- `VideoSummary`: add optional `bilibiliBvid?: string` and `bilibiliPage?: number` (defaults to `1` for multi-part `?p=N` disambiguation).
- `JobErrorCode`: `'UNSUPPORTED_URL' | 'ASR_NOT_READY' | 'NETWORK_ERROR' | 'GENERIC'`.
- `JobSnapshot`: add optional `errorCode?: JobErrorCode` and `alreadyExists?: boolean` (for async Stage 0 short-circuit dedupe on `b23.tv` / `av` links).
- `AsrModelInfo`: `{ name: string; path: string; sizeMb: number }`.
- `LocalAsrStatus`: `{ ready: boolean; binaryFound: boolean; binaryPath: string; modelFound: boolean; modelPath: string; modelName: string; availableModels: AsrModelInfo[] }`.
- `LlmConfigInput` / `LlmConfigPublic`: add optional `asrModelPath?: string` (user override in `data/config.json`) and read-only `asrStatus?: LocalAsrStatus` on `LlmConfigPublic`.
- URL utilities (`packages/shared/src/subtitles.ts` or `url.ts`):
  - `parseBilibiliUrl(rawUrl: string): { isBilibiliVideo: boolean; bvid: string | null; page: number }` — matches ONLY UGC video paths (`/video/BV...`, `/video/av...` on `bilibili.com` / `m.bilibili.com`) and `b23.tv/...` short links, extracting `bvid` (when present) and `?p=N` (`page >= 1`, default `1`). Non-UGC Bilibili routes (`/bangumi/`, `/cheese/`, `/read/`, `live.bilibili.com`) return `isBilibiliVideo: false`.

### 4.2 Local ASR Service (`apps/web/src/server/services/localAsr.ts`)
- **Environment & Binary/Model Discovery**:
  - `resolveWhisperBinary()`: checks `SUMMARIZE_WHISPER_CPP_BINARY`, `/opt/homebrew/bin/whisper-cli`, `/usr/local/bin/whisper-cli`, then `whisper-cli` on `PATH`.
  - `scanAvailableAsrModels()`: scans `~/.summarize/cache/whisper-cpp/models` (and `data/models` if present) for `*.bin` files, returning `{ name, path, sizeMb }`.
  - `resolveWhisperModelPath(configuredOverride?)`: priority order:
    1. Explicit `configuredOverride` from `data/config.json` (if exists on disk);
    2. `process.env.SUMMARIZE_WHISPER_CPP_MODEL_PATH` (if exists);
    3. Preferred defaults in `~/.summarize/cache/whisper-cpp/models/`: `ggml-large-v3-turbo-q5_0.bin` -> `ggml-large-v3-turbo.bin` -> `ggml-small.bin` -> `ggml-base.bin` -> first available `.bin`.
  - `getLocalAsrStatus(configuredOverride?)`: returns `LocalAsrStatus` synchronously/fast for `/api/config`.
- **Transcription Pipeline (`transcribeMediaWithLocalAsr`)**:
  - Input: `{ mediaPath, languageHint?: 'zh' | 'auto', modelPathOverride?, signal?, onProgress?(pct, label) }`.
  - If binary or model is missing, throws `ExtractionError('ASR_NOT_READY', ...)` with clear installation/setup guidance.
  - Creates an isolated temp dir under `os.tmpdir()` (cleaned up unconditionally in `finally`).
  - Step 1: `ffmpeg -y -i <mediaPath> -ar 16000 -ac 1 -c:a pcm_s16le <temp>/audio.wav` (validates audio track exists; if video has no audio stream, throws clear error).
  - Step 2: `whisper-cli -m <modelPath> -f <temp>/audio.wav -ovtt -of <temp>/out -pp -l <zh|auto>` (+ `--prompt "以下是普通话简体中文与英文技术术语混合的字幕，包含标点符号。"` **only** when `languageHint === 'zh'` so Mandarin stays Simplified Chinese with punctuation without biasing non-Chinese videos).
  - Parses `stderr` lines matching `progress\s*=\s*(\d+)%` and emits monotonic `onProgress(pct, '本地语音识别中 xx%')`.
  - Reads `<temp>/out.vtt`, parses via `parseWebVttOrSrt`, returns `TranscriptSegment[]` (raw cues, merged later by caller with `mergeSegmentsIntoParagraphs(cues, chapters)`).
  - Supports `AbortSignal`: immediately sends `SIGTERM` to active `ffmpeg` / `whisper-cli` child process and removes temp dir.

### 4.3 Bilibili Extraction Pipeline (`apps/web/src/server/services/bilibiliExtractor.ts`)
- **Proxy Policy**: Runs `yt-dlp` with proxy env vars cleared (`HTTP_PROXY`/`HTTPS_PROXY`/`ALL_PROXY` unset) first for Bilibili hosts; retries with configured `proxyUrl` only if direct connection fails with a network error.
- **Multi-Part & Non-UGC Guards**: Always passes `--no-playlist` to `yt-dlp` and preserves `?p=N` in the target URL so multi-part courses import only the specified part (`page`). Rejects `is_live === true`, non-video redirects, and VIP/login/HTTP-412 failures with `ExtractionError('UNSUPPORTED_URL', ...)`.
- **Steps** (with live stage & percentage reporting via `onStage`):
  1. **Metadata & Async Dedupe (`stageIndex: 0`, ~10%)**: `yt-dlp --no-warnings --no-playlist --dump-single-json --skip-download <url>`. Resolves canonical `(bvid, page)` (handling `b23.tv` redirects & `av` IDs), `title` (appending `P<page>` when multi-part and not already present), `uploader`/`channel`, `duration`, `thumbnail`, `chapters`, and checks for non-danmaku subtitles (`subtitles` / `automatic_captions` keys excluding `danmaku`). When `!forceReextract && !replaceVideoId`, checks `store.findVideoByBilibili(bvid, page)`: if found, short-circuits immediately before downloading (`completeJob(job.id, existing.id, { alreadyExists: true })`).
  2. **Local Video & Cover Caching (`stageIndex: 1`, 15%–55%)**:
     - Allocates `data/library/<videoId>/` (or downloads to a temp file and atomically swaps `media.mp4` during `replaceVideoId` re-extract).
     - Downloads 720p H.264 MP4 via `yt-dlp --no-playlist -f "bv[height<=720][vcodec^=avc1]+ba[ext=m4a]/bv[height<=720]+ba/best[height<=720]/best" --merge-output-format mp4 --newline -o <targetPath> <url>`.
     - Parses `[download] XX.X%` lines to advance progress smoothly from 15% to 55%.
     - Downloads cover to `<videoDir>/poster.jpg` with `Referer: https://www.bilibili.com` header (fallback: `extractLocalPosterFrame(mediaPath, posterPath)` via `ffmpeg`).
  3. **Transcript Extraction (`stageIndex: 2`, 55%–95%)**:
     - If a real non-danmaku subtitle language exists, attempts `yt-dlp --no-playlist --skip-download --write-subs --write-auto-subs --sub-format vtt/srt --sub-langs <lang>` into temp dir and parses via `parseWebVttOrSrt`.
     - Otherwise (standard unauthenticated Bilibili case): runs `transcribeMediaWithLocalAsr` on `<videoDir>/media.mp4` with `languageHint: hasCjk(title) ? 'zh' : 'auto'`, mapping ASR `0–100%` into job progress `55%–95%`.
     - Merges raw cues via `mergeSegmentsIntoParagraphs(cues, chapters)`.
  4. **Cleanup on failure/cancel**: If a brand-new `videoId` fails or is cancelled mid-download, deletes `data/library/<videoId>/`; during in-place re-extract (`replaceVideoId`), downloads into temp file first and atomically swaps `media.mp4` on success so cancelling re-extract never corrupts the existing library entry.

### 4.4 Unified Extraction Routing & Fallbacks (`summarizeRunner.ts` & `handlers.ts`)
- **Strict Local-ASR Boundary in `buildSummarizeEnv`**: Never forward `OPENAI_API_KEY` from the translation LLM config into `@steipete/summarize` (configuring OpenAI for translation must not trigger paid cloud Whisper). Also avoid relying on `@steipete/summarize`'s unprogressed internal `whisper-cli --output-txt` fallback.
- **URL Routing in `extractFromUrl` / `startUrlImportJob`**:
  - **Bilibili UGC Video / `b23.tv` (`parseBilibiliUrl(url).isBilibiliVideo`)**:
    - If regex extracts `bvid` immediately (e.g. `bilibili.com/video/BV...`), deduplicates synchronously (`200 { alreadyExists: true }`) by `(bvid, page)` before creating a job.
    - If `b23.tv` or `av` link (no `bvid` yet), creates job immediately (`202 { job }`) and performs Stage 0 canonical `(bvid, page)` dedupe inside `extractFromBilibili` before any download.
  - **YouTube URL (`extractYouTubeVideoId`)**: runs built-in `@steipete/summarize` with `--youtube web` + `fetchYouTubeMetadata`. If `@steipete/summarize` succeeds with network access but reports **no captions available** (not a network error), falls back automatically to downloading temp audio-only (`yt-dlp --no-playlist -f "bestaudio[ext=m4a]/bestaudio"`) -> `transcribeMediaWithLocalAsr` -> deletes temp audio, while preserving YouTube IFrame playback!
  - **Other URLs (including non-UGC Bilibili paths like `/bangumi/`, `/cheese/`, `live.bilibili.com`)**: runs `@steipete/summarize --extract --timestamps --json --plain --metrics off` to extract any native `<podcast:transcript>` or `<track>` subtitles without invoking cloud Whisper. If extraction fails due to `not_implemented`, login wall, missing subtitles, or unsupported site, throws `ExtractionError('UNSUPPORTED_URL', headline, details)` so the UI shows the "download locally + local ASR" guidance card.
- **Local File Extraction (`extractFromLocalFile`)**:
  1. Attached `.srt`/`.vtt` -> parse & merge.
  2. Embedded subtitle stream (`ffprobe` + `ffmpeg`) -> parse & merge.
  3. Pure video/audio without subtitles -> directly invoke `transcribeMediaWithLocalAsr` with live progress (`stageIndex: 1`, `本地语音识别中 XX%`) and `languageHint: hasCjk(originalName) ? 'zh' : 'auto'`.
- **Storage & Jobs (`storage.ts`, `jobs.ts`)**:
  - `LibraryStore.findVideoByBilibili(bvid, page = 1)` for `(bvid, page)` deduplication.
  - `JobManager.completeJob(id, videoId, { alreadyExists?: boolean })` and `JobManager.failJob(id, error, errorCode?)` propagate structured status to `JobSnapshot`.

### 4.5 Frontend Updates (`apps/web/src/components/`)
- **`ImportBar.tsx` & `LibraryShell.tsx`**:
  - Expose live `activeJob.stageLabel` and progress bar percentage (including download % and ASR %) clearly inside the existing 3-step extraction card.
  - When `errorCode === 'UNSUPPORTED_URL'`: render a calm warm-toned fallback guidance card ("该链接暂不支持直接提取，建议下载视频后通过本地语音识别提取台词"), with a primary **「选择本地视频并语音提取」** button (invoking the hidden local file input directly), secondary **「语音识别状态」** link when ASR isn't ready, and a `<details>` toggle for full raw diagnostics.
  - When `errorCode === 'ASR_NOT_READY'`: render clear guidance with a **「打开设置」** button.
- **`LibraryView.tsx`**:
  - Add `B站` tab to source filters (`全部 | YouTube | B站 | 本地`).
- **`ModelConfigModal.tsx`**:
  - Add compact **「本地语音识别 (whisper.cpp)」** section showing readiness badge (`已就绪` / `未就绪`), active model name & size, and a model `<select>` when local `.bin` models are found (plus optional custom path input when desired). No cloud ASR clutter.
- **`VideoPlayer.tsx`**:
  - Native `<video>` already handles Bilibili `media.mp4` and local videos cleanly; for audio-only local uploads (`.mp3`/`.m4a`/`.wav`/`.ogg`), render a clean paper-toned editorial audio player card with native `<audio controls>` so the player box isn't an empty black rectangle.

### 4.6 Local Environment Setup (Part of Delivery)
- Install `whisper-cpp` via `brew install whisper-cpp`.
- Download `ggml-large-v3-turbo-q5_0.bin` (~574 MB) into `~/.summarize/cache/whisper-cpp/models/ggml-large-v3-turbo-q5_0.bin`.
- Verify live end-to-end with:
  1. Real Bilibili link: `https://www.bilibili.com/video/BV17rUhzxEo2/` (720p MP4 + poster + chapters + local ASR transcript + click-to-seek playback in browser);
  2. Real pure local video (no subtitle stream, no `.srt`) -> local ASR transcript + playback;
  3. Unsupported URL (e.g., `https://www.douyin.com/video/000000` or similar) -> structured fallback guidance card with one-click local video import.

---

## 5. Left to the Builder
- Exact CSS spacing/tokens following `DESIGN.md` (`纸感精读风`, avoiding unnecessary secondary labels).
- Exact unit test fixtures and mock `spawn` / `transcribeFn` dependency injection for automated Vitest coverage without downloading real media during CI/unit tests.
- Exact `yt-dlp` binary discovery helper (checking `YT_DLP_PATH`, `~/.local/bin/yt-dlp`, `/opt/homebrew/bin/yt-dlp`, `PATH`) so `yt-dlp` works reliably regardless of Next.js server `PATH`.
