# SummarizeIt MVP Design Specification

- **Date**: 2026-12-18
- **Status**: Approved in conversation; ready for implementation

## 1. Intent & Why

Inspired by Ruan Yifeng's Weekly Issue 166 ("视频学习胜过读书吗？"), video excels at "observe and imitate" while text excels at "skim, jump, search, and deep contemplation." SummarizeIt bridges both: the user provides an online video URL or local video file, the backend extracts timestamped transcript segments using a built-in `@steipete/summarize` dependency, persists history locally, and renders a split **paper-editorial reader** where the left video and right transcript stay bi-directionally synchronized—plus optional on-demand LLM batch translation (`原文 / 双语 / 中文`) cached locally.

## 2. Goals, Non-Goals & Anti-Goals

### Goals
- **One-stop extraction**: Support online URLs (`summarize` default coverage: YouTube, podcasts, direct media URLs, embedded captioned pages, etc.) and local video uploads (`.mp4`, `.webm`, `.mov`, `.mkv`, etc., with optional `.srt`/`.vtt` sidecar or embedded subtitle extraction).
- **Self-contained extraction**: Install `@steipete/summarize` directly in `apps/server` (do NOT invoke global `summarize` binary or `--cli` host CLI forwarding).
- **Bi-directional split reader**:
  - Forward sync: Video playback updates highlight and smoothly scrolls the right transcript.
  - Reverse sync: Intentionally scrolling the right transcript seeks the left video to the reading anchor segment's `startSec` without echo-loop jitter.
  - Click-to-seek and keyword search across original + translated text.
- **Local history persistence**: Open directory layout under `DATA_DIR` (`./data`) storing index, metadata, transcripts, cached translations, watch progress (`lastPositionSec`), and local media files served with HTTP 206 Partial Content Range support.
- **Optional OpenAI-compatible LLM translation**: Configurable via TopBar modal (`Base URL`, `API Key`, `Model`) or `.env` (`LLM_BASE_URL`, `LLM_API_KEY`, `LLM_MODEL`); batch-translates English/foreign transcripts into Chinese while preserving exact 1-to-1 timestamps and caching results locally.

### Non-Goals (MVP)
- User authentication, multi-tenant cloud storage, or public SaaS deployment.
- Full autonomous AI Agent loop inside the app (future BibiGPT-style summaries/mindmaps/Q&A will layer onto the same OpenAI-compatible provider & local file store).
- Login-gated platform scraping requiring user cookies.

### Anti-Goals
- Do NOT introduce echo-loop jitter between video `timeupdate` and transcript `scroll`.
- Do NOT ship prototype switcher controls, mock data, or simulated Canvas slides in the formal app.
- Do NOT depend on external/global `summarize` CLI binaries.

## 3. Architecture & Evaluated Approaches

1. **Chosen: Single-Service Next.js 15 App Router inside pnpm Monorepo (`apps/web` + `packages/shared`) with Deterministic Pipeline + Open Local Directory**
   - One command (`pnpm dev` / `pnpm start`), one port (`3000`), serving both UI and `/api/*` Route Handlers; deterministic extraction via built-in `@steipete/summarize`, open local JSON directory compatible with external tools/agents, and clean extension point for future AI summaries/Q&A.
2. **Rejected: Viewer-only + External Agent**
   - Requires leaving the app to invoke an external agent for every single video.
3. **Rejected: Embedded Autonomous AI Agent**
   - Unnecessary complexity and latency for a deterministic extraction + batch translation workflow.

## 4. Data Layout (`DATA_DIR=./data`)

```text
data/
  config.json                    # Optional persisted LLM config (overrides .env)
  library/
    index.json                   # VideoSummary[] sorted by updatedAt desc
    <videoId>/
      meta.json                  # VideoSummary
      transcript.json            # { segments: TranscriptSegment[] }
      media.<ext>                # Uploaded local video/audio file (if local)
```

## 5. REST API Contract (`apps/web/src/app/api/**`)

- `GET /api/health` -> `{ ok: true }`
- `GET /api/videos` -> `{ videos: VideoSummary[] }`
- `GET /api/videos/:id` -> `{ video: VideoDetail }`
- `PATCH /api/videos/:id/progress` -> `{ lastPositionSec: number }` -> `{ video: VideoSummary }`
- `DELETE /api/videos/:id` -> `{ ok: true }`
- `GET /api/videos/:id/media` -> HTTP 200 / **206 Partial Content** media stream
- `POST /api/videos/import-url` -> `{ url: string }` -> `202 { job: JobSnapshot }`
- `POST /api/videos/import-local` -> `multipart/form-data` (`video`, optional `subtitle`) -> `202 { job: JobSnapshot }`
- `POST /api/videos/:id/translate` -> `200 { alreadyTranslated: true, video }` | `202 { job: JobSnapshot }`
- `GET /api/jobs/:jobId` -> `{ job: JobSnapshot }`
- `POST /api/jobs/:jobId/cancel` -> `{ job: JobSnapshot }`
- `GET /api/config` -> `{ config: LlmConfigPublic }`
- `PUT /api/config` -> `{ preset, baseUrl, apiKey, model }` -> `{ config: LlmConfigPublic }`
- `DELETE /api/config` -> `{ config: LlmConfigPublic }`
- `POST /api/config/test` -> optional `{ preset, baseUrl, apiKey, model }` -> `{ ok: boolean, message: string }`

## 6. Visual & Design Reference

Formal UI adheres strictly to `/Users/leon.w/Documents/SummerizeIt/DESIGN.md` and references `/Users/leon.w/Documents/SummerizeIt/design-reference/web/`.
