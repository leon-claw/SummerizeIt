import {
  formatTime,
  parseTimestampToSeconds,
  type AiChapterSummary,
  type AiSummaryHighlight,
  type ChapterSource,
  type TranscriptSegment,
  type VideoAiSummary,
  type VideoChapter,
} from '@summarizeit/shared';
import type { ResolvedLlmConfig } from '../storage';

const SINGLE_PASS_CHAR_LIMIT = 28_000;
const MAP_WINDOW_CHAR_LIMIT = 16_000;

interface RawHighlight {
  segmentIndex?: number;
  startSec?: number;
  timestamp?: string;
  title?: string;
  detail?: string;
}

interface RawChapterDigest {
  segmentIndex?: number;
  startSec?: number;
  timestamp?: string;
  title?: string;
  summary?: string;
}

interface RawSummaryPayload {
  tldr?: string;
  overview?: string;
  keywords?: unknown[];
  highlights?: RawHighlight[];
  takeaways?: unknown[];
  chapters?: RawChapterDigest[];
  chapterDigests?: RawChapterDigest[];
}

interface RawMapWindowPayload {
  sections?: RawChapterDigest[];
  keyPoints?: RawHighlight[];
}

export interface GenerateSummaryAndChaptersResult {
  aiSummary: VideoAiSummary;
  chapters: VideoChapter[];
  chaptersSource: ChapterSource;
}

function normalizeBaseUrl(rawUrl: string): string {
  return rawUrl.trim().replace(/\/+$/, '');
}

function buildAuthHeaders(apiKey: string): Record<string, string> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (apiKey.trim()) {
    headers.Authorization = `Bearer ${apiKey.trim()}`;
  }
  return headers;
}

function formatFetchError(err: unknown, endpoint: string): string {
  if (!(err instanceof Error)) {
    return `${endpoint} 请求失败：${String(err)}`;
  }
  const cause = (err as Error & { cause?: unknown }).cause;
  if (cause && typeof cause === 'object') {
    const c = cause as { code?: string; message?: string };
    const detail = [c.code, c.message].filter(Boolean).join(' ');
    if (detail) {
      return `${endpoint} 请求失败：${err.message} (${detail})`;
    }
  }
  return `${endpoint} 请求失败：${err.message}`;
}

function combineSignals(signal: AbortSignal | undefined, timeoutMs: number): AbortSignal {
  const timeoutSignal = AbortSignal.timeout(timeoutMs);
  if (!signal) return timeoutSignal;
  if (typeof AbortSignal.any === 'function') {
    return AbortSignal.any([signal, timeoutSignal]);
  }
  return signal;
}

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new Error('AI 精读生成已取消'));
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(new Error('AI 精读生成已取消'));
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

export function extractJsonObjectFromLlm<T>(rawText: string): T {
  const withoutThink = rawText.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
  const fenced = withoutThink.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : withoutThink;
  const start = candidate.indexOf('{');
  const end = candidate.lastIndexOf('}');
  if (start === -1 || end <= start) {
    throw new Error(`模型未返回有效 JSON 精读格式：${candidate.slice(0, 220)}`);
  }
  const slice = candidate.slice(start, end + 1);
  try {
    return JSON.parse(slice) as T;
  } catch (err) {
    // Attempt gentle cleanup for trailing commas before } or ]
    const cleaned = slice.replace(/,\s*([}\]])/g, '$1');
    try {
      return JSON.parse(cleaned) as T;
    } catch {
      const msg = err instanceof Error ? err.message : String(err);
      throw new Error(`模型返回的精读 JSON 解析失败：${msg}`);
    }
  }
}

export function formatSegmentsForPrompt(
  segments: TranscriptSegment[],
  indexOffset = 0,
): string {
  return segments
    .map((seg, localIdx) => {
      const idx = indexOffset + localIdx;
      const cleanText = seg.text.replace(/\s+/g, ' ').trim();
      return `[#${idx} ${formatTime(seg.startSec)}] ${cleanText}`;
    })
    .join('\n');
}

