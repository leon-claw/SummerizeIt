# Local Pure-Video ASR, Bilibili Support & Unsupported-URL Fallback Implementation Plan

> **For agentic workers:** Execute task-by-task using TDD, verifying each unit before advancing. Steps use checkbox (`- [ ]`) syntax.

**Goal:** Deliver 100% local `whisper.cpp` (`ggml-large-v3-turbo-q5_0.bin`) speech-to-text for pure local videos/audios and uncaptioned videos, native Bilibili UGC video import with 720p local-cached HTML5 playback & chapters, and actionable fallback guidance for unsupported online URLs.

**Architecture:** Isolate local ASR (`localAsr.ts`) and Bilibili extraction (`bilibiliExtractor.ts`) as modular server services behind structured `ExtractionError` codes. Route Bilibili UGC links directly through `yt-dlp` (direct-first, `--no-playlist`, `(bvid, page)` dedupe, 720p H.264 MP4 + local `poster.jpg`) with automatic local ASR when CC subtitles are absent; route pure local media directly to `localAsr`; surface `UNSUPPORTED_URL` / `ASR_NOT_READY` codes in `JobSnapshot` to power one-click local-video fallback in `ImportBar` and local ASR status in `ModelConfigModal`.

**Tech Stack:** Next.js 15 App Router, TypeScript, React 19, Tailwind CSS v4, Vitest, Homebrew `whisper-cpp` (`whisper-cli`), `ggml-large-v3-turbo-q5_0.bin`, `ffmpeg`/`ffprobe`, `yt-dlp`, `@steipete/summarize`.

**Spec:** `docs/superpowers/specs/2026-12-20-local-asr-and-bilibili-design.md`

## Global Constraints
- 100% local ASR only in this milestone; never inject translation `OPENAI_API_KEY` into `@steipete/summarize` or cloud Whisper.
- Default model: `ggml-large-v3-turbo-q5_0.bin` (~574 MB) in `~/.summarize/cache/whisper-cpp/models/`.
- Always pass `--no-playlist` to `yt-dlp`; deduplicate Bilibili UGC entries by `(bilibiliBvid, bilibiliPage || 1)`.
- Bilibili direct-first networking (proxy env cleared first, fallback to `proxyUrl` only on direct network failure).
- Clean up all temporary `.wav`/`.vtt`/`.part` files unconditionally on completion, error, or cancellation; never corrupt existing records on cancelled in-place re-extract.
- Preserve `纸感精读风` (`DESIGN.md`) and avoid unnecessary secondary labels (`AGENTS.md`).
- Never print raw `apiKey`; run `graphify update .` after code changes.

## Review Focus
1. **Multi-part Bilibili (`?p=2`)**: Must parse `page=2`, pass `--no-playlist`, not collide with `?p=1`, and keep `?p=2` on re-extract.
2. **Non-UGC / gated Bilibili URLs** (`/bangumi/play/ep...`, `/cheese/play/...`, `live.bilibili.com`, HTTP 412 / VIP login wall): Must classify as `UNSUPPORTED_URL` without hanging or creating bogus library records.
3. **`b23.tv` async Stage 0 deduplication**: Short link redirects to an already-imported BV must short-circuit before video download and complete with `alreadyExists: true`.
4. **Silent / audio-less video or cancelled ASR**: Must kill child `ffmpeg`/`whisper-cli`, remove temp directory, and fail/cancel cleanly without leaving orphan files.
5. **OpenAI translation key isolation**: Configuring OpenAI for translation must not set `OPENAI_API_KEY` in `buildSummarizeEnv`.

---

### Task 1: Local `whisper-cpp` & `ggml-large-v3-turbo-q5_0.bin` Installation
- [ ] Install `whisper-cpp` via `brew install whisper-cpp` and verify `whisper-cli --help`.
- [ ] Create `~/.summarize/cache/whisper-cpp/models/` and download `ggml-large-v3-turbo-q5_0.bin` (~574 MB) from Hugging Face (`ggerganov/whisper.cpp`, via proxy if needed).
- [ ] Verify file size (~574 MB) and non-empty GGML magic header.

---

