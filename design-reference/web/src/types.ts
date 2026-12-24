export type VideoSourceType = 'youtube' | 'local' | 'url' | 'podcast';

export type TranscriptLangMode = 'original' | 'bilingual' | 'zh';

export interface TranscriptSegment {
  id: string;
  startSec: number;
  endSec: number;
  text: string;
  translatedText?: string;
}

export interface VideoSlide {
  startSec: number;
  chapterIndex: number;
  chapterTitle: string;
  headline: string;
  points: string[];
  visualKind: 'thesis' | 'comparison' | 'diagram' | 'quote' | 'timeline';
}

export interface VideoRecord {
  id: string;
  title: string;
  sourceType: VideoSourceType;
  sourceLabel: string;
  sourceUrl?: string;
  language: 'zh' | 'en';
  isTranslated?: boolean;
  durationSec: number;
  lastPositionSec: number;
  lastReadLabel: string;
  coverTone: 'ochre' | 'sage' | 'slate' | 'plum';
  segments: TranscriptSegment[];
  slides: VideoSlide[];
}

export interface LlmConfig {
  preset: 'deepseek' | 'openai' | 'openrouter' | 'ollama';
  baseUrl: string;
  apiKey: string;
  model: string;
}

export type DemoStateMode = 'ready' | 'empty' | 'loading' | 'error';

export type SyncMode = 'following' | 'scroll-seeking' | 'paused';

export interface SyncState {
  mode: SyncMode;
  seekTimeSec?: number;
}