export function splitTranscriptWindows(
  segments: TranscriptSegment[],
  maxChars = MAP_WINDOW_CHAR_LIMIT,
): Array<{ startIndex: number; segments: TranscriptSegment[]; text: string }> {
  const windows: Array<{
    startIndex: number;
    segments: TranscriptSegment[];
    text: string;
  }> = [];

  let currentStart = 0;
  let currentSegs: TranscriptSegment[] = [];
  let currentLines: string[] = [];
  let currentChars = 0;

  for (let i = 0; i < segments.length; i += 1) {
    const seg = segments[i];
    const line = `[#${i} ${formatTime(seg.startSec)}] ${seg.text.replace(/\s+/g, ' ').trim()}`;
    if (currentSegs.length > 0 && currentChars + line.length + 1 > maxChars) {
      windows.push({
        startIndex: currentStart,
        segments: currentSegs,
        text: currentLines.join('\n'),
      });
      currentStart = i;
      currentSegs = [];
      currentLines = [];
      currentChars = 0;
    }
    currentSegs.push(seg);
    currentLines.push(line);
    currentChars += line.length + 1;
  }

  if (currentSegs.length > 0) {
    windows.push({
      startIndex: currentStart,
      segments: currentSegs,
      text: currentLines.join('\n'),
    });
  }

  return windows;
}

export function resolveGroundedStartSec(
  item: { segmentIndex?: number; startSec?: number; timestamp?: string },
  segments: TranscriptSegment[],
  durationSec: number,
): number {
  if (segments.length === 0) return 0;

  const maxSec = Math.max(
    durationSec,
    Math.ceil(segments[segments.length - 1]?.endSec ?? 0),
  );

  if (
    typeof item.segmentIndex === 'number' &&
    Number.isInteger(item.segmentIndex) &&
    item.segmentIndex >= 0 &&
    item.segmentIndex < segments.length
  ) {
    return Math.max(0, Math.round(segments[item.segmentIndex].startSec));
  }

  let rawSec: number | null = null;
  if (typeof item.startSec === 'number' && Number.isFinite(item.startSec)) {
    rawSec = item.startSec;
  } else if (typeof item.timestamp === 'string' && item.timestamp.trim()) {
    rawSec = parseTimestampToSeconds(item.timestamp.trim());
  }

  if (rawSec === null) {
    return Math.max(0, Math.round(segments[0].startSec));
  }

  const clamped = Math.max(0, Math.min(maxSec, rawSec));

  // Snap to the nearest real transcript segment within 18 seconds so jumping always lands on a real paragraph
  let nearest = segments[0];
  let bestDist = Math.abs(segments[0].startSec - clamped);
  for (let i = 1; i < segments.length; i += 1) {
    const dist = Math.abs(segments[i].startSec - clamped);
    if (dist < bestDist) {
      bestDist = dist;
      nearest = segments[i];
    }
  }
  if (bestDist <= 18) {
    return Math.max(0, Math.round(nearest.startSec));
  }
  return Math.round(clamped);
}

function cleanString(value: unknown): string {
  return typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '';
}

function recommendedChapterRange(durationSec: number): { min: number; max: number } {
  if (durationSec < 180) return { min: 2, max: 4 };
  if (durationSec < 600) return { min: 3, max: 6 };
  if (durationSec < 1800) return { min: 4, max: 8 };
  return { min: 6, max: 11 };
}

