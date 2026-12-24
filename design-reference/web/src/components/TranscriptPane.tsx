import { ArrowDown, ArrowUp, Loader2, LocateFixed, Search, X } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { TranscriptLangMode, TranscriptSegment } from '../types';
import { formatTime } from '../utils/time';

export type SyncOrigin = 'init' | 'playback' | 'scroll' | 'click';

interface TranscriptPaneProps {
  segments: TranscriptSegment[];
  videoLanguage: 'zh' | 'en';
  langMode: TranscriptLangMode;
  isTranslating: boolean;
  translationProgress: number;
  activeIndex: number;
  lastOrigin: SyncOrigin;
  isPlaying: boolean;
  onChangeLangMode: (mode: TranscriptLangMode) => void;
  onSeekFromScroll: (timeSec: number, index: number) => void;
  onSeekFromClick: (timeSec: number, index: number) => void;
}

const LANG_OPTIONS: { value: TranscriptLangMode; label: string }[] = [
  { value: 'original', label: '原文' },
  { value: 'bilingual', label: '双语' },
  { value: 'zh', label: '中文' },
];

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

export function TranscriptPane({
  segments,
  videoLanguage,
  langMode,
  isTranslating,
  translationProgress,
  activeIndex,
  lastOrigin,
  isPlaying,
  onChangeLangMode,
  onSeekFromScroll,
  onSeekFromClick,
}: TranscriptPaneProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const itemRefs = useRef<(HTMLDivElement | null)[]>([]);

  const programmaticScrollUntilRef = useRef<number>(0);
  const userScrollIntentUntilRef = useRef<number>(0);
  const scrollDebounceRef = useRef<number | null>(null);

  const [scrollPreviewIndex, setScrollPreviewIndex] = useState<number | null>(null);
  const [showReturnPill, setShowReturnPill] = useState(false);

  const [searchQuery, setSearchQuery] = useState('');
  const [activeMatchCursor, setActiveMatchCursor] = useState(0);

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
      programmaticScrollUntilRef.current = performance.now() + (behavior === 'smooth' ? 580 : 120);
      container.scrollTo({ top: targetTop, behavior });
    },
    [],
  );

  // Initial jump when opening a video with saved position
  useEffect(() => {
    if (activeIndex >= 0 && lastOrigin === 'init') {
      scrollToSegment(activeIndex, 'auto');
      setShowReturnPill(false);
    }
  }, [activeIndex, lastOrigin, scrollToSegment]);

  // Forward sync: video playback / scrub moves active segment -> scroll transcript smoothly
  useEffect(() => {
    if (activeIndex < 0 || lastOrigin !== 'playback') return;
    if (performance.now() <= userScrollIntentUntilRef.current) return;

    scrollToSegment(activeIndex, 'smooth');
    setScrollPreviewIndex(null);
    setShowReturnPill(false);
  }, [activeIndex, lastOrigin, scrollToSegment]);

  // Clean up debounce timer on unmount
  useEffect(() => {
    return () => {
      if (scrollDebounceRef.current !== null) {
        window.clearTimeout(scrollDebounceRef.current);
      }
    };
  }, []);

  const markUserScrollIntent = () => {
    userScrollIntentUntilRef.current = performance.now() + 950;
  };

  const updateReturnPillVisibility = useCallback(() => {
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
  }, [activeIndex]);

  const handleContainerScroll = () => {
    updateReturnPillVisibility();

    const now = performance.now();
    if (now <= programmaticScrollUntilRef.current) return;
    if (now > userScrollIntentUntilRef.current) return;

    const container = containerRef.current;
    if (!container || segments.length === 0) return;

    const anchorY = container.scrollTop + container.clientHeight * 0.22;
    let targetIndex = 0;
    let bestDist = Number.POSITIVE_INFINITY;

    for (let i = 0; i < segments.length; i += 1) {
      const el = itemRefs.current[i];
      if (!el) continue;
      const top = el.offsetTop;
      const bottom = top + el.offsetHeight;

      if (anchorY >= top && anchorY <= bottom) {
        targetIndex = i;
        break;
      }

      const dist = Math.abs(top - anchorY);
      if (dist < bestDist) {
        bestDist = dist;
        targetIndex = i;
      }
    }

    setScrollPreviewIndex(targetIndex);

    if (scrollDebounceRef.current !== null) {
      window.clearTimeout(scrollDebounceRef.current);
    }

    const chosenSeg = segments[targetIndex];
    if (!chosenSeg) return;

    scrollDebounceRef.current = window.setTimeout(() => {
      setScrollPreviewIndex(null);
      onSeekFromScroll(chosenSeg.startSec, targetIndex);
    }, 90);
  };

  const handleJumpToSearchMatch = (cursor: number) => {
    if (matchedIndices.length === 0) return;
    const normalized =
      ((cursor % matchedIndices.length) + matchedIndices.length) %
      matchedIndices.length;
    setActiveMatchCursor(normalized);
    const targetIdx = matchedIndices[normalized];
    scrollToSegment(targetIdx, 'smooth');
    const seg = segments[targetIdx];
    if (seg) {
      onSeekFromClick(seg.startSec, targetIdx);
    }
  };

  const handleReturnToPlaying = () => {
    userScrollIntentUntilRef.current = 0;
    setScrollPreviewIndex(null);
    if (activeIndex >= 0) {
      scrollToSegment(activeIndex, 'smooth');
      setShowReturnPill(false);
    }
  };

  const activeSegment = activeIndex >= 0 ? segments[activeIndex] : undefined;

  return (
    <section className="relative flex min-h-0 flex-1 flex-col bg-[#FAF8F4] lg:w-[56%]">
      {/* Sticky Minimal In-Transcript Search & Language Mode Bar */}
      <div className="sticky top-0 z-10 relative flex h-11 shrink-0 items-center justify-between gap-3 border-b border-[#E6E0D5] bg-[#FAF8F4]/95 px-5 backdrop-blur-sm sm:px-10">
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <Search className="h-3.5 w-3.5 shrink-0 text-[#968E82]" />
          <input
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
              }
            }}
            placeholder="搜索逐字稿关键词…"
            className="w-full bg-transparent text-[13px] text-[#1F1D1A] placeholder:text-[#968E82] focus:outline-none"
          />
        </div>

        <div className="flex shrink-0 items-center gap-2.5">
          {searchQuery.trim() && (
            <div className="flex shrink-0 items-center gap-1">
              <span className="font-tabular text-[11px] text-[#645E55]">
                {matchedIndices.length > 0
                  ? `${(activeMatchCursor % matchedIndices.length) + 1} / ${matchedIndices.length}`
                  : '0 / 0'}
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

          {videoLanguage === 'en' && (
            <div className="flex items-center gap-2">
              {isTranslating && (
                <span className="font-tabular inline-flex items-center gap-1 text-[11px] text-[#A65D37]">
                  <Loader2 className="h-3 w-3 animate-spin" />
                  <span>{translationProgress}%</span>
                </span>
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

        {isTranslating && (
          <div className="absolute right-0 bottom-0 left-0 h-[2px] bg-[#EDE8DF]">
            <div
              className="h-full bg-[#A65D37] transition-all duration-300"
              style={{ width: `${translationProgress}%` }}
            />
          </div>
        )}
      </div>

      {/* Scrollable Paper Reading Stream */}
      <div
        ref={containerRef}
        onScroll={handleContainerScroll}
        onWheel={markUserScrollIntent}
        onTouchMove={markUserScrollIntent}
        onPointerDown={markUserScrollIntent}
        onKeyDown={(e) => {
          if (['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End'].includes(e.key)) {
            markUserScrollIntent();
          }
        }}
        className="paper-scroll flex-1 overflow-y-auto px-5 pt-7 pb-[58vh] sm:px-10"
      >
        <div className="mx-auto max-w-[66ch] space-y-1">
          {segments.map((segment, index) => {
            const isActive = index === activeIndex;
            const isPreview = scrollPreviewIndex === index && !isActive;
            const hasTranslation = Boolean(segment.translatedText);

            return (
              <div
                key={segment.id}
                ref={(node) => {
                  itemRefs.current[index] = node;
                }}
                role="button"
                tabIndex={0}
                onClick={() => {
                  if (scrollDebounceRef.current !== null) {
                    window.clearTimeout(scrollDebounceRef.current);
                    scrollDebounceRef.current = null;
                  }
                  userScrollIntentUntilRef.current = 0;
                  setScrollPreviewIndex(null);
                  onSeekFromClick(segment.startSec, index);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onSeekFromClick(segment.startSec, index);
                  }
                }}
                className={`group relative -mx-4 grid cursor-pointer grid-cols-[54px_1fr] gap-3.5 rounded-sm px-4 py-3.5 transition-colors sm:gap-5 ${
                  isActive
                    ? 'bg-[#F5EEDB]'
                    : isPreview
                      ? 'bg-[#F3EFE7]'
                      : 'hover:bg-[#F3EFE7]/70'
                }`}
              >
                {/* Left Bookmark Accent Rule */}
                <span
                  aria-hidden="true"
                  className={`absolute top-2.5 bottom-2.5 left-0 w-[2px] rounded-full transition-opacity ${
                    isActive
                      ? 'bg-[#A65D37] opacity-100'
                      : isPreview
                        ? 'bg-[#A65D37]/45 opacity-100'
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

                <div className="space-y-1.5">
                  {langMode === 'zh' && hasTranslation ? (
                    <p
                      className={`text-[16px] leading-[1.82] transition-colors ${
                        isActive ? 'text-[#1F1D1A]' : 'text-[#3A3631]'
                      }`}
                    >
                      {highlightText(segment.translatedText!, searchQuery)}
                    </p>
                  ) : (
                    <>
                      <p
                        className={`text-[16px] leading-[1.82] transition-colors ${
                          isActive ? 'text-[#1F1D1A]' : 'text-[#3A3631]'
                        }`}
                      >
                        {highlightText(segment.text, searchQuery)}
                      </p>
                      {langMode === 'bilingual' && hasTranslation && (
                        <p
                          className={`text-[15px] leading-[1.75] transition-colors ${
                            isActive ? 'text-[#3D3730]' : 'text-[#645E55]'
                          }`}
                        >
                          {highlightText(segment.translatedText!, searchQuery)}
                        </p>
                      )}
                    </>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Gentle Floating Pill When Scrolled Away From Active Playback */}
      {showReturnPill && activeSegment && (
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
}
