import type { TranscriptSegment } from './types.js';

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

export function parseTimestampToSeconds(raw: string): number | null {
  const cleaned = raw.trim().replace(',', '.');
  const parts = cleaned.split(':');
  if (parts.length < 2 || parts.length > 3) return null;

  const numbers = parts.map((p) => Number(p));
  if (numbers.some((n) => Number.isNaN(n) || n < 0)) return null;

  if (numbers.length === 2) {
    return numbers[0] * 60 + numbers[1];
  }
  return numbers[0] * 3600 + numbers[1] * 60 + numbers[2];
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
