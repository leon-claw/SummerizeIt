import type { VideoDetail, VideoSummary } from '@summarizeit/shared';
import demoAllCodeIsSlop from './demo-all-code-is-slop.json';
import demoHowAiLearns from './demo-how-ai-learns.json';
import demoLlmExplained from './demo-llm-explained.json';

export const DEMO_VIDEOS: VideoDetail[] = [
  demoLlmExplained as unknown as VideoDetail,
  demoAllCodeIsSlop as unknown as VideoDetail,
  demoHowAiLearns as unknown as VideoDetail,
];

export function getDemoVideoSummaries(): VideoSummary[] {
  return DEMO_VIDEOS.map(({ segments: _segments, ...summary }) => ({
    ...summary,
    chapters: summary.chapters ? summary.chapters.map((c) => ({ ...c })) : undefined,
  }));
}

export function getDemoVideoById(id: string): VideoDetail | null {
  const match = DEMO_VIDEOS.find((v) => v.id === id);
  if (!match) return null;
  return {
    ...match,
    chapters: match.chapters ? match.chapters.map((c) => ({ ...c })) : undefined,
    segments: match.segments.map((s) => ({ ...s })),
  };
}
