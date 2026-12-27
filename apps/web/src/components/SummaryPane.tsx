'use client';

import {
  AlertCircle,
  ArrowUpRight,
  Check,
  Copy,
  ListTree,
  Loader2,
  RefreshCw,
  RotateCcw,
  Sparkles,
  X,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import {
  exportAiSummaryMarkdown,
  formatTime,
  type SummarizeVideoRequest,
  type VideoDetail,
} from '@summarizeit/shared';
import { formatRelativeTime } from '../utils/formatRelativeTime';

interface SummaryPaneProps {
  video: VideoDetail;
  demoMode?: boolean;
  currentTime: number;
  isSummarizing: boolean;
  summarizeStageLabel: string;
  summarizeProgress: number;
  summarizeError: string | null;
  onTriggerSummarize: (options?: SummarizeVideoRequest) => void;
  onCancelSummarize: () => void;
  onDismissSummarizeError: () => void;
  onRestoreNativeChapters: () => void;
  onSeekToTime: (timeSec: number) => void;
  onJumpToTranscriptTime: (timeSec: number) => void;
}

export function SummaryPane({
  video,
  demoMode = false,
  currentTime,
  isSummarizing,
  summarizeStageLabel,
  summarizeProgress,
  summarizeError,
  onTriggerSummarize,
  onCancelSummarize,
  onDismissSummarizeError,
  onRestoreNativeChapters,
  onSeekToTime,
  onJumpToTranscriptTime,
}: SummaryPaneProps) {
  const summary = video.aiSummary;
  const hasNativeChapters = Boolean(
    (video.nativeChapters && video.nativeChapters.length > 0) ||
      (video.chapters &&
        video.chapters.length > 0 &&
        video.chaptersSource !== 'ai'),
  );
  const canRestoreNativeChapters = Boolean(
    !demoMode &&
      video.nativeChapters &&
      video.nativeChapters.length > 0 &&
      video.chaptersSource === 'ai',
  );

  const [wantRegenerateChapters, setWantRegenerateChapters] = useState(false);
  const [copiedSummary, setCopiedSummary] = useState(false);

  const activeChapterIdx = useMemo(() => {
    const list = summary?.chapterDigests ?? [];
    if (list.length === 0) return -1;
    for (let i = list.length - 1; i >= 0; i -= 1) {
      if (currentTime >= list[i].startSec - 0.5) {
        return i;
      }
    }
    return 0;
  }, [summary?.chapterDigests, currentTime]);

  const activeHighlightIdx = useMemo(() => {
    const list = summary?.highlights ?? [];
    if (list.length === 0) return -1;
    for (let i = list.length - 1; i >= 0; i -= 1) {
      if (currentTime >= list[i].startSec - 0.5) {
        return i;
      }
    }
    return -1;
  }, [summary?.highlights, currentTime]);

  const handleCopySummary = async () => {
    if (!summary) return;
    const md = exportAiSummaryMarkdown(video);
    await navigator.clipboard.writeText(md);
    setCopiedSummary(true);
    window.setTimeout(() => setCopiedSummary(false), 1800);
  };

  return (
    <div className="paper-scroll flex-1 overflow-y-auto px-5 pt-6 pb-28 sm:px-10">
      <div className="mx-auto max-w-[66ch]">
        {summarizeError && (
          <div
            role="alert"
            className="mb-6 flex min-w-0 items-start justify-between gap-2 rounded-md border border-[#E5C6C2] bg-[#FBF0EE] px-3.5 py-2.5 text-[12.5px] text-[#9F3A32]"
          >
            <div className="flex min-w-0 flex-1 items-start gap-2">
              <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span className="font-tabular max-h-28 min-w-0 flex-1 overflow-y-auto whitespace-pre-wrap [overflow-wrap:anywhere] leading-relaxed">
                {summarizeError}
              </span>
            </div>
            <button
              type="button"
              onClick={onDismissSummarizeError}
              aria-label="关闭精读错误提示"
              className="shrink-0 rounded p-0.5 hover:bg-[#9F3A32]/10"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        {/* Regenerating banner when an older summary already exists */}
        {isSummarizing && summary && (
          <div className="mb-6 flex items-center justify-between gap-3 rounded-md border border-[#E6D9C5] bg-[#FBF6EC] px-4 py-2.5 text-[12.5px] text-[#7A4B24]">
            <span className="inline-flex items-center gap-2">
              <Loader2 className="h-3.5 w-3.5 animate-spin text-[#A65D37]" />
              <span>{summarizeStageLabel || '正在重新生成 AI 精读…'}</span>
              <span className="font-tabular text-[#968E82]">
                {Math.max(8, Math.min(99, summarizeProgress))}%
              </span>
            </span>
            <button
              type="button"
              onClick={onCancelSummarize}
              className="text-[12px] text-[#645E55] hover:text-[#9F3A32]"
            >
              取消
            </button>
          </div>
        )}

        {/* First-time generation progress */}
        {isSummarizing && !summary ? (
          <div className="mx-auto max-w-[440px] pt-20 text-center">
            <Loader2 className="mx-auto h-5 w-5 animate-spin text-[#A65D37]" />
            <p className="font-editorial mt-4 text-[18px] font-medium text-[#1F1D1A]">
              {summarizeStageLabel || '正在分析逐字稿与自动分章…'}
            </p>
            <div className="mt-4 h-[2px] w-full overflow-hidden rounded-full bg-[#EDE8DF]">
              <div
                className="h-full bg-[#A65D37] transition-all duration-300"
                style={{ width: `${Math.max(10, Math.min(99, summarizeProgress))}%` }}
              />
            </div>
            <div className="mt-2.5 flex items-center justify-between text-[12px] text-[#968E82]">
              <span className="font-tabular">
                {Math.max(10, Math.min(99, summarizeProgress))}%
              </span>
              <button
                type="button"
                onClick={onCancelSummarize}
                className="text-[#645E55] hover:text-[#9F3A32]"
              >
                取消生成
              </button>
            </div>
          </div>
        ) : !summary ? (
          /* Empty state before AI summary is generated */
          <div className="mx-auto max-w-[440px] pt-16 text-center">
            <Sparkles
              className="mx-auto h-6 w-6 text-[#A65D37]"
              strokeWidth={1.6}
            />
            <h2 className="font-editorial mt-3.5 text-[20px] font-medium text-[#1F1D1A]">
              {hasNativeChapters ? 'AI 精读总结' : 'AI 精读总结与自动分章'}
            </h2>
            <p className="mt-2.5 text-[14px] leading-relaxed text-[#645E55]">
              {hasNativeChapters
                ? '基于完整逐字稿提炼一句话导读、带时间戳的核心要点、逐章摘要与关键结论。'
                : '基于完整逐字稿自动划分视频章节目录，并提炼导读、核心要点与关键结论，点击时间戳即可联动播放。'}
            </p>

            {demoMode ? (
              <p className="mt-6 text-[13px] text-[#968E82]">
                当前为只读演示模式，本地部署后可调用大模型实时生成精读总结。
              </p>
            ) : (
              <div className="mt-6 flex flex-col items-center gap-3.5">
                {hasNativeChapters && (
                  <label className="inline-flex cursor-pointer items-center gap-2 text-[12.5px] text-[#645E55] select-none hover:text-[#1F1D1A]">
                    <input
                      type="checkbox"
                      checked={wantRegenerateChapters}
                      onChange={(e) => setWantRegenerateChapters(e.target.checked)}
                      className="h-3.5 w-3.5 rounded border-[#D8D0C2] accent-[#A65D37]"
                    />
                    <span>同时由 AI 重新划分章节（保留原生章节备份）</span>
                  </label>
                )}

                <button
                  type="button"
                  onClick={() =>
                    onTriggerSummarize({
                      regenerateChapters: !hasNativeChapters || wantRegenerateChapters,
                    })
                  }
                  className="inline-flex items-center gap-1.5 rounded-md bg-[#A65D37] px-4 py-2 text-[13.5px] font-medium text-[#FAF8F4] transition-colors hover:bg-[#8E4E2D]"
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  <span>
                    {!hasNativeChapters || wantRegenerateChapters
                      ? '生成精读与自动分章'
                      : '生成 AI 精读总结'}
                  </span>
                </button>
              </div>
            )}
          </div>
        ) : (
          /* Rendered Editorial Paper AI Reading Summary */
          <article className="space-y-8">
            {/* TL;DR Lead + Overview */}
            <section aria-label="精读导读" className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-[12px] font-medium tracking-wide text-[#A65D37]">
                  <Sparkles className="h-3.5 w-3.5" />
                  <span>精读导读</span>
                </span>

                <div className="flex flex-wrap items-center gap-1.5 text-[12px]">
                  <button
                    type="button"
                    onClick={() => void handleCopySummary()}
                    className="inline-flex items-center gap-1 rounded px-2 py-1 text-[#645E55] transition-colors hover:bg-[#F3EFE7] hover:text-[#1F1D1A]"
                  >
                    {copiedSummary ? (
                      <>
                        <Check className="h-3.5 w-3.5 text-[#5F7A61]" />
                        <span className="text-[#5F7A61]">已复制</span>
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5" />
                        <span>复制精读</span>
                      </>
                    )}
                  </button>

                  {!demoMode && !isSummarizing && (
                    <>
                      <button
                        type="button"
                        onClick={() =>
                          onTriggerSummarize({
                            force: true,
                            regenerateChapters: summary.chaptersSource === 'ai',
                          })
                        }
                        className="inline-flex items-center gap-1 rounded px-2 py-1 text-[#645E55] transition-colors hover:bg-[#F3EFE7] hover:text-[#1F1D1A]"
                      >
                        <RefreshCw className="h-3 w-3" />
                        <span>重新生成</span>
                      </button>

                      {summary.chaptersSource === 'native' && (
                        <button
                          type="button"
                          onClick={() =>
                            onTriggerSummarize({
                              force: true,
                              regenerateChapters: true,
                            })
                          }
                          className="inline-flex items-center gap-1 rounded px-2 py-1 text-[#645E55] transition-colors hover:bg-[#F3EFE7] hover:text-[#A65D37]"
                        >
                          <ListTree className="h-3.5 w-3.5" />
                          <span>AI 重新分章</span>
                        </button>
                      )}

                      {canRestoreNativeChapters && (
                        <button
                          type="button"
                          onClick={onRestoreNativeChapters}
                          className="inline-flex items-center gap-1 rounded px-2 py-1 text-[#645E55] transition-colors hover:bg-[#F3EFE7] hover:text-[#1F1D1A]"
                        >
                          <RotateCcw className="h-3 w-3" />
                          <span>恢复原生章节</span>
                        </button>
                      )}
                    </>
                  )}
                </div>
              </div>

              <blockquote className="rounded-r-sm border-l-2 border-[#A65D37] bg-[#F5EEDB]/65 px-4 py-3.5">
                <p className="font-editorial text-[17px] leading-[1.68] font-medium text-[#1F1D1A]">
                  {summary.tldr}
                </p>
              </blockquote>

              {summary.overview && summary.overview !== summary.tldr && (
                <p className="text-[15.5px] leading-[1.82] text-[#3A3631]">
                  {summary.overview}
                </p>
              )}

              {summary.keywords && summary.keywords.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                  {summary.keywords.map((kw) => (
                    <span
                      key={kw}
                      className="rounded-sm border border-[#E6E0D5] bg-[#F3EFE7]/80 px-2 py-0.5 text-[11.5px] text-[#645E55]"
                    >
                      {kw}
                    </span>
                  ))}
                </div>
              )}
            </section>

            {/* Timestamped Highlights */}
            {summary.highlights.length > 0 && (
              <section aria-label="核心要点" className="space-y-2">
                <div className="flex items-baseline justify-between border-b border-[#E6E0D5] pb-2">
                  <h3 className="text-[12.5px] font-medium tracking-wide text-[#645E55]">
                    核心要点
                  </h3>
                  <span className="font-tabular text-[11px] text-[#968E82]">
                    {summary.highlights.length} 条
                  </span>
                </div>

                <div className="space-y-0.5">
                  {summary.highlights.map((item, idx) => {
                    const active = idx === activeHighlightIdx;
                    return (
                      <div
                        key={`${item.startSec}-${item.title}-${idx}`}
                        role="button"
                        tabIndex={0}
                        onClick={() => onSeekToTime(item.startSec)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            onSeekToTime(item.startSec);
                          }
                        }}
                        className={`group relative -mx-3 grid cursor-pointer grid-cols-[52px_1fr] gap-3.5 rounded-sm px-3 py-3 transition-colors sm:gap-5 ${
                          active
                            ? 'bg-[#F5EEDB]/85'
                            : 'hover:bg-[#F3EFE7]/75'
                        }`}
                      >
                        <span
                          aria-hidden="true"
                          className={`absolute top-2.5 bottom-2.5 left-0 w-[2px] rounded-full transition-opacity ${
                            active ? 'bg-[#A65D37] opacity-100' : 'opacity-0'
                          }`}
                        />

                        <span
                          className={`font-tabular pt-0.5 text-[12px] leading-none ${
                            active
                              ? 'font-medium text-[#A65D37]'
                              : 'text-[#A65D37]/80 group-hover:text-[#A65D37]'
                          }`}
                        >
                          {formatTime(item.startSec)}
                        </span>

                        <div className="min-w-0">
                          <div className="flex items-baseline justify-between gap-2">
                            <h4 className="text-[15px] leading-snug font-medium text-[#1F1D1A]">
                              {item.title}
                            </h4>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onJumpToTranscriptTime(item.startSec);
                              }}
                              title="跳转到对应逐字稿段落"
                              className="inline-flex shrink-0 items-center gap-0.5 text-[11px] text-[#968E82] opacity-0 transition-opacity group-hover:opacity-100 hover:text-[#A65D37] focus:opacity-100"
                            >
                              <span>原话</span>
                              <ArrowUpRight className="h-3 w-3" />
                            </button>
                          </div>
                          <p className="mt-1 text-[14.5px] leading-[1.76] text-[#4A453F]">
                            {item.detail}
                          </p>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>
            )}

            {/* Chapter Digests */}
            {summary.chapterDigests.length > 0 && (
              <section aria-label="章节脉络" className="space-y-2">
                <div className="flex items-center justify-between border-b border-[#E6E0D5] pb-2">
                  <div className="flex items-center gap-2">
                    <h3 className="text-[12.5px] font-medium tracking-wide text-[#645E55]">
                      章节脉络
                    </h3>
                    <span
                      className={`rounded px-1.5 py-0.5 text-[10.5px] font-medium ${
                        summary.chaptersSource === 'ai'
                          ? 'bg-[#F7EBE4] text-[#A65D37]'
                          : 'bg-[#F3EFE7] text-[#645E55]'
                      }`}
                    >
                      {summary.chaptersSource === 'ai' ? 'AI 自动分章' : '原生章节'}
                    </span>
                  </div>
                  <span className="font-tabular text-[11px] text-[#968E82]">
                    {summary.chapterDigests.length} 章
                  </span>
                </div>

                <div className="space-y-0.5">
                  {summary.chapterDigests.map((ch, idx) => {
                    const active = idx === activeChapterIdx;
                    return (
                      <div
                        key={`${ch.startSec}-${ch.title}-${idx}`}
                        role="button"
                        tabIndex={0}
                        onClick={() => onSeekToTime(ch.startSec)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            onSeekToTime(ch.startSec);
                          }
                        }}
                        className={`group relative -mx-3 grid cursor-pointer grid-cols-[52px_1fr] gap-3.5 rounded-sm px-3 py-3 transition-colors sm:gap-5 ${
                          active
                            ? 'bg-[#F5EEDB]'
                            : 'hover:bg-[#F3EFE7]/75'
                        }`}
                      >
                        <span
                          aria-hidden="true"
                          className={`absolute top-2.5 bottom-2.5 left-0 w-[2px] rounded-full transition-opacity ${
                            active ? 'bg-[#A65D37] opacity-100' : 'opacity-0'
                          }`}
                        />

                        <span
                          className={`font-tabular pt-1 text-[12px] leading-none ${
                            active
                              ? 'font-medium text-[#A65D37]'
                              : 'text-[#968E82] group-hover:text-[#645E55]'
                          }`}
                        >
                          {formatTime(ch.startSec)}
                        </span>

                        <div className="min-w-0">
                          <div className="flex items-baseline justify-between gap-2">
                            <h4 className="font-editorial text-[16px] leading-snug font-medium text-[#1F1D1A]">
                              {ch.title}
                            </h4>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onJumpToTranscriptTime(ch.startSec);
                              }}
                              title="跳转到对应章节逐字稿"
                              className="inline-flex shrink-0 items-center gap-0.5 text-[11px] text-[#968E82] opacity-0 transition-opacity group-hover:opacity-100 hover:text-[#A65D37] focus:opacity-100"
                            >
                              <span>逐字稿</span>
                              <ArrowUpRight className="h-3 w-3" />
                            </button>
                          </div>
                          {ch.summary && (
                            <p className="mt-1 text-[14px] leading-[1.72] text-[#645E55]">
                              {ch.summary}
                            </p>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>
            )}

            {/* Takeaways */}
            {summary.takeaways.length > 0 && (
              <section aria-label="关键结论" className="space-y-3">
                <div className="border-b border-[#E6E0D5] pb-2">
                  <h3 className="text-[12.5px] font-medium tracking-wide text-[#645E55]">
                    关键结论
                  </h3>
                </div>

                <ol className="space-y-2.5">
                  {summary.takeaways.map((point, idx) => (
                    <li
                      key={`${idx}-${point.slice(0, 16)}`}
                      className="grid grid-cols-[22px_1fr] gap-2 text-[15px] leading-[1.78] text-[#3A3631]"
                    >
                      <span className="font-tabular pt-0.5 text-[12px] font-medium text-[#A65D37]">
                        {idx + 1}.
                      </span>
                      <span>{point}</span>
                    </li>
                  ))}
                </ol>
              </section>
            )}

            {/* Colophon Footer */}
            <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-[#E6E0D5] pt-4 text-[11.5px] text-[#968E82]">
              <span>
                {demoMode
                  ? `内置精读示例 · ${summary.model}`
                  : `由 ${summary.model} 生成 · ${formatRelativeTime(summary.generatedAt)}`}
              </span>
              <span>点击任意时间戳可同步左侧播放</span>
            </footer>
          </article>
        )}
      </div>
    </div>
  );
}
