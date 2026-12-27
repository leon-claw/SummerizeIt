import { parseTimestampToSeconds } from './time.js';
import type { TranscriptCue, TranscriptSegment, VideoChapter } from './types.js';

const TIMESTAMP_RANGE_RE =
  /^((?:\d{1,2}:)?\d{1,2}:\d{2}(?:[.,]\d{1,3})?)\s*-->\s*((?:\d{1,2}:)?\d{1,2}:\d{2}(?:[.,]\d{1,3})?)/;

const TIMED_LINE_RE = /^\[?((?:\d{1,2}:)?\d{1,2}:\d{2}(?:\.\d{1,3})?)\]?\s+(.+)$/;

const SENTENCE_END_RE = /[.!?。！？]["”’')\]]*$/;

function decodeHtmlEntities(text: string): string {
  return text
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'");
}

function stripSubtitleMarkup(text: string): string {
  return decodeHtmlEntities(text.replace(/<[^>]+>/g, ''))
    .replace(/\s+/g, ' ')
    .trim();
}

function joinSegmentTexts(parts: string[]): string {
  let out = '';
  for (const raw of parts) {
    const part = raw.trim();
    if (!part) continue;
    if (!out) {
      out = part;
      continue;
    }
    const prevLast = out[out.length - 1];
    const nextFirst = part[0];
    const bothCjk =
      /[\u4e00-\u9fff，。！？；：、]/.test(prevLast) &&
      /[\u4e00-\u9fff]/.test(nextFirst);
    out += bothCjk ? part : ` ${part}`;
  }
  return out.replace(/\s+/g, ' ').trim();
}

function findChapterIndexForTime(
  sortedChapters: VideoChapter[],
  timeSec: number,
): number {
  if (sortedChapters.length === 0) return -1;
  for (let i = sortedChapters.length - 1; i >= 0; i -= 1) {
    if (timeSec >= sortedChapters[i].startSec - 0.5) {
      return i;
    }
  }
  return 0;
}

/**
 * Merges fragmented subtitle cues (such as 2-3 second YouTube auto-captions)
 * into complete, book-like reading paragraphs while preserving exact start/end
 * timestamps, chapter boundaries, pause boundaries, and fine-grained cues.
 */
export function mergeSegmentsIntoParagraphs(
  rawSegments: TranscriptSegment[],
  chapters?: VideoChapter[],
): TranscriptSegment[] {
  const cleaned = rawSegments
    .map((seg) => ({
      ...seg,
      text: stripSubtitleMarkup(seg.text),
    }))
    .filter((seg) => seg.text.length > 0);

  if (cleaned.length <= 1) {
    return cleaned.map((seg, idx) => ({
      ...seg,
      id: `seg-${idx + 1}`,
    }));
  }

  // If segments are already paragraph-sized, preserve their boundaries cleanly.
  const avgChars =
    cleaned.reduce((sum, s) => sum + s.text.length, 0) / cleaned.length;
  if (avgChars >= 110) {
    return cleaned.map((seg, idx) => ({
      ...seg,
      id: `seg-${idx + 1}`,
    }));
  }

  const sortedChapters = [...(chapters ?? [])].sort(
    (a, b) => a.startSec - b.startSec,
  );

  const paragraphs: TranscriptSegment[] = [];
  let bucket: TranscriptSegment[] = [];
  let bucketChapterIdx = -1;

  const flushBucket = () => {
    if (bucket.length === 0) return;
    const first = bucket[0];
    const last = bucket[bucket.length - 1];
    const mergedText = joinSegmentTexts(bucket.map((item) => item.text));
    if (!mergedText) {
      bucket = [];
      return;
    }

    const cues: TranscriptCue[] = bucket.map((item) => ({
      startSec: item.startSec,
      endSec: item.endSec,
      text: item.text,
    }));

    const translatedParts = bucket
      .map((item) => item.translatedText?.trim())
      .filter((t): t is string => Boolean(t));
    const allTranslated = translatedParts.length === bucket.length;

    paragraphs.push({
      id: `seg-${paragraphs.length + 1}`,
      startSec: Number(first.startSec.toFixed(2)),
      endSec: Number(Math.max(first.startSec + 1, last.endSec).toFixed(2)),
      text: mergedText,
      ...(allTranslated
        ? { translatedText: joinSegmentTexts(translatedParts) }
        : {}),
      cues,
    });
    bucket = [];
  };

  for (const seg of cleaned) {
    const segChapterIdx = findChapterIndexForTime(sortedChapters, seg.startSec);

    if (bucket.length > 0) {
      const prev = bucket[bucket.length - 1];
      const currentText = joinSegmentTexts(bucket.map((b) => b.text));
      const pauseGap = seg.startSec - prev.endSec;

      // 1. Always start a fresh paragraph at a chapter boundary
      const crossedChapter =
        sortedChapters.length > 0 &&
        bucketChapterIdx !== -1 &&
        segChapterIdx !== bucketChapterIdx;

      // 2. Break on clear speaker silence / pause (>= 1.8s) if we have a decent chunk
      const majorPause = pauseGap >= 1.8 && currentText.length >= 40;

      if (crossedChapter || majorPause) {
        flushBucket();
      }
    }

    if (bucket.length === 0) {
      bucketChapterIdx = segChapterIdx;
    }
    bucket.push(seg);

    const mergedNow = joinSegmentTexts(bucket.map((b) => b.text));
    const spanSec =
      bucket[bucket.length - 1].endSec - bucket[0].startSec;

    const endsSentence = SENTENCE_END_RE.test(seg.text);
    const isStandaloneTag = /^\[[^\]]+\]$/.test(seg.text);

    // 3. Natural paragraph flush at sentence boundary once comfortable measure is reached
    if (endsSentence && (mergedNow.length >= 120 || spanSec >= 12)) {
      flushBucket();
      continue;
    }

    // 4. Hard ceiling to avoid giant walls of text on unpunctuated captions
    if (
      mergedNow.length >= 280 ||
      spanSec >= 28 ||
      (isStandaloneTag && mergedNow.length >= 80)
    ) {
      flushBucket();
    }
  }

  flushBucket();
  return paragraphs;
}

