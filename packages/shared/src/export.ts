import { formatTime } from './time.js';
import type {
  ExportFormat,
  TranscriptLangMode,
  TranscriptSegment,
  VideoChapter,
  VideoDetail,
} from './types.js';

function formatSrtTimestamp(seconds: number): string {
  const safe = Math.max(0, seconds);
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = Math.floor(safe % 60);
  const ms = Math.round((safe - Math.floor(safe)) * 1000);
  return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')},${String(Math.min(999, ms)).padStart(3, '0')}`;
}

function resolveSegmentBody(
  seg: TranscriptSegment,
  langMode: TranscriptLangMode,
): { primary: string; secondary?: string } {
  if (langMode === 'zh' && seg.translatedText) {
    return { primary: seg.translatedText };
  }
  if (langMode === 'bilingual' && seg.translatedText) {
    return { primary: seg.text, secondary: seg.translatedText };
  }
  return { primary: seg.text };
}

export function buildChapterSegmentMap(
  segments: TranscriptSegment[],
  chapters?: VideoChapter[],
): Map<number, VideoChapter> {
  const map = new Map<number, VideoChapter>();
  if (!chapters || chapters.length === 0 || segments.length === 0) return map;

  const sorted = [...chapters].sort((a, b) => a.startSec - b.startSec);
  for (const ch of sorted) {
    const targetIdx = segments.findIndex((s) => s.startSec >= ch.startSec - 0.5);
    const idx = targetIdx >= 0 ? targetIdx : segments.length - 1;
    if (!map.has(idx)) {
      map.set(idx, ch);
    }
  }
  return map;
}

function renderAiSummarySection(video: VideoDetail): string[] {
  const summary = video.aiSummary;
  if (!summary) return [];

  const lines: string[] = [];
  if (summary.tldr.trim()) {
    lines.push(`> **导读**：${summary.tldr.trim()}`, '');
  }
  if (summary.overview.trim()) {
    lines.push(summary.overview.trim(), '');
  }
  if (summary.keywords && summary.keywords.length > 0) {
    lines.push(`**关键词**：${summary.keywords.join(' · ')}`, '');
  }
  if (summary.highlights.length > 0) {
    lines.push('## 核心要点', '');
    for (const item of summary.highlights) {
      lines.push(`- **[${formatTime(item.startSec)}] ${item.title}**：${item.detail}`);
    }
    lines.push('');
  }
  if (summary.chapterDigests.length > 0) {
    const label = summary.chaptersSource === 'ai' ? '章节脉络（AI 分章）' : '章节脉络';
    lines.push(`## ${label}`, '');
    for (const ch of summary.chapterDigests) {
      lines.push(`- **[${formatTime(ch.startSec)}] ${ch.title}**：${ch.summary}`);
    }
    lines.push('');
  }
  if (summary.takeaways.length > 0) {
    lines.push('## 关键结论', '');
    summary.takeaways.forEach((point, idx) => {
      lines.push(`${idx + 1}. ${point}`);
    });
    lines.push('');
  }
  return lines;
}

export function exportAiSummaryMarkdown(video: VideoDetail): string {
  const md: string[] = [`# ${video.title}`, ''];
  const meta: string[] = [`- 来源：${video.sourceLabel}`];
  if (video.channel) meta.push(`- 作者：${video.channel}`);
  if (video.durationSec > 0) meta.push(`- 时长：${formatTime(video.durationSec)}`);
  if (video.sourceUrl) meta.push(`- 链接：${video.sourceUrl}`);
  if (video.aiSummary?.model) meta.push(`- 精读模型：${video.aiSummary.model}`);
  md.push(...meta, '');
  md.push(...renderAiSummarySection(video));
  return md.join('\n').trim() + '\n';
}

export function exportTranscript(
  video: VideoDetail,
  langMode: TranscriptLangMode,
  format: ExportFormat,
): string {
  if (format === 'srt') {
    return video.segments
      .map((seg, idx) => {
        const { primary, secondary } = resolveSegmentBody(seg, langMode);
        const body = secondary ? `${primary}\n${secondary}` : primary;
        return `${idx + 1}\n${formatSrtTimestamp(seg.startSec)} --> ${formatSrtTimestamp(seg.endSec)}\n${body}`;
      })
      .join('\n\n');
  }

  const chapterMap = buildChapterSegmentMap(video.segments, video.chapters);

  if (format === 'text') {
    const lines: string[] = [video.title];
    if (video.channel) lines.push(video.channel);
    if (video.sourceUrl) lines.push(video.sourceUrl);
    lines.push('');

    if (video.aiSummary) {
      lines.push(`导读：${video.aiSummary.tldr}`);
      if (video.aiSummary.overview) lines.push(video.aiSummary.overview);
      lines.push('');
    }

    video.segments.forEach((seg, idx) => {
      const ch = chapterMap.get(idx);
      if (ch) {
        lines.push(`\n=== ${formatTime(ch.startSec)} ${ch.title} ===\n`);
      }
      const { primary, secondary } = resolveSegmentBody(seg, langMode);
      lines.push(`[${formatTime(seg.startSec)}] ${primary}`);
      if (secondary) {
        lines.push(secondary);
      }
      lines.push('');
    });

    return lines.join('\n').trim() + '\n';
  }

  // Markdown
  const md: string[] = [`# ${video.title}`, ''];
  const meta: string[] = [`- 来源：${video.sourceLabel}`];
  if (video.channel) meta.push(`- 作者：${video.channel}`);
  if (video.durationSec > 0) meta.push(`- 时长：${formatTime(video.durationSec)}`);
  if (video.sourceUrl) meta.push(`- 链接：${video.sourceUrl}`);
  md.push(...meta, '');

  if (video.aiSummary) {
    md.push(...renderAiSummarySection(video), '---', '', '## 完整逐字稿', '');
  }

  video.segments.forEach((seg, idx) => {
    const ch = chapterMap.get(idx);
    if (ch) {
      md.push(`## ${formatTime(ch.startSec)} · ${ch.title}`, '');
    }
    const { primary, secondary } = resolveSegmentBody(seg, langMode);
    md.push(`**[${formatTime(seg.startSec)}]** ${primary}`, '');
    if (secondary) {
      md.push(`> ${secondary}`, '');
    }
  });

  return md.join('\n').trim() + '\n';
}
