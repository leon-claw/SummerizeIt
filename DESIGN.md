---
name: summarizeit
theme: editorial-paper
version: 0.1.0
---

# SummarizeIt Design System

## 1. Visual Theme & Atmosphere

SummarizeIt follows a restrained **Editorial Paper Reader** aesthetic inspired by printed scholarly handouts and digital long-form readers. Rather than glowing dark-mode dashboards or card-heavy SaaS interfaces, the canvas uses warm matte ivory paper, hairline ink dividers, deep charcoal prose, and low-saturation terracotta ochre highlights. Every visual decision minimizes cognitive friction so the learner can scan, jump, and cross-reference video demonstrations with timestamped transcripts effortlessly.

- **Core Mood**: Quiet, scholarly, matte paper, distraction-free.
- **Restraint Rule**: Avoid unnecessary secondary labels, marketing taglines, decorative cards, or redundant explanatory subtext—let spatial hierarchy and typography communicate structure directly.

## 2. Color Palette & Roles

All color tokens are grounded in `design-reference/web/src/index.css` and `design-reference/web/src/components/*.tsx`.

| Role | Name | Hex / Value | Usage |
| :--- | :--- | :--- | :--- |
| Primary Canvas | Warm Paper | `#FAF8F4` | Global `body` background, TopBar backdrop (`95%` opacity + blur), left/right reader panes |
| Elevated Surface | Clean Sheet | `#FFFFFF` | Focused URL import bar, Model Config dialog, active segmented pill, floating return pill |
| Subtle Surface / Hover | Soft Linen | `#F3EFE7` | Hover states on library rows & transcript segments, secondary icon buttons, segmented control track |
| Active Segment Highlight | Parchment Wash | `#F5EEDB` | Active transcript paragraph matching current video playback time; text selection background |
| Hairline Border | Warm Rule | `#E6E0D5` | `1px` borders on TopBar, pane divider, catalog row separators, import box, modal frame |
| Subtle Divider | Pale Hairline | `#EDE8DF` | Progress track background for loading/translation indicators |
| Primary Ink | Deep Charcoal | `#1F1D1A` | Headings, active transcript body, primary titles, active control icons |
| Secondary Ink | Umber Gray | `#645E55` | Inactive transcript bilingual secondary lines (`15px`), metadata, secondary controls |
| Muted Ink | Stone Gray | `#968E82` | Inactive timestamps, input placeholders, secondary icon accents |
| Primary Accent | Terracotta Ochre | `#A65D37` | Primary CTAs (`开始提取`, `保存`), active transcript left bar (`2px`), active timestamp, progress fill, focus rings |
| Accent Hover | Deep Ochre | `#8E4E2D` | Hover state for primary ochre buttons |
| Accent Tint | Soft Clay | `#F7EBE4` | Selected preset pill background in Model Config dialog |
| Sync / Configured Status | Muted Sage | `#5F7A61` | Live playback-following dot and configured LLM status dot |
| Search Match Highlight | Warm Amber | `#EED8A7` | Inline `<mark>` highlight for transcript search hits |
| Error Ink | Archival Crimson | `#9F3A32` | Inline import error message, failed connection check, delete hover action |
| Error Surface | Pale Rose Wash | `#FBF0EE` | Inline error alert container background (with `#E5C6C2` border) |
| Video Stage Frame | Studio Dark | `#211E1B` | 16:9 video container framing (with `#2F2B26` border) |

## 3. Typography Rules

- **Editorial Serif** (`"Newsreader", "Songti SC", "Noto Serif SC", "STSong", Georgia, serif`):
  - Brand wordmark (`SummarizeIt`): `17px`, weight `600`, tight tracking (`-0.015em`).
  - Library catalog row titles: `17px`, weight `500`, `leading-snug`.
  - Reader left-pane video title: `19px`, weight `500`, `leading-snug`.
  - TopBar reader title: `15px`, weight `500`, single-line truncated.
  - Modal dialog title & empty state message: `18px`, weight `500`.
- **UI & Transcript Sans** (`"Inter", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", system-ui, sans-serif`):
  - Primary transcript prose: `16px`, line-height `1.82`, color `#3A3631` (`#1F1D1A` when active).
  - Bilingual secondary translation line: `15px`, line-height `1.75`, color `#645E55` (`#3D3730` when active).
  - Form inputs & general UI controls: `13px–14px`.
  - Compact buttons, metadata, status pills: `11px–12px`.
- **Tabular Monospace** (`"JetBrains Mono", "SF Mono", ui-monospace, SFMono-Regular, Menlo, monospace`, `font-variant-numeric: tabular-nums`):
  - Transcript timestamps (`12px`), video duration badges (`10px`), playback clock (`12px`), playback rate (`12px`), search hit counter (`11px`), and Model Config inputs (`13px`).

