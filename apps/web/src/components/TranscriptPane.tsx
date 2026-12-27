'use client';

import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  Check,
  Download,
  Loader2,
  LocateFixed,
  Search,
  Sparkles,
  Type,
  X,
} from 'lucide-react';
import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  buildChapterSegmentMap,
  exportAiSummaryMarkdown,
  exportTranscript,
  formatTime,
  type ExportFormat,
  type SummarizeVideoRequest,
  type TranscriptLangMode,
  type VideoDetail,
} from '@summarizeit/shared';
import { SummaryPane } from './SummaryPane';

export type SyncOrigin = 'init' | 'playback' | 'click';
export type ReaderRightTab = 'transcript' | 'summary';

export interface TranscriptPaneHandle {
  focusSearch: () => void;
  scrollToSegment: (index: number, behavior?: ScrollBehavior) => void;
}

type FontScale = 'sm' | 'md' | 'lg';

interface TranscriptPaneProps {
  video: VideoDetail;
  demoMode?: boolean;
  activeTab: ReaderRightTab;
  onChangeTab: (tab: ReaderRightTab) => void;
  currentTime: number;
  langMode: TranscriptLangMode;
  isTranslating: boolean;
  translationProgress: number;
  translatedCount: number;
  totalCount: number;
  translationError: string | null;
  isSummarizing: boolean;
  summarizeStageLabel: string;
  summarizeProgress: number;
  summarizeError: string | null;
  activeIndex: number;
  lastOrigin: SyncOrigin;
  isPlaying: boolean;
  onChangeLangMode: (mode: TranscriptLangMode) => void;
  onCancelTranslation: () => void;
  onDismissTranslationError: () => void;
  onTriggerSummarize: (options?: SummarizeVideoRequest) => void;
  onCancelSummarize: () => void;
  onDismissSummarizeError: () => void;
  onRestoreNativeChapters: () => void;
  onSeekFromClick: (timeSec: number, index: number) => void;
  onSeekToTime: (timeSec: number) => void;
  onJumpToTranscriptTime: (timeSec: number) => void;
}

const LANG_OPTIONS: { value: TranscriptLangMode; label: string }[] = [
  { value: 'original', label: '原文' },
  { value: 'bilingual', label: '双语' },
  { value: 'zh', label: '中文' },
];

const FONT_SCALE_CLASSES: Record<
  FontScale,
  { primary: string; secondary: string; label: string }
> = {
  sm: { primary: 'text-[14.5px] leading-[1.78]', secondary: 'text-[13.5px] leading-[1.7]', label: '小' },
  md: { primary: 'text-[16px] leading-[1.82]', secondary: 'text-[15px] leading-[1.75]', label: '中' },
  lg: { primary: 'text-[18px] leading-[1.86]', secondary: 'text-[16.5px] leading-[1.78]', label: '大' },
};

const FONT_ORDER: FontScale[] = ['sm', 'md', 'lg'];

function highlightText(text: string, query: string) {
  const q = query.trim();
  if (!q) return text;
  const escaped = q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const regex = new RegExp(`(${escaped})`, 'gi');
  const parts = text.split(regex);

  return parts.map((part, idx) =>
    idx % 2 === 1 ? (
      <mark
        key={`${part}-${idx}`}
        className="rounded-xs bg-[#EED8A7] px-0.5 text-[#1F1D1A]"
      >
        {part}
      </mark>
    ) : (
      part
    ),
  );
}