### Task 2: Shared Contracts & Bilibili URL Parser (`packages/shared`)
**Files:**
- Modify: `packages/shared/src/types.ts`
- Modify: `packages/shared/src/subtitles.ts`
- Modify: `packages/shared/src/index.ts`
- Test: `packages/shared/test/shared.test.ts`

**Interfaces:**
- Produces:
  - `VideoSourceType = 'youtube' | 'bilibili' | 'local' | 'url' | 'podcast'`
  - `JobErrorCode = 'UNSUPPORTED_URL' | 'ASR_NOT_READY' | 'NETWORK_ERROR' | 'GENERIC'`
  - `AsrModelInfo`, `LocalAsrStatus`
  - `VideoSummary.bilibiliBvid?`, `VideoSummary.bilibiliPage?`
  - `JobSnapshot.errorCode?`, `JobSnapshot.alreadyExists?`
  - `LlmConfigInput.asrModelPath?`, `LlmConfigPublic.asrModelPath?`, `LlmConfigPublic.asrStatus?`
  - `parseBilibiliUrl(rawUrl: string): { isBilibiliVideo: boolean; bvid: string | null; page: number }`
  - `isBilibiliUrl(rawUrl: string): boolean`
  - `extractBilibiliBvid(rawUrl: string): string | null`
- [ ] Write failing unit tests in `packages/shared/test/shared.test.ts` covering desktop `BV` with `?p=2`, mobile `m.bilibili.com`, `av` links, `b23.tv` short links, and rejection of `/bangumi/`, `/cheese/`, `live.bilibili.com`, `/read/`.
- [ ] Implement types and `parseBilibiliUrl` / `isBilibiliUrl` / `extractBilibiliBvid`.
- [ ] Run `pnpm --filter @summarizeit/shared build && pnpm --filter @summarizeit/shared test`.

---

### Task 3: Local ASR Service (`apps/web/src/server/services/localAsr.ts`) & Error Classification
**Files:**
- Create: `apps/web/src/server/services/extractionError.ts`
- Create: `apps/web/src/server/services/localAsr.ts`
- Test: `apps/web/test/server-api.test.ts`

**Interfaces:**
- Produces:
  - `ExtractionError extends Error { code: JobErrorCode }`
  - `resolveWhisperBinary(env?): string | null`
  - `scanAvailableAsrModels(dirs?): AsrModelInfo[]`
  - `resolveWhisperModelPath(configuredOverride?, env?, dirs?): string | null`
  - `getLocalAsrStatus(configuredOverride?, env?): LocalAsrStatus`
  - `parseWhisperProgressPercent(chunk: string): number | null`
  - `transcribeMediaWithLocalAsr(options): Promise<TranscriptSegment[]>`
- [ ] Write failing tests for model preference order (`q5_0` > `turbo` > `small` > `base`), `parseWhisperProgressPercent`, `ASR_NOT_READY` error when binary/model missing, and temp cleanup.
- [ ] Implement `extractionError.ts` and `localAsr.ts` (including `ffmpeg` 16kHz mono WAV extraction, `whisper-cli -ovtt -pp`, conditional Simplified Chinese prompt for `languageHint === 'zh'`, abort handling, and `finally` cleanup).
- [ ] Run `pnpm --filter @summarizeit/web test`.

---

### Task 4: Bilibili Extractor & Unified Pipeline (`apps/web/src/server/`)
**Files:**
- Modify: `apps/web/src/server/services/mediaMetadata.ts` (export `resolveYtDlpBinary`, `downloadCoverImage`)
- Create: `apps/web/src/server/services/bilibiliExtractor.ts`
- Modify: `apps/web/src/server/services/summarizeRunner.ts`
- Modify: `apps/web/src/server/storage.ts`
- Modify: `apps/web/src/server/jobs.ts`
- Modify: `apps/web/src/server/handlers.ts`
- Test: `apps/web/test/server-api.test.ts`

