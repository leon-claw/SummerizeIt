'use client';

import {
  ExternalLink,
  Headphones,
  ListTree,
  Loader2,
  Pause,
  Play,
  Sparkles,
} from 'lucide-react';
import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from 'react';
import { formatTime, type VideoDetail } from '@summarizeit/shared';
import { withBasePath } from '../api/client';

export interface VideoPlayerHandle {
  seekTo: (sec: number) => void;
  seekBy: (deltaSec: number) => void;
  togglePlay: () => void;
}

export interface SyncStatus {
  mode: 'following' | 'jumped' | 'paused';
  seekTimeSec?: number;
}

interface VideoPlayerProps {
  video: VideoDetail;
  demoMode?: boolean;
  isSummarizing?: boolean;
  currentTime: number;
  initialSeekSec: number;
  isPlaying: boolean;
  syncStatus: SyncStatus;
  desktopWidthPct: number;
  disablePointerEvents?: boolean;
  onTimeUpdate: (timeSec: number) => void;
  onPlayingChange: (playing: boolean) => void;
  onSelectChapter: (startSec: number) => void;
  onAutoGenerateChapters?: () => void;
}

interface YTPlayerInstance {
  seekTo: (seconds: number, allowSeekAhead: boolean) => void;
  playVideo: () => void;
  pauseVideo: () => void;
  getCurrentTime: () => number;
  getPlayerState: () => number;
  destroy: () => void;
}

interface YTNamespace {
  Player: new (
    el: HTMLElement | string,
    options: {
      videoId: string;
      playerVars?: Record<string, number | string>;
      events?: {
        onReady?: (event: { target: YTPlayerInstance }) => void;
        onStateChange?: (event: { data: number }) => void;
      };
    },
  ) => YTPlayerInstance;
}

declare global {
  interface Window {
    YT?: YTNamespace;
    onYouTubeIframeAPIReady?: () => void;
  }
}

let ytApiPromise: Promise<YTNamespace> | null = null;

function loadYouTubeIframeApi(): Promise<YTNamespace> {
  if (window.YT?.Player) {
    return Promise.resolve(window.YT);
  }
  if (ytApiPromise) return ytApiPromise;

  ytApiPromise = new Promise((resolve) => {
    const prevReady = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      prevReady?.();
      if (window.YT) resolve(window.YT);
    };

    const existingScript = document.querySelector(
      'script[src="https://www.youtube.com/iframe_api"]',
    );
    if (!existingScript) {
      const tag = document.createElement('script');
      tag.src = 'https://www.youtube.com/iframe_api';
      tag.async = true;
      document.head.appendChild(tag);
    }
  });

  return ytApiPromise;
}

