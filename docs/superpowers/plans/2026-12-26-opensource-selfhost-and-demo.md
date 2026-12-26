# Open-Source Self-Hosting (Option A) & Read-Only Public Demo Mode Implementation Plan

> **For agentic workers:** Execute task-by-task using TDD, verifying each unit and finishing with live browser verification in both `DEMO_MODE=true` and local self-host mode.

**Goal:** Transform SummarizeIt into a polished open-source self-hostable app (in-app env diagnostics + one-click Whisper model downloader, serial ASR queue, Windows compat, setup script, Docker Compose, README/LICENSE/CI) paired with a zero-cost read-only public Demo Mode (`DEMO_MODE=true`) pre-loaded with 3 curated YouTube videos.

**Architecture:** Bundle 3 verified YouTube `VideoDetail` entries directly as static JSON modules under `apps/web/src/server/demo/` so Demo Mode runs cleanly on read-only serverless hosts (Vercel) with zero disk writes or media bandwidth, storing per-visitor reading progress in `localStorage`. In local mode, add a FIFO serial `AsrExecutionQueue`, cross-platform binary/process helpers, streaming `.part` -> `.bin` Whisper model downloader via `JobManager`, and full Docker/setup/CI packaging.

**Tech Stack:** Next.js 15 App Router, React 19, TypeScript, Tailwind CSS v4, Vitest, Docker (multi-stage standalone), GitHub Actions.

**Spec:** `docs/superpowers/specs/2026-12-26-opensource-selfhost-and-demo-design.md`

## Global Constraints
- `DEMO_MODE=true` must never write to `./data`, never call `mkdirSync`, never expose host env vars/paths/ASR binaries, and return HTTP `403` (`DEMO_MODE_READONLY`) on all mutating/network-probe API routes.
- Local mode remains 100% offline local ASR (no cloud ASR UI/keys); never print raw API keys.
- Preserve `纸感精读风` (`DESIGN.md`) and avoid noisy secondary labels (`AGENTS.md`).
- Model downloads must write to `.part`, validate non-empty size, atomically rename to `.bin`, and delete `.part` on error/cancellation.
- Run `pnpm build && pnpm typecheck && pnpm test` and `graphify update .` before completion.

## Review Focus
1. **Vercel read-only FS boot**: `new LibraryStore('/nonexistent/readonly', { demoMode: true })` must not call `mkdirSync` and must serve demo videos cleanly.
2. **Demo SSRF/write lockdown**: Every mutating route (`import-url`, `import-local`, `reextract`, `translate`, `DELETE /api/videos/[id]`, `PUT/DELETE /api/config`, `config/test*`, `asr/models/download`, `videos/seed-demo`) must reject with HTTP `403` in Demo Mode.
3. **Queued ASR cancellation**: Aborting a job waiting behind an active ASR job must immediately dequeue and reject without waiting for the active job.
4. **Windows path & binary discovery**: `resolveBinaryOnSystem` must use `path.delimiter` and probe `.exe` on `win32`.
5. **Single-flight model download & `.part` cleanup**: Concurrent download requests for the same `modelId` reuse the active job; cancelling removes `.part` cleanly.

---

### Task 1: Curate 3 Verified YouTube Demo Videos (`apps/web/src/server/demo/`)
- [ ] Export existing 79/79 bilingual `vid-8140f5dc-1` (`dP3ntiRf7YI`) cleanly as `demo-all-code-is-slop.json` (`lastPositionSec: 0`).
- [ ] Extract 2 additional public, embeddable YouTube talks with real captions (1 concise classic English AI/CS explainer with curated Simplified Chinese bilingual translations + 1 concise Chinese tech/science talk), verify embeddability and paragraph quality, and save as static JSON modules + `apps/web/src/server/demo/index.ts`.

### Task 2: Shared Contracts (`packages/shared`)
- [ ] Add `JobKind` `'model-download'`, `AsrModelCatalogItem`, `LocalAsrStatus` extensions (`ffmpegFound`, `ytDlpFound`, `modelsDir`, `recommendedModels`), `LlmConfigPublic.demoMode`, and `JobSnapshot.downloadedMb` / `totalMb`.
- [ ] Build & test `@summarizeit/shared`.

### Task 3: Backend — Demo Store & Guards, ASR Serial Queue, Cross-Platform Helpers & Model Downloader
- [ ] `apps/web/src/server/services/localAsr.ts`: cross-platform `resolveBinaryOnSystem` / `killChildProcess`, `ASR_MODEL_CATALOG`, extended `getLocalAsrStatus()`, `AsrExecutionQueue` (`ASR_CONCURRENCY`, `ASR_THREADS`).
- [ ] `apps/web/src/server/services/modelDownloader.ts`: streaming downloader with `proxyUrl` vs `hf-mirror.com` support, real-time MB/% progress via `JobManager`, single-flight dedupe, atomic `.part` -> `.bin` swap, and clean cancel cleanup.
- [ ] `apps/web/src/server/storage.ts`, `runtime.ts`, `jobs.ts`: `isDemoMode()`, read-only `LibraryStore` mode (zero disk writes), `guardDemoModeWrite()`.
- [ ] API routes: guard all mutating/test routes with `guardDemoModeWrite()`, handle Demo no-op in `PATCH /api/videos/[id]/progress`, add `POST /api/asr/models/download` and `POST /api/videos/seed-demo`.

### Task 4: Frontend — Demo Showcase UX, Empty-State Seeder & In-App Model Downloader UI
- [ ] `apps/web/src/api/client.ts`: add `downloadAsrModel(modelId, useMirror)` and `seedDemoVideos()`.
- [ ] `TopBar.tsx`, `LibraryShell.tsx`, `LibraryView.tsx`, `ReaderShell.tsx`, `ReaderView.tsx`: clean Demo Mode presentation, browser `localStorage` visitor progress in Demo Mode, and local empty-library one-click `加载内置示例视频体验`.
- [ ] `ModelConfigModal.tsx`: compact 4-dependency status indicators (`ffmpeg`, `yt-dlp`, `whisper-cli`, `模型`) + in-app one-click Whisper model downloader with `hf-mirror` toggle, live progress bar, cancel button, and auto-refresh on completion.

### Task 5: Open-Source Self-Hosting Packaging
- [ ] `apps/web/next.config.ts`: `NEXT_STANDALONE=1` -> `output: 'standalone'`.
- [ ] `scripts/setup.mjs` & root `package.json` `"setup"`: cross-platform environment doctor.
- [ ] `Dockerfile` & `docker-compose.yml`: standalone multi-stage Docker deployment with volume mounts.
- [ ] `README.md`, `LICENSE` (MIT), `.env.example`, `.github/workflows/ci.yml`.

### Task 6: Automated Tests & Dual-Mode Live Browser Verification
- [ ] Add unit tests in `apps/web/test/server-api.test.ts` covering all 5 Review Focus areas.
- [ ] Run `pnpm build && pnpm typecheck && pnpm test` + `pnpm setup`.
- [ ] Live browser verification in BOTH `DEMO_MODE=true` (verifying 3 showcase videos, bilingual switching, click-to-seek, export, localStorage progress, 403 write lockdown, zero console errors) AND normal local mode (verifying Settings 4-chip env diagnostics & model downloader panel).
- [ ] Clean up temp verify bundle, run final `pnpm build && pnpm typecheck && pnpm test`, and `graphify update .`.