export function parseWebVttOrSrt(raw: string): TranscriptSegment[] {
  const lines = raw.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
  const segments: TranscriptSegment[] = [];
  let prevRawLines: string[] = [];

  let i = 0;
  while (i < lines.length) {
    const line = lines[i].trim();
    const match = TIMESTAMP_RANGE_RE.exec(line);
    if (!match) {
      i += 1;
      continue;
    }

    const startSec = parseTimestampToSeconds(match[1]);
    const endSec = parseTimestampToSeconds(match[2]);
    i += 1;

    const rawCueLines: string[] = [];
    while (i < lines.length && lines[i].trim() !== '') {
      const cleanedLine = stripSubtitleMarkup(lines[i]);
      if (cleanedLine) {
        rawCueLines.push(cleanedLine);
      }
      i += 1;
    }

    if (rawCueLines.length === 0 || startSec === null) {
      continue;
    }

    const safeEnd =
      endSec !== null && endSec > startSec ? endSec : startSec + 4;
    const cueDuration = safeEnd - startSec;

    // Deduplicate YouTube rolling auto-caption overlap (where cue N+1 repeats cue N's bottom line on top)
    let novelLines = rawCueLines;
    if (prevRawLines.length > 0) {
      const prevSet = new Set(prevRawLines);
      const filtered = rawCueLines.filter((l) => !prevSet.has(l));
      if (filtered.length === 0) {
        // Pure rollover snapshot cue (e.g. YouTube 10ms transition cue): extend previous cue's endSec only
        const prev = segments[segments.length - 1];
        if (prev && Math.abs(prev.endSec - startSec) < 1.5) {
          prev.endSec = Math.max(prev.endSec, Number(safeEnd.toFixed(2)));
        }
        prevRawLines = rawCueLines;
        continue;
      }
      novelLines = filtered;
    }

    prevRawLines = rawCueLines;
    const cleanedText = joinSegmentTexts(novelLines);
    if (!cleanedText) continue;

    // Ignore ultra-short (<40ms) transition artifacts unless it's genuinely new non-empty text
    const prev = segments[segments.length - 1];
    if (prev && Math.abs(prev.endSec - startSec) < 1.5) {
      if (prev.text === cleanedText) {
        prev.endSec = Math.max(prev.endSec, Number(safeEnd.toFixed(2)));
        continue;
      }
      if (cleanedText.startsWith(prev.text) && cleanedText.length > prev.text.length) {
        const suffix = cleanedText.slice(prev.text.length).trim();
        if (suffix) {
          prev.text = joinSegmentTexts([prev.text, suffix]);
          prev.endSec = Math.max(prev.endSec, Number(safeEnd.toFixed(2)));
          continue;
        }
      }
      if (cueDuration <= 0.05 && prev.text.includes(cleanedText)) {
        prev.endSec = Math.max(prev.endSec, Number(safeEnd.toFixed(2)));
        continue;
      }
    }

    segments.push({
      id: `seg-${segments.length + 1}`,
      startSec: Number(startSec.toFixed(2)),
      endSec: Number(safeEnd.toFixed(2)),
      text: cleanedText,
    });
  }

  return segments;
}