## 4. Layout & Spatial Architecture

- **TopBar**: Sticky `52px` height across `max-w-[1440px]`, bottom `1px` hairline `#E6E0D5`.
- **Library View**: Centered archival column (`max-w-[820px]`, horizontal padding `20px–24px`, top padding `40px`). Top focused import bar followed by a `40px` vertical gap before the hairline-divided catalog list (`divide-y divide-[#E6E0D5]`).
- **Reader Split View (`>= 1024px`)**: `max-w-[1440px]`, fixed viewport height `calc(100vh - 52px)`:
  - **Left Pane (`44%` width)**: Fixed non-scrolling video stage with `16:9` player frame, custom or native player controls, video title, source/segment metadata, and live bi-directional sync indicator; bounded on the right by a `1px` `#E6E0D5` hairline.
  - **Right Pane (`56%` width)**: Independent vertical scroll container (`paper-scroll`, `6px` thumb `#DCD5C7`) with a sticky `44px` search & language-mode bar (`原文 | 双语 | 中文`). Prose is centered at `max-w-[66ch]` with `58vh` bottom padding so the final segments can scroll cleanly into the upper-quarter reading anchor (`22%` from container top).
- **Responsive Narrow View (`< 1024px`)**: Stacks vertically—video stage on top, transcript reading stream below.

## 5. Component Stylings & Interactive States

- **Import Bar**: Single `8px`-radius `#FFFFFF` container (`6px` inner padding) with `#E6E0D5` border, `#A65D37` focus ring (`12%` opacity), drag-over border highlight, local file selector, and primary `#A65D37` submit button.
  - *Loading State*: Anchored panel below input displaying target label, cancel action, and 3 horizontal progress columns (`2px` `#A65D37` fill on `#EDE8DF` track).
  - *Error State*: Anchored `#FBF0EE` alert bar (`#E5C6C2` border, `#9F3A32` ink) with retry and dismiss actions.
- **History Catalog Row**: `132px × 74px` (`16:9`) rounded thumbnail with bottom-right tabular duration badge and `2px` `#A65D37` watched-progress hairline along the bottom edge; serif title + single metadata row (`source · relative time · watched %`); hover reveals `#F3EFE7/75` wash and right-aligned delete icon button.
- **Transcript Segment Row**: `grid-cols-[54px_1fr]` layout (`gap-3.5 sm:gap-5`, `py-3.5 px-4`).
  - *Active*: `#F5EEDB` background + `2px` vertical `#A65D37` left rail + `#A65D37` timestamp.
  - *Scroll-Seeking Preview*: `#F3EFE7` background + `45%` `#A65D37` left rail while user actively scrolls before debounce settles.
  - *Floating Return Pill*: Appears in bottom-right (`rounded-full`, `#FFFFFF/95`, `#E6E0D5` border, soft shadow) when the active playback segment scrolls out of view.
- **Model Config Modal**: Centered `max-w-[460px]` dialog over `#1F1D1A/25` blurred backdrop; preset selector pills (`DeepSeek` / `OpenAI` / `OpenRouter` / `Ollama 本地`), 3 monospace inputs (`Base URL`, `API Key` with visibility toggle, `模型名称`), inline connection test feedback, and clear/cancel/save footer.
- **Language Mode Toggle & Translation Progress**: Compact 3-way segmented control (`原文` | `双语` | `中文`) inside the transcript sticky bar; active batch translation displays a `2px` `#A65D37` progress hairline along the bottom edge of the sticky bar without blocking reading.

## 6. Depth & Elevation

- **Flat Paper Discipline**: Library rows, transcript paragraphs, and layout panels remain completely flat and separated by `1px` hairlines (`#E6E0D5`) and surface contrast (`#FAF8F4` vs `#FFFFFF` vs `#F3EFE7`).
- **Focused Elevation**: Used sparingly only for the `16:9` video frame (`0 6px 24px rgba(31,29,26,0.08)`), floating return pill (`0 4px 14px rgba(31,29,26,0.08)`), active segmented control thumb (`0 1px 2px rgba(31,29,26,0.06)`), and Model Config modal (`0 16px 48px rgba(31,29,26,0.14)`).

## 7. Design Boundaries (Prototype vs. Formal Application)

- `design-reference/web/` includes a top-right `状态` prototype switcher, simulated Keynote canvas slides, and hardcoded mock video records strictly for visual verification.
- Those demonstration controls and mock datasets are excluded from the formal application (`apps/web`), which binds directly to real video players (YouTube IFrame / HTML5 `<video>`) and local backend APIs (`apps/server`).
