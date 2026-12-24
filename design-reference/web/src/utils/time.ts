import type { TranscriptSegment, VideoSlide } from '../types';

export function formatTime(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;

  if (hrs > 0) {
    return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function findSegmentIndexAtTime(
  segments: TranscriptSegment[],
  timeSec: number,
): number {
  if (segments.length === 0) return -1;

  for (let i = segments.length - 1; i >= 0; i -= 1) {
    if (timeSec >= segments[i].startSec) {
      return i;
    }
  }
  return 0;
}

export function findSlideAtTime(
  slides: VideoSlide[],
  timeSec: number,
): VideoSlide | undefined {
  if (slides.length === 0) return undefined;

  for (let i = slides.length - 1; i >= 0; i -= 1) {
    if (timeSec >= slides[i].startSec) {
      return slides[i];
    }
  }
  return slides[0];
}
