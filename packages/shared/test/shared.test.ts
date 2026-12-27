import { describe, expect, it } from 'vitest';
import {
  buildChapterSegmentMap,
  detectPrimaryLanguage,
  estimateSegmentsFromPlainText,
  exportAiSummaryMarkdown,
  exportTranscript,
  extractBilibiliBvid,
  extractYouTubeVideoId,
  findSegmentIndexAtTime,
  formatTime,
  isBilibiliUrl,
  mergeSegmentsIntoParagraphs,
  parseBilibiliUrl,
  parseTimedTranscriptText,
  parseTimestampToSeconds,
  parseWebVttOrSrt,
} from '../src/index.js';

describe('@summarizeit/shared', () => {
  it('formats and parses timestamps cleanly', () => {
    expect(formatTime(0)).toBe('00:00');
    expect(formatTime(258)).toBe('04:18');
    expect(formatTime(3665)).toBe('01:01:05');

    expect(parseTimestampToSeconds('04:18')).toBe(258);
    expect(parseTimestampToSeconds('01:01:05.500')).toBe(3665.5);
    expect(parseTimestampToSeconds('00:02:10,250')).toBe(130.25);
    expect(parseTimestampToSeconds('bad')).toBeNull();
  });

  it('parses WebVTT and SRT cues while stripping tags and merging adjacent duplicates', () => {
    const vtt = `WEBVTT

00:00:01.000 --> 00:00:04.500 align:start position:0%
<c>Hello</c> world!

00:00:04.600 --> 00:00:06.000
Hello world!

00:00:07.000 --> 00:00:11.000
Second line here.
`;
    const segs = parseWebVttOrSrt(vtt);
    expect(segs).toHaveLength(2);
    expect(segs[0]).toMatchObject({
      startSec: 1,
      endSec: 6,
      text: 'Hello world!',
    });
    expect(segs[1]).toMatchObject({
      startSec: 7,
      endSec: 11,
      text: 'Second line here.',
    });

    // YouTube rolling 2-line auto-caption VTT deduplication + HTML entity decoding
    const ytRollingVtt = `WEBVTT
Kind: captions
Language: en

00:00:00.000 --> 00:00:01.749 align:start position:0%

Thank<00:00:00.360><c> you</c><00:00:00.479><c> so</c> much Elon

00:00:01.749 --> 00:00:01.759 align:start position:0%
Thank you so much Elon


00:00:01.759 --> 00:00:04.200 align:start position:0%
Thank you so much Elon
&gt;&gt; Yes, it&#39;s great to be here &amp; chat.
`;
    const ytSegs = parseWebVttOrSrt(ytRollingVtt);
    expect(ytSegs).toHaveLength(2);
    expect(ytSegs[0].text).toBe('Thank you so much Elon');
    expect(ytSegs[1].text).toBe(">> Yes, it's great to be here & chat.");
  });

  it('parses [mm:ss] timed transcript text lines', () => {
    const raw = `
[00:00] Welcome to the talk.
[00:42] Let's discuss local-first design.
[01:15] Plain files age well.
`;
    const segs = parseTimedTranscriptText(raw);
    expect(segs).toHaveLength(3);
    expect(segs[0].startSec).toBe(0);
    expect(segs[0].endSec).toBe(42);
    expect(segs[1].startSec).toBe(42);
    expect(segs[1].endSec).toBe(75);
    expect(segs[2].startSec).toBe(75);
  });

  it('estimates proportional segments when given plain untimed text', () => {
    const plain =
      'First sentence introduces the topic. Second sentence adds detail. Third sentence concludes cleanly.';
    const segs = estimateSegmentsFromPlainText(plain, 90);
    expect(segs.length).toBeGreaterThanOrEqual(1);
    expect(segs[0].startSec).toBe(0);
    expect(segs[segs.length - 1].endSec).toBe(90);
  });

  it('detects primary language and extracts YouTube video IDs', () => {
    expect(
      detectPrimaryLanguage([
        { id: '1', startSec: 0, endSec: 5, text: '这是一段中文演示文本。' },
      ]),
    ).toBe('zh');
    expect(
      detectPrimaryLanguage([
        { id: '1', startSec: 0, endSec: 5, text: 'This is an English lecture segment.' },
      ]),
    ).toBe('en');

    expect(
      extractYouTubeVideoId('https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=42s'),
    ).toBe('dQw4w9WgXcQ');
    expect(extractYouTubeVideoId('https://youtu.be/dQw4w9WgXcQ')).toBe('dQw4w9WgXcQ');
    expect(
      extractYouTubeVideoId('https://www.youtube.com/shorts/dQw4w9WgXcQ'),
    ).toBe('dQw4w9WgXcQ');
    expect(extractYouTubeVideoId('https://vimeo.com/123456')).toBeNull();
  });

  it('parses Bilibili UGC video URLs, multi-part pages, short links, and rejects non-UGC routes', () => {
    expect(
      parseBilibiliUrl(
        'https://www.bilibili.com/video/BV17rUhzxEo2/?share_source=copy_web&p=2',
      ),
    ).toEqual({
      isBilibiliVideo: true,
      bvid: 'BV17rUhzxEo2',
      page: 2,
    });
    expect(
      parseBilibiliUrl('https://m.bilibili.com/video/BV17rUhzxEo2'),
    ).toEqual({
      isBilibiliVideo: true,
      bvid: 'BV17rUhzxEo2',
      page: 1,
    });
    expect(parseBilibiliUrl('https://www.bilibili.com/video/av170001?p=3')).toEqual({
      isBilibiliVideo: true,
      bvid: null,
      page: 3,
    });
    expect(parseBilibiliUrl('https://b23.tv/abc1234')).toEqual({
      isBilibiliVideo: true,
      bvid: null,
      page: 1,
    });
    expect(extractBilibiliBvid('https://b23.tv/BV17rUhzxEo2')).toBe('BV17rUhzxEo2');

    // Non-UGC routes must NOT be routed to native Bilibili UGC extractor
    expect(isBilibiliUrl('https://www.bilibili.com/bangumi/play/ep123456')).toBe(false);
    expect(isBilibiliUrl('https://www.bilibili.com/cheese/play/ep123')).toBe(false);
    expect(isBilibiliUrl('https://live.bilibili.com/21452505')).toBe(false);
    expect(isBilibiliUrl('https://www.bilibili.com/read/cv12345')).toBe(false);
    expect(isBilibiliUrl('https://www.youtube.com/watch?v=dP3ntiRf7YI')).toBe(false);
  });

  it('finds active segment index at playback time', () => {
    const segs = [
      { id: '1', startSec: 0, endSec: 10, text: 'A' },
      { id: '2', startSec: 10, endSec: 25, text: 'B' },
      { id: '3', startSec: 25, endSec: 40, text: 'C' },
    ];
    expect(findSegmentIndexAtTime([], 5)).toBe(-1);
    expect(findSegmentIndexAtTime(segs, 0)).toBe(0);
    expect(findSegmentIndexAtTime(segs, 9.9)).toBe(0);
    expect(findSegmentIndexAtTime(segs, 10)).toBe(1);
    expect(findSegmentIndexAtTime(segs, 30)).toBe(2);
  });

  it('merges choppy short YouTube cues into complete book-like paragraphs respecting chapters and pauses', () => {
    const rawCues = [
      { id: '1', startSec: 4.5, endSec: 6.5, text: 'Hello everyone.' },
      { id: '2', startSec: 6.5, endSec: 8.4, text: "Don't know if you can see my slides, but" },
      { id: '3', startSec: 8.4, endSec: 10.9, text: 'uh my name is Potato, also known as' },
      { id: '4', startSec: 10.9, endSec: 13.4, text: 'Lauren. And I am very excited to chat' },
      { id: '5', startSec: 13.4, endSec: 16.6, text: 'with all of you today.' },
      { id: '6', startSec: 36.8, endSec: 42.4, text: 'Uh there you go. Let us start the next chapter.' },
      { id: '7', startSec: 148.0, endSec: 152.0, text: 'Now let us talk about the inverse pyramid model.' },
    ];
    const chapters = [
      { startSec: 0, endSec: 148, title: 'Trust in agent workflows' },
      { startSec: 148, endSec: 324, title: 'The inverse pyramid model' },
    ];

    const merged = mergeSegmentsIntoParagraphs(rawCues, chapters);
    expect(merged.length).toBe(3);
    expect(merged[0].startSec).toBe(4.5);
    expect(merged[0].endSec).toBe(16.6);
    expect(merged[0].text).toContain('Lauren. And I am very excited to chat with all of you today.');
    expect(merged[0].cues).toHaveLength(5);
    expect(merged[1].startSec).toBe(36.8);
    expect(merged[2].startSec).toBe(148);

    const chapterMap = buildChapterSegmentMap(merged, chapters);
    expect(chapterMap.get(0)?.title).toBe('Trust in agent workflows');
    expect(chapterMap.get(2)?.title).toBe('The inverse pyramid model');
  });

  it('exports transcripts as Markdown, SRT, and plain text across languages', () => {
    const detail = {
      id: 'vid-1',
      title: 'Demo Talk',
      channel: 'Author',
      sourceType: 'youtube' as const,
      sourceLabel: 'YouTube',
      sourceUrl: 'https://youtu.be/abc',
      chapters: [{ startSec: 0, endSec: 60, title: 'Opening' }],
      language: 'en' as const,
      isTranslated: true,
      timestampSource: 'exact' as const,
      durationSec: 60,
      lastPositionSec: 0,
      segmentCount: 1,
      createdAt: '2026-12-19T00:00:00Z',
      updatedAt: '2026-12-19T00:00:00Z',
      coverTone: 'ochre' as const,
      segments: [
        {
          id: 'seg-1',
          startSec: 4.5,
          endSec: 16.6,
          text: 'Hello everyone.',
          translatedText: '大家好。',
        },
      ],
    };

    const md = exportTranscript(detail, 'bilingual', 'markdown');
    expect(md).toContain('# Demo Talk');
    expect(md).toContain('## 00:00 · Opening');
    expect(md).toContain('**[00:04]** Hello everyone.');
    expect(md).toContain('> 大家好。');

    const srt = exportTranscript(detail, 'zh', 'srt');
    expect(srt).toContain('00:00:04,500 --> 00:00:16,600');
    expect(srt).toContain('大家好。');

    const txt = exportTranscript(detail, 'original', 'text');
    expect(txt).toContain('[00:04] Hello everyone.');
  });

  it('exports AI summary standalone Markdown and prepends summary to full transcript Markdown', () => {
    const detail = {
      id: 'vid-2',
      title: 'JEPA 深度解析',
      channel: '嘎嘎博仕',
      sourceType: 'bilibili' as const,
      sourceLabel: 'B站',
      sourceUrl: 'https://www.bilibili.com/video/BV17rUhzxEo2/',
      chapters: [
        { startSec: 0, endSec: 120, title: '问题引入' },
        { startSec: 120, endSec: 300, title: '核心架构' },
      ],
      chaptersSource: 'ai' as const,
      language: 'zh' as const,
      isTranslated: false,
      isSummarized: true,
      timestampSource: 'exact' as const,
      durationSec: 300,
      lastPositionSec: 0,
      segmentCount: 2,
      createdAt: '2026-12-26T00:00:00Z',
      updatedAt: '2026-12-26T00:00:00Z',
      coverTone: 'slate' as const,
      aiSummary: {
        tldr: 'JEPA 在抽象表征空间而非像素空间预测缺失信息，大幅降低生成无关细节的算力浪费。',
        overview: '视频对比生成式模型与联合嵌入预测架构的本质差异。',
        keywords: ['JEPA', '世界模型', '表征学习'],
        highlights: [
          {
            startSec: 120,
            title: '在表征空间做预测',
            detail: '跳过难以预测的像素级噪声，仅保留语义结构。',
          },
        ],
        chapterDigests: [
          { startSec: 0, endSec: 120, title: '问题引入', summary: '说明像素级预测的瓶颈。' },
          { startSec: 120, endSec: 300, title: '核心架构', summary: '拆解编码器与预测器的协作。' },
        ],
        takeaways: ['抽象表征比像素重建更适合世界模型。'],
        chaptersSource: 'ai' as const,
        model: 'deepseek-chat',
        generatedAt: '2026-12-26T00:00:00Z',
      },
      segments: [
        { id: 'seg-1', startSec: 0, endSec: 120, text: '先来看像素预测为什么难。' },
        { id: 'seg-2', startSec: 120, endSec: 300, text: 'JEPA 的核心是在表征空间预测。' },
      ],
    };

    const summaryOnly = exportAiSummaryMarkdown(detail);
    expect(summaryOnly).toContain('# JEPA 深度解析');
    expect(summaryOnly).toContain('> **导读**：JEPA 在抽象表征空间');
    expect(summaryOnly).toContain('## 章节脉络（AI 分章）');
    expect(summaryOnly).toContain('**[02:00] 在表征空间做预测**');
    expect(summaryOnly).toContain('1. 抽象表征比像素重建更适合世界模型。');
    expect(summaryOnly).not.toContain('## 完整逐字稿');

    const fullMd = exportTranscript(detail, 'original', 'markdown');
    expect(fullMd).toContain('> **导读**：JEPA 在抽象表征空间');
    expect(fullMd).toContain('## 完整逐字稿');
    expect(fullMd).toContain('## 02:00 · 核心架构');
    expect(fullMd).toContain('**[02:00]** JEPA 的核心是在表征空间预测。');
  });
});