**Interfaces:**
- Produces:
  - `extractFromBilibili(options)` with direct-first / proxy-fallback policy, `--no-playlist`, Stage 0 canonical `(bvid, page)` dedupe check, live download + ASR progress, atomic `media.mp4` swap on re-extract, local `poster.jpg`, and `UNSUPPORTED_URL` classification on live/VIP/login/412.
  - `LibraryStore.findVideoByBilibili(bvid, page?)`, `getResolvedAsrModelPath()`, `asrStatus` on `getPublicLlmConfig()`, `asrModelPath` persistence in `saveLlmConfig()`.
  - `JobManager.completeJob(id, videoId, opts?)`, `failJob(id, error, errorCode?)`.
  - `summarizeRunner.ts`: strip `OPENAI_API_KEY` from `buildSummarizeEnv`; pass `--youtube web` on YouTube with local-ASR audio fallback when captions are genuinely absent; route local pure videos directly to `transcribeMediaWithLocalAsr`; classify unsupported sites as `ExtractionError('UNSUPPORTED_URL', ...)`.
- [ ] Write failing unit tests covering: `OPENAI_API_KEY` NOT forwarded in `buildSummarizeEnv`, Bilibili `(bvid, page)` dedupe (`?p=1` vs `?p=2`), async `b23.tv` Stage 0 short-circuit dedupe (`alreadyExists: true`), `UNSUPPORTED_URL` errorCode propagation through `JobManager`, and local video fallback to injected `transcribeFn`.
- [ ] Implement all backend modules cleanly.
- [ ] Run `pnpm typecheck && pnpm test`.

---

### Task 5: Frontend UI — Fallback Guidance, Live Progress, B站 Filter, Local Audio & ASR Settings
**Files:**
- Modify: `apps/web/src/components/ImportBar.tsx`
- Modify: `apps/web/src/components/LibraryView.tsx`
- Modify: `apps/web/src/components/LibraryShell.tsx`
- Modify: `apps/web/src/components/ReaderShell.tsx`
- Modify: `apps/web/src/components/ModelConfigModal.tsx`
- Modify: `apps/web/src/components/VideoPlayer.tsx`

- [ ] `ImportBar.tsx` & `LibraryShell.tsx`:
  - Show live `activeJob.stageLabel` and exact progress % bar during download and local ASR.
  - Render calm editorial fallback guidance card when `errorCode === 'UNSUPPORTED_URL'` with one-click **「选择本地视频并语音提取」** button (opening local file picker), optional **「检查语音识别设置」** when `!asrReady`, and collapsible `<details>` raw diagnostics.
  - Render **「打开设置」** action when `errorCode === 'ASR_NOT_READY'`.
  - Handle async `latest.alreadyExists` completion cleanly with toast & navigation.
- [ ] `LibraryView.tsx`: add `B站` filter tab (`全部 | YouTube | B站 | 本地`).
- [ ] `ModelConfigModal.tsx`: add compact **「本地语音识别 (whisper.cpp)」** section showing live readiness status, detected model name/size, and local `.bin` model switcher (when models exist).
- [ ] `VideoPlayer.tsx`: render clean editorial audio player for audio-only uploads (`.mp3`/`.m4a`/`.wav`/`.ogg`) while keeping native `<video>` for Bilibili and local video files.
- [ ] Run `pnpm build && pnpm typecheck && pnpm test`.

---

### Task 6: Real End-to-End Live Verification & Knowledge Graph Sync
- [ ] Build isolated `.next-verify`, start server on port `3005` (`BypassSandbox: true`).
- [ ] Verify in live browser (`browser` subagent):
  1. Settings modal shows **本地语音识别 已就绪 · `ggml-large-v3-turbo-q5_0.bin`**.
  2. Import real Bilibili video `https://www.bilibili.com/video/BV17rUhzxEo2/`: watch real download + local `whisper.cpp` ASR complete, verify 720p native `<video>` playback, local poster, real UP主 (`嘎嘎博仕`), real chapters, merged Chinese paragraphs, click-to-seek, and `B站` filter tab on `/`.
  3. Generate a short pure local test `.mp4` (with spoken speech audio via `say` + `ffmpeg`, **zero subtitle track**) and upload via the local file picker -> verify pure-video local ASR transcribes spoken words accurately and plays cleanly!
  4. Paste an unsupported URL (e.g., `https://www.douyin.com/video/7321000000000000000`) -> verify the structured fallback guidance card appears with one-click **「选择本地视频并语音提取」** button and collapsed diagnostics, and creates no bogus record.
- [ ] Clean up temporary `.next-verify` / temp test artifacts, run final `pnpm build && pnpm typecheck && pnpm test`, and run `graphify update .`.