export function normalizeAiSummaryResult(options: {
  payload: RawSummaryPayload;
  segments: TranscriptSegment[];
  durationSec: number;
  nativeChapters?: VideoChapter[];
  shouldGenerateChapters: boolean;
  model: string;
  generatedAt?: string;
}): GenerateSummaryAndChaptersResult {
  const {
    payload,
    segments,
    durationSec,
    nativeChapters,
    shouldGenerateChapters,
    model,
    generatedAt = new Date().toISOString(),
  } = options;

  const effectiveDuration = Math.max(
    Math.round(durationSec),
    Math.ceil(segments[segments.length - 1]?.endSec ?? 0),
  );

  // 1. Keywords & Takeaways
  const keywords = Array.isArray(payload.keywords)
    ? Array.from(
        new Set(
          payload.keywords
            .map((k) => cleanString(k))
            .filter((k) => k.length >= 1 && k.length <= 28),
        ),
      ).slice(0, 6)
    : [];

  const takeaways = Array.isArray(payload.takeaways)
    ? payload.takeaways
        .map((t) => cleanString(t))
        .filter((t) => t.length > 0)
        .slice(0, 6)
    : [];

  // 2. Timestamp-grounded Highlights
  const rawHighlights = Array.isArray(payload.highlights) ? payload.highlights : [];
  const highlights: AiSummaryHighlight[] = [];
  const seenHighlightKeys = new Set<string>();

  for (const h of rawHighlights) {
    const title = cleanString(h?.title);
    const detail = cleanString(h?.detail);
    if (!title && !detail) continue;
    const startSec = resolveGroundedStartSec(h ?? {}, segments, effectiveDuration);
    const dedupeKey = `${startSec}::${title.toLowerCase()}`;
    if (seenHighlightKeys.has(dedupeKey)) continue;
    seenHighlightKeys.add(dedupeKey);
    highlights.push({
      startSec,
      title: title || `核心要点 ${highlights.length + 1}`,
      detail: detail || title,
    });
  }
  highlights.sort((a, b) => a.startSec - b.startSec);
  const finalHighlights = highlights.slice(0, 8);

  // 3. Chapters & Chapter Digests
  const rawChapterList = Array.isArray(payload.chapters)
    ? payload.chapters
    : Array.isArray(payload.chapterDigests)
      ? payload.chapterDigests
      : [];

  const hasNative = Array.isArray(nativeChapters) && nativeChapters.length > 0;
  const chaptersSource: ChapterSource =
    !shouldGenerateChapters && hasNative ? 'native' : 'ai';

  let finalChapters: VideoChapter[] = [];
  let finalChapterDigests: AiChapterSummary[] = [];

  if (chaptersSource === 'native' && nativeChapters) {
    const sortedNative = [...nativeChapters].sort((a, b) => a.startSec - b.startSec);
    const parsedDigests = rawChapterList.map((ch) => ({
      startSec: resolveGroundedStartSec(ch ?? {}, segments, effectiveDuration),
      title: cleanString(ch?.title),
      summary: cleanString(ch?.summary),
    }));

    finalChapters = sortedNative.map((ch, idx) => ({
      startSec: Math.max(0, Math.round(ch.startSec)),
      endSec:
        ch.endSec > ch.startSec
          ? Math.round(ch.endSec)
          : idx < sortedNative.length - 1
            ? Math.round(sortedNative[idx + 1].startSec)
            : effectiveDuration,
      title: ch.title.trim(),
    }));

    finalChapterDigests = finalChapters.map((ch, idx) => {
      // Match by exact position first if counts match, otherwise closest startSec
      let matched =
        parsedDigests.length === finalChapters.length
          ? parsedDigests[idx]
          : undefined;
      if (!matched || Math.abs(matched.startSec - ch.startSec) > 45) {
        let bestDist = Infinity;
        for (const cand of parsedDigests) {
          const dist = Math.abs(cand.startSec - ch.startSec);
          if (dist < bestDist && dist <= 45) {
            bestDist = dist;
            matched = cand;
          }
        }
      }
      return {
        startSec: ch.startSec,
        endSec: ch.endSec,
        title: ch.title,
        summary: matched?.summary || '',
      };
    });
  } else {
    // AI-generated chapters
    const minGapSec = effectiveDuration >= 180 ? 15 : 5;
    const candidates: Array<{ startSec: number; title: string; summary: string }> = [];

    for (const ch of rawChapterList) {
      const title = cleanString(ch?.title);
      if (!title) continue;
      const startSec = resolveGroundedStartSec(ch ?? {}, segments, effectiveDuration);
      candidates.push({
        startSec,
        title,
        summary: cleanString(ch?.summary),
      });
    }

    candidates.sort((a, b) => a.startSec - b.startSec);

    const deduped: Array<{ startSec: number; title: string; summary: string }> = [];
    for (const cand of candidates) {
      const prev = deduped[deduped.length - 1];
      if (!prev) {
        deduped.push({ ...cand });
        continue;
      }
      if (cand.startSec - prev.startSec < minGapSec) {
        if (!prev.summary && cand.summary) {
          prev.summary = cand.summary;
        }
        continue;
      }
      deduped.push({ ...cand });
    }

    // Fallback if model returned empty chapters
    if (deduped.length === 0 && finalHighlights.length > 0) {
      for (const h of finalHighlights.slice(0, 6)) {
        const prev = deduped[deduped.length - 1];
        if (!prev || h.startSec - prev.startSec >= minGapSec) {
          deduped.push({
            startSec: h.startSec,
            title: h.title,
            summary: h.detail,
          });
        }
      }
    }

    if (deduped.length === 0 && segments.length > 0) {
      deduped.push({
        startSec: 0,
        title: '核心内容',
        summary: cleanString(payload.tldr) || cleanString(payload.overview),
      });
    }

    const capped = deduped.slice(0, 12);
    if (capped.length > 0) {
      // Anchor first chapter to 0 so the entire timeline from 00:00 belongs to a chapter
      capped[0].startSec = 0;
    }

    finalChapterDigests = capped.map((ch, idx) => {
      const endSec =
        idx < capped.length - 1
          ? Math.max(ch.startSec + 1, capped[idx + 1].startSec)
          : Math.max(ch.startSec + 1, effectiveDuration);
      return {
        startSec: ch.startSec,
        endSec,
        title: ch.title,
        summary: ch.summary,
      };
    });

    finalChapters = finalChapterDigests.map(({ startSec, endSec, title }) => ({
      startSec,
      endSec,
      title,
    }));
  }

  const tldr =
    cleanString(payload.tldr) ||
    finalHighlights[0]?.detail ||
    cleanString(payload.overview).slice(0, 120) ||
    '已完成该视频的 AI 精读整理。';

  const overview =
    cleanString(payload.overview) ||
    tldr;

  const aiSummary: VideoAiSummary = {
    tldr,
    overview,
    highlights: finalHighlights,
    takeaways,
    ...(keywords.length > 0 ? { keywords } : {}),
    chapterDigests: finalChapterDigests,
    chaptersSource,
    model,
    generatedAt,
  };

  return {
    aiSummary,
    chapters: finalChapters,
    chaptersSource,
  };
}