export function parseTimedTranscriptText(raw: string): TranscriptSegment[] {
  const lines = raw
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

  const parsed: { startSec: number; text: string }[] = [];
  for (const line of lines) {
    const m = TIMED_LINE_RE.exec(line);
    if (!m) continue;
    const startSec = parseTimestampToSeconds(m[1]);
    const text = stripSubtitleMarkup(m[2]);
    if (startSec !== null && text) {
      parsed.push({ startSec, text });
    }
  }

  return parsed.map((item, idx) => {
    const nextStart = parsed[idx + 1]?.startSec;
    const endSec =
      nextStart !== undefined && nextStart > item.startSec
        ? nextStart
        : item.startSec + 6;
    return {
      id: `seg-${idx + 1}`,
      startSec: Number(item.startSec.toFixed(2)),
      endSec: Number(endSec.toFixed(2)),
      text: item.text,
    };
  });
}

export function estimateSegmentsFromPlainText(
  rawText: string,
  durationSec: number,
): TranscriptSegment[] {
  const cleaned = rawText
    .replace(/\r\n/g, '\n')
    .replace(/\n+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!cleaned) return [];

  const sentences = cleaned
    .split(/(?<=[。！？.!?])\s*/)
    .map((s) => s.trim())
    .filter(Boolean);

  const chunks: string[] = [];
  let buffer = '';
  for (const sentence of sentences) {
    if (!buffer) {
      buffer = sentence;
    } else if ((buffer + ' ' + sentence).length <= 180) {
      buffer = `${buffer} ${sentence}`;
    } else {
      chunks.push(buffer);
      buffer = sentence;
    }
  }
  if (buffer) {
    chunks.push(buffer);
  }

  if (chunks.length === 1 && chunks[0].length > 260) {
    const single = chunks[0];
    chunks.length = 0;
    for (let pos = 0; pos < single.length; pos += 160) {
      chunks.push(single.slice(pos, pos + 160).trim());
    }
  }

  const totalChars = chunks.reduce((acc, c) => acc + Math.max(1, c.length), 0);
  const effectiveDuration =
    durationSec > 0 ? durationSec : Math.max(chunks.length * 8, 30);

  let cursorSec = 0;
  return chunks.map((text, idx) => {
    const share = (Math.max(1, text.length) / totalChars) * effectiveDuration;
    const startSec = Number(cursorSec.toFixed(2));
    cursorSec += share;
    const endSec =
      idx === chunks.length - 1
        ? Number(effectiveDuration.toFixed(2))
        : Number(cursorSec.toFixed(2));
    return {
      id: `seg-${idx + 1}`,
      startSec,
      endSec: Math.max(startSec + 1, endSec),
      text,
    };
  });
}

