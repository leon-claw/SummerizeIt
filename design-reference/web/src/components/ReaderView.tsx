import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { SyncState, TranscriptLangMode, VideoRecord } from '../types';
import { findSegmentIndexAtTime } from '../utils/time';
import { TranscriptPane, type SyncOrigin } from './TranscriptPane';
import { VideoStage } from './VideoStage';

interface ReaderViewProps {
  video: VideoRecord;
  langMode: TranscriptLangMode;
  isTranslating: boolean;
  translationProgress: number;
  onChangeLangMode: (mode: TranscriptLangMode) => void;
  onUpdatePosition: (videoId: string, positionSec: number) => void;
}

const RATES = [0.75, 1, 1.25, 1.5, 2];

export function ReaderView({
  video,
  langMode,
  isTranslating,
  translationProgress,
  onChangeLangMode,
  onUpdatePosition,
}: ReaderViewProps) {
  const [currentTime, setCurrentTime] = useState(video.lastPositionSec);
  const [isPlaying, setIsPlaying] = useState(false);
  const [playbackRate, setPlaybackRate] = useState(1);
  const [lastOrigin, setLastOrigin] = useState<SyncOrigin>('init');
  const [syncState, setSyncState] = useState<SyncState>({ mode: 'paused' });

  const scrollIndicatorTimerRef = useRef<number | null>(null);
  const prevVideoIdRef = useRef<string>(video.id);

  // Reset local playback state ONLY when switching to a different video
  useEffect(() => {
    if (prevVideoIdRef.current !== video.id) {
      prevVideoIdRef.current = video.id;
      setCurrentTime(video.lastPositionSec);
      setIsPlaying(false);
      setLastOrigin('init');
      setSyncState({ mode: 'paused' });
    }
  }, [video.id, video.lastPositionSec]);

  // Simulated clock tick when playing
  useEffect(() => {
    if (!isPlaying) return;

    let lastTick = performance.now();
    const timer = window.setInterval(() => {
      const now = performance.now();
      const deltaSec = ((now - lastTick) / 1000) * playbackRate;
      lastTick = now;

      setCurrentTime((prev) => {
        const next = prev + deltaSec;
        if (next >= video.durationSec) {
          setIsPlaying(false);
          setSyncState({ mode: 'paused' });
          return video.durationSec;
        }
        return next;
      });
      setLastOrigin('playback');
    }, 150);

    return () => window.clearInterval(timer);
  }, [isPlaying, playbackRate, video.durationSec]);

  // Persist position back to history state periodically / on pause
  useEffect(() => {
    onUpdatePosition(video.id, currentTime);
  }, [video.id, currentTime, onUpdatePosition]);

  // Spacebar shortcut for play/pause
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable)
      ) {
        return;
      }
      if (e.code === 'Space') {
        e.preventDefault();
        setIsPlaying((prev) => {
          const next = !prev;
          setSyncState({ mode: next ? 'following' : 'paused' });
          return next;
        });
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  useEffect(() => {
    return () => {
      if (scrollIndicatorTimerRef.current !== null) {
        window.clearTimeout(scrollIndicatorTimerRef.current);
      }
    };
  }, []);

  const activeIndex = useMemo(
    () => findSegmentIndexAtTime(video.segments, currentTime),
    [video.segments, currentTime],
  );

  const handleTogglePlay = useCallback(() => {
    setIsPlaying((prev) => {
      const next = !prev;
      if (next && currentTime >= video.durationSec - 0.5) {
        setCurrentTime(0);
        setLastOrigin('playback');
      }
      setSyncState({ mode: next ? 'following' : 'paused' });
      return next;
    });
  }, [currentTime, video.durationSec]);

  const handleSeekFromPlayer = useCallback((timeSec: number) => {
    setCurrentTime(timeSec);
    setLastOrigin('playback');
    setSyncState((prev) => ({
      mode: prev.mode === 'paused' ? 'paused' : 'following',
    }));
  }, []);

  const handleSeekFromScroll = useCallback(
    (timeSec: number) => {
      setCurrentTime(timeSec);
      setLastOrigin('scroll');
      setSyncState({ mode: 'scroll-seeking', seekTimeSec: timeSec });

      if (scrollIndicatorTimerRef.current !== null) {
        window.clearTimeout(scrollIndicatorTimerRef.current);
      }
      scrollIndicatorTimerRef.current = window.setTimeout(() => {
        setSyncState({ mode: isPlaying ? 'following' : 'paused' });
      }, 1200);
    },
    [isPlaying],
  );

  const handleSeekFromClick = useCallback(
    (timeSec: number) => {
      setCurrentTime(timeSec);
      setLastOrigin('click');
      setSyncState({ mode: isPlaying ? 'following' : 'paused' });
    },
    [isPlaying],
  );

  const handleCycleRate = useCallback(() => {
    setPlaybackRate((prev) => {
      const idx = RATES.indexOf(prev);
      return RATES[(idx + 1) % RATES.length];
    });
  }, []);

  return (
    <main className="mx-auto flex max-w-[1440px] flex-col lg:h-[calc(100vh-52px)] lg:flex-row lg:overflow-hidden">
      <VideoStage
        video={video}
        currentTime={currentTime}
        isPlaying={isPlaying}
        playbackRate={playbackRate}
        syncState={syncState}
        onTogglePlay={handleTogglePlay}
        onSeek={handleSeekFromPlayer}
        onCycleRate={handleCycleRate}
      />

      <TranscriptPane
        segments={video.segments}
        videoLanguage={video.language}
        langMode={langMode}
        isTranslating={isTranslating}
        translationProgress={translationProgress}
        activeIndex={activeIndex}
        lastOrigin={lastOrigin}
        isPlaying={isPlaying}
        onChangeLangMode={onChangeLangMode}
        onSeekFromScroll={handleSeekFromScroll}
        onSeekFromClick={handleSeekFromClick}
      />
    </main>
  );
}