async function requestLlmJson<T>(options: {
  systemPrompt: string;
  userPrompt: string;
  config: ResolvedLlmConfig;
  signal?: AbortSignal;
  fetchImpl: typeof fetch;
  retryDelayBaseMs: number;
  maxTokens?: number;
}): Promise<T> {
  const {
    systemPrompt,
    userPrompt,
    config,
    signal,
    fetchImpl,
    retryDelayBaseMs,
    maxTokens = 3200,
  } = options;

  const baseUrl = normalizeBaseUrl(config.baseUrl);
  const headers = buildAuthHeaders(config.apiKey);
  const maxAttempts = 3;
  let lastError: Error | null = null;

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    if (signal?.aborted) {
      throw new Error('AI 精读生成已取消');
    }

    let res: Response;
    try {
      res = await fetchImpl(`${baseUrl}/chat/completions`, {
        method: 'POST',
        headers,
        signal: combineSignals(signal, 120_000),
        body: JSON.stringify({
          model: config.model,
          temperature: 0.25,
          max_tokens: maxTokens,
          messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: userPrompt },
          ],
        }),
      });
    } catch (err) {
      if (signal?.aborted) {
        throw new Error('AI 精读生成已取消');
      }
      lastError = new Error(formatFetchError(err, `POST ${baseUrl}/chat/completions`));
      if (attempt < maxAttempts) {
        await sleep(retryDelayBaseMs * attempt, signal);
        continue;
      }
      throw lastError;
    }

    if (
      res.status === 429 ||
      res.status === 502 ||
      res.status === 503 ||
      res.status === 504
    ) {
      const errBody = await res.text().catch(() => '');
      lastError = new Error(
        `大模型接口暂不可用 (HTTP ${res.status} · POST ${baseUrl}/chat/completions)${errBody ? `\n${errBody.slice(0, 400)}` : ''}`,
      );
      if (attempt < maxAttempts) {
        await sleep(retryDelayBaseMs * attempt, signal);
        continue;
      }
      throw lastError;
    }

    if (!res.ok) {
      const errBody = await res.text().catch(() => '');
      throw new Error(
        `AI 精读请求失败 (HTTP ${res.status} · POST ${baseUrl}/chat/completions)${errBody ? `\n${errBody.slice(0, 400)}` : ''}`,
      );
    }

    const json = (await res.json()) as {
      choices?: Array<{
        message?: { content?: string | null };
      }>;
    };
    const content = json.choices?.[0]?.message?.content ?? '';
    if (!content.trim()) {
      lastError = new Error(
        '模型返回空内容（可能因推理 token 耗尽，请更换非思考模型或调大上限）',
      );
      if (attempt < maxAttempts) {
        await sleep(retryDelayBaseMs * attempt, signal);
        continue;
      }
      throw lastError;
    }

    try {
      return extractJsonObjectFromLlm<T>(content);
    } catch (parseErr) {
      lastError = parseErr instanceof Error ? parseErr : new Error(String(parseErr));
      if (attempt < maxAttempts) {
        await sleep(retryDelayBaseMs, signal);
        continue;
      }
      throw lastError;
    }
  }

  throw lastError ?? new Error('AI 精读生成失败');
}

