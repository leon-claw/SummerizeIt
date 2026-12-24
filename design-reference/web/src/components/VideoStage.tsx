import { Pause, Play, RotateCcw, RotateCw, Volume2, VolumeX } from 'lucide-react';
import { useMemo, useRef, useState } from 'react';
import type { SyncState, VideoRecord } from '../types';
import { findSlideAtTime, formatTime } from '../utils/time';

interface VideoStageProps {
  video: VideoRecord;
  currentTime: number;
  isPlaying: boolean;
  playbackRate: number;
  syncState: SyncState;
  onTogglePlay: () => void;
  onSeek: (timeSec: number) => void;
  onCycleRate: () => void;
}

export function VideoStage({
  video,
  currentTime,
  isPlaying,
  playbackRate,
  syncState,
  onTogglePlay,
  onSeek,
  onCycleRate,
}: VideoStageProps) {
  const [isMuted, setIsMuted] = useState(false);
  const trackRef = useRef<HTMLDivElement>(null);
  const [isScrubbing, setIsScrubbing] = useState(false);

  const activeSlide = useMemo(
    () => findSlideAtTime(video.slides, currentTime),
    [video.slides, currentTime],
  );

  const progressPct =
    video.durationSec > 0
      ? Math.min(100, Math.max(0, (currentTime / video.durationSec) * 100))
      : 0;

  const seekFromPointer = (clientX: number) => {
    const track = trackRef.current;
    if (!track || video.durationSec <= 0) return;
    const rect = track.getBoundingClientRect();
    const ratio = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
    onSeek(ratio * video.durationSec);
  };

  return (
    <aside className="flex flex-col border-b border-[#E6E0D5] bg-[#FAF8F4] px-5 py-4 lg:h-full lg:w-[44%] lg:border-r lg:border-b-0 lg:px-7 lg:py-6">
      {/* 16:9 Interactive Simulated Video Stage */}
      <div
        role="button"
        tabIndex={0}
        aria-label={isPlaying ? '暂停模拟播放' : '开始模拟播放'}
        onClick={onTogglePlay}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            onTogglePlay();
          }
        }}
        className="group relative aspect-video w-full cursor-pointer overflow-hidden rounded-lg border border-[#2F2B26] bg-[#211E1B] shadow-[0_6px_24px_rgba(31,29,26,0.08)] select-none"
      >
        {/* Simulated Keynote / Lecture Canvas */}
        <div className="flex h-full w-full flex-col justify-between p-4 sm:p-6">
          <div className="flex items-center justify-between text-[11px] text-[#B8AFA1]">
            <span className="font-tabular tracking-wide">
              CH.{String(activeSlide?.chapterIndex ?? 1).padStart(2, '0')} · {activeSlide?.chapterTitle}
            </span>
            <span className="flex items-center gap-1.5">
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  isPlaying ? 'animate-pulse bg-[#D48A5E]' : 'bg-[#645E55]'
                }`}
              />
              <span className="font-tabular">{formatTime(currentTime)}</span>
            </span>
          </div>

          <div className="my-auto rounded-md border border-[#3B3630] bg-[#FAF8F4]/[0.96] px-4 py-3.5 text-[#1F1D1A] shadow-sm sm:px-5 sm:py-4">
            <p className="font-editorial text-[16px] leading-snug font-semibold text-[#1F1D1A] sm:text-[18px]">
              {activeSlide?.headline ?? video.title}
            </p>
            {activeSlide && (
              <ul className="mt-2.5 space-y-1.5 border-t border-[#E6E0D5] pt-2.5">
                {activeSlide.points.map((point, idx) => (
                  <li
                    key={point}
                    className="flex items-baseline gap-2 text-[12px] leading-snug text-[#4F4941] sm:text-[12.5px]"
                  >
                    <span className="font-tabular text-[11px] text-[#A65D37]">
                      0{idx + 1}
                    </span>
                    <span>{point}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="flex items-center justify-between text-[11px] text-[#8E867B]">
            <span className="truncate">{video.sourceLabel}</span>
            <span className="font-tabular">
              {playbackRate}x
            </span>
          </div>
        </div>

        {/* Center Pause Indicator */}
        {!isPlaying && (
          <div className="absolute inset-0 flex items-center justify-center bg-[#1F1D1A]/20 transition-opacity">
            <div className="flex h-12 w-12 items-center justify-center rounded-full border border-[#FAF8F4]/30 bg-[#1F1D1A]/80 text-[#FAF8F4] shadow-md transition-transform group-hover:scale-105">
              <Play className="ml-0.5 h-5 w-5 fill-current" />
            </div>
          </div>
        )}
      </div>

      {/* Custom Minimal Controls */}
      <div className="mt-3.5 space-y-2.5">
        <div
          ref={trackRef}
          role="slider"
          aria-label="播放进度"
          aria-valuemin={0}
          aria-valuemax={video.durationSec}
          aria-valuenow={Math.round(currentTime)}
          tabIndex={0}
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId);
            setIsScrubbing(true);
            seekFromPointer(e.clientX);
          }}
          onPointerMove={(e) => {
            if (isScrubbing) {
              seekFromPointer(e.clientX);
            }
          }}
          onPointerUp={() => setIsScrubbing(false)}
          className="group relative flex h-5 cursor-pointer items-center touch-none"
        >
          <div className="relative h-[4px] w-full rounded-full bg-[#E6E0D5] transition-all group-hover:h-[5px]">
            {/* Chapter ticks */}
            {video.slides.slice(1).map((slide) => {
              const leftPct = (slide.startSec / video.durationSec) * 100;
              return (
                <span
                  key={slide.startSec}
                  style={{ left: `${leftPct}%` }}
                  className="absolute top-0 bottom-0 w-px bg-[#FAF8F4]/80"
                />
              );
            })}
            <div
              className="relative h-full rounded-full bg-[#A65D37]"
              style={{ width: `${progressPct}%` }}
            >
              <span className="absolute top-1/2 right-0 h-3 w-3 translate-x-1/2 -translate-y-1/2 rounded-full border border-[#FAF8F4] bg-[#A65D37] opacity-0 shadow-sm transition-opacity group-hover:opacity-100" />
            </div>
          </div>
        </div>

        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={onTogglePlay}
              aria-label={isPlaying ? '暂停' : '播放'}
              className="inline-flex h-8 w-8 items-center justify-center rounded-md bg-[#F3EFE7] text-[#1F1D1A] transition-colors hover:bg-[#E6E0D5]"
            >
              {isPlaying ? (
                <Pause className="h-4 w-4" />
              ) : (
                <Play className="ml-0.5 h-4 w-4 fill-current" />
              )}
            </button>

            <button
              type="button"
              onClick={() => onSeek(Math.max(0, currentTime - 10))}
              title="后退 10 秒"
              className="inline-flex h-8 items-center gap-0.5 rounded-md px-2 text-[12px] text-[#645E55] transition-colors hover:bg-[#F3EFE7] hover:text-[#1F1D1A]"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span className="font-tabular">10</span>
            </button>

            <button
              type="button"
              onClick={() => onSeek(Math.min(video.durationSec, currentTime + 10))}
              title="前进 10 秒"
              className="inline-flex h-8 items-center gap-0.5 rounded-md px-2 text-[12px] text-[#645E55] transition-colors hover:bg-[#F3EFE7] hover:text-[#1F1D1A]"
            >
              <RotateCw className="h-3.5 w-3.5" />
              <span className="font-tabular">10</span>
            </button>

            <span className="font-tabular ml-2 text-[12px] text-[#645E55]">
              {formatTime(currentTime)} <span className="text-[#C5BCA9]">/</span>{' '}
              {formatTime(video.durationSec)}
            </span>
          </div>

          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={onCycleRate}
              className="font-tabular rounded-md px-2 py-1 text-[12px] font-medium text-[#645E55] transition-colors hover:bg-[#F3EFE7] hover:text-[#1F1D1A]"
            >
              {playbackRate}x
            </button>
            <button
              type="button"
              onClick={() => setIsMuted((m) => !m)}
              aria-label={isMuted ? '取消静音' : '静音'}
              className="inline-flex h-8 w-8 items-center justify-center rounded-md text-[#645E55] transition-colors hover:bg-[#F3EFE7] hover:text-[#1F1D1A]"
            >
              {isMuted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
            </button>
          </div>
        </div>
      </div>

      {/* Video Metadata & Sync Indicator */}
      <div className="mt-5 hidden border-t border-[#E6E0D5] pt-4 lg:block">
        <h2 className="font-editorial text-[19px] leading-snug font-medium text-[#1F1D1A]">
          {video.title}
        </h2>

        <div className="mt-3 flex items-center justify-between gap-3 text-[12px] text-[#645E55]">
          <div className="flex items-center gap-2">
            <span>{video.sourceLabel}</span>
            <span className="text-[#C5BCA9]" aria-hidden="true">·</span>
            <span className="font-tabular">{video.segments.length} 段逐字稿</span>
          </div>

          <div className="flex items-center gap-1.5">
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                syncState.mode === 'scroll-seeking'
                  ? 'bg-[#A65D37]'
                  : syncState.mode === 'following'
                    ? 'bg-[#5F7A61]'
                    : 'bg-[#C5BCA9]'
              }`}
            />
            <span className="font-tabular text-[12px] text-[#645E55]">
              {syncState.mode === 'scroll-seeking'
                ? `滚动定位 · ${formatTime(syncState.seekTimeSec ?? currentTime)}`
                : syncState.mode === 'following'
                  ? '跟随播放'
                  : '已暂停'}
            </span>
          </div>
        </div>
      </div>
    </aside>
  );
}