export function detectPrimaryLanguage(
  segments: TranscriptSegment[],
): 'zh' | 'en' | 'other' {
  const sample = segments
    .slice(0, 30)
    .map((s) => s.text)
    .join(' ');
  if (!sample.trim()) return 'other';

  const cjkMatches = sample.match(/[\u4e00-\u9fff]/g)?.length ?? 0;
  const latinMatches = sample.match(/[A-Za-z]/g)?.length ?? 0;
  const total = cjkMatches + latinMatches;
  if (total === 0) return 'other';

  if (cjkMatches / total >= 0.2) return 'zh';
  if (latinMatches / total >= 0.5) return 'en';
  return 'other';
}

export function extractYouTubeVideoId(rawUrl: string): string | null {
  try {
    const parsed = new URL(rawUrl);
    const host = parsed.hostname.toLowerCase();

    if (host === 'youtu.be' || host === 'www.youtu.be') {
      const id = parsed.pathname.split('/').filter(Boolean)[0];
      return id && /^[A-Za-z0-9_-]{6,20}$/.test(id) ? id : null;
    }

    if (host.includes('youtube.com') || host.includes('youtube-nocookie.com')) {
      const vParam = parsed.searchParams.get('v');
      if (vParam && /^[A-Za-z0-9_-]{6,20}$/.test(vParam)) {
        return vParam;
      }

      const parts = parsed.pathname.split('/').filter(Boolean);
      if (
        parts.length >= 2 &&
        (parts[0] === 'shorts' || parts[0] === 'embed' || parts[0] === 'live')
      ) {
        return /^[A-Za-z0-9_-]{6,20}$/.test(parts[1]) ? parts[1] : null;
      }
    }
    return null;
  } catch {
    return null;
  }
}

export interface ParsedBilibiliUrl {
  isBilibiliVideo: boolean;
  bvid: string | null;
  page: number;
}

export function parseBilibiliUrl(rawUrl: string): ParsedBilibiliUrl {
  try {
    const parsed = new URL(rawUrl.trim());
    const host = parsed.hostname.toLowerCase();
    const rawPage = Number(parsed.searchParams.get('p') ?? '1');
    const page =
      Number.isInteger(rawPage) && rawPage >= 1 && rawPage <= 999 ? rawPage : 1;

    if (host === 'b23.tv' || host === 'www.b23.tv') {
      const slug = parsed.pathname.split('/').filter(Boolean)[0] ?? '';
      return {
        isBilibiliVideo: slug.length >= 4,
        bvid: /^BV[0-9A-Za-z]{10,}$/i.test(slug) ? slug : null,
        page,
      };
    }

    const isBiliDomain =
      host === 'bilibili.com' ||
      host === 'www.bilibili.com' ||
      host === 'm.bilibili.com';
    if (!isBiliDomain) {
      return { isBilibiliVideo: false, bvid: null, page: 1 };
    }

    const parts = parsed.pathname.split('/').filter(Boolean);
    if (parts.length >= 2 && parts[0].toLowerCase() === 'video') {
      const idPart = parts[1];
      const bvMatch = /^(BV[0-9A-Za-z]{10,})$/.exec(idPart);
      if (bvMatch) {
        return { isBilibiliVideo: true, bvid: bvMatch[1], page };
      }
      if (/^av\d+$/i.test(idPart)) {
        return { isBilibiliVideo: true, bvid: null, page };
      }
    }

    return { isBilibiliVideo: false, bvid: null, page: 1 };
  } catch {
    return { isBilibiliVideo: false, bvid: null, page: 1 };
  }
}

export function isBilibiliUrl(rawUrl: string): boolean {
  return parseBilibiliUrl(rawUrl).isBilibiliVideo;
}

export function extractBilibiliBvid(rawUrl: string): string | null {
  return parseBilibiliUrl(rawUrl).bvid;
}