function downloadTextFile(filename: string, content: string): void {
  const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export const TranscriptPane = forwardRef<TranscriptPaneHandle, TranscriptPaneProps>(
  function TranscriptPane(
    {
      video,
      demoMode = false,
      activeTab,
      onChangeTab,
      currentTime,
      langMode,
      isTranslating,
      translationProgress,
      translatedCount,
      totalCount,
      translationError,
      isSummarizing,
      summarizeStageLabel,
      summarizeProgress,
      summarizeError,
      activeIndex,
      lastOrigin,
      isPlaying,
      onChangeLangMode,
      onCancelTranslation,
      onDismissTranslationError,
      onTriggerSummarize,
      onCancelSummarize,
      onDismissSummarizeError,
      onRestoreNativeChapters,
      onSeekFromClick,
      onSeekToTime,
      onJumpToTranscriptTime,
    },
    ref,
  ) {
    const segments = video.segments;
    const containerRef = useRef<HTMLDivElement>(null);
    const searchInputRef = useRef<HTMLInputElement>(null);
    const itemRefs = useRef<(HTMLDivElement | null)[]>([]);
    const exportMenuRef = useRef<HTMLDivElement>(null);

    const programmaticScrollUntilRef = useRef<number>(0);
    const userScrollPauseUntilRef = useRef<number>(0);
    const isUserBrowsingAwayRef = useRef<boolean>(false);

    const [showReturnPill, setShowReturnPill] = useState(false);

    const [searchQuery, setSearchQuery] = useState('');
    const [activeMatchCursor, setActiveMatchCursor] = useState(0);

    const [fontScale, setFontScale] = useState<FontScale>('md');
    const [exportMenuOpen, setExportMenuOpen] = useState(false);
    const [copiedFeedback, setCopiedFeedback] = useState(false);

    useEffect(() => {
      try {
        const stored = window.localStorage.getItem('summarizeit:font-scale');
        if (stored === 'sm' || stored === 'md' || stored === 'lg') {
          setFontScale(stored);
        }
      } catch {
        // ignore storage errors
      }
    }, []);

    useEffect(() => {
      if (!exportMenuOpen) return;
      const handleOutside = (e: MouseEvent) => {
        if (
          exportMenuRef.current &&
          !exportMenuRef.current.contains(e.target as Node)
        ) {
          setExportMenuOpen(false);
        }
      };
      document.addEventListener('mousedown', handleOutside);
      return () => document.removeEventListener('mousedown', handleOutside);
    }, [exportMenuOpen]);

    const showTranslationControls = video.language !== 'zh' || video.isTranslated;

    const chapterMap = useMemo(
      () => buildChapterSegmentMap(segments, video.chapters),
      [segments, video.chapters],
    );

    const matchedIndices = useMemo(() => {
      const q = searchQuery.trim().toLowerCase();
      if (!q) return [];
      const hits: number[] = [];
      segments.forEach((seg, idx) => {
        const inOriginal = seg.text.toLowerCase().includes(q);
        const inTranslated = seg.translatedText?.toLowerCase().includes(q) ?? false;
        if (inOriginal || inTranslated) {
          hits.push(idx);
        }
      });
      return hits;
    }, [segments, searchQuery]);

    const scrollToSegment = useCallback(
      (index: number, behavior: ScrollBehavior = 'smooth') => {
        const container = containerRef.current;
        const el = itemRefs.current[index];
        if (!container || !el) return;

        const targetTop = Math.max(
          0,
          el.offsetTop - container.clientHeight * 0.22,
        );
        programmaticScrollUntilRef.current =
          performance.now() + (behavior === 'smooth' ? 650 : 150);
        container.scrollTo({ top: targetTop, behavior });
      },
      [],
    );

    useImperativeHandle(
      ref,
      () => ({
        focusSearch: () => {
          searchInputRef.current?.focus();
          searchInputRef.current?.select();
        },
        scrollToSegment: (index: number, behavior?: ScrollBehavior) => {
          userScrollPauseUntilRef.current = 0;
          isUserBrowsingAwayRef.current = false;
          setShowReturnPill(false);
          scrollToSegment(index, behavior);
        },
      }),
      [scrollToSegment],
    );

    useEffect(() => {
      if (activeIndex >= 0 && lastOrigin === 'init') {
        isUserBrowsingAwayRef.current = false;
        setShowReturnPill(false);
        scrollToSegment(activeIndex, 'auto');
      }
    }, [activeIndex, lastOrigin, scrollToSegment]);

    useEffect(() => {
      if (activeIndex < 0 || lastOrigin !== 'playback') return;
      if (isUserBrowsingAwayRef.current) return;
      if (performance.now() <= userScrollPauseUntilRef.current) return;

      setShowReturnPill(false);
      scrollToSegment(activeIndex, 'smooth');
    }, [activeIndex, lastOrigin, scrollToSegment]);

    const markUserScrollInteraction = () => {
      userScrollPauseUntilRef.current = performance.now() + 1500;
    };

    const handleContainerScroll = () => {
      const container = containerRef.current;
      const activeEl = itemRefs.current[activeIndex];
      if (!container || !activeEl) {
        setShowReturnPill(false);
        return;
      }

      const elTop = activeEl.offsetTop;
      const elBottom = elTop + activeEl.offsetHeight;
      const viewTop = container.scrollTop;
      const viewBottom = viewTop + container.clientHeight;
      const isVisible = elBottom > viewTop + 36 && elTop < viewBottom - 36;
      setShowReturnPill(!isVisible);

      if (performance.now() <= programmaticScrollUntilRef.current) return;

      // Free browsing only: never seek the video on scroll; pause playback auto-follow while scrolled away
      isUserBrowsingAwayRef.current = !isVisible;
      userScrollPauseUntilRef.current = performance.now() + 1500;
    };

    const handleJumpToSearchMatch = (cursor: number) => {
      if (matchedIndices.length === 0) return;
      const normalized =
        ((cursor % matchedIndices.length) + matchedIndices.length) %
        matchedIndices.length;
      setActiveMatchCursor(normalized);
      const targetIdx = matchedIndices[normalized];
      isUserBrowsingAwayRef.current = targetIdx !== activeIndex;
      scrollToSegment(targetIdx, 'smooth');
    };

    const handleReturnToPlaying = () => {
      userScrollPauseUntilRef.current = 0;
      isUserBrowsingAwayRef.current = false;
      setShowReturnPill(false);
      if (activeIndex >= 0) {
        scrollToSegment(activeIndex, 'smooth');
      }
    };

    const handleCycleFontScale = () => {
      const next = FONT_ORDER[(FONT_ORDER.indexOf(fontScale) + 1) % FONT_ORDER.length];
      setFontScale(next);
      try {
        window.localStorage.setItem('summarizeit:font-scale', next);
      } catch {
        // ignore
      }
    };

    const safeFileBase =
      video.title.replace(/[\\/:*?"<>|]+/g, '_').slice(0, 60) || video.id;

    const handleCopyMarkdown = async () => {
      const md = exportTranscript(video, langMode, 'markdown');
      await navigator.clipboard.writeText(md);
      setCopiedFeedback(true);
      window.setTimeout(() => setCopiedFeedback(false), 1800);
      setExportMenuOpen(false);
    };

    const handleCopySummaryOnly = async () => {
      if (!video.aiSummary) return;
      const md = exportAiSummaryMarkdown(video);
      await navigator.clipboard.writeText(md);
      setCopiedFeedback(true);
      window.setTimeout(() => setCopiedFeedback(false), 1800);
      setExportMenuOpen(false);
    };

    const handleDownload = (format: ExportFormat) => {
      const content = exportTranscript(video, langMode, format);
      const ext = format === 'markdown' ? 'md' : format === 'srt' ? 'srt' : 'txt';
      downloadTextFile(`${safeFileBase}.${ext}`, content);
      setExportMenuOpen(false);
    };

    const activeSegment = activeIndex >= 0 ? segments[activeIndex] : undefined;
    const typo = FONT_SCALE_CLASSES[fontScale];
    const barProgressPct = isTranslating
      ? Math.max(5, translationProgress)
      : isSummarizing
        ? Math.max(8, summarizeProgress)
        : 0;

    return (
      <section className="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-[#FAF8F4]">
        {/* Sticky Editorial Toolbar */}
        <div className="sticky top-0 z-10 relative flex h-11 shrink-0 items-center justify-between gap-2 border-b border-[#E6E0D5] bg-[#FAF8F4]/95 px-4 backdrop-blur-sm sm:px-8">
          <div className="flex min-w-0 flex-1 items-center gap-3">
            {/* Editorial View Switch: Transcript vs AI Summary */}
            <div
              className="inline-flex shrink-0 items-center rounded-md border border-[#E6E0D5] bg-[#F3EFE7]/75 p-0.5"
              role="tablist"
              aria-label="右侧阅读视图"
            >
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'transcript'}
                onClick={() => onChangeTab('transcript')}
                className={`rounded px-2.5 py-0.5 text-[11.5px] font-medium transition-colors ${
                  activeTab === 'transcript'
                    ? 'bg-[#FFFFFF] text-[#1F1D1A] shadow-[0_1px_2px_rgba(31,29,26,0.06)]'
                    : 'text-[#645E55] hover:text-[#1F1D1A]'
                }`}
              >
                逐字稿
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'summary'}
                onClick={() => onChangeTab('summary')}
                className={`inline-flex items-center gap-1 rounded px-2.5 py-0.5 text-[11.5px] font-medium transition-colors ${
                  activeTab === 'summary'
                    ? 'bg-[#FFFFFF] text-[#1F1D1A] shadow-[0_1px_2px_rgba(31,29,26,0.06)]'
                    : 'text-[#645E55] hover:text-[#1F1D1A]'
                }`}
              >
                {isSummarizing ? (
                  <Loader2 className="h-3 w-3 animate-spin text-[#A65D37]" />
                ) : (
                  <Sparkles
                    className={`h-3 w-3 ${
                      video.aiSummary || activeTab === 'summary'
                        ? 'text-[#A65D37]'
                        : 'text-[#968E82]'
                    }`}
                  />
                )}
                <span>AI 精读</span>
              </button>
            </div>

            {activeTab === 'transcript' && (
              <div className="flex min-w-0 flex-1 items-center gap-2">
                <Search className="h-3.5 w-3.5 shrink-0 text-[#968E82]" />
                <input
                  ref={searchInputRef}
                  type="text"
                  value={searchQuery}
                  onChange={(e) => {
                    setSearchQuery(e.target.value);
                    setActiveMatchCursor(0);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && matchedIndices.length > 0) {
                      e.preventDefault();
                      handleJumpToSearchMatch(
                        e.shiftKey ? activeMatchCursor - 1 : activeMatchCursor + 1,
                      );
                    } else if (e.key === 'Escape') {
                      e.currentTarget.blur();
                    }
                  }}
                  placeholder="搜索逐字稿 (/)"
                  className="w-full min-w-[70px] bg-transparent text-[13px] text-[#1F1D1A] placeholder:text-[#968E82] focus:outline-none"
                />
              </div>
            )}
          </div>

          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
            {activeTab === 'transcript' && searchQuery.trim() && (
              <div className="flex shrink-0 items-center gap-0.5">
                <span className="font-tabular mr-1 text-[11px] text-[#645E55]">
                  {matchedIndices.length > 0
                    ? `${(activeMatchCursor % matchedIndices.length) + 1}/${matchedIndices.length}`
                    : '0/0'}
                </span>
                <button
                  type="button"
                  disabled={matchedIndices.length === 0}
                  onClick={() => handleJumpToSearchMatch(activeMatchCursor - 1)}
                  aria-label="上一个匹配"
                  className="rounded p-1 text-[#645E55] hover:bg-[#F3EFE7] hover:text-[#1F1D1A] disabled:opacity-40"
                >
                  <ArrowUp className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  disabled={matchedIndices.length === 0}
                  onClick={() => handleJumpToSearchMatch(activeMatchCursor + 1)}
                  aria-label="下一个匹配"
                  className="rounded p-1 text-[#645E55] hover:bg-[#F3EFE7] hover:text-[#1F1D1A] disabled:opacity-40"
                >
                  <ArrowDown className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery('');
                    setActiveMatchCursor(0);
                  }}
                  aria-label="清除搜索"
                  className="rounded p-1 text-[#968E82] hover:bg-[#F3EFE7] hover:text-[#1F1D1A]"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            )}

            {/* Font size toggle (transcript mode) */}
            {activeTab === 'transcript' && (
              <button
                type="button"
                onClick={handleCycleFontScale}
                title={`切换正文字号（当前：${typo.label}）`}
                className="inline-flex items-center gap-0.5 rounded-md px-1.5 py-1 text-[11px] font-medium text-[#645E55] transition-colors hover:bg-[#F3EFE7] hover:text-[#1F1D1A]"
              >
                <Type className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">{typo.label}</span>
              </button>
            )}

            {/* Export dropdown */}
            <div ref={exportMenuRef} className="relative">
              <button
                type="button"
                onClick={() => setExportMenuOpen((o) => !o)}
                title="复制或导出文稿"
                className="inline-flex items-center gap-1 rounded-md px-1.5 py-1 text-[11px] font-medium text-[#645E55] transition-colors hover:bg-[#F3EFE7] hover:text-[#1F1D1A]"
              >
                {copiedFeedback ? (
                  <Check className="h-3.5 w-3.5 text-[#5F7A61]" />
                ) : (
                  <Download className="h-3.5 w-3.5" />
                )}
              </button>

              {exportMenuOpen && (
                <div className="absolute top-full right-0 z-30 mt-1.5 w-44 rounded-md border border-[#E6E0D5] bg-[#FFFFFF] py-1 text-[12.5px] text-[#1F1D1A] shadow-[0_8px_24px_rgba(31,29,26,0.1)]">
                  {video.aiSummary && (
                    <button
                      type="button"
                      onClick={() => void handleCopySummaryOnly()}
                      className="block w-full px-3 py-1.5 text-left transition-colors hover:bg-[#F3EFE7]"
                    >
                      复制 AI 精读总结
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => void handleCopyMarkdown()}
                    className="block w-full px-3 py-1.5 text-left transition-colors hover:bg-[#F3EFE7]"
                  >
                    {video.aiSummary ? '复制完整 Markdown' : '复制 Markdown'}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDownload('markdown')}
                    className="block w-full px-3 py-1.5 text-left transition-colors hover:bg-[#F3EFE7]"
                  >
                    下载 Markdown (.md)
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDownload('srt')}
                    className="block w-full px-3 py-1.5 text-left transition-colors hover:bg-[#F3EFE7]"
                  >
                    下载字幕 (.srt)
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDownload('text')}
                    className="block w-full px-3 py-1.5 text-left transition-colors hover:bg-[#F3EFE7]"
                  >
                    下载纯文本 (.txt)
                  </button>
                </div>
              )}
            </div>

            {/* Translation mode toggle (transcript mode) */}
            {activeTab === 'transcript' && showTranslationControls && (
              <div className="flex items-center gap-1.5">
                {isTranslating && (
                  <div className="flex items-center gap-1.5">
                    <span className="font-tabular inline-flex items-center gap-1 text-[11px] text-[#A65D37]">
                      <Loader2 className="h-3 w-3 animate-spin" />
                      <span>
                        {totalCount > 0
                          ? `${translatedCount}/${totalCount}`
                          : `${translationProgress}%`}
                      </span>
                    </span>
                    <button
                      type="button"
                      onClick={onCancelTranslation}
                      className="text-[11px] text-[#968E82] hover:text-[#9F3A32]"
                    >
                      取消
                    </button>
                  </div>
                )}
                <div
                  className="inline-flex items-center rounded-md border border-[#E6E0D5] bg-[#F3EFE7]/75 p-0.5"
                  role="group"
                  aria-label="字幕语言模式"
                >
                  {LANG_OPTIONS.map((opt) => {
                    const active = langMode === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() => onChangeLangMode(opt.value)}
                        className={`rounded px-2 py-0.5 text-[11px] font-medium transition-colors ${
                          active
                            ? 'bg-[#FFFFFF] text-[#1F1D1A] shadow-[0_1px_2px_rgba(31,29,26,0.06)]'
                            : 'text-[#645E55] hover:text-[#1F1D1A]'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          {(isTranslating || isSummarizing) && (
            <div className="absolute right-0 bottom-0 left-0 h-[2px] bg-[#EDE8DF]">
              <div
                className="h-full bg-[#A65D37] transition-all duration-300"
                style={{ width: `${Math.min(99, barProgressPct)}%` }}
              />
            </div>
          )}
        </div>

        {/* AI Summary Pane */}
        {activeTab === 'summary' && (
          <SummaryPane
            video={video}
            demoMode={demoMode}
            currentTime={currentTime}
            isSummarizing={isSummarizing}
            summarizeStageLabel={summarizeStageLabel}
            summarizeProgress={summarizeProgress}
            summarizeError={summarizeError}
            onTriggerSummarize={onTriggerSummarize}
            onCancelSummarize={onCancelSummarize}
            onDismissSummarizeError={onDismissSummarizeError}
            onRestoreNativeChapters={onRestoreNativeChapters}
            onSeekToTime={onSeekToTime}
            onJumpToTranscriptTime={onJumpToTranscriptTime}
          />
        )}

        {activeTab === 'transcript' && translationError && (
          <div
            role="alert"
            className="mx-5 mt-3 flex min-w-0 items-start justify-between gap-2 rounded-md border border-[#E5C6C2] bg-[#FBF0EE] px-3.5 py-2.5 text-[12.5px] text-[#9F3A32] sm:mx-10"
          >
            <div className="flex min-w-0 flex-1 items-start gap-2">
              <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span className="font-tabular max-h-28 min-w-0 flex-1 overflow-y-auto whitespace-pre-wrap [overflow-wrap:anywhere] leading-relaxed">
                {translationError}
              </span>
            </div>
            <button
              type="button"
              onClick={onDismissTranslationError}
              aria-label="关闭翻译错误提示"
              className="shrink-0 rounded p-0.5 hover:bg-[#9F3A32]/10"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        <div
          ref={containerRef}
          onScroll={handleContainerScroll}
          onWheel={markUserScrollInteraction}
          onTouchMove={markUserScrollInteraction}
          className={`paper-scroll flex-1 overflow-y-auto px-5 pt-6 pb-[58vh] sm:px-10 ${
            activeTab === 'transcript' ? '' : 'hidden'
          }`}
        >
          <div className="mx-auto max-w-[66ch] space-y-1">
            {segments.map((segment, index) => {
              const isActive = index === activeIndex;
              const hasTranslation = Boolean(segment.translatedText);
              const chapterHeading = chapterMap.get(index);

              return (
                <div key={segment.id}>
                  {chapterHeading && (
                    <div
                      className={`flex items-baseline gap-3 border-b border-[#E6E0D5] pb-2 ${
                        index === 0 ? 'mb-3 pt-1' : 'mt-8 mb-3 pt-2'
                      }`}
                    >
                      <span className="font-tabular shrink-0 text-[11px] font-medium text-[#A65D37]">
                        {formatTime(chapterHeading.startSec)}
                      </span>
                      <h3 className="font-editorial text-[16px] font-semibold text-[#1F1D1A]">
                        {chapterHeading.title}
                      </h3>
                    </div>
                  )}

                  <div
                    ref={(node) => {
                      itemRefs.current[index] = node;
                    }}
                    role="button"
                    tabIndex={0}
                    onClick={() => {
                      userScrollPauseUntilRef.current = 0;
                      isUserBrowsingAwayRef.current = false;
                      setShowReturnPill(false);
                      onSeekFromClick(segment.startSec, index);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        userScrollPauseUntilRef.current = 0;
                        isUserBrowsingAwayRef.current = false;
                        setShowReturnPill(false);
                        onSeekFromClick(segment.startSec, index);
                      }
                    }}
                    className={`group relative -mx-4 grid cursor-pointer grid-cols-[52px_1fr] gap-3.5 rounded-sm px-4 py-3.5 transition-colors sm:gap-5 ${
                      isActive
                        ? 'bg-[#F5EEDB]'
                        : 'hover:bg-[#F3EFE7]/70'
                    }`}
                  >
                    <span
                      aria-hidden="true"
                      className={`absolute top-2.5 bottom-2.5 left-0 w-[2px] rounded-full transition-opacity ${
                        isActive
                          ? 'bg-[#A65D37] opacity-100'
                          : 'opacity-0'
                      }`}
                    />

                    <span
                      className={`font-tabular pt-1 text-[12px] leading-none transition-colors ${
                        isActive
                          ? 'font-medium text-[#A65D37]'
                          : 'text-[#968E82] group-hover:text-[#645E55]'
                      }`}
                    >
                      {formatTime(segment.startSec)}
                    </span>

                    <div className="space-y-2">
                      {langMode === 'zh' && hasTranslation ? (
                        <p
                          className={`${typo.primary} transition-colors ${
                            isActive ? 'text-[#1F1D1A]' : 'text-[#3A3631]'
                          }`}
                        >
                          {highlightText(segment.translatedText!, searchQuery)}
                        </p>
                      ) : (
                        <>
                          <p
                            className={`${typo.primary} transition-colors ${
                              isActive ? 'text-[#1F1D1A]' : 'text-[#3A3631]'
                            }`}
                          >
                            {highlightText(segment.text, searchQuery)}
                          </p>
                          {langMode === 'bilingual' && hasTranslation && (
                            <p
                              className={`${typo.secondary} transition-colors ${
                                isActive ? 'text-[#3D3730]' : 'text-[#645E55]'
                              }`}
                            >
                              {highlightText(segment.translatedText!, searchQuery)}
                            </p>
                          )}
                          {langMode !== 'original' && !hasTranslation && isTranslating && (
                            <p className="text-[12.5px] text-[#968E82]">
                              翻译中…
                            </p>
                          )}
                        </>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {activeTab === 'transcript' && showReturnPill && activeSegment && (
          <div className="pointer-events-none absolute right-6 bottom-6 z-20">
            <button
              type="button"
              onClick={handleReturnToPlaying}
              className="pointer-events-auto inline-flex items-center gap-1.5 rounded-full border border-[#E6E0D5] bg-[#FFFFFF]/95 px-3.5 py-1.5 text-[12px] font-medium text-[#1F1D1A] shadow-[0_4px_14px_rgba(31,29,26,0.08)] backdrop-blur-sm transition-all hover:border-[#A65D37] hover:text-[#A65D37]"
            >
              <LocateFixed className="h-3.5 w-3.5 text-[#A65D37]" />
              <span>{isPlaying ? '回到当前播放' : '回到定位'}</span>
              <span className="font-tabular text-[#645E55]">
                {formatTime(activeSegment.startSec)}
              </span>
            </button>
          </div>
        )}
      </section>
    );
  },
);