export const VideoPlayer = forwardRef<VideoPlayerHandle, VideoPlayerProps>(
  function VideoPlayer(
    {
      video,
      demoMode = false,
      isSummarizing = false,
      currentTime,
      initialSeekSec,
      isPlaying,
      syncStatus,
      desktopWidthPct,
      disablePointerEvents = false,
      onTimeUpdate,
      onPlayingChange,
      onSelectChapter,
      onAutoGenerateChapters,
    },
    ref,
  ) {
    const videoElRef = useRef<HTMLMediaElement | null>(null);
    const ytHostRef = useRef<HTMLDivElement>(null);
    const ytPlayerRef = useRef<YTPlayerInstance | null>(null);
    const initialPosAppliedRef = useRef(false);

    // Seek guard prevents YouTube IFrame API's lagging getCurrentTime() from snapping highlight back
    const seekGuardUntilRef = useRef<number>(0);
    const seekTargetRef = useRef<number | null>(null);
    const currentTimeRef = useRef<number>(currentTime);
    currentTimeRef.current = currentTime;

    const [ytReady, setYtReady] = useState(false);

    const isYouTube = Boolean(video.youtubeVideoId);
    const resolvedMediaUrl = video.mediaUrl ? withBasePath(video.mediaUrl) : undefined;
    const resolvedPosterUrl = video.thumbnailUrl
      ? withBasePath(video.thumbnailUrl)
      : undefined;
    const isNativeMedia = !isYouTube && Boolean(resolvedMediaUrl);
    const isAudioOnly =
      isNativeMedia &&
      video.sourceType === 'local' &&
      !video.thumbnailUrl &&
      /\.(mp3|m4a|wav|ogg|flac|aac)$/i.test(video.title);

    useEffect(() => {
      if (!video.youtubeVideoId) return;

      let disposed = false;
      setYtReady(false);

      void loadYouTubeIframeApi().then((YT) => {
        if (disposed || !ytHostRef.current) return;

        ytHostRef.current.innerHTML = '';
        const mountEl = document.createElement('div');
        mountEl.className = 'h-full w-full';
        ytHostRef.current.appendChild(mountEl);

        const player = new YT.Player(mountEl, {
          videoId: video.youtubeVideoId!,
          playerVars: {
            start: Math.floor(initialSeekSec),
            rel: 0,
            modestbranding: 1,
          },
          events: {
            onReady: () => {
              if (!disposed) {
                ytPlayerRef.current = player;
                setYtReady(true);
              }
            },
            onStateChange: (event) => {
              if (disposed) return;
              if (event.data === 1) {
                onPlayingChange(true);
              } else if (event.data === 2 || event.data === 0) {
                onPlayingChange(false);
              }
            },
          },
        });
      });

      return () => {
        disposed = true;
        ytPlayerRef.current?.destroy();
        ytPlayerRef.current = null;
      };
    }, [video.id, video.youtubeVideoId]);

    useEffect(() => {
      if (!isYouTube || !ytReady || !isPlaying) return;

      const timer = window.setInterval(() => {
        const t = ytPlayerRef.current?.getCurrentTime();
        if (typeof t !== 'number' || !Number.isFinite(t)) return;

        if (performance.now() < seekGuardUntilRef.current && seekTargetRef.current !== null) {
          if (Math.abs(t - seekTargetRef.current) <= 1.8) {
            seekGuardUntilRef.current = 0;
            seekTargetRef.current = null;
          } else {
            return;
          }
        }
        onTimeUpdate(t);
      }, 200);

      return () => window.clearInterval(timer);
    }, [isYouTube, ytReady, isPlaying, onTimeUpdate]);

    useEffect(() => {
      initialPosAppliedRef.current = false;
    }, [video.id]);

    const applySeek = (sec: number) => {
      const clamped = Math.max(
        0,
        video.durationSec > 0 ? Math.min(video.durationSec, sec) : sec,
      );
      seekTargetRef.current = clamped;
      seekGuardUntilRef.current = performance.now() + 800;

      if (isYouTube && ytPlayerRef.current) {
        ytPlayerRef.current.seekTo(clamped, true);
        onTimeUpdate(clamped);
        return;
      }
      if (isNativeMedia && videoElRef.current) {
        videoElRef.current.currentTime = clamped;
        onTimeUpdate(clamped);
        return;
      }
      onTimeUpdate(clamped);
    };

    useImperativeHandle(
      ref,
      () => ({
        seekTo: applySeek,
        seekBy: (deltaSec: number) => {
          applySeek(currentTimeRef.current + deltaSec);
        },
        togglePlay: () => {
          if (isYouTube && ytPlayerRef.current) {
            if (isPlaying) {
              ytPlayerRef.current.pauseVideo();
            } else {
              ytPlayerRef.current.playVideo();
            }
            return;
          }
          if (isNativeMedia && videoElRef.current) {
            if (videoElRef.current.paused) {
              void videoElRef.current.play();
            } else {
              videoElRef.current.pause();
            }
            return;
          }
          onPlayingChange(!isPlaying);
        },
      }),
      [isYouTube, isNativeMedia, isPlaying, video.durationSec, onTimeUpdate, onPlayingChange],
    );

    const chapters = video.chapters ?? [];
    const activeChapterIdx = useMemo(() => {
      if (chapters.length === 0) return -1;
      for (let i = chapters.length - 1; i >= 0; i -= 1) {
        if (currentTime >= chapters[i].startSec - 0.5) {
          return i;
        }
      }
      return 0;
    }, [chapters, currentTime]);

    return (
      <aside
        style={{ ['--left-pane-w' as string]: `${desktopWidthPct}%` }}
        className="flex shrink-0 flex-col border-b border-[#E6E0D5] bg-[#FAF8F4] px-5 py-4 lg:h-full lg:w-[var(--left-pane-w)] lg:overflow-hidden lg:border-b-0 lg:px-7 lg:py-6"
      >
        <div
          className={`relative w-full shrink-0 overflow-hidden rounded-lg shadow-[0_6px_24px_rgba(31,29,26,0.08)] ${
            isAudioOnly
              ? 'border border-[#E6E0D5] bg-[#F3EFE7] p-5'
              : 'aspect-video border border-[#2F2B26] bg-[#211E1B]'
          } ${disablePointerEvents ? 'pointer-events-none' : ''}`}
        >
          {isYouTube ? (
            <div ref={ytHostRef} className="h-full w-full" />
          ) : isAudioOnly ? (
            <div className="space-y-4">
              <div className="flex items-center gap-3">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#FAF8F4] text-[#A65D37] shadow-xs">
                  <Headphones className="h-5 w-5" />
                </span>
                <div className="min-w-0">
                  <p className="font-editorial truncate text-[16px] font-medium text-[#1F1D1A]">
                    {video.title}
                  </p>
                  <p className="font-tabular text-[12px] text-[#645E55]">
                    {formatTime(currentTime)} / {formatTime(video.durationSec)}
                  </p>
                </div>
              </div>
              <audio
                ref={(node) => {
                  videoElRef.current = node;
                }}
                key={resolvedMediaUrl}
                src={resolvedMediaUrl}
                controls
                preload="metadata"
                onLoadedMetadata={() => {
                  if (
                    !initialPosAppliedRef.current &&
                    videoElRef.current &&
                    initialSeekSec > 0
                  ) {
                    initialPosAppliedRef.current = true;
                    videoElRef.current.currentTime = initialSeekSec;
                  }
                }}
                onTimeUpdate={() => {
                  if (!videoElRef.current) return;
                  const t = videoElRef.current.currentTime;
                  if (
                    performance.now() < seekGuardUntilRef.current &&
                    seekTargetRef.current !== null &&
                    Math.abs(t - seekTargetRef.current) > 1.8
                  ) {
                    return;
                  }
                  onTimeUpdate(t);
                }}
                onPlay={() => onPlayingChange(true)}
                onPause={() => onPlayingChange(false)}
                onEnded={() => onPlayingChange(false)}
                className="w-full"
              />
            </div>
          ) : isNativeMedia ? (
            <video
              ref={(node) => {
                videoElRef.current = node;
              }}
              key={resolvedMediaUrl}
              src={resolvedMediaUrl}
              poster={resolvedPosterUrl}
              controls
              playsInline
              preload="metadata"
              onLoadedMetadata={() => {
                if (
                  !initialPosAppliedRef.current &&
                  videoElRef.current &&
                  initialSeekSec > 0
                ) {
                  initialPosAppliedRef.current = true;
                  videoElRef.current.currentTime = initialSeekSec;
                }
              }}
              onTimeUpdate={() => {
                if (!videoElRef.current) return;
                const t = videoElRef.current.currentTime;
                if (
                  performance.now() < seekGuardUntilRef.current &&
                  seekTargetRef.current !== null &&
                  Math.abs(t - seekTargetRef.current) > 1.8
                ) {
                  return;
                }
                onTimeUpdate(t);
              }}
              onPlay={() => onPlayingChange(true)}
              onPause={() => onPlayingChange(false)}
              onEnded={() => onPlayingChange(false)}
              className="h-full w-full bg-[#211E1B] object-contain"
            />
          ) : (
            <div className="flex h-full w-full flex-col justify-between p-5 text-[#FAF8F4]">
              <div className="flex items-center justify-between text-[12px] text-[#B8AFA1]">
                <span>{video.sourceLabel}</span>
                <span className="font-tabular">
                  {formatTime(currentTime)} / {formatTime(video.durationSec)}
                </span>
              </div>

              <div className="my-auto space-y-3 text-center">
                <p className="font-editorial text-[17px] text-[#FAF8F4]">
                  {video.title}
                </p>
                {video.sourceUrl && (
                  <a
                    href={video.sourceUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 rounded-md border border-[#FAF8F4]/25 bg-[#FAF8F4]/10 px-3 py-1.5 text-[12px] text-[#FAF8F4] transition-colors hover:bg-[#FAF8F4]/20"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                    <span>打开原视频页</span>
                  </a>
                )}
              </div>

              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => onPlayingChange(!isPlaying)}
                  aria-label={isPlaying ? '暂停' : '播放'}
                  className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded bg-[#FAF8F4]/15 text-[#FAF8F4] hover:bg-[#FAF8F4]/25"
                >
                  {isPlaying ? (
                    <Pause className="h-3.5 w-3.5" />
                  ) : (
                    <Play className="h-3.5 w-3.5" />
                  )}
                </button>
                <input
                  type="range"
                  min={0}
                  max={Math.max(1, video.durationSec)}
                  value={Math.min(currentTime, Math.max(1, video.durationSec))}
                  onChange={(e) => onTimeUpdate(Number(e.target.value))}
                  className="h-1 flex-1 accent-[#A65D37]"
                />
              </div>
            </div>
          )}
        </div>

        {/* Title, metadata & live bi-directional sync status */}
        <div className="mt-4 hidden shrink-0 border-t border-[#E6E0D5] pt-4 lg:block">
          <h2 className="font-editorial text-[18px] leading-snug font-medium text-[#1F1D1A]">
            {video.title}
          </h2>

          <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 text-[12px] text-[#645E55]">
            <div className="flex flex-wrap items-center gap-1.5">
              <span>{video.channel || video.sourceLabel}</span>
              <span className="text-[#C5BCA9]" aria-hidden="true">
                ·
              </span>
              <span className="font-tabular">{video.segmentCount} 段</span>
              {video.durationSec > 0 && (
                <>
                  <span className="text-[#C5BCA9]" aria-hidden="true">
                    ·
                  </span>
                  <span className="font-tabular">{formatTime(video.durationSec)}</span>
                </>
              )}
              {video.timestampSource === 'estimated' && (
                <>
                  <span className="text-[#C5BCA9]" aria-hidden="true">
                    ·
                  </span>
                  <span className="text-[#968E82]">估算时间轴</span>
                </>
              )}
            </div>

            <div className="flex items-center gap-1.5">
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  syncStatus.mode === 'jumped'
                    ? 'bg-[#A65D37]'
                    : syncStatus.mode === 'following'
                      ? 'bg-[#5F7A61]'
                      : 'bg-[#C5BCA9]'
                }`}
              />
              <span className="font-tabular text-[12px] text-[#645E55]">
                {syncStatus.mode === 'jumped'
                  ? `已同步 · ${formatTime(syncStatus.seekTimeSec ?? currentTime)}`
                  : syncStatus.mode === 'following'
                    ? '跟随播放'
                    : '已暂停'}
              </span>
            </div>
          </div>
        </div>

        {/* Interactive Chapter Outline (with AI auto-chapter action) */}
        {chapters.length > 0 ? (
          <div className="mt-4 hidden min-h-0 flex-1 flex-col border-t border-[#E6E0D5] pt-3.5 lg:flex">
            <div className="mb-2 flex shrink-0 items-center justify-between gap-2 text-[12px] text-[#645E55]">
              <div className="flex items-center gap-1.5">
                <ListTree className="h-3.5 w-3.5 text-[#968E82]" />
                <span className="font-medium">章节目录</span>
                {video.chaptersSource === 'ai' && (
                  <span className="rounded bg-[#F7EBE4] px-1.5 py-0.5 text-[10px] leading-none font-medium text-[#A65D37]">
                    AI
                  </span>
                )}
              </div>
              <div className="flex items-center gap-2">
                {!demoMode && onAutoGenerateChapters && (
                  <button
                    type="button"
                    disabled={isSummarizing}
                    onClick={onAutoGenerateChapters}
                    title={
                      video.chaptersSource === 'ai'
                        ? '使用 AI 重新划分章节'
                        : '使用 AI 重新划分章节（保留原章节备份）'
                    }
                    className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] text-[#968E82] transition-colors hover:bg-[#F3EFE7] hover:text-[#A65D37] disabled:opacity-50"
                  >
                    {isSummarizing ? (
                      <Loader2 className="h-3 w-3 animate-spin text-[#A65D37]" />
                    ) : (
                      <Sparkles className="h-3 w-3" />
                    )}
                    <span>{isSummarizing ? '生成中' : 'AI 分章'}</span>
                  </button>
                )}
                <span className="font-tabular text-[11px] text-[#968E82]">
                  {chapters.length}
                </span>
              </div>
            </div>

            <nav
              aria-label="视频章节目录"
              className="paper-scroll flex-1 space-y-0.5 overflow-y-auto pr-1"
            >
              {chapters.map((chapter, idx) => {
                const active = idx === activeChapterIdx;
                return (
                  <button
                    key={`${chapter.startSec}-${chapter.title}-${idx}`}
                    type="button"
                    onClick={() => onSelectChapter(chapter.startSec)}
                    className={`relative flex w-full items-baseline gap-2.5 rounded-sm px-2.5 py-1.5 text-left text-[13px] transition-colors ${
                      active
                        ? 'bg-[#F5EEDB] font-medium text-[#1F1D1A]'
                        : 'text-[#645E55] hover:bg-[#F3EFE7] hover:text-[#1F1D1A]'
                    }`}
                  >
                    {active && (
                      <span
                        aria-hidden="true"
                        className="absolute top-1.5 bottom-1.5 left-0 w-[2px] rounded-full bg-[#A65D37]"
                      />
                    )}
                    <span
                      className={`font-tabular shrink-0 text-[11px] ${
                        active ? 'text-[#A65D37]' : 'text-[#968E82]'
                      }`}
                    >
                      {formatTime(chapter.startSec)}
                    </span>
                    <span className="truncate">{chapter.title}</span>
                  </button>
                );
              })}
            </nav>
          </div>
        ) : (
          !demoMode &&
          onAutoGenerateChapters && (
            <div className="mt-4 hidden shrink-0 items-center justify-between border-t border-[#E6E0D5] pt-3.5 text-[12px] lg:flex">
              <span className="inline-flex items-center gap-1.5 text-[#968E82]">
                <ListTree className="h-3.5 w-3.5" />
                <span>暂无章节目录</span>
              </span>
              <button
                type="button"
                disabled={isSummarizing}
                onClick={onAutoGenerateChapters}
                className="inline-flex items-center gap-1 rounded px-2 py-1 text-[12px] font-medium text-[#A65D37] transition-colors hover:bg-[#F7EBE4] disabled:opacity-60"
              >
                {isSummarizing ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Sparkles className="h-3.5 w-3.5" />
                )}
                <span>{isSummarizing ? 'AI 分章中…' : 'AI 自动分章'}</span>
              </button>
            </div>
          )
        )}
      </aside>
    );
  },
);
