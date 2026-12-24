# SummarizeIt MVP Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build the end-to-end local-first SummarizeIt Web application (`packages/shared`, `apps/server`, `apps/web`) with built-in `@steipete/summarize` extraction, bi-directional video-transcript sync, local history persistence, HTTP 206 media streaming, and optional OpenAI-compatible Chinese subtitle translation.

**Architecture:** pnpm workspace monorepo isolating `packages/shared` (contracts & pure parsing/time utilities), `apps/server` (Express API, `@steipete/summarize` runner, `ffmpeg`/`ffprobe` local subtitle/duration helpers, file-based store, OpenAI-compatible batch translation), and `apps/web` (editorial paper React UI implementing `DESIGN.md` with real YouTube IFrame API + HTML5 `<video>` bi-directional sync).

**Tech Stack:** TypeScript, pnpm workspaces, Node.js, Express 5, Multer, `@steipete/summarize`, React 19, Vite 6, Tailwind CSS 4, Vitest.

**Spec:** `docs/superpowers/specs/2026-12-18-summarizeit-mvp-design.md`

## Global Constraints

- Built-in `@steipete/summarize` dependency in `apps/server` ONLY; never call global `summarize` binary or `--cli`.
- Preserve `design-reference/web/` untouched and outside `pnpm-workspace.yaml`.
- All UI strictly adheres to `DESIGN.md` (warm paper `#FAF8F4`, terracotta ochre `#A65D37`, tabular monospace timestamps, no prototype state switcher or mock datasets in `apps/web`).

## Review Focus

- Echo-loop jitter between video `timeupdate` and transcript `scroll` must be prevented using explicit user-scroll-intent and programmatic-scroll time windows.
- Local video Range requests (`HTTP 206`) must return exact byte slices and `Content-Range` headers so browser seeking works reliably.
- Extracting untimed plain-text transcripts or local videos without embedded captions must still produce usable segmented transcripts with proportional timestamps.
- Updating `LLM` config (`PUT /api/config`) without re-typing `apiKey` must preserve the previously stored secret rather than overwriting it with empty/masked text.
- Translation jobs must persist translated segments locally and return cached translations immediately on subsequent views.

---

### Task 1: Root Monorepo, `AGENTS.md`, and `DESIGN.md`
- [x] Scaffold root `package.json`, `pnpm-workspace.yaml`, `.gitignore`, `.env.example`
- [x] Write `AGENTS.md` with the 7 engineering principles
- [x] Write `DESIGN.md` from `design-reference/web/` tokens and validate via `npx --yes @google/design.md lint DESIGN.md`

### Task 2: `packages/shared` Contracts & Subtitle/Time Utilities
- [x] **Step 1:** Create `packages/shared/package.json` & `tsconfig.json`
- [x] **Step 2:** Write `src/types.ts`, `src/time.ts`, `src/subtitles.ts`, `src/index.ts`
- [x] **Step 3:** Write unit tests in `test/shared.test.ts` covering VTT/SRT, `[mm:ss]` timed text, plain-text fallback segmentation, YouTube ID extraction, language detection, and segment lookup
- [x] **Step 4:** Run `pnpm --filter @summarizeit/shared build && pnpm --filter @summarizeit/shared test` and confirm green

### Task 3: `apps/server` Storage, Jobs, Extraction & Translation Services
- [x] **Step 1:** Create `apps/server/package.json` (including `@steipete/summarize`) & `tsconfig.json`
- [x] **Step 2:** Implement `src/storage.ts` (`LibraryStore`), `src/jobs.ts` (`JobManager`), `src/services/summarizeRunner.ts`, `src/services/translate.ts`, `src/app.ts`, `src/index.ts`
- [x] **Step 3:** Write integration & unit tests in `test/server.test.ts` covering storage CRUD, HTTP 206 Range streaming, URL import job lifecycle, translation caching, config save/mask/clear, and summarize JSON parsing
- [x] **Step 4:** Run `pnpm --filter @summarizeit/server build && pnpm --filter @summarizeit/server test` and confirm green

### Task 4: `apps/web` Formal Application (`DESIGN.md` Compliant)
- [x] **Step 1:** Scaffold `apps/web` (`package.json`, `tsconfig.json`, `vite.config.ts` with `/api` proxy to `3001`, `index.html`, `src/index.css`)
- [x] **Step 2:** Implement API client (`src/api/client.ts`), `TopBar.tsx`, `ImportBar.tsx`, `LibraryView.tsx`, `ModelConfigModal.tsx`, `VideoPlayer.tsx` (YouTube IFrame API + HTML5 `<video>` + external URL info fallback), `TranscriptPane.tsx`, `ReaderView.tsx`, `App.tsx`
- [x] **Step 3:** Run `pnpm --filter @summarizeit/web typecheck && pnpm --filter @summarizeit/web build` and confirm green

### Task 5: End-to-End Verification, Graphify & Final Audit
- [x] **Step 1:** Run full workspace `pnpm typecheck`, `pnpm test`, `pnpm build`
- [x] **Step 2:** Boot `apps/server` + `apps/web` and smoke-test live endpoints (`GET /api/health`, `GET /api/videos`, `GET /api/config`, local upload + HTTP 206 Range check, static UI serving)
- [x] **Step 3:** Initialize/update Graphify structure report (`graphify-out/GRAPH_REPORT.md`)
- [x] **Step 4:** Audit requirement coverage against spec & `DESIGN.md` and report to user