function buildNativeChaptersContext(nativeChapters: VideoChapter[]): string {
  return nativeChapters
    .map((ch, idx) => `${idx + 1}. [${formatTime(ch.startSec)}] ${ch.title}`)
    .join('\n');
}

export async function generateVideoSummaryAndChapters(options: {
  title: string;
  channel?: string;
  durationSec: number;
  segments: TranscriptSegment[];
  nativeChapters?: VideoChapter[];
  regenerateChapters?: boolean;
  config: ResolvedLlmConfig;
  signal?: AbortSignal;
  fetchImpl?: typeof fetch;
  retryDelayBaseMs?: number;
  onProgress?: (stageIndex: number, stageLabel: string, progress: number) => void;
}): Promise<GenerateSummaryAndChaptersResult> {
  const {
    title,
    channel,
    durationSec,
    segments,
    nativeChapters,
    regenerateChapters = false,
    config,
    signal,
    fetchImpl = fetch,
    retryDelayBaseMs = 2000,
    onProgress,
  } = options;

  if (segments.length === 0) {
    throw new Error('当前视频没有可供分析的逐字稿内容');
  }

  const hasNativeChapters = Boolean(nativeChapters && nativeChapters.length > 0);
  const shouldGenerateChapters = regenerateChapters || !hasNativeChapters;
  const { min: minChapters, max: maxChapters } = recommendedChapterRange(durationSec);

  const systemPrompt = [
    '你是一位严谨克制的中文学术与技术精读编辑（风格参考高质量纸质精读讲义）。',
    '任务：阅读带编号与时间戳（格式 [#编号 mm:ss]）的视频逐字稿，输出结构化的中文精读总结与章节脉络。',
    '硬性要求：',
    '1. 全文使用自然、凝练、信息密度高的简体中文；保留关键英文专有名词（如 Transformer、JEPA、Attention、API 等）。',
    '2. 拒绝空泛套话（不要写“本视频深入浅出地讲解了…”之类水话），直接提炼核心论点、因果机制、案例证据与结论。',
    '3. 每个要点与章节必须严格锚定到输入逐字稿中真实存在的 segmentIndex（整数编号，对应 [#编号]），严禁编造不存在的时间戳。',
    '4. 仅输出合法 JSON，不要附加任何解释文字。',
  ].join('\n');

  const fullFormatted = formatSegmentsForPrompt(segments);

  let payload: RawSummaryPayload;

  if (fullFormatted.length <= SINGLE_PASS_CHAR_LIMIT) {
    onProgress?.(
      1,
      shouldGenerateChapters
        ? '正在提炼精读要点与划分章节…'
        : '正在提炼精读要点与章节摘要…',
      35,
    );

    const chapterInstruction = shouldGenerateChapters
      ? `请按话题转折将整条视频自动划分为 ${minChapters} 到 ${maxChapters} 个清晰的中文章节（首章 segmentIndex 为 0），每个章节包含简短有力的中文标题（6-20字）和 1-2 句实质摘要。`
      : `该视频已提供原生章节列表如下，请严格保留每个原生章节的 startSec 与顺序，为每个章节撰写 1-2 句精准的中文实质摘要：\n${buildNativeChaptersContext(nativeChapters!)}`;

    const userPrompt = [
      `视频标题：${title}`,
      channel ? `作者/频道：${channel}` : '',
      durationSec > 0 ? `总时长：${formatTime(durationSec)}` : '',
      chapterInstruction,
      '请严格返回如下 JSON 结构：',
      `{
  "tldr": "一句话导读（30-75字，直接点明核心主旨或颠覆性观点）",
  "overview": "2-4 句精读概要，交代背景、主线逻辑与最终结论",
  "keywords": ["关键词1", "关键词2", "关键词3"],
  "highlights": [
    {
      "segmentIndex": 0,
      "title": "6-18字要点小标题",
      "detail": "1-2句具体论据、原理或案例拆解"
    }
  ],
  "chapters": [
    {
      "segmentIndex": 0,
      "startSec": 0,
      "title": "章节标题",
      "summary": "1-2句本章核心内容提炼"
    }
  ],
  "takeaways": [
    "可带走的结论或实践启发 1",
    "可带走的结论或实践启发 2"
  ]
}`,
      '要求：highlights 提供 4-7 条覆盖全片关键转折的要点（按时间顺序）；takeaways 提供 2-4 条凝练结论；keywords 提供 3-5 个核心概念词。',
      '以下是带编号的完整逐字稿：',
      fullFormatted,
    ]
      .filter(Boolean)
      .join('\n\n');

    payload = await requestLlmJson<RawSummaryPayload>({
      systemPrompt,
      userPrompt,
      config,
      signal,
      fetchImpl,
      retryDelayBaseMs,
    });
  } else {
    // Map-Reduce pipeline for long 1h-3h videos
    const windows = splitTranscriptWindows(segments, MAP_WINDOW_CHAR_LIMIT);
    const mappedSections: RawChapterDigest[] = [];
    const mappedPoints: RawHighlight[] = [];

    for (let i = 0; i < windows.length; i += 1) {
      if (signal?.aborted) {
        throw new Error('AI 精读生成已取消');
      }
      const win = windows[i];
      const pct = 15 + Math.round(((i + 0.5) / windows.length) * 55);
      onProgress?.(1, `分段分析长视频 (${i + 1}/${windows.length})…`, pct);

      const mapPrompt = [
        `视频标题：${title}（第 ${i + 1} / ${windows.length} 段）`,
        '请从下方逐字稿片段中提炼本段内的话题小节（2-4 个）与关键要点（2-4 条），严格锚定真实 segmentIndex（对应 [#编号]）。',
        '返回 JSON：{"sections":[{"segmentIndex":0,"title":"...","summary":"..."}],"keyPoints":[{"segmentIndex":0,"title":"...","detail":"..."}]}',
        win.text,
      ].join('\n\n');

      const mapResult = await requestLlmJson<RawMapWindowPayload>({
        systemPrompt,
        userPrompt: mapPrompt,
        config,
        signal,
        fetchImpl,
        retryDelayBaseMs,
        maxTokens: 2000,
      });

      if (Array.isArray(mapResult.sections)) {
        mappedSections.push(...mapResult.sections);
      }
      if (Array.isArray(mapResult.keyPoints)) {
        mappedPoints.push(...mapResult.keyPoints);
      }
    }

    onProgress?.(2, '正在汇总全局精读与章节目录…', 78);

    const compactMapDigest = JSON.stringify({
      sections: mappedSections.map((s) => ({
        segmentIndex: s.segmentIndex,
        time:
          typeof s.segmentIndex === 'number' && segments[s.segmentIndex]
            ? formatTime(segments[s.segmentIndex].startSec)
            : undefined,
        title: s.title,
        summary: s.summary,
      })),
      keyPoints: mappedPoints.map((p) => ({
        segmentIndex: p.segmentIndex,
        time:
          typeof p.segmentIndex === 'number' && segments[p.segmentIndex]
            ? formatTime(segments[p.segmentIndex].startSec)
            : undefined,
        title: p.title,
        detail: p.detail,
      })),
    });

    const chapterInstruction = shouldGenerateChapters
      ? `请基于分段提炼结果，合并归纳出 ${minChapters} 到 ${maxChapters} 个全局连贯的中文章节（首章 segmentIndex 为 0），每个章节包含标题与 1-2 句实质摘要。`
      : `该视频已提供原生章节列表如下，请严格保留每个原生章节的 startSec 与顺序，为每个章节撰写 1-2 句中文实质摘要：\n${buildNativeChaptersContext(nativeChapters!)}`;

    const reducePrompt = [
      `视频标题：${title}`,
      channel ? `作者/频道：${channel}` : '',
      durationSec > 0 ? `总时长：${formatTime(durationSec)}` : '',
      chapterInstruction,
      '请基于下方分段提炼数据，生成整条视频统一的中文精读 JSON（字段：tldr, overview, keywords, highlights[5-8条], chapters, takeaways[3-5条]），所有 segmentIndex 必须来自输入中的真实编号：',
      compactMapDigest,
    ]
      .filter(Boolean)
      .join('\n\n');

    payload = await requestLlmJson<RawSummaryPayload>({
      systemPrompt,
      userPrompt: reducePrompt,
      config,
      signal,
      fetchImpl,
      retryDelayBaseMs,
    });
  }

  onProgress?.(2, '校对时间戳并保存精读报告…', 94);

  return normalizeAiSummaryResult({
    payload,
    segments,
    durationSec,
    nativeChapters,
    shouldGenerateChapters,
    model: config.model,
  });
}
