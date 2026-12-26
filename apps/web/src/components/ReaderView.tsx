'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  findSegmentIndexAtTime,
  type TranscriptLangMode,
  type VideoDetail,
} from '@summarizeit/shared';
import { updateVideoProgress } from '../api/client';
import {
  TranscriptPane,
  type SyncOrigin,
  type TranscriptPaneHandle,
} from './TranscriptPane';
import {
  VideoPlayer,
  type SyncStatus,
  type VideoPlayerHandle,
} from './VideoPlayer';

interface ReaderViewProps {
  video: VideoDetail;
  demoMode?: boolean;
  initialSeekSec: number;
  langMode: TranscriptLangMode;
  isTranslating: boolean;
  translationProgress: number;
  translatedCount: number;
  totalCount: number;
  translationError: string | null;
  onChangeLangMode: (mode: TranscriptLangMode) => void;
  onCancelTranslation: () => void;
  onDismissTranslationError: () => void;
}

export function ReaderView({
  video,
  demoMode = false,
  initialSeekSec,
  langMode,
  isTranslating,
  translationProgress,
  translatedCount,
  totalCount,
  translationError,
  onChangeLangMode,
  onCancelTranslation,
  onDismissTranslationError,
}: ReaderViewProps) {
  const containerRef = useRef<HTMLElement>(null);
  const playerRef = useRef<VideoPlayerHandle>(null);
  const transcriptRef = useRef<TranscriptPaneHandle>(null);

  const [currentTime, setCurrentTime] = useState(initialSeekSec);
  const [isPlaying, setIsPlaying] = useState(false);
  const [lastOrigin, setLastOrigin] = useState<SyncOrigin>('init');
  const [syncStatus, setSyncStatus] = useState<SyncStatus>({ mode: 'paused' });
  const [leftWidthPct, setLeftWidthPct] = useState(44);
  const [isDraggingSplit, setIsDraggingSplit] = useState(false);

  const prevVideoIdRef = useRef<string>(video.id);
  const latestTimeRef = useRef<number>(initialSeekSec);
  const lastSavedTimeRef = useRef<number>(initialSeekSec);
  const syncIndicatorTimerRef = useRef<number | null>(null);

  useEffect(() => {
    try {
      const savedPct = Number(window.localStorage.getItem('summarizeit:split-pct'));
      if (Number.isFinite(savedPct) && savedPct >= 34 && savedPct <= 58) {
        setLeftWidthPct(savedPct);
      }
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    if (prevVideoIdRef.current !== video.id) {
      prevVideoIdRef.current = video.id;
      setCurrentTime(initialSeekSec);
      latestTimeRef.current = initialSeekSec;
      lastSavedTimeRef.current = initialSeekSec;
      setIsPlaying(false);
      setLastOrigin('init');
      setSyncStatus({ mode: 'paused' });
    }
  }, [video.id, initialSeekSec]);

  useEffect(() => {
    if (!demoMode || initialSeekSec > 0) return;
    try {
      const saved = Number(
        window.localStorage.getItem(`summarizeit:demo-progress:${video.id}`),
      );
      if (Number.isFinite(saved) && saved > 0) {
        setCurrentTime(saved);
        latestTimeRef.current = saved;
        lastSavedTimeRef.current = saved;
        playerRef.current?.seekTo(saved);
      }
    } catch {
      // ignore storage errors
    }
  }, [demoMode, initialSeekSec, video.id]);

  const flushProgress = useCallback(
    (force = false) => {
      const pos = Math.round(latestTimeRef.current);
      if (!force && Math.abs(pos - lastSavedTimeRef.current) < 2) return;
      lastSavedTimeRef.current = pos;
      if (demoMode) {
        try {
          window.localStorage.setItem(
            `summarizeit:demo-progress:${video.id}`,
            String(pos),
          );
        } catch {
          // ignore
        }
        return;
      }
      void updateVideoProgress(video.id, pos).catch(() => {});
    },
    [video.id, demoMode],
  );

  useEffect(() => {
    if (!isPlaying) {
      flushProgress(true);
      return;
    }
    const timer = window.setInterval(() => flushProgress(false), 5000);
    return () => window.clearInterval(timer);
  }, [isPlaying, flushProgress]);

  useEffect(() => {
    return () => {
      flushProgress(true);
      if (syncIndicatorTimerRef.current !== null) {
        window.clearTimeout(syncIndicatorTimerRef.current);
      }
    };
  }, [flushProgress]);

  // Fallback clock ONLY for external non-embed URLs without native media stream
  const hasNativeOrYtPlayer = Boolean(video.youtubeVideoId || video.mediaUrl);
  useEffect(() => {
    if (hasNativeOrYtPlayer || !isPlaying) return;

    let lastTick = performance.now();
    const timer = window.setInterval(() => {
      const now = performance.now();
      const delta = (now - lastTick) / 1000;
      lastTick = now;

      setCurrentTime((prev) => {
        const next = prev + delta;
        const limit = video.durationSec > 0 ? video.durationSec : next + 1;
        if (video.durationSec > 0 && next >= limit) {
          setIsPlaying(false);
          setSyncStatus({ mode: 'paused' });
          latestTimeRef.current = limit;
          return limit;
        }
        latestTimeRef.current = next;
        return next;
      });
      setLastOrigin('playback');
    }, 200);

    return () => window.clearInterval(timer);
  }, [hasNativeOrYtPlayer, isPlaying, video.durationSec]);

  // Keyboard shortcuts: Space (play/pause), Left/Right (-5s/+5s), / or Cmd+K (search)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inInput =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable);

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        transcriptRef.current?.focusSearch();
        return;
      }

      if (inInput) return;

      if (e.key === '/') {
        e.preventDefault();
        transcriptRef.current?.focusSearch();
        return;
      }
      if (e.code === 'Space') {
        e.preventDefault();
        playerRef.current?.togglePlay();
        return;
      }
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        playerRef.current?.seekBy(-5);
        return;
      }
      if (e.key === 'ArrowRight') {
        e.preventDefault();
        playerRef.current?.seekBy(5);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  // Desktop split divider dragging
  useEffect(() => {
    if (!isDraggingSplit) return;

    const handleMove = (e: PointerEvent) => {
      const rect = containerRef.current?.getBoundingClientRect();
      if (!rect || rect.width <= 0) return;
      const pct = ((e.clientX - rect.left) / rect.width) * 100;
      const clamped = Math.min(58, Math.max(34, Math.round(pct * 10) / 10));
      setLeftWidthPct(clamped);
    };

    const handleUp = () => {
      setIsDraggingSplit(false);
      try {
        window.localStorage.setItem('summarizeit:split-pct', String(leftWidthPct));
      } catch {
        // ignore
      }
    };

    window.addEventListener('pointermove', handleMove);
    window.addEventListener('pointerup', handleUp);
    return () => {
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', handleUp);
    };
  }, [isDraggingSplit, leftWidthPct]);

  const activeIndex = useMemo(
    () => findSegmentIndexAtTime(video.segments, currentTime),
    [video.segments, currentTime],
  );

  const handlePlayerTimeUpdate = useCallback((timeSec: number) => {
    setCurrentTime(timeSec);
    latestTimeRef.current = timeSec;
    setLastOrigin('playback');
  }, []);

  const handlePlayingChange = useCallback((playing: boolean) => {
    setIsPlaying(playing);
    if (syncIndicatorTimerRef.current !== null) {
      window.clearTimeout(syncIndicatorTimerRef.current);
      syncIndicatorTimerRef.current = null;
    }
    setSyncStatus({ mode: playing ? 'following' : 'paused' });
  }, []);

  const handleSeekFromClick = useCallback(
    (timeSec: number) => {
      setCurrentTime(timeSec);
      latestTimeRef.current = timeSec;
      setLastOrigin('click');
      playerRef.current?.seekTo(timeSec);
      setSyncStatus({ mode: 'jumped', seekTimeSec: timeSec });
      flushProgress(true);

      if (syncIndicatorTimerRef.current !== null) {
        window.clearTimeout(syncIndicatorTimerRef.current);
      }
      syncIndicatorTimerRef.current = window.setTimeout(() => {
        setSyncStatus({ mode: isPlaying ? 'following' : 'paused' });
      }, 1200);
    },
    [isPlaying, flushProgress],
  );

  const handleSelectChapter = useCallback(
    (startSec: number) => {
      handleSeekFromClick(startSec);
      const targetIdx = findSegmentIndexAtTime(video.segments, startSec);
      if (targetIdx >= 0) {
        transcriptRef.current?.scrollToSegment(targetIdx, 'smooth');
      }
    },
    [handleSeekFromClick, video.segments],
  );

  return (
    <main
      ref={containerRef}
      className={`mx-auto flex max-w-[1440px] flex-col lg:h-[calc(100vh-52px)] lg:flex-row lg:overflow-hidden ${
        isDraggingSplit ? 'select-none' : ''
      }`}
    >
      <VideoPlayer
        ref={playerRef}
        video={video}
        currentTime={currentTime}
        initialSeekSec={initialSeekSec}
        isPlaying={isPlaying}
        syncStatus={syncStatus}
        desktopWidthPct={leftWidthPct}
        disablePointerEvents={isDraggingSplit}
        onTimeUpdate={handlePlayerTimeUpdate}
        onPlayingChange={handlePlayingChange}
        onSelectChapter={handleSelectChapter}
      />

      {/* Draggable editorial hairline divider on desktop */}
      <div
        role="separator"
        aria-orientation="vertical"
        aria-label="拖动调整视频与逐字稿栏宽"
        onPointerDown={(e) => {
          e.preventDefault();
          setIsDraggingSplit(true);
        }}
        className="group relative hidden w-1.5 shrink-0 cursor-col-resize items-center justify-center bg-transparent lg:flex"
      >
        <span
          className={`h-full w-px transition-colors ${
            isDraggingSplit
              ? 'bg-[#A65D37]'
              : 'bg-[#E6E0D5] group-hover:bg-[#A65D37]/70'
          }`}
        />
      </div>

      <TranscriptPane
        ref={transcriptRef}
        video={video}
        langMode={langMode}
        isTranslating={isTranslating}
        translationProgress={translationProgress}
        translatedCount={translatedCount}
        totalCount={totalCount}
        translationError={translationError}
        activeIndex={activeIndex}
        lastOrigin={lastOrigin}
        isPlaying={isPlaying}
        onChangeLangMode={onChangeLangMode}
        onCancelTranslation={onCancelTranslation}
        onDismissTranslationError={onDismissTranslationError}
        onSeekFromClick={handleSeekFromClick}
      />
    </main>
  );
}
